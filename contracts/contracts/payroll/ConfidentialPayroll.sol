// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

/// @title ConfidentialPayroll
/// @notice Multi-tenant confidential payroll. An employer creates a payroll paid in any ERC-7984
///         token, adds employees with FHE-encrypted salaries, and runs payroll in one transaction.
///
///         Who can decrypt what:
///           - salary of employee E        -> employer, E, auditor (if set)
///           - E's cumulative totalPaid    -> employer, E, auditor
///           - E's lastPayment             -> employer, E, auditor
///           - payroll-wide totalPaid      -> employer, auditor
///         No event carries an amount.
///
///         Funding: the employer keeps the funds in their own wallet and makes this contract an
///         operator on the token (`token.setOperator(payroll, until)`). `runPayroll` then calls
///         `confidentialTransferFrom(employer -> employee, salary)` for every active employee.
///
/// @dev    ERC-7984 semantics: a transfer that exceeds the sender's balance does NOT revert — it
///         silently transfers an encrypted 0 (balances are encrypted, so the contract cannot branch on
///         them). If the employer is under-funded, the employees processed first are paid in full and
///         the rest receive 0. That is why every accumulator uses the *actually transferred* handle
///         returned by the token, and why `lastPayment` exists: an employee can decrypt it to see
///         whether the last run really paid them.
contract ConfidentialPayroll is ZamaMultiChainConfig {
    uint256 public constant MAX_EMPLOYEES = 50;

    struct Payroll {
        address employer;
        address token;
        address auditor;
        uint64 createdAt;
        uint64 lastRunAt;
        uint32 runs;
        euint64 totalPaid;
        string name;
    }

    struct Employee {
        bool active;
        uint64 addedAt;
        euint64 salary;
        euint64 totalPaid;
        euint64 lastPayment;
    }

    uint256 public payrollCount;
    mapping(uint256 payrollId => Payroll) private _payrolls;
    mapping(uint256 payrollId => address[]) private _employeeList;
    mapping(uint256 payrollId => mapping(address employee => Employee)) private _employees;
    mapping(address employer => uint256[]) private _payrollsOfEmployer;
    mapping(address employee => uint256[]) private _payrollsOfEmployee;
    mapping(address employee => mapping(uint256 payrollId => bool)) private _everEmployed;

    event PayrollCreated(uint256 indexed payrollId, address indexed employer, address indexed token, string name);
    event EmployeeAdded(uint256 indexed payrollId, address indexed employee);
    event EmployeeRemoved(uint256 indexed payrollId, address indexed employee);
    event SalaryUpdated(uint256 indexed payrollId, address indexed employee);
    event AuditorSet(uint256 indexed payrollId, address indexed auditor);
    event PayrollRun(uint256 indexed payrollId, uint32 indexed runNumber, uint256 employeeCount, uint256 timestamp);

    error PayrollNotFound(uint256 payrollId);
    error NotEmployer(uint256 payrollId, address caller);
    error ZeroAddress();
    error EmployeeExists(address employee);
    error EmployeeNotFound(address employee);
    error TooManyEmployees();
    error NoEmployees();
    error NotOperator(address token, address employer);

    modifier onlyEmployer(uint256 payrollId) {
        Payroll storage p = _payrolls[payrollId];
        if (p.employer == address(0)) revert PayrollNotFound(payrollId);
        if (p.employer != msg.sender) revert NotEmployer(payrollId, msg.sender);
        _;
    }

    // ───────────────────────────── Employer actions ─────────────────────────────

    /// @notice Create a payroll paid in `token` (an ERC-7984 confidential token).
    function createPayroll(string calldata name, address token) external returns (uint256 payrollId) {
        if (token == address(0)) revert ZeroAddress();
        payrollId = ++payrollCount;
        Payroll storage p = _payrolls[payrollId];
        p.employer = msg.sender;
        p.token = token;
        p.createdAt = uint64(block.timestamp);
        p.name = name;
        _payrollsOfEmployer[msg.sender].push(payrollId);
        emit PayrollCreated(payrollId, msg.sender, token, name);
    }

    /// @notice Add an employee with an encrypted salary (per run, token base units).
    /// @dev The encrypted input must be created for (contract = this, user = employer).
    function addEmployee(uint256 payrollId, address employee, externalEuint64 encryptedSalary, bytes calldata inputProof)
        external
        onlyEmployer(payrollId)
    {
        if (employee == address(0)) revert ZeroAddress();
        Employee storage e = _employees[payrollId][employee];
        if (e.active) revert EmployeeExists(employee);
        if (_employeeList[payrollId].length >= MAX_EMPLOYEES) revert TooManyEmployees();

        euint64 salary = FHE.fromExternal(encryptedSalary, inputProof);
        e.active = true;
        e.addedAt = uint64(block.timestamp);
        e.salary = salary;
        _employeeList[payrollId].push(employee);
        if (!_everEmployed[employee][payrollId]) {
            _everEmployed[employee][payrollId] = true;
            _payrollsOfEmployee[employee].push(payrollId);
        }

        Payroll storage p = _payrolls[payrollId];
        _grant(salary, p.employer, employee, p.auditor);
        emit EmployeeAdded(payrollId, employee);
    }

    /// @notice Replace an employee's encrypted salary.
    function updateSalary(uint256 payrollId, address employee, externalEuint64 encryptedSalary, bytes calldata inputProof)
        external
        onlyEmployer(payrollId)
    {
        Employee storage e = _employees[payrollId][employee];
        if (!e.active) revert EmployeeNotFound(employee);
        euint64 salary = FHE.fromExternal(encryptedSalary, inputProof);
        e.salary = salary;
        Payroll storage p = _payrolls[payrollId];
        _grant(salary, p.employer, employee, p.auditor);
        emit SalaryUpdated(payrollId, employee);
    }

    /// @notice Remove an employee. Their totalPaid history stays readable.
    function removeEmployee(uint256 payrollId, address employee) external onlyEmployer(payrollId) {
        Employee storage e = _employees[payrollId][employee];
        if (!e.active) revert EmployeeNotFound(employee);
        e.active = false;

        address[] storage list = _employeeList[payrollId];
        uint256 n = list.length;
        for (uint256 i = 0; i < n; ++i) {
            if (list[i] == employee) {
                list[i] = list[n - 1];
                list.pop();
                break;
            }
        }
        emit EmployeeRemoved(payrollId, employee);
    }

    /// @notice Selective disclosure: grant `auditor` decryption rights on every salary, every
    ///         employee's totals and the payroll-wide total. Set `address(0)` to stop granting rights to
    ///         future handles (ACL grants already made cannot be revoked — FHEVM ACLs are append-only;
    ///         rotating salaries produces fresh handles the old auditor cannot read).
    function setAuditor(uint256 payrollId, address auditor) external onlyEmployer(payrollId) {
        Payroll storage p = _payrolls[payrollId];
        p.auditor = auditor;
        if (auditor != address(0)) {
            address[] storage list = _employeeList[payrollId];
            for (uint256 i = 0; i < list.length; ++i) {
                Employee storage e = _employees[payrollId][list[i]];
                FHE.allow(e.salary, auditor);
                if (FHE.isInitialized(e.totalPaid)) FHE.allow(e.totalPaid, auditor);
                if (FHE.isInitialized(e.lastPayment)) FHE.allow(e.lastPayment, auditor);
            }
            if (FHE.isInitialized(p.totalPaid)) FHE.allow(p.totalPaid, auditor);
        }
        emit AuditorSet(payrollId, auditor);
    }

    /// @notice Pay every active employee their encrypted salary from the employer's wallet.
    /// @dev Requires `token.setOperator(address(this), until)` by the employer beforehand.
    ///      Under-funded transfers move 0 (see contract-level natspec).
    function runPayroll(uint256 payrollId) external onlyEmployer(payrollId) {
        Payroll storage p = _payrolls[payrollId];
        address[] storage list = _employeeList[payrollId];
        uint256 n = list.length;
        if (n == 0) revert NoEmployees();
        IERC7984 token = IERC7984(p.token);
        if (!token.isOperator(p.employer, address(this))) revert NotOperator(p.token, p.employer);

        euint64 runTotal = FHE.isInitialized(p.totalPaid) ? p.totalPaid : FHE.asEuint64(0);
        for (uint256 i = 0; i < n; ++i) {
            address who = list[i];
            Employee storage e = _employees[payrollId][who];

            FHE.allowTransient(e.salary, address(token));
            euint64 sent = token.confidentialTransferFrom(p.employer, who, e.salary);

            euint64 empTotal = FHE.isInitialized(e.totalPaid) ? FHE.add(e.totalPaid, sent) : sent;
            e.totalPaid = empTotal;
            e.lastPayment = sent;
            runTotal = FHE.add(runTotal, sent);

            _grant(empTotal, p.employer, who, p.auditor);
            _grant(sent, p.employer, who, p.auditor);
        }

        p.totalPaid = runTotal;
        FHE.allowThis(runTotal);
        FHE.allow(runTotal, p.employer);
        if (p.auditor != address(0)) FHE.allow(runTotal, p.auditor);

        p.runs += 1;
        p.lastRunAt = uint64(block.timestamp);
        emit PayrollRun(payrollId, p.runs, n, block.timestamp);
    }

    // ───────────────────────────── Views ─────────────────────────────

    function getPayroll(uint256 payrollId)
        external
        view
        returns (
            address employer,
            address token,
            address auditor,
            string memory name,
            uint64 createdAt,
            uint64 lastRunAt,
            uint32 runs,
            uint256 employeeCount,
            euint64 totalPaid
        )
    {
        Payroll storage p = _payrolls[payrollId];
        if (p.employer == address(0)) revert PayrollNotFound(payrollId);
        return (
            p.employer,
            p.token,
            p.auditor,
            p.name,
            p.createdAt,
            p.lastRunAt,
            p.runs,
            _employeeList[payrollId].length,
            p.totalPaid
        );
    }

    function getEmployees(uint256 payrollId) external view returns (address[] memory) {
        return _employeeList[payrollId];
    }

    function getEmployee(uint256 payrollId, address employee)
        external
        view
        returns (bool active, uint64 addedAt, euint64 salary, euint64 totalPaid, euint64 lastPayment)
    {
        Employee storage e = _employees[payrollId][employee];
        return (e.active, e.addedAt, e.salary, e.totalPaid, e.lastPayment);
    }

    function salaryOf(uint256 payrollId, address employee) external view returns (euint64) {
        return _employees[payrollId][employee].salary;
    }

    function payrollsOfEmployer(address employer) external view returns (uint256[] memory) {
        return _payrollsOfEmployer[employer];
    }

    function payrollsOfEmployee(address employee) external view returns (uint256[] memory) {
        return _payrollsOfEmployee[employee];
    }

    // ───────────────────────────── Internal ─────────────────────────────

    function _grant(euint64 v, address employer, address employee, address auditor) private {
        FHE.allowThis(v);
        FHE.allow(v, employer);
        FHE.allow(v, employee);
        if (auditor != address(0)) FHE.allow(v, auditor);
    }
}

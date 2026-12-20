// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";

/// @title PrivateGate
/// @notice Token-gated communities / eligibility checks over a *confidential* balance. A user proves
///         "I hold at least `threshold` of token X" and the only thing ever revealed is that single
///         yes/no bit — never the balance.
///
///         How the proof works without the gate reading the balance:
///           1. the user makes this gate an operator on the token (`token.setOperator(gate, until)`,
///              a short expiry is enough);
///           2. `checkEligibility` asks the token for a *self-transfer* user -> user of `threshold`.
///              ERC-7984 moves the full amount if the balance covers it and 0 otherwise, and a
///              self-transfer leaves the balance unchanged. So `transferred == threshold` is an
///              encrypted "balance >= threshold" bit, computed by the token itself;
///           3. that ebool is made publicly decryptable; anyone submits the KMS proof to `finalize`,
///              which records the verified result on-chain.
///         The gate cannot move funds anywhere else: the only transfer it ever requests is user -> user.
contract PrivateGate is ZamaMultiChainConfig {
    struct Gate {
        address creator;
        address token;
        uint64 threshold;
        uint32 memberCount;
        string name;
    }

    uint256 public gateCount;
    mapping(uint256 gateId => Gate) private _gates;
    mapping(uint256 gateId => mapping(address user => ebool)) private _pending;
    mapping(uint256 gateId => mapping(address user => bool)) public isEligible;
    mapping(uint256 gateId => mapping(address user => uint64)) public checkedAt;

    event GateCreated(uint256 indexed gateId, address indexed creator, address indexed token, uint64 threshold, string name);
    event EligibilityRequested(uint256 indexed gateId, address indexed user, bytes32 resultHandle);
    event EligibilityFinalized(uint256 indexed gateId, address indexed user, bool eligible);

    error GateNotFound(uint256 gateId);
    error InvalidParams();
    error NotOperator();
    error NoPendingCheck();

    function createGate(string calldata name, address token, uint64 threshold) external returns (uint256 gateId) {
        if (token == address(0) || threshold == 0) revert InvalidParams();
        gateId = ++gateCount;
        _gates[gateId] = Gate({creator: msg.sender, token: token, threshold: threshold, memberCount: 0, name: name});
        emit GateCreated(gateId, msg.sender, token, threshold, name);
    }

    /// @notice Start an eligibility check for the caller. Emits the ebool handle to publicly decrypt.
    function checkEligibility(uint256 gateId) external returns (ebool result) {
        Gate storage g = _gate(gateId);
        IERC7984 token = IERC7984(g.token);
        if (!token.isOperator(msg.sender, address(this))) revert NotOperator();

        euint64 probe = FHE.asEuint64(g.threshold);
        FHE.allowTransient(probe, address(token));
        euint64 moved = token.confidentialTransferFrom(msg.sender, msg.sender, probe);
        result = FHE.eq(moved, g.threshold);

        FHE.allowThis(result);
        FHE.allow(result, msg.sender);
        FHE.makePubliclyDecryptable(result);
        _pending[gateId][msg.sender] = result;
        emit EligibilityRequested(gateId, msg.sender, FHE.toBytes32(result));
    }

    /// @notice Record the KMS-verified result of a pending check. Callable by anyone.
    function finalize(uint256 gateId, address user, bool eligible, bytes calldata decryptionProof) external {
        Gate storage g = _gate(gateId);
        ebool pending = _pending[gateId][user];
        if (!FHE.isInitialized(pending)) revert NoPendingCheck();

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(pending);
        FHE.checkSignatures(handles, abi.encode(eligible), decryptionProof);
        _pending[gateId][user] = ebool.wrap(0);

        bool was = isEligible[gateId][user];
        if (eligible && !was) g.memberCount += 1;
        if (!eligible && was) g.memberCount -= 1;
        isEligible[gateId][user] = eligible;
        checkedAt[gateId][user] = uint64(block.timestamp);
        emit EligibilityFinalized(gateId, user, eligible);
    }

    function getGate(uint256 gateId) external view returns (Gate memory) {
        return _gate(gateId);
    }

    function pendingCheckOf(uint256 gateId, address user) external view returns (ebool) {
        return _pending[gateId][user];
    }

    function _gate(uint256 gateId) private view returns (Gate storage g) {
        g = _gates[gateId];
        if (g.creator == address(0)) revert GateNotFound(gateId);
    }
}

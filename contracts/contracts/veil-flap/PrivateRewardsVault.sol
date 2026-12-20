// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {DirectLaunchVaultBase} from "../flap/DirectLaunchVaultBase.sol";
import {VaultUISchema, VaultMethodSchema, FieldDescriptor} from "../flap/IVaultSchemas.sol";

/// @title PrivateRewardsVault
/// @notice Flap Pool Launch VAULT fee-slot recipient that turns a token's BNB trading tax into
///         *private* rewards.
///
///         - Revenue: the Flap tax processor sends native BNB here (`receive`). Public by nature.
///         - Allocation: the manager (or the Flap Guardian) credits recipients with FHE-encrypted
///           amounts (units: gwei). Who got how much stays encrypted; each recipient can decrypt only
///           their own credit. Credits are capped homomorphically so the encrypted sum of all credits
///           never exceeds the revenue received (an allocation that would overshoot is credited 0).
///         - Claim: native BNB can only leave in plaintext, so claiming is the user's explicit
///           "reveal" step: `requestClaim` marks the caller's credit publicly decryptable, then anyone
///           submits the KMS proof to `finalizeClaim`, which pays the BNB. Until a holder claims, their
///           reward size is private; unclaimed credits never leak.
///
/// @dev Deployed per launch by PrivateRewardsVaultFactory with CREATE2 (salt = token address).
///      Immutable (no proxy) so the Zama coprocessor config is set by the constructor.
contract PrivateRewardsVault is DirectLaunchVaultBase, ZamaMultiChainConfig {
    uint256 public constant MAX_BATCH = 50;
    uint256 internal constant UNIT = 1 gwei;

    address public immutable factory;
    address public immutable taxToken;
    address public immutable manager;
    address internal immutable _hub;
    address internal immutable _guardian;

    /// @notice BNB paid out to claimers so far (wei).
    uint256 public totalPaidOut;
    /// @notice Number of addresses that hold a credit.
    uint256 public recipientCount;

    euint64 private _totalAllocated; // gwei, encrypted
    mapping(address => euint64) private _credit; // gwei, encrypted
    mapping(address => euint64) private _pendingClaim; // gwei, publicly decryptable
    mapping(address => bool) private _known;

    event RewardsReceived(address indexed from, uint256 amount);
    event RewardsAllocated(uint256 recipients);
    event ClaimRequested(address indexed account, bytes32 amountHandle);
    event RewardClaimed(address indexed account, uint256 amountWei);

    error NotManager();
    error LengthMismatch();
    error BatchTooLarge();
    error NothingToClaim();
    error ClaimPending();
    error NoPendingClaim();
    error PayoutFailed();

    constructor(address taxToken_, address manager_, address hub_, address guardian_) {
        factory = msg.sender;
        taxToken = taxToken_;
        manager = manager_;
        _hub = hub_;
        _guardian = guardian_;
    }

    receive() external payable {
        emit RewardsReceived(msg.sender, msg.value);
    }

    /// @notice Revenue budget in gwei: everything ever received (current balance + paid out).
    function budgetGwei() public view returns (uint64) {
        uint256 b = (address(this).balance + totalPaidOut) / UNIT;
        return b > type(uint64).max ? type(uint64).max : uint64(b);
    }

    /// @notice Credit encrypted reward amounts (gwei). One input proof covers the whole batch: build
    ///         it with `createEncryptedInput(vault, manager)` and `add64` once per recipient.
    function allocate(address[] calldata recipients, externalEuint64[] calldata amounts, bytes calldata inputProof)
        external
    {
        if (msg.sender != manager && msg.sender != _getGuardian()) revert NotManager();
        if (recipients.length != amounts.length) revert LengthMismatch();
        if (recipients.length > MAX_BATCH) revert BatchTooLarge();

        uint64 budget = budgetGwei();
        euint64 total = FHE.isInitialized(_totalAllocated) ? _totalAllocated : FHE.asEuint64(0);
        for (uint256 i = 0; i < recipients.length; ++i) {
            euint64 amt = FHE.fromExternal(amounts[i], inputProof);
            euint64 next = FHE.add(total, amt);
            // Overflow-safe: also require next >= total (wrap-around would make next smaller).
            euint64 credited = FHE.select(FHE.and(FHE.le(next, budget), FHE.ge(next, total)), amt, FHE.asEuint64(0));
            total = FHE.add(total, credited);

            address r = recipients[i];
            euint64 c = FHE.isInitialized(_credit[r]) ? FHE.add(_credit[r], credited) : credited;
            FHE.allowThis(c);
            FHE.allow(c, r);
            _credit[r] = c;
            if (!_known[r]) {
                _known[r] = true;
                recipientCount += 1;
            }
        }
        FHE.allowThis(total);
        FHE.allow(total, manager);
        _totalAllocated = total;
        emit RewardsAllocated(recipients.length);
    }

    /// @notice Reveal-and-claim step 1: mark the caller's whole credit publicly decryptable.
    function requestClaim() external returns (bytes32 handle) {
        euint64 c = _credit[msg.sender];
        if (!FHE.isInitialized(c)) revert NothingToClaim();
        if (FHE.isInitialized(_pendingClaim[msg.sender])) revert ClaimPending();

        _pendingClaim[msg.sender] = c;
        FHE.makePubliclyDecryptable(c);
        euint64 zero = FHE.asEuint64(0);
        FHE.allowThis(zero);
        FHE.allow(zero, msg.sender);
        _credit[msg.sender] = zero;

        handle = FHE.toBytes32(c);
        emit ClaimRequested(msg.sender, handle);
    }

    /// @notice Reveal-and-claim step 2: verify the KMS decryption and pay `clearAmountGwei` gwei.
    function finalizeClaim(address account, uint64 clearAmountGwei, bytes calldata decryptionProof) external {
        euint64 pending = _pendingClaim[account];
        if (!FHE.isInitialized(pending)) revert NoPendingClaim();
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(pending);
        FHE.checkSignatures(handles, abi.encode(clearAmountGwei), decryptionProof);
        _pendingClaim[account] = euint64.wrap(0);

        uint256 amountWei = uint256(clearAmountGwei) * UNIT;
        totalPaidOut += amountWei;
        (bool ok,) = account.call{value: amountWei}("");
        if (!ok) revert PayoutFailed();
        emit RewardClaimed(account, amountWei);
    }

    // ───────────────────────────── Views ─────────────────────────────

    function creditOf(address account) external view returns (euint64) {
        return _credit[account];
    }

    function pendingClaimOf(address account) external view returns (euint64) {
        return _pendingClaim[account];
    }

    function totalAllocated() external view returns (euint64) {
        return _totalAllocated;
    }

    function _getHub() internal view override returns (address) {
        return _hub;
    }

    function _getGuardian() internal view override returns (address) {
        return _guardian;
    }

    function description() public view override returns (string memory) {
        return string.concat(
            "PrivateRewardsVault: 100% of this vault's BNB tax share is reserved for rewards, no fee. Manager ",
            Strings.toHexString(manager),
            " (or the Flap Guardian) allocates FHE-encrypted credits; recipients reveal and claim via requestClaim()/finalizeClaim(). Received so far: ",
            Strings.toString(address(this).balance + totalPaidOut),
            " wei; paid out: ",
            Strings.toString(totalPaidOut),
            " wei."
        );
    }

    function vaultUISchema() public pure override returns (VaultUISchema memory schema) {
        schema.vaultType = "PrivateRewardsVault";
        schema.description =
            "Tax revenue becomes private, FHE-encrypted reward credits. Recipients decrypt their own credit and claim BNB.";
        schema.methods = new VaultMethodSchema[](3);

        schema.methods[0].name = "budgetGwei";
        schema.methods[0].description = "Total BNB revenue received, in gwei.";
        schema.methods[0].outputs = new FieldDescriptor[](1);
        schema.methods[0].outputs[0] = FieldDescriptor("budget", "uint256", "Revenue (gwei)", 9);

        schema.methods[1].name = "requestClaim";
        schema.methods[1].description = "Reveal your encrypted credit for payout (step 1).";
        schema.methods[1].isWriteMethod = true;

        schema.methods[2].name = "totalPaidOut";
        schema.methods[2].description = "BNB paid out so far.";
        schema.methods[2].outputs = new FieldDescriptor[](1);
        schema.methods[2].outputs[0] = FieldDescriptor("paid", "uint256", "Paid out (wei)", 18);
    }
}

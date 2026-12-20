// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, euint128, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {LaunchToken, LaunchTokenDeployer} from "../tokens/LaunchToken.sol";

/// @title SealedBidLaunch
/// @notice Sealed-commitment fair launch. Bids are FHE-encrypted ERC-7984 transfers: nobody — not the
///         creator, not other bidders, not MEV searchers — sees any individual bid or the running total
///         while the sale is open. After `endTime` only the *aggregate* raise is publicly decrypted
///         (via the Zama KMS, verified on-chain with `FHE.checkSignatures`). Each bidder then claims a
///         pro-rata allocation of a confidential LaunchToken, computed homomorphically, so individual
///         allocations stay private forever.
///
///         Lifecycle:  createSale -> bid* -> requestSettle -> settle(clearTotal, proof)
///                       -> Settled: claim / withdrawProceeds / requestFlapLaunch
///                       -> Failed (clearTotal < minRaise or no bids): refund
contract SealedBidLaunch is ZamaMultiChainConfig {
    enum Status {
        Active, // accepting bids between startTime and endTime
        SettleRequested, // total marked publicly decryptable, waiting for the KMS proof
        Settled, // success: bidders claim LaunchToken, creator withdraws proceeds
        Failed // below minRaise (or no bids): bidders refund
    }

    struct Sale {
        address creator;
        address payToken;
        address launchToken;
        uint64 totalSupplyForSale;
        uint64 minRaise;
        uint64 perWalletCap;
        uint64 startTime;
        uint64 endTime;
        uint64 clearTotal;
        uint32 bidderCount;
        Status status;
        bool proceedsWithdrawn;
        bool flapLaunchRequested;
        address flapLauncher;
        euint64 totalRaised;
        string name;
        string symbol;
    }

    LaunchTokenDeployer public immutable tokenDeployer;
    uint256 public saleCount;

    mapping(uint256 saleId => Sale) private _sales;
    mapping(uint256 saleId => mapping(address bidder => euint64)) private _bids;
    mapping(uint256 saleId => mapping(address bidder => euint64)) private _allocations;
    mapping(uint256 saleId => mapping(address bidder => bool)) public hasClaimed;
    mapping(address creator => uint256[]) private _salesOfCreator;
    mapping(address bidder => uint256[]) private _salesOfBidder;

    event SaleCreated(
        uint256 indexed saleId,
        address indexed creator,
        address indexed launchToken,
        address payToken,
        uint64 totalSupplyForSale,
        uint64 endTime
    );
    event BidPlaced(uint256 indexed saleId, address indexed bidder);
    event SettleRequested(uint256 indexed saleId, bytes32 totalRaisedHandle);
    event SaleSettled(uint256 indexed saleId, uint64 clearTotal, bool success);
    event ReadyForFlapLaunch(uint256 indexed saleId, uint64 clearTotal);
    event FlapLaunchRequested(uint256 indexed saleId, address indexed launcher);
    event Claimed(uint256 indexed saleId, address indexed bidder);
    event Refunded(uint256 indexed saleId, address indexed bidder);
    event ProceedsWithdrawn(uint256 indexed saleId, address indexed creator, uint64 amount);

    error SaleNotFound(uint256 saleId);
    error InvalidParams();
    error NotActive();
    error NotStarted();
    error Ended();
    error NotEnded();
    error WrongStatus(Status expected, Status actual);
    error NotCreator();
    error NoBid();
    error AlreadyClaimed();
    error AlreadyWithdrawn();
    error NotOperator();

    constructor(LaunchTokenDeployer deployer_) {
        if (address(deployer_) == address(0)) revert InvalidParams();
        tokenDeployer = deployer_;
    }

    // ───────────────────────────── Creator ─────────────────────────────

    /// @notice Open a sealed-bid sale and deploy its confidential LaunchToken.
    /// @param totalSupplyForSale LaunchToken units (6 decimals) distributed pro-rata to bidders.
    /// @param payToken  ERC-7984 token bids are paid in (e.g. cVUSD).
    /// @param minRaise  Minimum aggregate raise (payToken units); below it every bid is refunded.
    /// @param perWalletCap Max cumulative bid per wallet (0 = uncapped). Enforced homomorphically.
    function createSale(
        string calldata name,
        string calldata symbol,
        uint64 totalSupplyForSale,
        address payToken,
        uint64 startTime,
        uint64 endTime,
        uint64 minRaise,
        uint64 perWalletCap
    ) external returns (uint256 saleId) {
        if (payToken == address(0) || totalSupplyForSale == 0 || endTime <= startTime || endTime <= block.timestamp) {
            revert InvalidParams();
        }
        saleId = ++saleCount;
        address token = tokenDeployer.deploy(name, symbol, saleId, totalSupplyForSale);

        Sale storage s = _sales[saleId];
        s.creator = msg.sender;
        s.payToken = payToken;
        s.launchToken = token;
        s.totalSupplyForSale = totalSupplyForSale;
        s.minRaise = minRaise;
        s.perWalletCap = perWalletCap == 0 ? type(uint64).max : perWalletCap;
        s.startTime = startTime;
        s.endTime = endTime;
        s.status = Status.Active;
        s.name = name;
        s.symbol = symbol;
        _salesOfCreator[msg.sender].push(saleId);

        emit SaleCreated(saleId, msg.sender, token, payToken, totalSupplyForSale, endTime);
    }

    // ───────────────────────────── Bidding ─────────────────────────────

    /// @notice Place (or top up) an encrypted bid. The caller must first make this contract an
    ///         operator on `payToken` (`setOperator(sale, until)`). The encrypted input must be created
    ///         for (contract = this, user = bidder).
    /// @dev The amount pulled is min(amount, cap - existingBid). If the bidder's balance is too low the
    ///      token transfers 0 (ERC-7984 semantics) — the bid records exactly what was transferred.
    function bid(uint256 saleId, externalEuint64 encryptedAmount, bytes calldata inputProof) external {
        Sale storage s = _sale(saleId);
        if (s.status != Status.Active) revert NotActive();
        if (block.timestamp < s.startTime) revert NotStarted();
        if (block.timestamp >= s.endTime) revert Ended();
        IERC7984 payToken = IERC7984(s.payToken);
        if (!payToken.isOperator(msg.sender, address(this))) revert NotOperator();

        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        euint64 existing = _bids[saleId][msg.sender];
        bool first = !FHE.isInitialized(existing);
        if (first) existing = FHE.asEuint64(0);

        // Cap: existing <= cap always holds, so cap - existing never underflows.
        euint64 room = FHE.sub(FHE.asEuint64(s.perWalletCap), existing);
        euint64 toPull = FHE.min(amount, room);

        FHE.allowTransient(toPull, address(payToken));
        euint64 transferred = payToken.confidentialTransferFrom(msg.sender, address(this), toPull);

        euint64 newBid = FHE.add(existing, transferred);
        FHE.allowThis(newBid);
        FHE.allow(newBid, msg.sender);
        _bids[saleId][msg.sender] = newBid;

        euint64 total = FHE.isInitialized(s.totalRaised) ? FHE.add(s.totalRaised, transferred) : transferred;
        FHE.allowThis(total);
        s.totalRaised = total;

        if (first) {
            s.bidderCount += 1;
            _salesOfBidder[msg.sender].push(saleId);
        }
        emit BidPlaced(saleId, msg.sender);
    }

    // ───────────────────────────── Settlement ─────────────────────────────

    /// @notice After endTime, anyone can ask for the aggregate raise to be publicly decrypted.
    ///         A sale without bids fails immediately.
    function requestSettle(uint256 saleId) external {
        Sale storage s = _sale(saleId);
        if (s.status != Status.Active) revert WrongStatus(Status.Active, s.status);
        if (block.timestamp < s.endTime) revert NotEnded();

        if (s.bidderCount == 0) {
            s.status = Status.Failed;
            emit SaleSettled(saleId, 0, false);
            return;
        }
        s.status = Status.SettleRequested;
        FHE.makePubliclyDecryptable(s.totalRaised);
        emit SettleRequested(saleId, FHE.toBytes32(s.totalRaised));
    }

    /// @notice Submit the KMS-signed public decryption of the aggregate raise. Anyone can call it
    ///         (e.g. a keeper or the frontend via the Zama relayer `publicDecrypt`).
    /// @dev Replay-safe: only callable once, in the SettleRequested state, and the proof is bound
    ///      to this sale's totalRaised handle.
    function settle(uint256 saleId, uint64 clearTotal, bytes calldata decryptionProof) external {
        Sale storage s = _sale(saleId);
        if (s.status != Status.SettleRequested) revert WrongStatus(Status.SettleRequested, s.status);

        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(s.totalRaised);
        FHE.checkSignatures(handles, abi.encode(clearTotal), decryptionProof);

        s.clearTotal = clearTotal;
        bool success = clearTotal > 0 && clearTotal >= s.minRaise;
        s.status = success ? Status.Settled : Status.Failed;
        emit SaleSettled(saleId, clearTotal, success);
        if (success) emit ReadyForFlapLaunch(saleId, clearTotal);
    }

    // ───────────────────────────── Post-sale ─────────────────────────────

    /// @notice Claim the caller's encrypted pro-rata allocation: bid * supply / clearTotal.
    /// @dev Computed in euint128 so bid * supply (both < 2^64) cannot overflow.
    function claim(uint256 saleId) external returns (euint64 allocation) {
        Sale storage s = _sale(saleId);
        if (s.status != Status.Settled) revert WrongStatus(Status.Settled, s.status);
        if (hasClaimed[saleId][msg.sender]) revert AlreadyClaimed();
        euint64 b = _bids[saleId][msg.sender];
        if (!FHE.isInitialized(b)) revert NoBid();
        hasClaimed[saleId][msg.sender] = true;

        euint128 scaled = FHE.mul(FHE.asEuint128(b), uint128(s.totalSupplyForSale));
        allocation = FHE.asEuint64(FHE.div(scaled, uint128(s.clearTotal)));
        FHE.allowThis(allocation);
        FHE.allow(allocation, msg.sender);
        _allocations[saleId][msg.sender] = allocation;

        FHE.allowTransient(allocation, s.launchToken);
        LaunchToken(s.launchToken).mint(msg.sender, allocation);
        emit Claimed(saleId, msg.sender);
    }

    /// @notice Failed sale: return the caller's full encrypted bid.
    function refund(uint256 saleId) external {
        Sale storage s = _sale(saleId);
        if (s.status != Status.Failed) revert WrongStatus(Status.Failed, s.status);
        if (hasClaimed[saleId][msg.sender]) revert AlreadyClaimed();
        euint64 b = _bids[saleId][msg.sender];
        if (!FHE.isInitialized(b)) revert NoBid();
        hasClaimed[saleId][msg.sender] = true;

        FHE.allowTransient(b, s.payToken);
        IERC7984(s.payToken).confidentialTransfer(msg.sender, b);
        emit Refunded(saleId, msg.sender);
    }

    /// @notice Successful sale: the creator withdraws the raised payToken (amount is public by now).
    function withdrawProceeds(uint256 saleId) external {
        Sale storage s = _sale(saleId);
        if (msg.sender != s.creator) revert NotCreator();
        if (s.status != Status.Settled) revert WrongStatus(Status.Settled, s.status);
        if (s.proceedsWithdrawn) revert AlreadyWithdrawn();
        s.proceedsWithdrawn = true;

        FHE.allowTransient(s.totalRaised, s.payToken);
        IERC7984(s.payToken).confidentialTransfer(s.creator, s.totalRaised);
        emit ProceedsWithdrawn(saleId, s.creator, s.clearTotal);
    }

    /// @notice Creator links the Flap VeilLauncher that will open the public pool for this project.
    ///         `VeilLauncher.launch()` checks this link before calling the Flap Portal.
    function requestFlapLaunch(uint256 saleId, address launcher) external {
        Sale storage s = _sale(saleId);
        if (msg.sender != s.creator) revert NotCreator();
        if (s.status != Status.Settled) revert WrongStatus(Status.Settled, s.status);
        if (launcher == address(0)) revert InvalidParams();
        s.flapLaunchRequested = true;
        s.flapLauncher = launcher;
        emit FlapLaunchRequested(saleId, launcher);
    }

    // ───────────────────────────── Views ─────────────────────────────

    function getSale(uint256 saleId) external view returns (Sale memory) {
        return _sale(saleId);
    }

    /// @notice Encrypted bid handle (decryptable by the bidder only).
    function bidOf(uint256 saleId, address bidder) external view returns (euint64) {
        return _bids[saleId][bidder];
    }

    /// @notice Encrypted allocation handle, set on claim (decryptable by the bidder only).
    function allocationOf(uint256 saleId, address bidder) external view returns (euint64) {
        return _allocations[saleId][bidder];
    }

    function hasBid(uint256 saleId, address bidder) external view returns (bool) {
        return FHE.isInitialized(_bids[saleId][bidder]);
    }

    function totalRaisedHandle(uint256 saleId) external view returns (euint64) {
        return _sale(saleId).totalRaised;
    }

    function saleStatus(uint256 saleId) external view returns (Status) {
        return _sale(saleId).status;
    }

    function saleCreator(uint256 saleId) external view returns (address) {
        return _sale(saleId).creator;
    }

    function flapLauncherOf(uint256 saleId) external view returns (address) {
        return _sale(saleId).flapLauncher;
    }

    function isSettledSuccessfully(uint256 saleId) external view returns (bool) {
        return _sales[saleId].status == Status.Settled;
    }

    function salesOfCreator(address creator) external view returns (uint256[] memory) {
        return _salesOfCreator[creator];
    }

    function salesOfBidder(address bidder) external view returns (uint256[] memory) {
        return _salesOfBidder[bidder];
    }

    function _sale(uint256 saleId) private view returns (Sale storage s) {
        s = _sales[saleId];
        if (s.creator == address(0)) revert SaleNotFound(saleId);
    }
}

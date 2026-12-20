// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {IPortalTypes, IPortal} from "../flap/IPortal.sol";
import {LauncherBase} from "../flap/LauncherBase.sol";
import {Distribution, DistributionTarget} from "../flap/Distribution.sol";
import {LaunchExtensionHelper} from "../flap/LaunchExtensionHelper.sol";
import {LauncherDescription} from "../flap/LauncherHelper.sol";

/// @notice Minimal read surface of SealedBidLaunch the launcher needs.
interface ISealedBidLaunchView {
    function isSettledSuccessfully(uint256 saleId) external view returns (bool);
    function saleCreator(uint256 saleId) external view returns (address);
    function flapLauncherOf(uint256 saleId) external view returns (address);
}

/// @notice Payload for `Portal.newLauncher(veilLauncherFactory, abi.encode(VeilLaunchConfig))`.
/// @param name/symbol/meta  Public Flap tax token metadata.
/// @param salt              CREATE2 launch salt (vanity-mined so the token address ends in 0x7777;
///                          Portal.lockSalt rejects others).
/// @param sealedSale        The SealedBidLaunch contract.
/// @param saleId            The sealed sale this public launch follows.
/// @param poolQuote         Native BNB the creator seeds into the pool at `launch()`.
/// @param taxBps            Buy and sell tax in bps (validated by the Portal).
/// @param rewardsVaultFactory PrivateRewardsVaultFactory (address(0) = no VAULT fee slot).
/// @param rewardsManager    Manager of the private rewards vault (allocates encrypted credits).
struct VeilLaunchConfig {
    string name;
    string symbol;
    string meta;
    bytes32 salt;
    address sealedSale;
    uint256 saleId;
    uint256 poolQuote;
    uint16 taxBps;
    address rewardsVaultFactory;
    address rewardsManager;
}

string constant VEIL_TITLE_ZH = unicode"隐私密封竞价后的公开发射";
string constant VEIL_TITLE_EN = "Public launch after a sealed-bid sale";
string constant VEIL_SUMMARY_ZH =
    unicode"项目先在 Veil 上完成 FHE 加密的密封竞价募资，结算成功后由创建者注入 BNB 开启公开流动性池。交易税可流入隐私奖励金库。";
string constant VEIL_SUMMARY_EN =
    "The project first runs an FHE-encrypted sealed-bid raise on Veil. Once it settles successfully the creator seeds BNB to open the public pool. Trading tax can flow to a private rewards vault.";

/// @title VeilLauncher
/// @notice Flap Pool Launch Launcher that opens the PUBLIC liquidity pool for a project whose
///         confidential sealed-bid sale (SealedBidLaunch) settled successfully.
///
///         Flow:
///           1. Sale settles on SealedBidLaunch (aggregate raise decrypted by the KMS).
///           2. Creator calls `Portal.newLauncher(VeilLauncherFactory, abi.encode(VeilLaunchConfig))`
///              paying `Portal.SALT_LOCK_FEE()`; this Launcher locks the salt itself.
///           3. Creator calls `SealedBidLaunch.requestFlapLaunch(saleId, launcher)` to link it.
///           4. Creator calls `launch{value: poolQuote}()`: the whole supply + poolQuote BNB seed the
///              V2 pool via `Portal.launchTaxTokenV2`; LP is burned by the Portal.
///
/// @dev REQUIRES FLAP ENABLEMENT: `Portal.newLauncher` only accepts factories Flap enabled with
///      `setLauncherFactoryMultiplier(factory, multiplier, true)`. On BSC testnet Flap enables test
///      factories on request; on mainnet it is a manual review. Until enabled, `newLauncher` reverts.
contract VeilLauncher is LauncherBase, Initializable {
    /// @notice Supply the Portal mints for the public token: 1,000,000 (18 decimals).
    uint256 public constant TOTAL_SUPPLY = 1_000_000 ether;

    address public hub;
    address public creator;
    bytes32 public launchSalt;
    address public sealedSale;
    uint256 public saleId;
    uint256 public poolQuote;
    uint16 public taxBps;
    address public rewardsVaultFactory;
    address public rewardsManager;
    string public name;
    string public symbol;
    string public meta;

    bool public launched;
    address public token;
    address public pool;

    event VeilLaunched(address indexed token, address indexed pool, uint256 poolQuote, uint256 saleId);

    error InvalidConfig();
    error NotCreator();
    error AlreadyLaunched();
    error SaleNotSettled();
    error SaleNotLinked();
    error WrongValue();

    /// @custom:oz-upgrades-unsafe-allow constructor
    constructor() {
        _disableInitializers();
    }

    /// @notice Called once by the factory. `msg.value` must equal `Portal.SALT_LOCK_FEE()`.
    function initialize(address hub_, address creator_, VeilLaunchConfig calldata c) external payable initializer {
        if (hub_ == address(0) || creator_ == address(0) || c.sealedSale == address(0)) revert InvalidConfig();
        if (c.salt == bytes32(0) || c.poolQuote == 0) revert InvalidConfig();
        if (c.rewardsVaultFactory != address(0) && c.rewardsManager == address(0)) revert InvalidConfig();
        // The sale must belong to the same creator — nobody can piggyback someone else's raise.
        if (ISealedBidLaunchView(c.sealedSale).saleCreator(c.saleId) != creator_) revert InvalidConfig();

        hub = hub_;
        creator = creator_;
        launchSalt = c.salt;
        sealedSale = c.sealedSale;
        saleId = c.saleId;
        poolQuote = c.poolQuote;
        taxBps = c.taxBps;
        rewardsVaultFactory = c.rewardsVaultFactory;
        rewardsManager = c.rewardsManager;
        name = c.name;
        symbol = c.symbol;
        meta = c.meta;

        uint256 fee = IPortal(hub_).SALT_LOCK_FEE();
        if (msg.value != fee) revert InvalidConfig();
        IPortal(hub_).lockSalt{value: fee}(c.salt, uint8(IPortalTypes.LaunchKind.DIRECT_V2_POOL_TAX));
    }

    /// @notice Open the public pool. Creator-only; `msg.value` must equal `poolQuote`.
    function launch() external payable returns (address token_, address pool_) {
        if (msg.sender != creator) revert NotCreator();
        if (launched) revert AlreadyLaunched();
        if (msg.value != poolQuote) revert WrongValue();
        ISealedBidLaunchView s = ISealedBidLaunchView(sealedSale);
        if (!s.isSettledSuccessfully(saleId)) revert SaleNotSettled();
        if (s.flapLauncherOf(saleId) != address(this)) revert SaleNotLinked();

        launched = true;
        IPortalTypes.CreateTaxTokenParams memory p = _buildParams();
        Distribution memory dist =
            Distribution({target: DistributionTarget.NONE, strategy: address(0), amount: 0, configData: ""});
        IPortalTypes.CreatorBuyParams memory creatorBuy;

        (token_, pool_) = IPortal(hub).launchTaxTokenV2{value: msg.value}(p, dist, creatorBuy);
        token = token_;
        pool = pool_;
        emit VeilLaunched(token_, pool_, msg.value, saleId);
    }

    /// @notice The CreateTaxTokenParams `launch()` will submit (handy for UIs / dry runs).
    function previewParams() external view returns (IPortalTypes.CreateTaxTokenParams memory) {
        return _buildParams();
    }

    function _getHub() internal view override returns (address) {
        return hub;
    }

    function _description() internal view override returns (LauncherDescription memory d) {
        d.name = name;
        d.symbol = symbol;
        d.quoteToken = address(0);
        d.targetRaise = poolQuote;
        d.poolTokenRatio = 1e18; // whole supply seeds the pool
        d.titleZh = VEIL_TITLE_ZH;
        d.titleEn = VEIL_TITLE_EN;
        d.summaryZh = VEIL_SUMMARY_ZH;
        d.summaryEn = VEIL_SUMMARY_EN;
    }

    function _buildParams() internal view returns (IPortalTypes.CreateTaxTokenParams memory p) {
        p.name = name;
        p.symbol = symbol;
        p.meta = meta;
        p.totalSupply = TOTAL_SUPPLY;
        p.salt = launchSalt;
        p.quoteToken = address(0); // native BNB
        p.dexId = 0;
        p.poolQuote = poolQuote;
        p.poolToken = TOTAL_SUPPLY; // whole supply into the pool -> Distribution NONE
        p.buyTaxRate = taxBps;
        p.sellTaxRate = taxBps;
        p.taxDuration = 30 days;
        p.antiFarmerDuration = 1 days;
        p.feeConfigs = _feeConfigs();
        p.antiSniperMode = 0;
        p.exemptWindow = 0;
        p.exemptAddrs = new address[](0);
        p.creatorBuyQuote = 0;
        (p.extensionID, p.extensionData) = LaunchExtensionHelper.encodeCreator(creator);
        p.commissionReceiver = address(0);
    }

    /// @dev With a rewards vault: 80% of tax -> PrivateRewardsVault, 20% -> LP.
    ///      Without: 50% burn, 50% LP. Slots sum to 10_000 bps as the Portal requires.
    function _feeConfigs() internal view returns (IPortalTypes.FeeConfig[] memory fees) {
        if (rewardsVaultFactory != address(0)) {
            fees = new IPortalTypes.FeeConfig[](2);
            fees[0] = IPortalTypes.FeeConfig({feeType: IPortalTypes.FeeSlotType.LP_BPS, bps: 2000, configData: ""});
            fees[1] = IPortalTypes.FeeConfig({
                feeType: IPortalTypes.FeeSlotType.VAULT,
                bps: 8000,
                configData: abi.encode(
                    IPortalTypes.FeeConfigVault({vaultFactory: rewardsVaultFactory, vaultData: abi.encode(rewardsManager)})
                )
            });
        } else {
            fees = new IPortalTypes.FeeConfig[](2);
            fees[0] = IPortalTypes.FeeConfig({feeType: IPortalTypes.FeeSlotType.DEFLATION, bps: 5000, configData: ""});
            fees[1] = IPortalTypes.FeeConfig({feeType: IPortalTypes.FeeSlotType.LP_BPS, bps: 5000, configData: ""});
        }
    }
}

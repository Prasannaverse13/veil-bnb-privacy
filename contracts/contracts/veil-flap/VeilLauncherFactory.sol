// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {LibClone} from "solady/src/utils/LibClone.sol";
import {UpgradeableBeacon} from "solady/src/utils/UpgradeableBeacon.sol";
import {LauncherFactoryBase} from "../flap/LauncherFactoryBase.sol";
import {LauncherDataSchema, FieldDescriptor} from "../flap/IVaultSchemas.sol";
import {VeilLauncher, VeilLaunchConfig} from "./VeilLauncher.sol";

/// @title VeilLauncherFactory
/// @notice Flap Pool Launch LauncherFactory for VeilLauncher, following Flap's MintLauncherFactory
///         reference: Portal-only `newLauncher`, one ERC1967 beacon proxy per Launcher (deterministic in
///         `config.salt`), Guardian-only upgrades, no owner.
///
///         Call path:
///           Portal.newLauncher{value: SALT_LOCK_FEE}(factory, abi.encode(VeilLaunchConfig))
///             -> factory.newLauncher(creator, data)  (onlyHub)
///             -> VeilLauncher.initialize{value}(hub, creator, config)  (locks the salt)
///
/// @dev REQUIRES FLAP ENABLEMENT on the Portal (`setLauncherFactoryMultiplier(factory, m, true)`),
///      done by Flap. Without it the Portal rejects `newLauncher` for this factory.
contract VeilLauncherFactory is LauncherFactoryBase {
    address public immutable hub;
    address public immutable guardian;
    address public immutable beacon;

    event VeilLauncherCreated(
        address indexed factory, address indexed launcher, address indexed creator, bytes32 launchSalt, uint256 saleId
    );
    event FlapLauncherImplementationUpgraded(address implementation);

    error ZeroAddress();

    /// @param hub_      Flap Pool Launch Portal (0x000042108465206185A077Edc3F3fd2b49060000 on BSC + testnet).
    /// @param guardian_ Flap Guardian (testnet 0x00004d58290854c5E9880F4b5B1993c6Ad8b0000).
    constructor(address hub_, address guardian_) {
        if (hub_ == address(0) || guardian_ == address(0)) revert ZeroAddress();
        hub = hub_;
        guardian = guardian_;
        VeilLauncher impl = new VeilLauncher();
        beacon = address(new UpgradeableBeacon(address(this), address(impl)));
    }

    function _getHub() internal view override returns (address) {
        return hub;
    }

    function _getGuardian() internal view override returns (address) {
        return guardian;
    }

    function _newLauncher(address creator, bytes calldata data) internal override returns (address launcher) {
        VeilLaunchConfig memory config = abi.decode(data, (VeilLaunchConfig));
        launcher = LibClone.deployDeterministicERC1967BeaconProxy(beacon, config.salt);
        VeilLauncher(launcher).initialize{value: msg.value}(hub, creator, config);
        emit VeilLauncherCreated(address(this), launcher, creator, config.salt, config.saleId);
    }

    /// @notice Predict the Launcher address for a salt (before `Portal.newLauncher`).
    function predictLauncher(bytes32 salt) external view returns (address) {
        return LibClone.predictDeterministicAddressERC1967BeaconProxy(beacon, salt, address(this));
    }

    function upgradeVaultImplementation(address newImplementation) external override onlyGuardian {
        UpgradeableBeacon(beacon).upgradeTo(newImplementation);
        emit FlapLauncherImplementationUpgraded(newImplementation);
    }

    function beaconImplementation() external view returns (address) {
        return UpgradeableBeacon(beacon).implementation();
    }

    function launcherDataSchema() external pure override returns (LauncherDataSchema memory schema) {
        schema.description =
            "Veil public launch: opens the Flap pool for a project whose FHE sealed-bid sale settled. The creator seeds poolQuote BNB; the whole supply goes to the pool; tax can flow to a private rewards vault.";
        schema.isArray = false;
        FieldDescriptor[] memory f = new FieldDescriptor[](10);
        f[0] = FieldDescriptor({name: "name", fieldType: "string", description: "Token name", decimals: 0});
        f[1] = FieldDescriptor({name: "symbol", fieldType: "string", description: "Token symbol", decimals: 0});
        f[2] = FieldDescriptor({name: "meta", fieldType: "string", description: "Metadata URI", decimals: 0});
        f[3] = FieldDescriptor({name: "salt", fieldType: "bytes32", description: "CREATE2 salt (token ends in 0x7777)", decimals: 0});
        f[4] = FieldDescriptor({name: "sealedSale", fieldType: "address", description: "SealedBidLaunch contract", decimals: 0});
        f[5] = FieldDescriptor({name: "saleId", fieldType: "uint256", description: "Settled sealed sale id", decimals: 0});
        f[6] = FieldDescriptor({name: "poolQuote", fieldType: "uint256", description: "BNB seeded into the pool", decimals: 18});
        f[7] = FieldDescriptor({name: "taxBps", fieldType: "uint16", description: "Buy/sell tax (bps)", decimals: 0});
        f[8] = FieldDescriptor({
            name: "rewardsVaultFactory", fieldType: "address", description: "PrivateRewardsVaultFactory or 0x0", decimals: 0
        });
        f[9] = FieldDescriptor({name: "rewardsManager", fieldType: "address", description: "Rewards vault manager", decimals: 0});
        schema.fields = f;
    }
}

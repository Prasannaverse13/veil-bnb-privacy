// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {IPortalTypes} from "../flap/IPortal.sol";
import {DirectLaunchVaultFactoryBase} from "../flap/DirectLaunchVaultFactoryBase.sol";
import {Distribution} from "../flap/Distribution.sol";
import {VaultDataSchema, FieldDescriptor, FactoryPolicy} from "../flap/IVaultSchemas.sol";
import {PrivateRewardsVault} from "./PrivateRewardsVault.sol";

/// @title PrivateRewardsVaultFactory
/// @notice Flap Pool Launch vault factory (spec "pl-v1") for PrivateRewardsVault. Put it in a launch's
///         VAULT fee slot: `FeeConfigVault{vaultFactory: this, vaultData: abi.encode(address manager)}`.
///         Native-BNB quote only.
/// @dev The Portal calls `newVault` during the create step, before the token exists. Vaults are
///      immutable CREATE2 deployments keyed by the predicted token address (no squatting: onlyHub).
///      `upgradeVaultImplementation` always reverts (immutable vaults are allowed by the spec).
///      For the "official"/low-risk badge Flap must register/enable the factory — see README.
contract PrivateRewardsVaultFactory is DirectLaunchVaultFactoryBase {
    address public immutable hub;
    address public immutable guardian;

    event PrivateRewardsVaultCreated(address indexed token, address indexed vault, address indexed manager);

    error UpgradesDisabled();

    constructor(address hub_, address guardian_) {
        if (hub_ == address(0) || guardian_ == address(0)) revert ZeroAddress();
        hub = hub_;
        guardian = guardian_;
    }

    function _getHub() internal view override returns (address) {
        return hub;
    }

    function _getGuardian() internal view override returns (address) {
        return guardian;
    }

    function newVault(address token, address creator, uint8 launchKind, bytes calldata launchParams)
        external
        override
        onlyHub
        returns (address vault)
    {
        (, Distribution memory d, bytes memory vaultData) = _validateLaunch(token, creator, launchKind, launchParams);
        _requireNoReserveDistribution(d);
        if (vaultData.length != 32) revert InvalidVaultData();
        address manager = abi.decode(vaultData, (address));
        if (manager == address(0)) revert InvalidVaultData();

        vault = address(
            new PrivateRewardsVault{salt: bytes32(uint256(uint160(token)))}(token, manager, hub, guardian)
        );
        emit PrivateRewardsVaultCreated(token, vault, manager);
    }

    /// @notice Address the vault for `token` will have.
    function predictVault(address token, address manager) external view returns (address) {
        bytes32 initHash = keccak256(
            abi.encodePacked(type(PrivateRewardsVault).creationCode, abi.encode(token, manager, hub, guardian))
        );
        return address(
            uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), address(this), bytes32(uint256(uint160(token))), initHash))))
        );
    }

    function isQuoteTokenSupported(address quoteToken) public pure override returns (bool) {
        return quoteToken == address(0);
    }

    function vaultDataSchema() public pure override returns (VaultDataSchema memory schema) {
        schema.description =
            "Private rewards vault: the BNB tax share becomes FHE-encrypted reward credits allocated by the manager.";
        schema.fields = new FieldDescriptor[](1);
        schema.fields[0] = FieldDescriptor("manager", "address", "Rewards manager (allocates encrypted credits)", 0);
        schema.isArray = false;
    }

    function tokenCreationPolicies() public pure override returns (FactoryPolicy[] memory policies) {
        policies = new FactoryPolicy[](1);
        policies[0] = FactoryPolicy({
            target: "quoteToken",
            operator: "eq",
            value: abi.encode(address(0)),
            description: "Only native BNB launches are supported"
        });
    }

    function upgradeVaultImplementation(address) external view override onlyGuardian {
        revert UpgradesDisabled();
    }
}

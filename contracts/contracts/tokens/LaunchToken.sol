// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";

/// @title LaunchToken
/// @notice Confidential ERC-7984 token created for each SealedBidLaunch sale. Only the sale
///         contract (the `minter`) can mint, and it does so lazily when a winning bidder claims,
///         so every holder's allocation stays encrypted.
contract LaunchToken is ERC7984, ZamaMultiChainConfig {
    /// @notice The SealedBidLaunch contract allowed to mint.
    address public immutable minter;
    /// @notice The sale this token belongs to.
    uint256 public immutable saleId;
    /// @notice Plaintext cap on what the sale may ever mint (6 decimals). Public by design.
    uint64 public immutable maxSupply;

    error OnlyMinter();

    constructor(string memory name_, string memory symbol_, address minter_, uint256 saleId_, uint64 maxSupply_)
        ERC7984(name_, symbol_, "")
    {
        minter = minter_;
        saleId = saleId_;
        maxSupply = maxSupply_;
    }

    /// @notice Mint an encrypted amount. The minter must have granted this contract transient
    ///         ACL access to `amount` (FHE.allowTransient(amount, token)) before calling.
    function mint(address to, euint64 amount) external returns (euint64) {
        if (msg.sender != minter) revert OnlyMinter();
        return _mint(to, amount);
    }
}

/// @title LaunchTokenDeployer
/// @notice Deploys LaunchToken instances. Kept separate so SealedBidLaunch stays under the 24KB
///         contract size limit.
contract LaunchTokenDeployer {
    event LaunchTokenDeployed(address indexed token, address indexed minter, uint256 indexed saleId);

    function deploy(string calldata name_, string calldata symbol_, uint256 saleId_, uint64 maxSupply_)
        external
        returns (address token)
    {
        token = address(new LaunchToken(name_, symbol_, msg.sender, saleId_, maxSupply_));
        emit LaunchTokenDeployed(token, msg.sender, saleId_);
    }
}

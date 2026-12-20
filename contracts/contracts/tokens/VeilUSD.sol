// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// @title VeilUSD (cVUSD)
/// @notice Confidential demo stablecoin for Veil, built on OpenZeppelin's ERC-7984 (6 decimals).
///         Balances and transfer amounts are FHE-encrypted: only the holder (and contracts the
///         holder hands a handle to) can decrypt them.
/// @dev    Demo only. `faucet()` mints a fixed amount once per address per 24h so the app is
///         self-contained on BSC testnet. The faucet amount itself is a public constant (it is a
///         trivial encryption of a known plaintext) — only subsequent balances/transfers are private.
contract VeilUSD is ERC7984, ZamaMultiChainConfig, Ownable {
    /// @notice Amount minted by one faucet call: 1,000 cVUSD (6 decimals).
    uint64 public constant FAUCET_AMOUNT = 1_000 * 1e6;
    /// @notice Minimum delay between two faucet calls of the same address.
    uint256 public constant FAUCET_COOLDOWN = 1 days;

    /// @notice Timestamp of the last faucet claim per address (0 = never).
    mapping(address account => uint256 timestamp) public lastFaucetAt;

    event FaucetClaimed(address indexed account, uint256 nextAvailableAt);

    error FaucetCooldown(uint256 nextAvailableAt);

    constructor(address initialOwner)
        ERC7984("Veil Confidential USD", "cVUSD", "")
        Ownable(initialOwner)
    {}

    /// @notice Mint FAUCET_AMOUNT encrypted cVUSD to the caller. Once per 24h per address.
    /// @return minted Handle of the minted amount (decryptable by the caller).
    function faucet() external returns (euint64 minted) {
        uint256 next = nextFaucetAt(msg.sender);
        if (block.timestamp < next) revert FaucetCooldown(next);
        lastFaucetAt[msg.sender] = block.timestamp;
        minted = _mint(msg.sender, FHE.asEuint64(FAUCET_AMOUNT));
        emit FaucetClaimed(msg.sender, block.timestamp + FAUCET_COOLDOWN);
    }

    /// @notice When `account` may call `faucet()` again (0 if it never claimed).
    function nextFaucetAt(address account) public view returns (uint256) {
        uint256 last = lastFaucetAt[account];
        return last == 0 ? 0 : last + FAUCET_COOLDOWN;
    }

    /// @notice Owner mint of a plaintext amount (amount is visible in calldata).
    function mint(address to, uint64 amount) external onlyOwner returns (euint64) {
        return _mint(to, FHE.asEuint64(amount));
    }

    /// @notice Owner mint of an encrypted amount (amount stays private).
    function confidentialMint(address to, externalEuint64 encryptedAmount, bytes calldata inputProof)
        external
        onlyOwner
        returns (euint64)
    {
        return _mint(to, FHE.fromExternal(encryptedAmount, inputProof));
    }
}

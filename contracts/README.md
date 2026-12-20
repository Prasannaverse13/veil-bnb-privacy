# Veil contracts

Hardhat 3, Zama FHEVM (`@fhevm/solidity` 0.14), OpenZeppelin Confidential Contracts (ERC-7984) 0.5.3, solc 0.8.27 with `viaIR`.
Target: **BSC testnet (97)**, which hosts the Zama FHEVM coprocessor (ACL `0x9Adac873…`, KMSVerifier `0x1F7CAD0c…`).

## Contracts

| Contract | Purpose |
|---|---|
| `tokens/VeilUSD.sol` | cVUSD, a confidential ERC-7984 demo dollar. `faucet()` mints 1,000 cVUSD per address every 24h |
| `tokens/LaunchToken.sol` | Per-sale confidential token, minted only by SealedBidLaunch on claim. Deployed via `LaunchTokenDeployer` |
| `payroll/ConfidentialPayroll.sol` | Employers add employees with encrypted salaries; `runPayroll` pays all of them in one tx |
| `launch/SealedBidLaunch.sol` | Sealed-commitment fair launch: encrypted bids, aggregate-only reveal, encrypted pro-rata allocation |
| `gate/PrivateGate.sol` | Proves "balance ≥ threshold" as one public bit. The balance stays encrypted |
| `veil-flap/VeilLauncher(Factory).sol` | Flap Pool Launch launcher that opens the public pool after a sealed sale settles |
| `veil-flap/PrivateRewardsVault(Factory).sol` | Flap VAULT fee slot that turns token tax into encrypted holder reward credits |
| `flap/*` | Flap base contracts and interfaces, copied from `flap-sh/FlapPoolLaunchVaultExample` |

## What stays encrypted, and who can decrypt it

| Value | Stored as | Who can decrypt |
|---|---|---|
| Salary, per-run payment, employee total | `euint64` | employer, that employee, auditor (if set) |
| Payroll-wide total paid | `euint64` | employer, auditor |
| Individual bid | `euint64` | the bidder |
| Running total raised (during sale) | `euint64` | nobody until close; then public via KMS proof |
| Allocation (bid × supply ÷ total) | `euint64` | the bidder |
| Eligibility bit | `ebool` → public | everyone (by design). The balance itself is never revealed |
| cVUSD balances | `euint64` | the holder |

Public by design: addresses (employer, employees, bidders, gate members), counts, timestamps, thresholds, final raise.

## Key mechanics

- **ERC-7984 never reverts on insufficient balance.** It transfers an encrypted 0. Every accumulator uses the handle the token returns
  (`transferred`), so totals stay correct. Employees can decrypt `lastPayment` to check that a payroll run actually paid them.
- **Reveal = public decryption.** `FHE.makePubliclyDecryptable(h)` → the client fetches `{cleartext, decryptionProof}` from the Zama
  relayer → the contract calls `FHE.checkSignatures` and verifies the KMS signatures before using the value. State flags prevent replays.
- **Eligibility without disclosure.** `PrivateGate` asks the token for a *self-transfer* of `threshold`. ERC-7984 moves the full amount
  only if the balance covers it, and a self-transfer leaves the balance unchanged (`_update` re-reads the recipient balance after debiting).
  So `transferred == threshold` is an encrypted "balance ≥ threshold" bit, computed by the token itself.
- **ACL grants are append-only.** Removing an auditor stops future grants only. Rotate salaries to cut off access to old ones.

## Commands

```bash
npm install
npx hardhat build
npx hardhat test                                   # fhevm mock mode
npx hardhat keystore set BSC_TESTNET_RPC_URL
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
npx hardhat run scripts/deploy.ts --network bscTestnet
node scripts/export-abis.ts                        # → web/src/contracts/generated/{abis,addresses}.ts
```

## Flap enablement

`Portal.newLauncher(factory, data)` only accepts factories that Flap has enabled (`setLauncherFactoryMultiplier`). The deploy script
deploys `VeilLauncherFactory` and `PrivateRewardsVaultFactory` on testnet, pointed at the Pool Launch Portal
`0x000042108465206185A077Edc3F3fd2b49060000` and the testnet Guardian. Ask the Flap team to enable them. On mainnet this needs an audit.

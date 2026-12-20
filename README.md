# Veil: a privacy layer for BNB Chain

Veil is one app with eight modules. Each module does one private action: bid, pay, prove, shield, swap, bridge, route or ask. Each one also shows an
**Exposure Ledger** listing what stayed hidden, what's public, and who can decrypt what.

**Live app:** https://veil-bnb-privacy.vercel.app · **Code:** https://github.com/Prasannaverse13/veil-bnb-privacy

Built for the [BNB Privacy Hackathon](https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon) (HackQuest, Dec 2026 – Jan 2027).

## Modules and prize tracks

| # | Module | What it does | Stack | Track |
|---|---|---|---|---|
| 01 | Sealed-bid launch | Bids are FHE-encrypted transfers. Only the total is decrypted (KMS-verified), allocations are computed over ciphertext, then the public pool opens on Flap | Zama FHEVM, ERC-7984, Flap Pool Launch | Zama · Flap · Four.meme |
| 02 | Confidential payroll | Encrypted salaries, one-tx payroll runs, per-employee decrypt, auditor selective disclosure | Zama FHEVM, ERC-7984 | Zama |
| 03 | Private eligibility | Prove "balance ≥ threshold" with one KMS-signed bit. The balance itself is never revealed | Zama FHEVM | Four.meme · Zama |
| 04 | Shielded transfers | Shield, private send and relayed withdraw on BNB mainnet; live Privacy Pools ASP state; AnomaPay Pay Address | Hinkal SDK, Privacy Pools v2, AnomaPay SDK | Hinkal · Privacy Pools · AnomaPay |
| 05 | Confidential swap | Cross-chain swaps that settle on NEAR's private shard (`confidentiality: basic/advanced`) | NEAR Intents 1Click | NEAR Intents |
| 06 | ZEC ↔ BNB | Fund a BNB wallet from shielded ZEC, or cash out to a shielded address | NoirWallet Zcash adapter + 1Click | Shielded Labs × NoirWallet |
| 07 | Network privacy | Every RPC/API call can go through the Nym mixnet; leak guard; routing report export | `@nymproject/mix-fetch` | Nym |
| 08 | Private agent | The agent picks a rail, quotes, explains exposure and drafts the action. The user signs every action | OpenAI API (`OPENAI_MODEL`, default `gpt-5.4-mini`, capped by `AGENT_*` limits) | AnomaPay (AI agent payments) · NEAR (confidential agents) |

Wallet sign-in uses **SIWE** (RainbowKit + iron-session). Disconnecting the wallet or switching accounts ends the session.

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser · Next.js app"]
    UI["8 modules + Exposure Ledger"]
    W["Wallet · RainbowKit + wagmi"]
    ZSDK["Zama SDK · encrypt / user-decrypt"]
    NYM["routedFetch + leak guard · Nym mix-fetch"]
    ZEC["NoirWallet Zcash adapter"]
    HK["Hinkal SDK"]
    AN["AnomaPay SDK · Pay Address"]
  end

  subgraph Server["Next.js server · API routes"]
    AUTH["/api/auth · SIWE + iron-session"]
    INT["/api/intents · 1Click proxy"]
    AG["/api/agent · OpenAI tool loop + cost caps"]
  end

  subgraph BSCT["BSC testnet · chain 97"]
    VUSD["VeilUSD · ERC-7984 cVUSD"]
    SBL["SealedBidLaunch"]
    PAY["ConfidentialPayroll"]
    GATE["PrivateGate"]
    FLF["VeilLauncherFactory + PrivateRewardsVaultFactory"]
    KMS["Zama relayer + KMS"]
  end

  subgraph BSCM["BNB Chain mainnet"]
    HPOOL["Hinkal shielded pool"]
    PP["Privacy Pools v2 · 0xbow"]
    FLAP["Flap Portal"]
  end

  subgraph X["Cross-chain"]
    ONE["NEAR Intents 1Click · confidential shard"]
    ZCASH["Zcash shielded pool"]
  end

  UI --> W
  UI --> AUTH
  UI --> AG
  AG --> INT
  UI --> INT --> ONE
  ZSDK --> KMS
  W --> VUSD & SBL & PAY & GATE & FLF
  SBL --> VUSD
  PAY --> VUSD
  GATE --> VUSD
  SBL -. after sale .-> FLF -. needs Flap enablement .-> FLAP
  HK --> HPOOL
  UI --> PP
  ZEC --> ZCASH --> ONE
  NYM -. wraps every RPC / API call .-> KMS & ONE & HPOOL
```

**What happens in a sealed-bid launch:**
1. The bidder encrypts the bid in the browser (Zama SDK). `bid()` moves cVUSD as an encrypted transfer, capped with `FHE.min`.
2. When the sale closes, `requestSettle` marks only the encrypted total as publicly decryptable. `settle(total, proof)` checks the KMS signatures on-chain.
3. Each allocation is computed over ciphertext as `bid × supply / total`, and only the bidder can decrypt their own.
4. Proceeds can seed a public pool through a Veil launcher on Flap.

## Deployed contracts (BSC testnet, chain 97)

| Contract | Address |
|---|---|
| VeilUSD (cVUSD, ERC-7984) | [`0x34cd5b064317aa5e835e5db10bf0e3dc3c0d9352`](https://testnet.bscscan.com/address/0x34cd5b064317aa5e835e5db10bf0e3dc3c0d9352) |
| SealedBidLaunch | [`0x8e51e66ab21012731619ed467beed2e0f2b87146`](https://testnet.bscscan.com/address/0x8e51e66ab21012731619ed467beed2e0f2b87146) |
| ConfidentialPayroll | [`0x4b6d16c3c946c8d9818ccd2e5c805dd0724098af`](https://testnet.bscscan.com/address/0x4b6d16c3c946c8d9818ccd2e5c805dd0724098af) |
| PrivateGate | [`0xede9879e649ae8a2c48ea29eccffc37512d084ee`](https://testnet.bscscan.com/address/0xede9879e649ae8a2c48ea29eccffc37512d084ee) |
| LaunchTokenDeployer | [`0x90cdc9b0d2022b03450ab1d2118b7d77479461ad`](https://testnet.bscscan.com/address/0x90cdc9b0d2022b03450ab1d2118b7d77479461ad) |
| VeilLauncherFactory (Flap) | [`0xe7d7a33e6e3e00cd15c4984a17dfa308cbbe1dd7`](https://testnet.bscscan.com/address/0xe7d7a33e6e3e00cd15c4984a17dfa308cbbe1dd7) |
| PrivateRewardsVaultFactory (Flap) | [`0x7705316a3209a2bfbcd6f945da196bfc28519091`](https://testnet.bscscan.com/address/0x7705316a3209a2bfbcd6f945da196bfc28519091) |

Flap Portal: `0x000042108465206185A077Edc3F3fd2b49060000`. Addresses are also in `contracts/deployments/bscTestnet.json`.

## Integrations

| Integration | Where in the code | How it's used |
|---|---|---|
| Zama FHEVM (`@fhevm/solidity` 0.14, BSC testnet) | `contracts/contracts/{launch,payroll,gate,tokens}` | euint64 balances, bids, salaries and thresholds; `FHE.select/min/mul/div`; public decrypt with `checkSignatures` |
| Zama SDK (`@zama-fhe/sdk` 3.9) | `web/src/lib/zama.ts`, `use-zama.ts` | Encrypted inputs, user decryption with permits, public decryption |
| OpenZeppelin ERC-7984 | `contracts/contracts/tokens/VeilUSD.sol` | Confidential token cVUSD with a 24h faucet and operators |
| Flap Pool Launch | `contracts/contracts/veil-flap/*` | Custom launcher and a VAULT fee slot that pays encrypted holder rewards |
| NEAR Intents 1Click | `web/src/lib/intents-*.ts`, `/api/intents/*`, `/app/swap` | Tokens, quotes with `confidentiality`, deposit submit, status polling |
| NoirWallet Zcash adapter | `/app/zec` | Shielded ZEC send to a 1Click deposit address, with a memo |
| Hinkal (`@hinkal/common`) | `/app/shield/hinkal.tsx` | Shielded balance, deposit, private transfer, relayed withdraw |
| Privacy Pools v2 | `web/src/lib/rails/privacy-pools.ts`, `/app/shield` | Live mainnet ASP and pool state; documented SDK flow |
| AnomaPay (`@anomaorg/anoma-app-sdk`) | `/app/shield/anoma.tsx` | Keyring from a wallet signature, Pay Address derivation and validation |
| Nym (`@nymproject/mix-fetch`) | `web/src/lib/nym.ts`, `/app/network` | Mixnet routing, strict mode, leak guard, echo IP check, latency, report export |
| OpenAI | `/api/agent`, `web/src/lib/agent-tools.ts` | Function-calling agent (list assets, quote, compare rails, propose an action); the user signs every action |
| SIWE | `/api/auth/*`, `web/src/components/providers.tsx` | Sign-in with wallet; disconnect or account switch ends the session |

## Verification

| Check | Result |
|---|---|
| Contract test suite (`npx hardhat test`, FHEVM mock) | **20/20 passing**: VeilUSD, SealedBidLaunch, ConfidentialPayroll, PrivateGate |
| Contract compile (solc 0.8.27, viaIR) | Pass |
| Deploy script dry run (local chain) | Pass. All 5 core contracts deployed |
| Web typecheck + production build | Pass (22 routes) |
| Live page smoke test | All pages return 200; no console errors in headless Edge |
| SIWE sign-in → session → API | Pass (nonce, verify, session, 401 when signed out) |
| NEAR Intents token list (live 1Click) | Pass: live ZEC and BSC assets |
| OpenAI agent end to end | Pass, locally and on the live Vercel app: SIWE sign-in, tool call (`compare_rails`), answer in ~3.5s |
| Live deployment (Vercel) | Pass: all 10 pages and the auth/intents APIs return 200 |
| BSC testnet deployment | Pass: 7 contracts deployed, code verified at every address |
| Encrypted flows on BSC testnet | Pass: launch, eligibility, payroll and user decrypt (transactions below) |
| Mainnet flows (Hinkal, ZEC swap) and Flap enablement | Pending: need mainnet funds / Flap approval |

**End-to-end on BSC testnet** (real Zama relayer + KMS, 2026-12-20):

| Flow | Transactions |
|---|---|
| cVUSD faucet → encrypted balance | [`0x160bcefb…`](https://testnet.bscscan.com/tx/0x160bcefbae1f16025c1a0e1defc2ae4681131ab07d8d62c0f4c4cbf9edc1de32) |
| Sealed-bid launch: createSale → encrypted bid → requestSettle → KMS-proven settle → claim; the bidder user-decrypts the allocation (1e12 = full supply) | [`0xbf2f3bb2…`](https://testnet.bscscan.com/tx/0xbf2f3bb268bc8871a77eac2a144ca651d98f4ef2270e8127a795723542accf9c) [`0x67904ab6…`](https://testnet.bscscan.com/tx/0x67904ab6a897ead3e7e35d07d044a797b674d318923d9b2d1aab6f2cfd9bce9b) [`0x5b9be62d…`](https://testnet.bscscan.com/tx/0x5b9be62de76a1dc4d9a075d3ac9d182381bf4d3c6886c2ba52c56a60365d3525) [`0xc5d7b007…`](https://testnet.bscscan.com/tx/0xc5d7b007df056211133540aed89907431169457f58d935cefa892274c6f85201) [`0x622d14da…`](https://testnet.bscscan.com/tx/0x622d14da2d4538f0a94e35d2ae9cf50549b591ab2496fd9263b7fee9ea5b5405) |
| Private eligibility: checkEligibility → KMS public decrypt (true) → finalize with proof → `isEligible` = true | [`0x5f82d10b…`](https://testnet.bscscan.com/tx/0x5f82d10b6b17a2b9b8c7697f2bd571bc213f223760c685c168db8de0c7afa3e6) [`0x8be6e1b9…`](https://testnet.bscscan.com/tx/0x8be6e1b92940aa371aee6988bceb9fc2e65c34c436baf9007097e1fd3c3df7a7) |
| Confidential payroll: createPayroll → addEmployee (SDK-encrypted salary) → runPayroll; the balance is user-decrypted with an EIP-712 permit | [`0x6a7a7064…`](https://testnet.bscscan.com/tx/0x6a7a706452ee0cdca3284193d3536f95497b83f3648e30fa212ed61bb6cc0eca) [`0x81a0db99…`](https://testnet.bscscan.com/tx/0x81a0db994f0abbf92f8df09322de90e555933f1f7a4d3b6b48eaa113b343ad7d) [`0xae39f6f9…`](https://testnet.bscscan.com/tx/0xae39f6f923a4489669808202677f7e84428066172dad6fd2ddf5f66d1f22207c) |

## Repo layout

```
contracts/   Hardhat 3 + Zama FHEVM. VeilUSD, ConfidentialPayroll, SealedBidLaunch, PrivateGate, Flap launcher + rewards vault
web/         Next.js 16 app. Modules, SIWE auth, API routes (auth, NEAR Intents proxy, agent)
DESIGN.md    Design lock (Refero research → reference lock → tokens → decision ledger)
```

## Run it

```bash
# contracts
cd contracts && npm install
npx hardhat build && npx hardhat test
# deployer key: either the hardhat keystore...
npx hardhat keystore set BSC_TESTNET_RPC_URL
npx hardhat keystore set BSC_TESTNET_PRIVATE_KEY
npx hardhat run scripts/deploy.ts --network bscTestnet && node scripts/export-abis.ts
# ...or a gitignored contracts/.env.deployer (BSC_TESTNET_PRIVATE_KEY=..., BSC_TESTNET_RPC_URL=...)
npm run deploy:bscTestnet            # deploys, then writes ABIs + addresses into web/src/contracts/generated

# web
cd ../web && pnpm install
cp .env.example .env.local           # fill SESSION_SECRET, OPENAI_API_KEY, ONECLICK_API_KEY
pnpm dev
```

Get test BNB from the BSC testnet faucet (it needs 0.002 mainnet BNB on the requesting address); about 0.02 tBNB covers the full deploy at 0.1 gwei. cVUSD (Veil's confidential test dollar) comes from the in-app faucet.

## Host the app (Vercel)

1. Push this repo to GitHub, then import it on vercel.com and set **Root Directory** to `web` (Next.js and pnpm are detected).
2. Add the environment variables from `web/.env.example`: `SESSION_SECRET` (32+ random chars), `OPENAI_API_KEY`, and optionally `ONECLICK_API_KEY`, `NEXT_PUBLIC_WC_PROJECT_ID` and the `NEXT_PUBLIC_*` contract addresses.
3. Deploy. Sign-in (SIWE) checks the request host, so use the Vercel URL as is.

The agent's hourly and daily limits are kept in memory per server instance. On serverless they're approximate, so also set a monthly spend limit in the OpenAI dashboard.

## Honest limits

- **Testnet + mainnet split.** The Zama modules run on BSC testnet. Hinkal, Privacy Pools, NEAR Intents and ZEC run on mainnet assets.
- **Privacy Pools v2.** The SDK is early-access and not public, so the rail reads live mainnet state and documents the SDK flow (`web/src/lib/rails/privacy-pools.ts`).
- **AnomaPay.** SDK 2.0.1 ships keyring and Pay Address primitives but no transfer backend client. Veil derives a real Pay Address and hands sends off to anomapay.app.
- **Flap.** `Portal.newLauncher` only accepts factories that Flap has enabled. VeilLauncherFactory is deployed at `0xe7d7a33e6e3e00cd15c4984a17dfa308cbbe1dd7` and waiting for enablement.
- **Four.meme.** No public TokenManager/OpenFour API docs were reachable. Veil exports a verifiable fair-launch certificate for OpenFour listing.
- **NEAR confidential swaps.** The deposit and payout legs stay public and can be correlated by amount and timing. The ledger says so.
- **Nym.** mix-fetch covers `fetch`. WebSockets (e.g. WalletConnect relay) and the SDKs' Web Worker requests aren't routed; they're listed as clearnet exceptions in the report.
- Not audited. Demo only.

## Credits and licenses

Veil's own code is MIT (see `LICENSE`). It builds on:

| Project | Used for | License |
|---|---|---|
| Zama FHEVM (`@fhevm/solidity`, `@fhevm/hardhat-plugin`, `@zama-fhe/sdk`) | Encrypted types, KMS decryption, relayer SDK | BSD-3-Clause-Clear |
| OpenZeppelin Confidential Contracts (ERC-7984) | cVUSD confidential token | MIT |
| Flap (launcher and vault base contracts in `contracts/contracts/flap/`) | Pool Launch integration | MIT (copied with headers intact) |
| NEAR Intents 1Click API | Cross-chain and ZEC swaps | API terms of service |
| `@rhea-finance/zcash-wallet-adapter` (NoirWallet) | Shielded ZEC sends | No license field in package; used as a dependency |
| `@hinkal/common` | Shielded pool on BNB Chain | MIT |
| `@anomaorg/anoma-app-sdk` | AnomaPay keyring and Pay Address | Apache-2.0 |
| `@nymproject/mix-fetch` | Mixnet-routed fetch | Apache-2.0 |
| Privacy Pools v2 (0xbow) | Documented SDK flow and mainnet reads | See 0xbow docs |
| wagmi, viem, RainbowKit, Next.js, Tailwind | App stack | MIT |
| OpenAI API | Agent model (`gpt-5.4-mini` default) | API terms of service |

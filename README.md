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
| BSC testnet deployment | Pending: waiting for testnet gas (see "Run it") |
| Mainnet flows (Hinkal, ZEC swap) and Flap enablement | Pending: need mainnet funds / Flap approval |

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
- **Flap.** `Portal.newLauncher` only accepts factories that Flap has enabled. VeilLauncherFactory is deployed and waiting for enablement.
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

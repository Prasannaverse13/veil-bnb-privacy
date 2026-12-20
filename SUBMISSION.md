# Veil: submission kit

HackQuest needs 4 links per submission: **codebase, app website, X post, video pitch**. Some tracks add requirements; this file covers each one.
Deadline: **Jan 15, 2027 23:59** (Zama: 23:59 UTC). Four.meme also needs its partner form: https://forms.gle/PHLkDp7UPaMd7tog8

## Status checklist (2026-12-20)

| Item | Status |
|---|---|
| Contracts (Zama FHE, Flap, cVUSD) | Done. 20/20 tests pass; deploy script dry-run on a local chain OK |
| Web app (8 modules, wallet sign-in/out, agent) | Done. Production build passes; OpenAI agent verified end to end |
| LICENSE + credits (Four.meme) | Done (`LICENSE`, README "Credits and licenses") |
| Nym routing report | Done: `/app/network` → Export |
| BSC testnet deployment (Zama: required) | Done: 7 contracts; launch, eligibility, payroll and decrypt verified on-chain (README "Verification") |
| Flap factory enablement | Ask Flap to enable `VeilLauncherFactory` 0xe7d7a33e6e3e00cd15c4984a17dfa308cbbe1dd7 |
| Privacy Pools v2 SDK | Early access, not on npm; request from 0xbow |
| `ONECLICK_API_KEY` (NEAR swaps, ZEC) | Needed for live quotes |
| Hinkal mainnet flow + ZEC tx hashes | Need a run with small mainnet funds; record tx hashes here |
| Codebase link | Done: https://github.com/Prasannaverse13/veil-bnb-privacy |
| App website link | Done: https://veil-bnb-privacy.vercel.app (agent verified live) |
| X post + 3-min video | Use the script and thread below |

## One-liner
Veil is a privacy layer for BNB Chain. Pay salaries, bid on launches, move funds and call RPCs without publishing amounts, links or your IP,
and every action shows a ledger of what stayed hidden and who can decrypt it.

## 3-minute video script (shared; trim per track)
1. **0:00–0:20 Problem.** Show a BscScan tx: salary amount, memo and sender are all public. "Onchain finance is a glass house."
2. **0:20–0:35 Veil.** Landing: the redaction slab. "Eight modules, one wallet session."
3. **0:35–1:20 Sealed-bid launch (Zama/Flap/Four.meme).** Faucet cVUSD → approve operator → place sealed bid → BscScan shows only a handle →
   close → reveal total (KMS proof verified onchain) → claim → decrypt allocation.
4. **1:20–1:50 Payroll (Zama).** Add 2 employees with encrypted salaries → run payroll → employee view decrypts own pay → set auditor.
5. **1:50–2:15 Network (Nym).** Toggle mixnet → IP check shows different IPs → bypass test reroutes → export routing report.
6. **2:15–2:40 Shield / Swap / ZEC.** Hinkal shield + private send; NEAR confidential swap quote with the honest ledger; NoirWallet ZEC → BNB.
7. **2:40–3:00 Agent + close.** "Pay my 3 contractors privately" → agent picks the rail, explains exposure, drafts the action → "Show your work, not your numbers."

## X thread draft
1/ Everything you do onchain is public: salaries, bids, balances, even your IP via your RPC. We built Veil, a privacy layer for @BNBCHAIN. 🧵
2/ Sealed-bid launches: bids are FHE ciphertext (@zama_fhe). Bots can't see them, the creator can't see them. Only the final raise is revealed, verified onchain.
3/ Confidential payroll: salaries encrypted end to end. Each employee decrypts only their own. Auditors get read access, logged onchain.
4/ Shielded transfers on BNB via @hinkal_protocol, Privacy Pools and AnomaPay. Private swaps via NEAR Intents. ZEC ↔ BNB via NoirWallet.
5/ Every RPC call can go through the @nymproject mixnet, with a live routing report to prove it.
6/ Every action shows an Exposure Ledger: what's hidden, what's public, who can decrypt. Demo + code: <links> #BNBPrivacyHackathon

---

## Per-track write-ups

### Zama: Confidential Onchain Finance
- **Use case:** fair token launches and payroll where amounts are the sensitive part.
- **Confidentiality design:** see contracts/README.md "What stays encrypted, and who can decrypt it". Bids, salaries, allocations and balances are `euint64`.
  Only the aggregate raise and the eligibility bit are decrypted, and both go through `FHE.checkSignatures`.
- **Functionality:** BSC testnet deployment + live web demo (`/app/launch`, `/app/payroll`, `/app/gate`).
- **Mainnet readiness:** ERC-7984 (OZ), bounded loops (≤50 employees), replay-guarded reveals, tests under `contracts/test`.

### NEAR Intents: Confidential Intents (nomination: confidential DeFi + confidential agents)
- 1Click `confidentiality: basic | advanced` in a core flow (`/app/swap`, `/app/zec`), and the agent quotes confidential swaps.
- **Value added:** the order never appears in public settlement. **Limit:** deposit and payout legs are public, shown in the ledger.

### Shielded Labs × NoirWallet: Bringing ZEC to BNB Chain
- **E2E flow:** NoirWallet (shielded funding source) → 1Click deposit address → BNB on BSC. Reverse: BSC → shielded ZEC address.
- **Evidence:** Zcash txid from `signAndSendTransaction` and the BSC payout tx hash (record both in the demo).
- **BNB value:** new users bring ZEC liquidity onto BSC without doxxing their Zcash history.

### AnomaPay: Onchain Privacy Made Easy
- Real Pay Address derivation from a wallet signature, Pay Address validation, onboarding copy, and an AI agent that recommends and drafts
  private payments. Hands sends off to anomapay.app (the SDK has no transfer backend client yet).

### Nym: Network Privacy
- **Flow coverage:** wagmi/viem JSON-RPC (both chains), Zama relayer, 1Click, Hinkal API, ASP API and the echo service all go through `routedFetch`.
  The leak guard reroutes direct `window.fetch` calls to routed hosts.
- **Routing report:** `/app/network` → Export. It covers the flow inventory, clearnet exceptions with reasons, echo IP comparison, the bypass check and latency for 4 flows.
- **Exceptions:** WalletConnect WebSocket, Nym bootstrap, Web Worker requests inside SDKs, same-origin calls on localhost.

### Flap: Privacy-Powered Token Launches
- Confidential auction (SealedBidLaunch) → `VeilLauncher` opens the Flap Pool Launch pool after settlement, with a check that the sale settled.
- `PrivateRewardsVault`: a VAULT fee slot that turns tax into encrypted holder reward credits.
- Needs Flap factory enablement; the factory is deployed on testnet.

### Four.meme: Private Moves, Public Memes
- **What stays private:** individual bids, allocations and balances (eligibility).
- **Who can still see what:** addresses, bidder count, final raise, eligibility bit.
- **How others verify the rules:** KMS signatures checked onchain; allocation = floor(bid·supply/total) is in public code; exportable fair-launch certificate.
- **Threat model:** front-running and sniping (blocked: bids are ciphertext); creator insider knowledge (blocked: the creator can't decrypt the total before close);
  balance doxxing for gated communities (blocked: one bit only). Residual: address linkage and timing.
  Misuse risk: a gate can be spammed with checks (costs gas only). Simulated parts: cVUSD is a test asset.
- **OpenFour:** fair-launch certificate export for a Hub listing; direct Boost integration pending public API docs.

### Privacy Pools v2
- BNB rail with live ASP root and deployment check; full SDK flow documented in `web/src/lib/rails/privacy-pools.ts`.
- **Status:** waiting on early-access SDK from 0xbow. Switch on once granted.

### Hinkal: Private Transactions on BNB Chain
- **E2E on BNB mainnet:** public→private (shield), private→private (transfer to recipient info), private→public (relayed withdraw).
- **What stays private:** sender and amount inside the pool, and the deposit-to-withdraw link. Relayed withdraws hide the user's gas wallet.

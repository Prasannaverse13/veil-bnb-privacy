import Link from "next/link";
import { Mark } from "@/components/app-shell";
import { ContourWord, LightStage } from "@/components/stage";
import { LandingWallet, ModuleTerminal, TxCompare } from "./landing-client";

const PROOF = [
  { n: "8", cap: "privacy modules in one wallet session" },
  { n: "9", cap: "partner stacks: Zama, NEAR, Nym, Hinkal and more" },
  { n: "20/20", cap: "FHE contract tests passing" },
  { n: "0", cap: "plaintext amounts written onchain" },
];

const ACTIONS = [
  { href: "/app/launch", t: "Run a sealed-bid launch", d: "Bids stay encrypted until the sale closes." },
  { href: "/app/payroll", t: "Pay a team privately", d: "Encrypted salaries, one-transaction payroll." },
  { href: "/app/network", t: "Route through the mixnet", d: "Hide your IP from every RPC call, with a report." },
  { href: "/app/shield", t: "Shield and send", d: "Hinkal, Privacy Pools and AnomaPay on BNB." },
  { href: "/app/agent", t: "Ask the private agent", d: "Describe it in plain words; sign it yourself." },
];

export default function Home() {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="sticky top-0 z-30 border-b border-rule bg-black/80 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between px-5 lg:px-10">
          <Link href="/" className="flex items-center gap-2.5 text-[16px] font-medium tracking-tight">
            <Mark /> Veil
          </Link>
          <nav className="hidden items-center gap-1 text-[15px] text-ink-2 md:flex">
            {[["Modules", "#modules"], ["Exposure", "#exposure"], ["Routing report", "/app/network"], ["Agent", "/app/agent"]].map(([l, h]) => (
              <Link key={l} href={h} className="rounded-full px-3.5 py-1.5 transition-colors hover:bg-white/10 hover:text-ink">{l}</Link>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <Link href="/app" className="btn btn-sm hidden sm:inline-flex">Open app</Link>
            <LandingWallet />
          </div>
        </div>
      </header>

      {/* Promise over the light stage */}
      <section className="relative isolate overflow-hidden">
        <LightStage className="absolute inset-0 -z-10 h-full w-full" />
        <div className="scanlines pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-1/2" />
        <div className="mx-auto max-w-[1440px] px-5 pt-28 pb-24 lg:px-10 lg:pt-[150px] lg:pb-32">
          <div className="rise max-w-[1000px]">
            <span className="label flex items-center gap-2"><span className="sq text-gold" /> Privacy layer for BNB Chain</span>
            <h1 className="mt-6 text-[48px] leading-[1] tracking-[-0.03em] sm:text-[72px] lg:text-[88px]">
              Transact in public. <span className="font-light">Keep the numbers to yourself.</span>
            </h1>
          </div>
          <p className="rise mt-6 max-w-[440px] text-[18px] leading-[1.4] text-ink-2 [animation-delay:120ms]">
            Encrypted salaries, sealed bids, shielded transfers, private swaps and mixnet-routed RPC. Every action shows what stayed hidden and who can decrypt it.
          </p>
          <div className="rise mt-12 flex flex-wrap items-center gap-3 [animation-delay:200ms]">
            <Link href="/app" className="btn btn-primary h-12 text-[17px]">Open Veil</Link>
            <Link href="/app/agent" className="btn h-12 text-[17px]">Ask the agent</Link>
          </div>
          <div className="rise mt-14 flex max-w-[504px] items-center gap-4 rounded-xl bg-cream p-2 pr-5 text-black [animation-delay:280ms]">
            <div className="grid size-[88px] flex-none place-items-center rounded-lg bg-black text-white">
              <Mark size={40} />
            </div>
            <div>
              <div className="text-[15px] font-medium">BNB Privacy Hackathon build</div>
              <p className="mt-0.5 text-[14px] leading-snug text-black/70">Eight modules across nine partner stacks, running on BSC testnet and mainnet.</p>
            </div>
          </div>
        </div>
      </section>

      {/* Proof matrix */}
      <section className="mx-auto max-w-[1440px] px-5 lg:px-10">
        <div className="grid overflow-hidden rounded-2xl border border-rule sm:grid-cols-2 lg:grid-cols-4">
          {PROOF.map((p, i) => (
            <div key={p.cap} className={`p-8 ${i > 0 ? "border-t border-rule sm:border-t-0 sm:border-l" : ""}`}>
              <div className="text-[40px] font-light leading-none">{p.n}</div>
              <div className="mt-3 text-[15px] text-ink-2">{p.cap}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Module terminal */}
      <section id="modules" className="mx-auto max-w-[1440px] scroll-mt-20 px-5 py-28 lg:px-10">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <h2 className="max-w-[16ch] text-[44px] tracking-[-0.04em] lg:text-[64px]">One session. <span className="font-light">Every privacy rail.</span></h2>
          <Link href="/app" className="btn">Open the app</Link>
        </div>
        <div className="mt-14"><ModuleTerminal /></div>
      </section>

      {/* Exposure comparison */}
      <section id="exposure" className="relative isolate scroll-mt-20 overflow-hidden border-y border-rule">
        <LightStage seed={5} ribbon={false} className="absolute inset-x-0 bottom-0 -z-10 h-[55%] w-full opacity-60" />
        <div className="mx-auto grid max-w-[1440px] gap-14 px-5 py-28 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:px-10">
          <div className="max-w-[520px]">
            <span className="label">The exposure ledger</span>
            <h2 className="mt-4 text-[44px] tracking-[-0.04em] lg:text-[56px]">Same payment. <span className="font-light">Nothing to read.</span></h2>
            <p className="mt-6 text-[18px] leading-[1.45] text-ink-2">
              On a public chain, anyone can read the amount, the memo and, through your RPC provider, your IP. With Veil, amounts are FHE ciphertext and
              requests go through the mixnet. Addresses stay visible, and the ledger says so.
            </p>
          </div>
          <TxCompare />
        </div>
      </section>

      {/* Next steps over light */}
      <section className="mx-auto max-w-[1440px] px-5 py-28 lg:px-10">
        <div className="relative isolate overflow-hidden rounded-2xl border border-rule">
          <LightStage seed={23} className="absolute inset-0 -z-10 h-full w-full" />
          <div className="grid gap-10 p-8 lg:grid-cols-[1fr_1fr] lg:p-14">
            <h2 className="text-[44px] tracking-[-0.04em] lg:text-[56px]">Show your work. <span className="font-light">Not your numbers.</span></h2>
            <p className="self-end text-[18px] text-ink-2">Pick a module to start. The testnet faucet gives you confidential test dollars to try any of the encrypted flows.</p>
          </div>
          <div className="grid gap-1 p-1 sm:grid-cols-2 lg:grid-cols-3">
            {ACTIONS.map((a) => (
              <Link key={a.href} href={a.href} className="glass group flex min-h-[180px] flex-col justify-between gap-10 p-7 transition-colors hover:bg-white/15">
                <span className="grid size-10 place-items-center rounded-full border border-rule-strong text-[18px] transition-colors group-hover:border-gold group-hover:text-gold">↗</span>
                <span>
                  <span className="block text-[22px] font-medium tracking-[-0.02em]">{a.t}</span>
                  <span className="mt-1 block text-[15px] text-ink-2">{a.d}</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      </section>

      {/* Footer with contour wordmark */}
      <footer className="relative overflow-hidden border-t border-rule">
        <div className="mx-auto grid max-w-[1440px] gap-10 px-5 pt-20 pb-10 sm:grid-cols-2 lg:grid-cols-4 lg:px-[72px]">
          {[
            ["Encrypt", [["Sealed-bid launch", "/app/launch"], ["Confidential payroll", "/app/payroll"], ["Private eligibility", "/app/gate"]]],
            ["Move", [["Shielded transfers", "/app/shield"], ["Confidential swap", "/app/swap"], ["ZEC ↔ BNB", "/app/zec"]]],
            ["Prove", [["Routing report", "/app/network"], ["Private agent", "/app/agent"], ["Overview", "/app"]]],
            ["Build", [["Hackathon", "https://www.hackquest.io/hackathons/BNB-Privacy-Hackathon"], ["BNB Chain docs", "https://docs.bnbchain.org"], ["Zama docs", "https://docs.zama.org/protocol"]]],
          ].map(([g, links]) => (
            <div key={g as string}>
              <div className="label">{g as string}</div>
              <ul className="mt-4 space-y-2 text-[15px] text-ink-2">
                {(links as string[][]).map(([l, h]) => (
                  <li key={l}><Link href={h} className="transition-colors hover:text-ink">{l}</Link></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="mx-auto flex max-w-[1440px] flex-wrap justify-between gap-3 border-t border-rule px-5 py-6 text-[13px] text-ink-3 lg:px-[72px]">
          <span>Built for the BNB Privacy Hackathon 2026</span>
          <span className="mono">testnet demo · not audited</span>
        </div>
        <ContourWord className="pointer-events-none mt-10 h-[220px] w-full lg:h-[300px]" />
      </footer>
    </div>
  );
}

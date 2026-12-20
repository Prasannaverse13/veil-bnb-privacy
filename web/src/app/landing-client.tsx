"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { WalletButton } from "@/components/wallet";
import { Redacted } from "@/components/ui";

export function LandingWallet() {
  return <WalletButton />;
}

const MODULES = [
  { n: "01", group: "Encrypt", name: "Sealed-bid launch", what: "Encrypted bids, aggregate-only reveal, Flap public pool", href: "/app/launch", tech: "Zama · Flap · Four.meme" },
  { n: "02", group: "Encrypt", name: "Confidential payroll", what: "Encrypted salaries, auditor selective disclosure", href: "/app/payroll", tech: "Zama FHE" },
  { n: "03", group: "Encrypt", name: "Private eligibility", what: "Prove balance ≥ threshold, reveal one bit", href: "/app/gate", tech: "Zama · Four.meme" },
  { n: "04", group: "Shield", name: "Shielded transfers", what: "Shield, private send, relayed withdraw", href: "/app/shield", tech: "Hinkal · Privacy Pools · AnomaPay" },
  { n: "05", group: "Bridge", name: "Confidential swap", what: "Cross-chain swaps settled on NEAR's private shard", href: "/app/swap", tech: "NEAR Intents" },
  { n: "06", group: "Bridge", name: "ZEC ↔ BNB", what: "Fund BNB from shielded Zcash, or cash out to it", href: "/app/zec", tech: "NoirWallet · 1Click" },
  { n: "07", group: "Route", name: "Network privacy", what: "Mixnet-routed RPC with a live routing report", href: "/app/network", tech: "Nym" },
  { n: "08", group: "Assist", name: "Private agent", what: "Plain-language requests, exposure explained, you sign", href: "/app/agent", tech: "OpenAI · all rails" },
];
const GROUPS = ["All", "Encrypt", "Shield", "Bridge", "Route", "Assist"] as const;

/** Ruled, filterable module index (terminal panel). */
export function ModuleTerminal() {
  const [g, setG] = useState<(typeof GROUPS)[number]>("All");
  const rows = MODULES.filter((m) => g === "All" || m.group === g);
  return (
    <div className="grid overflow-hidden rounded-2xl border border-rule lg:grid-cols-[220px_1fr]">
      <div className="flex flex-wrap gap-1 border-b border-rule p-3 lg:flex-col lg:border-r lg:border-b-0">
        <div className="label hidden items-center gap-2 px-3 pt-1 pb-3 lg:flex"><span className="sq animate-pulse text-gold" /> veil / modules</div>
        {GROUPS.map((x) => (
          <button key={x} onClick={() => setG(x)} className={clsx("rounded-full px-4 py-2 text-left text-[15px] transition-colors", g === x ? "bg-white text-black" : "text-ink-2 hover:bg-white/10 hover:text-ink")}>
            {x}
          </button>
        ))}
      </div>
      <ul>
        {rows.map((m) => (
          <li key={m.href} className="border-b border-rule last:border-b-0">
            <Link href={m.href} className="group grid min-h-16 grid-cols-[48px_1fr] items-center gap-x-4 px-5 py-4 transition-colors hover:bg-white/5 md:grid-cols-[48px_1.1fr_1.4fr_200px]">
              <span className="mono text-[13px] text-ink-3">{m.n}</span>
              <span className="text-[20px] tracking-[-0.01em]">{m.name}</span>
              <span className="col-start-2 text-[15px] text-ink-2 md:col-start-auto">{m.what}</span>
              <span className="label col-start-2 mt-1 group-hover:text-gold md:col-start-auto md:mt-0 md:text-right">{m.tech}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

const ROWS = [
  { k: "From", plain: "0x8f3a…c21e", veil: "0x8f3a…c21e", enc: false },
  { k: "To", plain: "0x41d0…9b07", veil: "0x41d0…9b07", enc: false },
  { k: "Amount", plain: "4,250.00 USDT", veil: "4,250.00 cVUSD", enc: true },
  { k: "Memo", plain: "Dec salary · M. Okafor", veil: "Dec salary · M. Okafor", enc: true },
  { k: "Your IP", plain: "203.0.113.47", veil: "203.0.113.47", enc: true },
];

/** The same payment as a block explorer sees it, with and without Veil. */
export function TxCompare() {
  const [veil, setVeil] = useState(true);
  const [reveal, setReveal] = useState(false);
  useEffect(() => {
    const id = setInterval(() => setVeil((v) => !v), 4200);
    return () => clearInterval(id);
  }, []);
  return (
    <figure className="overflow-hidden rounded-xl border border-rule bg-surface/95 backdrop-blur-md" aria-label="What a block explorer sees">
      <div className="flex items-center justify-between border-b border-rule px-5 py-3">
        <div className="flex gap-1 rounded-full bg-black/40 p-1" role="tablist" aria-label="View">
          {(["Public chain", "With Veil"] as const).map((t, i) => {
            const active = veil === (i === 1);
            return (
              <button key={t} role="tab" aria-selected={active} onClick={() => setVeil(i === 1)}
                className={clsx("rounded-full px-3.5 py-1.5 text-[13px] transition-colors", active ? "bg-white text-black" : "text-ink-2 hover:text-ink")}>
                {t}
              </button>
            );
          })}
        </div>
        <span className="label hidden sm:block">bscscan · tx 0x9e…41</span>
      </div>
      <dl className="mono text-[14px]">
        {ROWS.map((r) => (
          <div key={r.k} className="grid grid-cols-[110px_1fr] border-b border-rule px-5 py-3.5 last:border-b-0">
            <dt className="text-ink-3">{r.k}</dt>
            <dd>
              {veil && r.enc ? (
                <Redacted value={reveal ? r.veil : null} width={r.veil.length} />
              ) : (
                <span className={!veil && r.enc ? "text-leak" : ""}>{r.plain}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      <figcaption className="flex items-center justify-between gap-4 border-t border-rule px-5 py-3 text-[13px] text-ink-3">
        <span>{veil ? "Amount and memo are FHE ciphertext. Your IP never reaches the RPC." : "Everyone sees everything, forever."}</span>
        {veil && (
          <button className="shrink-0 text-gold hover:underline" onClick={() => setReveal((r) => !r)}>
            {reveal ? "Hide" : "Decrypt as owner"}
          </button>
        )}
      </figcaption>
    </figure>
  );
}

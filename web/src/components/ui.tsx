"use client";
import clsx from "clsx";
import { useEffect, useState, type ReactNode } from "react";

/** Encrypted value: an ink redaction bar. When `value` is set, it decodes in place. */
export function Redacted({ value, width = 7, className }: { value?: string | null; width?: number; className?: string }) {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (value == null) {
      setShown(null);
      return;
    }
    const glyphs = "0123456789abcdef#%&";
    let frame = 0;
    const total = 14;
    const id = setInterval(() => {
      frame++;
      if (frame >= total) {
        setShown(value);
        clearInterval(id);
        return;
      }
      const revealed = Math.floor((frame / total) * value.length);
      setShown(
        value
          .split("")
          .map((c, i) => (i < revealed ? c : glyphs[Math.floor(Math.random() * glyphs.length)]))
          .join(""),
      );
    }, 28);
    return () => clearInterval(id);
  }, [value]);

  if (shown == null) {
    return <span aria-label="encrypted value" className={clsx("redacted", className)} style={{ width: `${width}ch` }} />;
  }
  return <span className={clsx("mono", className)}>{shown}</span>;
}

export type ExposureRow = { field: string; visibility: "public" | "encrypted" | "hidden" | "offchain"; who: string };

/** The signature element: what this action reveals, and to whom. */
export function ExposureLedger({ rows, title = "Exposure ledger" }: { rows: ExposureRow[]; title?: string }) {
  const tone = {
    public: "border-leak/40 bg-leak/10 text-leak",
    encrypted: "border-ok/40 bg-ok/10 text-ok",
    hidden: "border-ok/40 bg-ok/10 text-ok",
    offchain: "border-rule-strong bg-white/5 text-ink-2",
  } as const;
  return (
    <section aria-label={title} className="panel">
      <header className="flex items-center justify-between border-b border-rule px-5 py-3">
        <span className="label flex items-center gap-2"><span className="sq text-gold" /> {title}</span>
        <span className="label">who can see it</span>
      </header>
      <ul>
        {rows.map((r) => (
          <li key={r.field} className="grid grid-cols-[1fr_auto] gap-4 border-b border-rule px-5 py-3 last:border-b-0">
            <div className="min-w-0">
              <div className="text-[14px] font-medium">{r.field}</div>
              <div className="mt-0.5 text-[13px] leading-snug text-ink-3">{r.who}</div>
            </div>
            <span className={clsx("mono self-start rounded-full border px-2.5 py-0.5 text-[10px] uppercase tracking-[0.1em]", tone[r.visibility])}>
              {r.visibility}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PageHeader({ eyebrow, title, children, track }: { eyebrow: string; title: string; children?: ReactNode; track?: string[] }) {
  const [first, ...rest] = title.split(" ");
  return (
    <header className="rise pb-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="label mr-1 flex items-center gap-2"><span className="sq text-gold" /> {eyebrow}</span>
        {track?.map((t) => (
          <span key={t} className="rounded-full border border-rule-strong bg-white/5 px-3 py-1 text-[12px] text-ink-2">
            {t}
          </span>
        ))}
      </div>
      <h1 className="mt-5 text-[44px] tracking-[-0.04em] lg:text-[56px]">
        {first} <span className="font-light">{rest.join(" ")}</span>
      </h1>
      {children && <div className="mt-4 max-w-[68ch] text-[16px] leading-[1.5] text-ink-2">{children}</div>}
    </header>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="label mb-2 block">{label}</span>
      {children}
      {hint && <span className="mt-1.5 block text-[12px] text-ink-3">{hint}</span>}
    </label>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "warn" | "error" | "ok"; children: ReactNode }) {
  const color = {
    info: "border-rule bg-white/5 text-ink-2",
    warn: "border-pending/40 bg-pending/10 text-pending",
    error: "border-leak/40 bg-leak/10 text-leak",
    ok: "border-ok/40 bg-ok/10 text-ok",
  }[tone];
  return <div className={clsx("rounded-xl border px-4 py-3 text-[14px]", color)} role={tone === "error" ? "alert" : "status"}>{children}</div>;
}

export function Steps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2">
      {steps.map((s, i) => (
        <li key={s} className={clsx("flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-[13px]",
          i === current ? "border-white bg-white text-black" : i < current ? "border-ok/40 text-ok" : "border-rule text-ink-3")}>
          <span className={clsx("mono grid size-5 place-items-center rounded-full text-[10px]", i === current ? "bg-black text-white" : i < current ? "bg-ok/20" : "bg-white/10")}>
            {i < current ? "✓" : i + 1}
          </span>
          {s}
        </li>
      ))}
    </ol>
  );
}

export function TxLink({ hash, chainId = 97 }: { hash?: string | null; chainId?: number }) {
  if (!hash) return null;
  const base = chainId === 56 ? "https://bscscan.com/tx/" : "https://testnet.bscscan.com/tx/";
  return (
    <a className="mono text-[12px] text-gold underline decoration-gold/40 underline-offset-2 hover:decoration-gold" href={base + hash} target="_blank" rel="noreferrer">
      {hash.slice(0, 10)}…{hash.slice(-8)} ↗
    </a>
  );
}

export function short(addr?: string | null, n = 4) {
  if (!addr) return "";
  return `${addr.slice(0, 2 + n)}…${addr.slice(-n)}`;
}

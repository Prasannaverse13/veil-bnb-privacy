"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import type { ReactNode } from "react";
import { WalletButton } from "./wallet";
import { MixnetToggle } from "./mixnet-toggle";

export const MODULE_NAV: { group: string; items: { href: string; label: string; tracks: string }[] }[] = [
  {
    group: "Encrypt",
    items: [
      { href: "/app/launch", label: "Sealed-bid launch", tracks: "Zama · Flap · Four.meme" },
      { href: "/app/payroll", label: "Confidential payroll", tracks: "Zama" },
      { href: "/app/gate", label: "Private eligibility", tracks: "Four.meme · Zama" },
    ],
  },
  { group: "Shield", items: [{ href: "/app/shield", label: "Shielded transfers", tracks: "Hinkal · Privacy Pools · AnomaPay" }] },
  {
    group: "Bridge",
    items: [
      { href: "/app/swap", label: "Confidential swap", tracks: "NEAR Intents" },
      { href: "/app/zec", label: "ZEC ↔ BNB", tracks: "Shielded Labs × NoirWallet" },
    ],
  },
  { group: "Route", items: [{ href: "/app/network", label: "Network privacy", tracks: "Nym" }] },
  { group: "Assist", items: [{ href: "/app/agent", label: "Private agent", tracks: "OpenAI · all rails" }] },
];

export function AppShell({ children }: { children: ReactNode }) {
  const path = usePathname();
  let n = 0;
  return (
    <div className="grid min-h-dvh grid-cols-1 bg-canvas lg:grid-cols-[264px_1fr]">
      <aside className="border-b border-rule bg-black lg:sticky lg:top-0 lg:h-dvh lg:overflow-y-auto lg:border-r lg:border-b-0">
        <div className="flex h-14 items-center justify-between px-5">
          <Link href="/" className="flex items-center gap-2.5 text-[16px] font-medium tracking-tight">
            <Mark /> Veil
          </Link>
          <span className="label">BNB</span>
        </div>
        <nav className="flex gap-6 overflow-x-auto px-3 pb-4 lg:block lg:space-y-6 lg:overflow-visible lg:pt-2" aria-label="Modules">
          <NavItem href="/app" active={path === "/app"} index="00" label="Overview" />
          {MODULE_NAV.map((g) => (
            <div key={g.group} className="min-w-[200px]">
              <div className="label px-3 pb-2">{g.group}</div>
              <div className="space-y-0.5">
                {g.items.map((it) => {
                  n += 1;
                  return <NavItem key={it.href} href={it.href} active={path.startsWith(it.href)} index={String(n).padStart(2, "0")} label={it.label} sub={it.tracks} />;
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>
      <div className="relative isolate min-w-0">
        {/* faint warm light at the top of every module page */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px] bg-[radial-gradient(60%_80%_at_85%_0%,rgba(240,185,11,0.16),rgba(244,130,82,0.05)_45%,transparent_70%)]" />
        <header className="sticky top-0 z-20 flex h-14 items-center justify-end gap-2 border-b border-rule bg-black/70 px-5 backdrop-blur-xl">
          <MixnetToggle />
          <WalletButton />
        </header>
        <main className="mx-auto max-w-[1200px] px-5 py-10 lg:px-10">{children}</main>
      </div>
    </div>
  );
}

function NavItem({ href, active, index, label, sub }: { href: string; active: boolean; index: string; label: string; sub?: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={clsx("group grid grid-cols-[24px_1fr] gap-x-2 rounded-xl px-3 py-2 transition-colors", active ? "bg-white/10" : "hover:bg-white/5")}
    >
      <span className={clsx("mono pt-[3px] text-[11px]", active ? "text-gold" : "text-ink-3")}>{index}</span>
      <span>
        <span className={clsx("block text-[15px]", active ? "text-ink" : "text-ink-2 group-hover:text-ink")}>{label}</span>
        {sub && <span className="block text-[12px] text-ink-3">{sub}</span>}
      </span>
    </Link>
  );
}

export function Mark({ size = 20 }: { size?: number }) {
  // A rounded block crossed by a veil bar, with a gold light point.
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden>
      <rect x="0.75" y="0.75" width="18.5" height="18.5" rx="5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <rect x="4" y="8" width="12" height="4" rx="2" fill="currentColor" />
      <circle cx="14" cy="10" r="1.6" fill="#F0B90B" />
    </svg>
  );
}

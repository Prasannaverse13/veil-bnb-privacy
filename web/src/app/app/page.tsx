"use client";
import Link from "next/link";
import { MODULE_NAV } from "@/components/app-shell";
import { useNym } from "@/components/mixnet-toggle";
import { useAuth } from "@/components/providers";
import { WalletButton } from "@/components/wallet";
import { addresses, isDeployed } from "@/contracts";
import { short } from "@/components/ui";

const TRACKS = [
  { sponsor: "Zama", prize: "$10K", where: "/app/launch", what: "Sealed-bid launch, confidential payroll, private eligibility (FHE on BSC testnet)" },
  { sponsor: "NEAR Intents", prize: "$10K", where: "/app/swap", what: "Confidential swaps (private shard) + agent drafts private payments" },
  { sponsor: "Shielded Labs × NoirWallet", prize: "$10K", where: "/app/zec", what: "ZEC ↔ BNB via NoirWallet adapter + NEAR Intents" },
  { sponsor: "AnomaPay", prize: "$10K", where: "/app/shield?rail=anoma", what: "Pay Address derivation, onboarding, agent-guided private payments" },
  { sponsor: "Nym", prize: "$10K", where: "/app/network", what: "All RPC/API via mixnet, leak guard, live routing report" },
  { sponsor: "Flap", prize: "$5K", where: "/app/launch", what: "Confidential auction → Flap Pool Launch + private rewards vault" },
  { sponsor: "Four.meme", prize: "$5K", where: "/app/gate", what: "Sealed fair launch + private eligibility proofs, OpenFour certificate" },
  { sponsor: "Privacy Pools", prize: "$2.5K", where: "/app/shield?rail=privacy-pools", what: "BNB rail, live ASP state, SDK flow (early access)" },
  { sponsor: "Hinkal", prize: "$2.5K", where: "/app/shield?rail=hinkal", what: "Shield, private send, relayed withdraw on BNB mainnet" },
];

export default function Overview() {
  const { status, address } = useAuth();
  const nym = useNym();
  const deployed = Object.entries(addresses).filter(([k]) => !["FlapPortal", "ZamaCUSDCMock"].includes(k));
  return (
    <div className="space-y-12">
      <header className="border-b border-rule pb-8">
        <span className="label">00 / Overview</span>
        <h1 className="mt-3 text-[40px]">Your privacy control room.</h1>
        <p className="mt-3 max-w-[62ch] text-ink-2">Every module below does one private action and shows its exposure ledger. Start with the faucet in any Encrypt module, then try a sealed bid.</p>
        <div className="mt-6 grid gap-px overflow-hidden rounded-xl border border-rule bg-rule sm:grid-cols-3">
          <Stat label="Session" value={status === "authenticated" ? short(address, 5) : "Not signed in"} ok={status === "authenticated"} action={status !== "authenticated" ? <WalletButton /> : undefined} />
          <Stat label="Network layer" value={nym.enabled ? `Mixnet · ${nym.tunnelState}` : "Clearnet"} ok={nym.enabled && nym.tunnelState === "ready"} />
          <Stat label="Flows logged" value={`${nym.flows.filter((f) => f.route === "mixnet").length} mixnet / ${nym.flows.length} total`} ok={nym.flows.length > 0 && nym.flows.every((f) => f.route !== "clearnet")} />
        </div>
      </header>

      <section>
        <span className="label">Modules</span>
        <div className="mt-3 grid gap-px overflow-hidden rounded-xl border border-rule bg-rule md:grid-cols-2">
          {MODULE_NAV.flatMap((g) => g.items.map((it) => ({ ...it, group: g.group }))).map((it, i) => (
            <Link key={it.href} href={it.href} className="group bg-surface p-5 hover:bg-wash">
              <div className="mono text-[11px] uppercase text-ink-3">{String(i + 1).padStart(2, "0")} · {it.group}</div>
              <div className="mt-1 text-[18px] font-semibold">{it.label} →</div>
              <div className="mt-1 text-[13px] text-ink-3">{it.tracks}</div>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <span className="label">Prize-track coverage · 9 of 9</span>
        <table className="mt-3 w-full border-t border-rule-strong text-[14px]">
          <tbody>
            {TRACKS.map((t) => (
              <tr key={t.sponsor} className="border-b border-rule align-top">
                <td className="py-3 pr-4 font-semibold">{t.sponsor}</td>
                <td className="mono py-3 pr-4 text-ink-3">{t.prize}</td>
                <td className="py-3 pr-4 text-ink-2">{t.what}</td>
                <td className="py-3 text-right"><Link href={t.where} className="mono text-[12px] uppercase underline hover:no-underline">Open</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <span className="label">Contracts · BSC testnet (97)</span>
        <ul className="mono mt-3 border-t border-rule-strong text-[12px]">
          {deployed.map(([k, a]) => (
            <li key={k} className="flex justify-between gap-4 border-b border-rule py-2">
              <span>{k}</span>
              {isDeployed(a) ? (
                <a className="underline decoration-rule-strong hover:decoration-ink" href={`https://testnet.bscscan.com/address/${a}`} target="_blank" rel="noreferrer">{a}</a>
              ) : (
                <span className="text-pending">not deployed</span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Stat({ label, value, ok, action }: { label: string; value: string; ok?: boolean; action?: React.ReactNode }) {
  return (
    <div className="bg-surface p-4">
      <div className="label">{label}</div>
      <div className="mt-1 flex items-center gap-2 text-[16px] font-semibold">
        <span className="sq" style={{ color: ok ? "var(--color-ok)" : "var(--color-ink-3)" }} />
        <span className="mono truncate">{value}</span>
      </div>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}

"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import clsx from "clsx";
import { ExposureLedger, Notice, PageHeader } from "@/components/ui";
import { RequireAuth } from "@/components/wallet";
import { HinkalRail } from "./hinkal";
import { PrivacyPoolsRail } from "./privacy-pools";
import { AnomaRail } from "./anoma";

const RAILS = [
  { id: "hinkal", name: "Hinkal", sub: "BNB mainnet · shield, private send, withdraw" },
  { id: "privacy-pools", name: "Privacy Pools v2", sub: "BNB mainnet · association-set compliance" },
  { id: "anoma", name: "AnomaPay", sub: "BNB Smart Chain · Pay Address" },
] as const;
type RailId = (typeof RAILS)[number]["id"];

const EXPOSURE: Record<RailId, Parameters<typeof ExposureLedger>[0]["rows"]> = {
  hinkal: [
    { field: "Deposit (shield)", visibility: "public", who: "Anyone: your address, token and amount going in" },
    { field: "Private transfer", visibility: "hidden", who: "Sender, recipient and amount are hidden inside the pool" },
    { field: "Withdraw recipient and amount", visibility: "public", who: "Anyone. The link back to your deposit is not" },
    { field: "Deposit to withdraw link", visibility: "hidden", who: "Broken by zero-knowledge proofs. The relayer pays gas, so your wallet doesn't show up" },
    { field: "Read-only view", visibility: "offchain", who: "Anyone you give your nullifying key to (auditor)" },
  ],
  "privacy-pools": [
    { field: "Deposit", visibility: "public", who: "Anyone" },
    { field: "Withdraw and deposit link", visibility: "hidden", who: "Hidden by the ZK proof" },
    { field: "Not from a flagged source", visibility: "public", who: "Proven against the association set, without revealing which deposit is yours" },
    { field: "Ragequit", visibility: "public", who: "Exit publicly to the original address if you're excluded from the set" },
  ],
  anoma: [
    { field: "Mint (deposit) and burn (withdraw)", visibility: "public", who: "Anyone" },
    { field: "Shielded transfer amount and parties", visibility: "hidden", who: "Only sender and receiver keyrings" },
    { field: "Pay Address", visibility: "offchain", who: "Whoever you share it with. It encodes public keys only" },
    { field: "Total pool balance", visibility: "public", who: "Anyone" },
  ],
};

export default function ShieldPage() {
  return (
    <Suspense>
      <Shield />
    </Suspense>
  );
}

function Shield() {
  const params = useSearchParams();
  const [rail, setRail] = useState<RailId>("hinkal");
  useEffect(() => {
    const r = params.get("rail") as RailId | null;
    if (r && RAILS.some((x) => x.id === r)) setRail(r);
  }, [params]);

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Shield · 04" title="Shielded transfers" track={["Hinkal", "Privacy Pools", "AnomaPay"]}>
        Three shielded-pool rails on BNB Chain. Each one breaks the link between where money comes from and where it goes, but they differ in what
        stays public and how compliance works. Pick by the exposure ledger, not the logo.
      </PageHeader>
      <div className="grid gap-px overflow-hidden rounded-xl border border-rule bg-rule sm:grid-cols-3" role="tablist">
        {RAILS.map((r) => (
          <button key={r.id} role="tab" aria-selected={rail === r.id} onClick={() => setRail(r.id)}
            className={clsx("px-4 py-3 text-left", rail === r.id ? "bg-white text-black" : "bg-surface hover:bg-raised")}>
            <div className="font-semibold">{r.name}</div>
            <div className={clsx("mono text-[11px] uppercase", rail === r.id ? "text-black/60" : "text-ink-3")}>{r.sub}</div>
          </button>
        ))}
      </div>
      <RequireAuth what="use shielded pools">
        <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
          <div>
            {rail === "hinkal" && <HinkalRail prefill={{ amount: params.get("amount") ?? "", recipient: params.get("recipient") ?? "" }} />}
            {rail === "privacy-pools" && <PrivacyPoolsRail />}
            {rail === "anoma" && <AnomaRail />}
          </div>
          <aside className="space-y-4">
            <ExposureLedger rows={EXPOSURE[rail]} />
            <Notice>These rails run on <b>BNB mainnet</b> with real funds. Start with small amounts.</Notice>
          </aside>
        </div>
      </RequireAuth>
    </div>
  );
}

"use client";
import { PageHeader } from "@/components/ui";
import { SwapFlow } from "@/components/swap-flow";
import { RequireAuth } from "@/components/wallet";

const ORIGIN = ["bsc", "eth", "near", "arb", "base", "sol", "btc", "zec"];
const DEST = ["bsc", "eth", "near", "arb", "base", "sol", "btc", "zec"];

export default function SwapPage() {
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Bridge" title="Confidential swap" track={["NEAR Intents · confidential DeFi"]}>
        Swap into or out of BNB Chain through NEAR Intents. With <b>basic</b> or <b>advanced</b> privacy, the swap settles on NEAR&apos;s private shard,
        so the order book never shows your trade. The deposit and payout legs are still public, and the ledger on the right says so.
      </PageHeader>
      <RequireAuth what="request live swap quotes">
        <SwapFlow originChains={ORIGIN} destChains={DEST} defaultOrigin="USDT" defaultDest="BNB" />
      </RequireAuth>
    </div>
  );
}

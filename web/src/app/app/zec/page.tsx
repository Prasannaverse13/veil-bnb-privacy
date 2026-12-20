"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { useAccount } from "wagmi";
import { PageHeader, Notice, Redacted, short } from "@/components/ui";
import { SwapFlow } from "@/components/swap-flow";
import { RequireAuth } from "@/components/wallet";
import type { Quote, Token } from "@/lib/intents-client";

type Noir = {
  name: string;
  shieldedAddress?: string | null;
  transparentAddress?: string | null;
  getBalance: () => Promise<{ shielded?: string | number; available?: string | number } & Record<string, unknown>>;
  signAndSendTransaction: (tx: { to: string; amount: string; memo?: string; fundingSource?: "shielded" | "transparent" }) => Promise<string>;
  disconnect: () => Promise<void>;
};

const ZEC = ["zec"];
const BSC = ["bsc"];

export default function ZecPage() {
  const { address } = useAccount();
  const [dir, setDir] = useState<"in" | "out">("in");
  const [noir, setNoir] = useState<Noir | null>(null);
  const [store, setStore] = useState<{ connect: (n: string) => Promise<void> } | null>(null);
  const [zAddr, setZAddr] = useState<string | null>(null);
  const [tAddr, setTAddr] = useState<string | null>(null);
  const [bal, setBal] = useState<string | null>(null);
  const [showBal, setShowBal] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [installed, setInstalled] = useState<boolean | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      const mod = await import("@rhea-finance/zcash-wallet-adapter");
      const s = new mod.WalletStore();
      const n = new mod.NoirZcashWalletAdapter({ network: "mainnet" });
      s.registerAdapter(n);
      if (!alive) return;
      setStore(s as unknown as { connect: (n: string) => Promise<void> });
      setNoir(n as unknown as Noir);
      setInstalled(typeof window !== "undefined" && !!(window as unknown as { noirwallet?: unknown }).noirwallet);
      try {
        await (s as unknown as { autoConnect: () => Promise<void> }).autoConnect();
        if ((n as unknown as Noir).shieldedAddress) {
          setZAddr((n as unknown as Noir).shieldedAddress ?? null);
          setTAddr((n as unknown as Noir).transparentAddress ?? null);
        }
      } catch {
        /* not previously connected */
      }
    })().catch((e) => setErr(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, []);

  const connect = async () => {
    if (!store || !noir) return;
    setConnecting(true);
    setErr(null);
    try {
      await store.connect(noir.name);
      setZAddr(noir.shieldedAddress ?? null);
      setTAddr(noir.transparentAddress ?? null);
      const b = await noir.getBalance();
      setBal(String(b.shielded ?? b.available ?? "0"));
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setConnecting(false);
    }
  };

  const disconnect = async () => {
    await noir?.disconnect().catch(() => undefined);
    setZAddr(null);
    setTAddr(null);
    setBal(null);
  };

  // ZEC → BSC: the deposit is a shielded Zcash send from NoirWallet to the 1Click deposit address.
  const onZecDeposit = useCallback(
    async (q: NonNullable<Quote["quote"]>, _o: Token) => {
      if (!noir || !zAddr) throw new Error("Connect NoirWallet first.");
      return noir.signAndSendTransaction({
        to: q.depositAddress!,
        amount: q.amountInFormatted,
        memo: q.depositMemo,
        fundingSource: "shielded",
      });
    },
    [noir, zAddr],
  );

  const zecRecipient = useMemo(() => zAddr ?? undefined, [zAddr]);

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Bridge" title="ZEC ↔ BNB Chain" track={["Shielded Labs × NoirWallet", "NEAR Intents"]}>
        Fund a BNB Chain wallet straight from a shielded Zcash balance, or cash out from BSC into a shielded ZEC address. NoirWallet signs the
        Zcash side and NEAR Intents routes the swap. When the source is a shielded address, the Zcash chain never shows who paid or how much.
      </PageHeader>

      <section className="panel flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="min-w-0">
          <div className="label">Zcash wallet · NoirWallet</div>
          {zAddr ? (
            <div className="mt-1 space-y-0.5">
              <div className="mono text-[13px]">shielded {short(zAddr, 8)}</div>
              {tAddr && <div className="mono text-[12px] text-ink-3">transparent {short(tAddr, 6)}</div>}
              <button className="text-[13px] text-ink-2 underline underline-offset-2" onClick={() => setShowBal((v) => !v)}>
                balance: {showBal ? <Redacted value={bal ? `${bal} ZEC` : "0 ZEC"} /> : <Redacted width={8} />}
              </button>
            </div>
          ) : (
            <p className="mt-1 text-[13px] text-ink-2">
              {installed === false ? "NoirWallet extension not detected. Install it from zknoir.com, then reload." : "Not connected."}
            </p>
          )}
        </div>
        {zAddr ? (
          <button className="btn btn-sm" onClick={disconnect}>Disconnect NoirWallet</button>
        ) : (
          <button className="btn btn-primary btn-sm" onClick={connect} disabled={connecting || !noir}>
            {connecting ? "Waiting for NoirWallet…" : "Connect NoirWallet"}
          </button>
        )}
      </section>

      {err && <Notice tone="error">{err}</Notice>}

      <div className="flex gap-1" role="tablist">
        {[
          ["in", "ZEC → BNB Chain (fund wallet)"],
          ["out", "BNB Chain → shielded ZEC"],
        ].map(([k, l]) => (
          <button key={k} role="tab" aria-selected={dir === k} onClick={() => setDir(k as "in" | "out")}
            className={clsx(" border px-3 py-1.5 text-[13px]", dir === k ? "border-white bg-white text-black" : "border-rule-strong")}>
            {l}
          </button>
        ))}
      </div>

      <RequireAuth what="swap between ZEC and BNB Chain">
        {dir === "in" ? (
          <SwapFlow
            key="in"
            originChains={ZEC}
            destChains={BSC}
            defaultOrigin="ZEC"
            defaultDest="BNB"
            recipientDefault={address}
            refundLabel="Refund address (Zcash, transparent t1 or unified u1)"
            refundDefault={tAddr ?? zAddr ?? undefined}
            onDeposit={onZecDeposit}
          />
        ) : (
          <SwapFlow key="out" originChains={BSC} destChains={ZEC} defaultOrigin="USDT" defaultDest="ZEC" recipientDefault={zecRecipient} />
        )}
      </RequireAuth>
    </div>
  );
}

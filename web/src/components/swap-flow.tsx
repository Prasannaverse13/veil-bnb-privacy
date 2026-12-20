"use client";
import { useEffect, useMemo, useState } from "react";
import { erc20Abi } from "viem";
import { useAccount, useSendTransaction, useSwitchChain, useWriteContract } from "wagmi";
import { bsc } from "wagmi/chains";
import clsx from "clsx";
import { ExposureLedger, Field, Notice, Steps, TxLink, type ExposureRow } from "./ui";
import {
  bscTokenAddress,
  fetchStatus,
  fetchTokens,
  requestQuote,
  submitDeposit,
  toBaseUnits,
  type Quote,
  type SwapStatus,
  type Token,
} from "@/lib/intents-client";

type Conf = "public" | "basic" | "advanced";

/**
 * Shared NEAR Intents 1Click swap flow. Used by /app/swap (any → any) and /app/zec (ZEC → BSC).
 * `lockOrigin` pins the origin chain (e.g. "zec") and `onDeposit` lets the caller do the deposit
 * from another wallet (NoirWallet for ZEC).
 */
export function SwapFlow({
  originChains,
  destChains,
  defaultOrigin,
  defaultDest,
  recipientDefault,
  refundLabel = "Refund address (origin chain)",
  refundDefault,
  onDeposit,
}: {
  originChains: string[];
  destChains: string[];
  defaultOrigin?: string;
  defaultDest?: string;
  recipientDefault?: string;
  refundLabel?: string;
  refundDefault?: string;
  onDeposit?: (q: NonNullable<Quote["quote"]>, origin: Token) => Promise<string | null>;
}) {
  const { address, chainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const { sendTransactionAsync } = useSendTransaction();
  const { writeContractAsync } = useWriteContract();

  const [tokens, setTokens] = useState<Token[]>([]);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [origin, setOrigin] = useState<string>("");
  const [dest, setDest] = useState<string>("");
  const [amount, setAmount] = useState("");
  const [recipient, setRecipient] = useState(recipientDefault ?? "");
  const [refundTo, setRefundTo] = useState(refundDefault ?? "");
  const [conf, setConf] = useState<Conf>("basic");
  const [quote, setQuote] = useState<Quote | null>(null);
  const [live, setLive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [depositTx, setDepositTx] = useState<string | null>(null);
  const [status, setStatus] = useState<SwapStatus | null>(null);

  useEffect(() => {
    const chains = Array.from(new Set([...originChains, ...destChains]));
    fetchTokens(chains)
      .then((t) => {
        setTokens(t);
        const o = t.find((x) => originChains.includes(x.blockchain) && (!defaultOrigin || x.symbol === defaultOrigin));
        const d = t.find((x) => destChains.includes(x.blockchain) && (!defaultDest || x.symbol === defaultDest) && x.assetId !== o?.assetId);
        if (o) setOrigin(o.assetId);
        if (d) setDest(d.assetId);
      })
      .catch((e) => setLoadErr(e instanceof Error ? e.message : String(e)));
  }, [originChains, destChains, defaultOrigin, defaultDest]);

  useEffect(() => {
    if (address && !recipientDefault && !recipient) setRecipient(address);
    if (address && !refundDefault && !refundTo) setRefundTo(address);
  }, [address, recipient, refundTo, recipientDefault, refundDefault]);

  useEffect(() => {
    if (recipientDefault) setRecipient(recipientDefault);
  }, [recipientDefault]);
  useEffect(() => {
    if (refundDefault) setRefundTo(refundDefault);
  }, [refundDefault]);

  const o = useMemo(() => tokens.find((t) => t.assetId === origin), [tokens, origin]);
  const d = useMemo(() => tokens.find((t) => t.assetId === dest), [tokens, dest]);

  // Poll status after deposit.
  useEffect(() => {
    const addr = quote?.quote?.depositAddress;
    if (!live || !addr || !depositTx) return;
    let stop = false;
    const tick = async () => {
      try {
        const s = await fetchStatus(addr, quote?.quote?.depositMemo);
        if (!stop && s.status) setStatus(s.status);
        if (s.status === "SUCCESS" || s.status === "REFUNDED" || s.status === "FAILED") stop = true;
      } catch {
        /* keep polling */
      }
      if (!stop) setTimeout(tick, 6000);
    };
    void tick();
    return () => {
      stop = true;
    };
  }, [live, depositTx, quote]);

  const getQuote = async (dry: boolean) => {
    if (!o || !d) return;
    setBusy(true);
    setErr(null);
    try {
      const q = await requestQuote({
        dry,
        originAsset: o.assetId,
        destinationAsset: d.assetId,
        amount: toBaseUnits(amount, o.decimals),
        recipient,
        refundTo,
        confidentiality: conf,
      });
      setQuote(q);
      setLive(!dry);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const deposit = async () => {
    const q = quote?.quote;
    if (!q?.depositAddress || !o) return;
    setBusy(true);
    setErr(null);
    try {
      let hash: string | null = null;
      if (onDeposit) {
        hash = await onDeposit(q, o);
      } else {
        const bscAddr = bscTokenAddress(o);
        if (!bscAddr) throw new Error(`Send ${q.amountInFormatted} ${o.symbol} to ${q.depositAddress} from your ${o.blockchain} wallet, then paste the tx hash.`);
        if (chainId !== bsc.id) await switchChainAsync({ chainId: bsc.id });
        hash =
          bscAddr === "native"
            ? await sendTransactionAsync({ chainId: bsc.id, to: q.depositAddress as `0x${string}`, value: BigInt(q.amountIn) })
            : await writeContractAsync({ chainId: bsc.id, address: bscAddr, abi: erc20Abi, functionName: "transfer", args: [q.depositAddress as `0x${string}`, BigInt(q.amountIn)] });
      }
      if (hash) {
        setDepositTx(hash);
        await submitDeposit(hash, q.depositAddress).catch(() => undefined); // speeds up detection; optional
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\n")[0] : String(e));
    } finally {
      setBusy(false);
    }
  };

  const step = depositTx ? (status === "SUCCESS" ? 4 : 3) : live ? 2 : quote ? 1 : 0;

  const exposure: ExposureRow[] = [
    { field: "Deposit leg", visibility: "public", who: `Anyone on ${o?.blockchain ?? "the origin chain"}: amount and deposit address` },
    { field: "Swap execution", visibility: conf === "public" ? "public" : "hidden", who: conf === "public" ? "Published on NEAR Intents" : "Settles on NEAR's private shard; solvers see the order" },
    { field: "Payout leg", visibility: "public", who: `Anyone on ${d?.blockchain ?? "the destination chain"}: recipient and amount` },
    { field: "Link between legs", visibility: conf === "public" ? "public" : "offchain", who: "No onchain link, but amount and timing can still correlate them. Split amounts or wait to reduce this." },
    { field: "Your IP and requests", visibility: "offchain", who: "Hidden from the API when mixnet mode is on" },
  ];

  const selectCls = "field mono";
  return (
    <div className="grid gap-8 lg:grid-cols-[1.25fr_1fr]">
      <div className="space-y-6">
        <Steps steps={["Quote", "Lock deposit address", "Deposit", "Settling", "Done"]} current={step} />
        {loadErr && <Notice tone="error">Couldn&apos;t load assets: {loadErr}</Notice>}
        <div className="panel grid gap-4 p-5 sm:grid-cols-2">
          <Field label="From">
            <select className={selectCls} value={origin} onChange={(e) => { setOrigin(e.target.value); setQuote(null); }}>
              {tokens.filter((t) => originChains.includes(t.blockchain)).map((t) => (
                <option key={t.assetId} value={t.assetId}>{t.symbol} · {t.blockchain}</option>
              ))}
            </select>
          </Field>
          <Field label="To">
            <select className={selectCls} value={dest} onChange={(e) => { setDest(e.target.value); setQuote(null); }}>
              {tokens.filter((t) => destChains.includes(t.blockchain)).map((t) => (
                <option key={t.assetId} value={t.assetId}>{t.symbol} · {t.blockchain}</option>
              ))}
            </select>
          </Field>
          <Field label={`Amount${o ? ` (${o.symbol})` : ""}`} hint={o && amount ? `≈ $${(Number(amount) * o.price).toFixed(2)}` : undefined}>
            <input className="field mono" inputMode="decimal" placeholder="0.0" value={amount} onChange={(e) => { setAmount(e.target.value); setQuote(null); }} />
          </Field>
          <Field label="Privacy">
            <div className="grid grid-cols-3 gap-1" role="radiogroup">
              {(["public", "basic", "advanced"] as Conf[]).map((c) => (
                <button key={c} type="button" role="radio" aria-checked={conf === c} onClick={() => { setConf(c); setQuote(null); }}
                  className={clsx("h-10 border text-[13px] capitalize", conf === c ? "border-white bg-white text-black" : "border-rule-strong")}>
                  {c}
                </button>
              ))}
            </div>
          </Field>
          <Field label={`Recipient${d ? ` (${d.blockchain})` : ""}`}>
            <input className="field mono text-[13px]" value={recipient} onChange={(e) => setRecipient(e.target.value)} />
          </Field>
          <Field label={refundLabel}>
            <input className="field mono text-[13px]" value={refundTo} onChange={(e) => setRefundTo(e.target.value)} />
          </Field>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button className="btn" disabled={busy || !o || !d || !amount || !recipient || !refundTo} onClick={() => getQuote(true)}>
              {busy && !live ? "Quoting…" : "Get quote"}
            </button>
            <button className="btn btn-primary" disabled={busy || !quote || live} onClick={() => getQuote(false)}>
              Lock deposit address
            </button>
          </div>
        </div>

        {err && <Notice tone="error">{err}</Notice>}

        {quote?.quote && (
          <div className="panel p-5">
            <div className="label">{live ? "Live quote" : "Indicative quote"}</div>
            <div className="mt-3 grid gap-4 sm:grid-cols-3">
              <div><div className="text-[12px] text-ink-3">You send</div><div className="mono text-[18px]">{quote.quote.amountInFormatted} {o?.symbol}</div></div>
              <div><div className="text-[12px] text-ink-3">You receive</div><div className="mono text-[18px]">{quote.quote.amountOutFormatted} {d?.symbol}</div></div>
              <div><div className="text-[12px] text-ink-3">ETA</div><div className="mono text-[18px]">{quote.quote.timeEstimate ? `${quote.quote.timeEstimate}s` : "–"}</div></div>
            </div>
            {live && quote.quote.depositAddress && (
              <div className="mt-5 border-t border-rule pt-4">
                <div className="text-[12px] text-ink-3">Deposit address{quote.quote.depositMemo ? " + memo" : ""}</div>
                <div className="mono mt-1 break-all text-[13px]">{quote.quote.depositAddress}</div>
                {quote.quote.depositMemo && <div className="mono text-[13px]">memo: {quote.quote.depositMemo}</div>}
                {quote.quote.deadline && <div className="mt-1 text-[12px] text-ink-3">Deposit before {new Date(quote.quote.deadline).toLocaleString()}</div>}
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button className="btn btn-primary" disabled={busy || !!depositTx} onClick={deposit}>
                    {busy ? "Waiting for wallet…" : depositTx ? "Deposit sent" : `Deposit ${quote.quote.amountInFormatted} ${o?.symbol}`}
                  </button>
                  {depositTx && o?.blockchain === "bsc" && <TxLink hash={depositTx} chainId={56} />}
                  {depositTx && o?.blockchain !== "bsc" && <span className="mono text-[12px]">{depositTx}</span>}
                </div>
                {status && <div className="mt-3 text-[13px]">Status: <b className={clsx("mono", status === "SUCCESS" ? "text-ok" : status === "FAILED" || status === "REFUNDED" ? "text-leak" : "text-pending")}>{status}</b></div>}
              </div>
            )}
          </div>
        )}
      </div>
      <aside className="space-y-4">
        <ExposureLedger rows={exposure} />
        <Notice>
          Swaps run on mainnet assets. Quotes come from the NEAR Intents 1Click API; Veil never holds your funds. If the swap can&apos;t fill, the deposit is refunded to your refund address.
        </Notice>
      </aside>
    </div>
  );
}

"use client";
import { useState } from "react";
import clsx from "clsx";
import { useAccount, useSwitchChain } from "wagmi";
import { bsc } from "wagmi/chains";
import { wagmiConfig } from "@/lib/wagmi";
import { Field, Notice, Steps } from "@/components/ui";

// Hinkal SDK (@hinkal/common). Amount convention, from the SDK source: positive = into the pool
// (deposit), negative = out of the caller's shielded balance (transfer / withdraw).
type HinkalT = Awaited<ReturnType<typeof import("@hinkal/common/providers/prepareWagmiHinkal")["prepareWagmiHinkal"]>>;

const CHAIN = 56;
const TOKENS = [
  { symbol: "USDT", address: "0x55d398326f99059fF775485246999027B3197955", decimals: 18 },
  { symbol: "BNB", address: "0x0000000000000000000000000000000000000000", decimals: 18 },
] as const;

function toUnits(v: string, d: number) {
  const [w, f = ""] = v.trim().split(".");
  if (!/^\d*$/.test(w) || !/^\d*$/.test(f)) throw new Error("Invalid amount");
  return BigInt((w || "0") + (f + "0".repeat(d)).slice(0, d));
}
function fromUnits(v: bigint, d: number) {
  const s = v.toString().padStart(d + 1, "0");
  const out = `${s.slice(0, -d)}.${s.slice(-d).slice(0, 6)}`.replace(/\.?0+$/, "");
  return out || "0";
}

export function HinkalRail({ prefill }: { prefill: { amount: string; recipient: string } }) {
  const { connector, chainId } = useAccount();
  const { switchChainAsync } = useSwitchChain();
  const [hinkal, setHinkal] = useState<HinkalT | null>(null);
  const [mode, setMode] = useState<"shield" | "send" | "withdraw">(prefill.recipient ? (prefill.recipient.startsWith("0x") && prefill.recipient.length === 42 ? "withdraw" : "send") : "shield");
  const [token, setToken] = useState<(typeof TOKENS)[number]>(TOKENS[0]);
  const [amount, setAmount] = useState(prefill.amount);
  const [recipient, setRecipient] = useState(prefill.recipient);
  const [balances, setBalances] = useState<{ symbol: string; balance: bigint; decimals: number }[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  const step = !hinkal ? 0 : 1;

  const wrap = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message.split("\n")[0] : String(e));
    } finally {
      setBusy(null);
    }
  };

  const init = () =>
    wrap("Signing in to Hinkal…", async () => {
      if (!connector) throw new Error("No wallet connector");
      if (chainId !== CHAIN) await switchChainAsync({ chainId: CHAIN });
      const { prepareWagmiHinkal } = await import("@hinkal/common/providers/prepareWagmiHinkal");
      // One signature derives your shielded keys. Proofs are generated remotely in Hinkal's enclave by default.
      const h = await prepareWagmiHinkal(connector, wagmiConfig as never);
      setHinkal(h);
      await refresh(h);
    });

  const refresh = async (h = hinkal) => {
    if (!h) return;
    const bals = await h.getTotalBalance(CHAIN, true);
    setBalances(
      bals.map((b) => {
        const known = TOKENS.find((t) => t.address.toLowerCase() === b.erc20Address.toLowerCase());
        return { symbol: known?.symbol ?? `${b.erc20Address.slice(0, 8)}…`, balance: b.balance, decimals: known?.decimals ?? 18 };
      }),
    );
  };

  const submit = () =>
    wrap(mode === "shield" ? "Shielding…" : mode === "send" ? "Proving private transfer…" : "Proving withdrawal…", async () => {
      if (!hinkal) return;
      const v = toUnits(amount, token.decimals);
      let out: unknown;
      if (mode === "shield") out = await hinkal.deposit(CHAIN, [token.address], [v]);
      else if (mode === "send") out = await hinkal.transfer(CHAIN, [token.address], [-v], recipient.trim());
      else out = await hinkal.withdraw(CHAIN, [token.address], [-v], recipient.trim(), false);
      const hash = typeof out === "string" ? out : (out as { hash?: string })?.hash ?? JSON.stringify(out);
      setResult(hash);
      await refresh();
    });

  return (
    <div className="space-y-6">
      <Steps steps={["Derive shielded keys", "Shield", "Send privately", "Withdraw"]} current={step === 0 ? 0 : mode === "shield" ? 1 : mode === "send" ? 2 : 3} />
      {!hinkal ? (
        <div className="panel space-y-3 p-5">
          <p className="text-ink-2">Hinkal derives your shielded account from a single wallet signature. No new seed phrase, and the same wallet always gives the same account.</p>
          <button className="btn btn-primary" disabled={!!busy} onClick={init}>{busy ?? "Connect Hinkal (BNB mainnet)"}</button>
        </div>
      ) : (
        <>
          <section className="panel">
            <header className="flex items-center justify-between border-b border-rule px-4 py-2.5">
              <span className="label">Shielded balance · BNB Chain</span>
              <button className="btn btn-sm" disabled={!!busy} onClick={() => wrap("Refreshing…", () => refresh())}>Refresh</button>
            </header>
            <ul className="mono px-4 py-3 text-[14px]">
              {balances === null && <li className="text-ink-3">Loading…</li>}
              {balances?.length === 0 && <li className="text-ink-3">Nothing shielded yet.</li>}
              {balances?.filter((b) => b.balance > 0n).map((b) => (
                <li key={b.symbol} className="flex justify-between py-0.5"><span>{b.symbol}</span><span>{fromUnits(b.balance, b.decimals)}</span></li>
              ))}
            </ul>
            <div className="border-t border-rule px-4 py-3">
              <div className="label">Your private receive info</div>
              <div className="mono mt-1 break-all text-[11px] text-ink-2">{hinkal.getRecipientInfo()}</div>
              <button className="btn btn-sm mt-2" onClick={() => navigator.clipboard.writeText(hinkal.getRecipientInfo())}>Copy</button>
            </div>
          </section>

          <section className="panel p-5">
            <div className="mb-4 flex gap-1" role="tablist">
              {(["shield", "send", "withdraw"] as const).map((m) => (
                <button key={m} role="tab" aria-selected={mode === m} onClick={() => setMode(m)} className={clsx("btn btn-sm", mode === m && "btn-on")}>
                  {m === "shield" ? "Shield" : m === "send" ? "Private send" : "Withdraw"}
                </button>
              ))}
            </div>
            <div className="grid gap-4 sm:grid-cols-[120px_1fr]">
              <Field label="Token">
                <select className="field mono" value={token.symbol} onChange={(e) => setToken(TOKENS.find((t) => t.symbol === e.target.value)!)}>
                  {TOKENS.map((t) => <option key={t.symbol}>{t.symbol}</option>)}
                </select>
              </Field>
              <Field label="Amount"><input className="field mono" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="10" /></Field>
              {mode !== "shield" && (
                <div className="sm:col-span-2">
                  <Field label={mode === "send" ? "Recipient's private receive info" : "Public recipient address"} hint={mode === "send" ? "The comma-separated string from the recipient's Hinkal account. Paste it exactly." : "Funds arrive publicly. Only the link to you is hidden."}>
                    <input className="field mono text-[12px]" value={recipient} onChange={(e) => setRecipient(e.target.value)} />
                  </Field>
                </div>
              )}
            </div>
            <button className="btn btn-primary mt-4" disabled={!!busy || !amount || (mode !== "shield" && !recipient)} onClick={submit}>
              {busy ?? (mode === "shield" ? `Shield ${token.symbol}` : mode === "send" ? "Send privately" : "Withdraw via relayer")}
            </button>
          </section>
        </>
      )}
      {err && <Notice tone="error">{err}</Notice>}
      {result && <Notice tone="ok">Submitted: <span className="mono break-all">{result}</span></Notice>}
    </div>
  );
}

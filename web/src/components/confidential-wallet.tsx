"use client";
import { useCallback, useEffect, useState } from "react";
import { addresses, isDeployed, veilUSDAbi } from "@/contracts";
import { errMsg, useZama } from "@/lib/use-zama";
import { fmt6, userDecrypt } from "@/lib/zama";
import { Notice, Redacted, TxLink } from "./ui";

type Hex = `0x${string}`;

/**
 * cVUSD panel: faucet, encrypted balance (decrypt on demand) and operator approval for a spender
 * contract. Operator approval is how ERC-7984 lets a contract pull encrypted amounts.
 */
export function ConfidentialWallet({ spender, spenderLabel }: { spender?: Hex; spenderLabel?: string }) {
  const { address, publicClient, sdk, send, pending } = useZama();
  const token = addresses.VeilUSD;
  const [balance, setBalance] = useState<bigint | null>(null);
  const [handle, setHandle] = useState<Hex | null>(null);
  const [isOp, setIsOp] = useState<boolean | null>(null);
  const [nextFaucet, setNextFaucet] = useState<number>(0);
  const [tx, setTx] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!address || !publicClient || !isDeployed(token)) return;
    const [h, next, op] = await Promise.all([
      publicClient.readContract({ address: token, abi: veilUSDAbi, functionName: "confidentialBalanceOf", args: [address] }),
      publicClient.readContract({ address: token, abi: veilUSDAbi, functionName: "nextFaucetAt", args: [address] }),
      spender ? publicClient.readContract({ address: token, abi: veilUSDAbi, functionName: "isOperator", args: [address, spender] }) : Promise.resolve(null),
    ]);
    if (h !== handle) setBalance(null);
    setHandle(h as Hex);
    setNextFaucet(Number(next));
    setIsOp(op as boolean | null);
  }, [address, publicClient, token, spender, handle]);

  useEffect(() => {
    void refresh().catch((e) => setErr(errMsg(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address, spender]);

  const run = async (fn: () => Promise<void>) => {
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(errMsg(e));
    }
  };

  if (!isDeployed(token)) {
    return <Notice tone="warn">Contracts aren&apos;t deployed yet. Run <code className="mono">contracts/scripts/deploy.ts</code> on BSC testnet, then <code className="mono">export-abis.ts</code>.</Notice>;
  }

  const faucetReady = Date.now() / 1000 >= nextFaucet;
  return (
    <section className="panel">
      <header className="flex items-center justify-between border-b border-rule px-4 py-2.5">
        <span className="label">Confidential wallet · cVUSD · BSC testnet</span>
        <span className="mono text-[11px] text-ink-3">ERC-7984</span>
      </header>
      <div className="grid gap-4 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
        <div>
          <div className="text-[12px] text-ink-3">Balance</div>
          <div className="mt-1 text-[22px] font-semibold">
            {balance === null ? <Redacted width={10} /> : <Redacted value={`${fmt6(balance)} cVUSD`} />}
          </div>
          <div className="mono mt-1 truncate text-[11px] text-ink-3" title={handle ?? ""}>handle {handle ? `${handle.slice(0, 18)}…` : "–"}</div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            className="btn btn-sm"
            disabled={!!pending || !handle}
            onClick={() =>
              run(async () => {
                const s = await sdk();
                const r = await userDecrypt(s, [{ handle: handle!, contract: token }]);
                setBalance((r[handle!.toLowerCase()] as bigint) ?? 0n);
              })
            }
          >
            Decrypt
          </button>
          <button
            className="btn btn-sm"
            disabled={!!pending || !faucetReady}
            title={faucetReady ? "Mint 1,000 test cVUSD" : `Next faucet ${new Date(nextFaucet * 1000).toLocaleString()}`}
            onClick={() =>
              run(async () => {
                setTx(await send("Faucet", { address: token, abi: veilUSDAbi, functionName: "faucet" }));
                await refresh();
              })
            }
          >
            {pending === "Faucet" ? "Minting…" : "Faucet 1,000"}
          </button>
        </div>
      </div>
      {spender && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-rule px-4 py-3">
          <div className="text-[13px]">
            <span className="sq mr-2" style={{ color: isOp ? "var(--color-ok)" : "var(--color-pending)" }} />
            {spenderLabel ?? "Contract"} {isOp ? "can pull encrypted amounts you authorize" : "is not an operator yet"}
          </div>
          {!isOp && (
            <button
              className="btn btn-sm btn-primary"
              disabled={!!pending}
              onClick={() =>
                run(async () => {
                  const until = Math.floor(Date.now() / 1000) + 30 * 24 * 3600; // 30 days
                  setTx(await send("Approve operator", { address: token, abi: veilUSDAbi, functionName: "setOperator", args: [spender, until] }));
                  await refresh();
                })
              }
            >
              {pending === "Approve operator" ? "Approving…" : "Approve operator (30d)"}
            </button>
          )}
        </div>
      )}
      {(err || tx) && (
        <div className="border-t border-rule px-4 py-2.5 text-[13px]">
          {err ? <span className="text-leak">{err}</span> : <TxLink hash={tx} chainId={97} />}
        </div>
      )}
    </section>
  );
}

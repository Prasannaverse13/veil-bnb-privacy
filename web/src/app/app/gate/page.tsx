"use client";
import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { addresses, isDeployed, privateGateAbi } from "@/contracts";
import { ConfidentialWallet } from "@/components/confidential-wallet";
import { ExposureLedger, Field, Notice, PageHeader, TxLink } from "@/components/ui";
import { RequireAuth } from "@/components/wallet";
import { errMsg, useZama } from "@/lib/use-zama";
import { fmt6, parse6, publicDecrypt } from "@/lib/zama";

type Hex = `0x${string}`;
type Gate = { id: bigint; creator: Hex; token: Hex; threshold: bigint; memberCount: number; name: string; eligible: boolean; checkedAt: number };
const GATE = addresses.PrivateGate;

export default function GatePage() {
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Encrypt · 03" title="Private eligibility" track={["Four.meme · private eligibility proofs", "Zama"]}>
        Token-gated communities usually ask you to show your wallet balance. Here, the gate learns one bit: you hold at least the threshold, or you
        don&apos;t. Your balance stays encrypted. The token checks itself with a self-transfer that only succeeds if you can cover it, and the
        Zama KMS decrypts and signs the yes or no.
      </PageHeader>
      <RequireAuth what="create or join gated communities">
        {isDeployed(GATE) ? <Gates /> : <Notice tone="warn">PrivateGate isn&apos;t deployed yet. See contracts/README.md.</Notice>}
      </RequireAuth>
    </div>
  );
}

function Gates() {
  const { address, publicClient, sdk, send, pending } = useZama();
  const [gates, setGates] = useState<Gate[]>([]);
  const [name, setName] = useState("Diamond hands club");
  const [threshold, setThreshold] = useState("500");
  const [err, setErr] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);
  const [checking, setChecking] = useState<bigint | null>(null);

  const load = useCallback(async () => {
    if (!publicClient || !address) return;
    const n = (await publicClient.readContract({ address: GATE, abi: privateGateAbi, functionName: "gateCount" })) as bigint;
    const ids = Array.from({ length: Number(n > 20n ? 20n : n) }, (_, i) => n - BigInt(i));
    setGates(await Promise.all(ids.map(async (id) => {
      const [g, el, at] = await Promise.all([
        publicClient.readContract({ address: GATE, abi: privateGateAbi, functionName: "getGate", args: [id] }),
        publicClient.readContract({ address: GATE, abi: privateGateAbi, functionName: "isEligible", args: [id, address] }),
        publicClient.readContract({ address: GATE, abi: privateGateAbi, functionName: "checkedAt", args: [id, address] }),
      ]);
      const gg = g as Omit<Gate, "id" | "eligible" | "checkedAt">;
      return { id, ...gg, eligible: el as boolean, checkedAt: Number(at) };
    })));
  }, [publicClient, address]);

  useEffect(() => void load().catch((e) => setErr(errMsg(e))), [load]);

  const run = async (fn: () => Promise<void>) => {
    setErr(null);
    try { await fn(); await load(); } catch (e) { setErr(errMsg(e)); }
  };

  const prove = (g: Gate) => run(async () => {
    setChecking(g.id);
    try {
      // 1. Ask the token for an encrypted "balance ≥ threshold" bit.
      await send("Check", { address: GATE, abi: privateGateAbi, functionName: "checkEligibility", args: [g.id] });
      const handle = (await publicClient!.readContract({ address: GATE, abi: privateGateAbi, functionName: "pendingCheckOf", args: [g.id, address!] })) as Hex;
      // 2. KMS decrypts only that bit and signs it.
      const s = await sdk();
      const r = await publicDecrypt(s, [handle]);
      const bit = r.clear[handle.toLowerCase()] as boolean;
      // 3. Contract verifies the KMS signatures and records the result.
      setTx(await send("Finalize", { address: GATE, abi: privateGateAbi, functionName: "finalize", args: [g.id, address!, bit, r.proof] }));
    } finally {
      setChecking(null);
    }
  });

  return (
    <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
      <div className="space-y-6">
        <section className="panel grid gap-4 p-4 sm:grid-cols-[1.4fr_1fr_auto] sm:items-end">
          <Field label="New gate"><input className="field" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Threshold (cVUSD)" hint="Public: everyone knows the bar"><input className="field mono" value={threshold} onChange={(e) => setThreshold(e.target.value)} /></Field>
          <button className="btn" disabled={!!pending || !name || !threshold} onClick={() => run(async () => {
            setTx(await send("Create gate", { address: GATE, abi: privateGateAbi, functionName: "createGate", args: [name, addresses.VeilUSD, parse6(threshold)] }));
          })}>Create</button>
        </section>

        <ul className="border-t border-rule-strong">
          {gates.length === 0 && <li className="py-6 text-center text-ink-3">No gates yet.</li>}
          {gates.map((g) => (
            <li key={String(g.id)} className="grid gap-3 border-b border-rule py-4 sm:grid-cols-[1fr_auto] sm:items-center">
              <div>
                <div className="text-[16px] font-semibold">{g.name}</div>
                <div className="mono mt-0.5 text-[12px] text-ink-3">#{String(g.id)} · hold ≥ {fmt6(g.threshold)} cVUSD · {g.memberCount} verified members</div>
              </div>
              <div className="flex items-center gap-3">
                {g.checkedAt > 0 && (
                  <span className={clsx("mono text-[12px] uppercase", g.eligible ? "text-ok" : "text-leak")}>
                    <span className="sq mr-1.5" />{g.eligible ? "eligible" : "not eligible"}
                  </span>
                )}
                <button className="btn btn-sm btn-primary" disabled={!!pending} onClick={() => prove(g)}>
                  {checking === g.id ? (pending ?? "Decrypting…") : g.checkedAt ? "Re-check" : "Prove eligibility"}
                </button>
              </div>
            </li>
          ))}
        </ul>
        {err && <Notice tone="error">{err}</Notice>}
        {tx && !err && <div className="text-[13px]">Last tx <TxLink hash={tx} chainId={97} /></div>}
      </div>
      <aside className="space-y-4">
        <ConfidentialWallet spender={GATE} spenderLabel="Gate contract" />
        <ExposureLedger rows={[
          { field: "Your balance", visibility: "encrypted", who: "Only you. The gate never receives it" },
          { field: "Eligible yes or no", visibility: "public", who: "Everyone, KMS-signed and verified onchain" },
          { field: "Threshold", visibility: "public", who: "Everyone" },
          { field: "Your address in the gate", visibility: "public", who: "Anyone. Use a fresh address for unlinkable membership" },
          { field: "What the gate can move", visibility: "offchain", who: "Only a self-transfer from you to you. It can't move funds anywhere else" },
        ]} />
      </aside>
    </div>
  );
}

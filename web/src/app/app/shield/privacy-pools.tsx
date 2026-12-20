"use client";
import { useEffect, useState } from "react";
import { toFunctionSelector } from "viem";
import { usePublicClient } from "wagmi";
import { bsc } from "wagmi/chains";
import { Notice } from "@/components/ui";

// Privacy Pools v2 on BNB Chain (chainId 56). Addresses from docs.privacypools.com/deployments/bnb.
const PP = {
  PoolVault: "0x0Eb42804BF897662aF851370eaeAdcDBEC1b97ed",
  Entrypoint: "0xca1e072236D231130059eeA6Bfceb7F4e9a1F0C3",
  Keystore: "0x6E463391c79b7e1A88eF26E0B023f9A6C9938a71",
  ASPRegistry: "0x259C0BEa1d783c202509BD3b2688d23b8AEf58B0",
  PrivacyPoolRelay: "0x01a8Fa4dbb60187aD8d3c3d08E7Fb8C14198A461",
  RelaySwaps: "0xd0395c08DD8eA7671a7A65bDca8E473e8E8260a8",
  PPRouter: "0x9929Ad2Edc2E0B5D59C3f5b2910812D0c8b84E16",
} as const;

/**
 * The @privacy-pools-v2/sdk TypeScript SDK is early-access only (not on npm). Until access is granted, this rail
 * reads live protocol state straight from BNB mainnet. src/lib/rails/privacy-pools.ts documents the
 * PoolSession flow to switch on once the SDK is available.
 */
export function PrivacyPoolsRail() {
  const client = usePublicClient({ chainId: bsc.id });
  const [root, setRoot] = useState<string | null>(null);
  const [cid, setCid] = useState<string | null>(null);
  const [code, setCode] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!client) return;
    (async () => {
      const call = async (sig: string) => {
        const r = await client.call({ to: PP.ASPRegistry, data: toFunctionSelector(sig) });
        return r.data ?? "0x";
      };
      const [r, c] = await Promise.allSettled([call("latestASPRoot()"), call("latestIPFSCID()")]);
      if (r.status === "fulfilled") setRoot(r.value);
      if (c.status === "fulfilled") setCid(decodeString(c.value));
      const entries = await Promise.all(Object.entries(PP).map(async ([k, a]) => [k, ((await client.getCode({ address: a })) ?? "0x").length > 2] as const));
      setCode(Object.fromEntries(entries));
    })().catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [client]);

  return (
    <div className="space-y-6">
      <Notice tone="warn">
        The Privacy Pools v2 SDK is early-access. Deposit, transfer and withdraw unlock once 0xbow grants SDK access (requested via @0xbowio).
        Until then, this rail shows live protocol state from BNB mainnet.
      </Notice>
      <section className="panel">
        <header className="border-b border-rule px-4 py-2.5"><span className="label">Live · association set on BNB mainnet</span></header>
        <dl className="mono space-y-2 px-4 py-4 text-[12px]">
          <div><dt className="text-ink-3">latestASPRoot()</dt><dd className="break-all">{root ?? "…"}</dd></div>
          <div><dt className="text-ink-3">latestIPFSCID()</dt><dd className="break-all">{cid ?? "…"}</dd></div>
        </dl>
        <p className="border-t border-rule px-4 py-3 text-[13px] text-ink-2">
          The ASP publishes a Merkle root of approved deposits. A withdrawal proves membership in that set, so it shows the funds aren&apos;t from a
          flagged source without revealing which deposit is yours.
        </p>
      </section>
      <section className="panel">
        <header className="border-b border-rule px-4 py-2.5"><span className="label">Deployment check · chain 56</span></header>
        <ul className="mono px-4 py-3 text-[12px]">
          {Object.entries(PP).map(([k, a]) => (
            <li key={k} className="flex justify-between gap-4 py-0.5">
              <span>{k}</span>
              <a className="truncate underline decoration-rule-strong" href={`https://bscscan.com/address/${a}`} target="_blank" rel="noreferrer">{a.slice(0, 10)}…</a>
              <span className={code[k] === undefined ? "text-ink-3" : code[k] ? "text-ok" : "text-leak"}>{code[k] === undefined ? "…" : code[k] ? "live" : "no code"}</span>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <div className="label">Flow once the SDK is enabled</div>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] text-ink-2">
          <li>Derive protocol keys from one EIP-712 signature (<code className="mono">CryptoService.deriveKeysFromSignature</code>).</li>
          <li><code className="mono">deposit</code> BNB or USDT. The note stays pending until the ASP approves it.</li>
          <li><code className="mono">registerKeystore</code>, then <code className="mono">prepareTransfer → relayTransfer</code> to pay privately.</li>
          <li><code className="mono">prepareWithdraw → relayWithdraw</code>. The relayer submits it, so your wallet never appears.</li>
        </ol>
      </section>
      {err && <Notice tone="error">{err}</Notice>}
    </div>
  );
}

function decodeString(hex: string) {
  try {
    // ABI-encoded string: offset (32) + length (32) + data
    const body = hex.slice(2);
    if (body.length < 128) return hex;
    const len = parseInt(body.slice(64, 128), 16);
    const data = body.slice(128, 128 + len * 2);
    return new TextDecoder().decode(new Uint8Array(data.match(/../g)!.map((b) => parseInt(b, 16)))) || hex;
  } catch {
    return hex;
  }
}

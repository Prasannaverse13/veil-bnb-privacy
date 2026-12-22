"use client";
import { useCallback, useEffect, useState } from "react";
import clsx from "clsx";
import { isAddress } from "viem";
import { addresses, isDeployed, sealedBidLaunchAbi } from "@/contracts";
import { ConfidentialWallet } from "@/components/confidential-wallet";
import { ExposureLedger, Field, Notice, PageHeader, Redacted, Steps, TxLink, short } from "@/components/ui";
import { RequireAuth } from "@/components/wallet";
import { errMsg, useZama } from "@/lib/use-zama";
import { encryptU64, fmt6, parse6, publicDecrypt, userDecrypt } from "@/lib/zama";

type Hex = `0x${string}`;
type Sale = {
  creator: Hex; payToken: Hex; launchToken: Hex; totalSupplyForSale: bigint; minRaise: bigint; perWalletCap: bigint;
  startTime: bigint; endTime: bigint; clearTotal: bigint; bidderCount: number; status: number; proceedsWithdrawn: boolean;
  flapLaunchRequested: boolean; flapLauncher: Hex; totalRaised: Hex; name: string; symbol: string;
};
const SALE = addresses.SealedBidLaunch;
const STATUS = ["Open", "Revealing total", "Settled", "Failed"] as const;
const MAX64 = 18446744073709551615n;

export default function LaunchPage() {
  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Encrypt · 01" title="Sealed-bid launch" track={["Zama", "Flap · confidential auction", "Four.meme · sealed fair launch"]}>
        A fair launch where no one can see the bids. Each bid is an encrypted transfer, so bots, the creator and other bidders see nothing until
        the sale closes. After that, only the total raise is decrypted. Allocations are computed over ciphertext, and only their owners can read them.
        The public pool then opens on Flap.
      </PageHeader>
      <RequireAuth what="create or bid in sealed sales">
        {isDeployed(SALE) ? <Launch /> : <Notice tone="warn">SealedBidLaunch isn&apos;t deployed yet. See contracts/README.md.</Notice>}
      </RequireAuth>
    </div>
  );
}

function Launch() {
  const { address, publicClient, sdk, send, pending } = useZama();
  const [sales, setSales] = useState<(Sale & { id: bigint })[]>([]);
  const [sel, setSel] = useState<bigint | null>(null);
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  const [err, setErr] = useState<string | null>(null);
  const [tx, setTx] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!publicClient) return;
    const count = (await publicClient.readContract({ address: SALE, abi: sealedBidLaunchAbi, functionName: "saleCount" })) as bigint;
    const ids = Array.from({ length: Number(count > 12n ? 12n : count) }, (_, i) => count - BigInt(i));
    const list = await Promise.all(ids.map(async (id) => ({ id, ...((await publicClient.readContract({ address: SALE, abi: sealedBidLaunchAbi, functionName: "getSale", args: [id] })) as Sale) })));
    setSales(list);
    if (sel === null && list.length) setSel(list[0].id);
  }, [publicClient, sel]);

  useEffect(() => void load().catch((e) => setErr(errMsg(e))), [load]);
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setErr(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  const sale = sales.find((s) => s.id === sel);

  return (
    <div className="grid gap-8 lg:grid-cols-[1.35fr_1fr]">
      <div className="space-y-6">
        <CreateSale onCreate={(args) => run(async () => setTx(await send("Create sale", { address: SALE, abi: sealedBidLaunchAbi, functionName: "createSale", args })))} busy={!!pending} />

        {sales.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {sales.map((s) => (
              <button key={String(s.id)} onClick={() => setSel(s.id)} className={clsx("btn btn-sm", sel === s.id && "btn-on")}>
                #{String(s.id)} ${s.symbol} · {STATUS[s.status]}
              </button>
            ))}
          </div>
        )}

        {sale && address && <SaleView key={String(sale.id)} sale={sale} me={address} now={now} run={run} setTx={setTx} sdk={sdk} send={send} pending={pending} />}
        {err && <Notice tone="error">{err}</Notice>}
        {tx && !err && <div className="text-[13px]">Last tx <TxLink hash={tx} chainId={97} /></div>}
      </div>
      <aside className="space-y-4">
        <ConfidentialWallet spender={SALE} spenderLabel="Sealed-bid contract" />
        <ExposureLedger rows={[
          { field: "Your bid amount", visibility: "encrypted", who: "Only you. The contract computes on it blind" },
          { field: "Running total during the sale", visibility: "encrypted", who: "Nobody, including the creator, until the sale closes" },
          { field: "Final total raise", visibility: "public", who: "Everyone, after the close. Decrypted by the Zama KMS and verified onchain" },
          { field: "Your token allocation", visibility: "encrypted", who: "Only you. It's bid × supply ÷ total, computed over ciphertext" },
          { field: "That you bid, and how many bidders", visibility: "public", who: "Anyone. Bidder addresses and count are onchain" },
          { field: "Public pool on Flap", visibility: "public", who: "Anyone. The open-market phase is public by design" },
        ]} />
      </aside>
    </div>
  );
}

function CreateSale({ onCreate, busy }: { onCreate: (args: readonly unknown[]) => void; busy: boolean }) {
  const [f, setF] = useState({ name: "Veil Demo", symbol: "VEIL", supply: "1000000", minutes: "15", minRaise: "100", cap: "500" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <details className="panel" open>
      <summary className="cursor-pointer list-none border-b border-rule px-4 py-2.5"><span className="label">New sealed sale</span></summary>
      <div className="grid gap-4 p-4 sm:grid-cols-3">
        <Field label="Token name"><input className="field" value={f.name} onChange={set("name")} /></Field>
        <Field label="Symbol"><input className="field mono" value={f.symbol} onChange={set("symbol")} /></Field>
        <Field label="Supply for sale"><input className="field mono" value={f.supply} onChange={set("supply")} /></Field>
        <Field label="Duration (minutes)"><input className="field mono" value={f.minutes} onChange={set("minutes")} /></Field>
        <Field label="Min raise (cVUSD)" hint="Below this, everyone gets a refund"><input className="field mono" value={f.minRaise} onChange={set("minRaise")} /></Field>
        <Field label="Per-wallet cap (cVUSD)" hint="Enforced over ciphertext. 0 = none"><input className="field mono" value={f.cap} onChange={set("cap")} /></Field>
        <div className="sm:col-span-3">
          <button className="btn btn-primary" disabled={busy} onClick={() => {
            const start = BigInt(Math.floor(Date.now() / 1000));
            onCreate([f.name, f.symbol.toUpperCase(), parse6(f.supply), addresses.VeilUSD, start, start + BigInt(Math.max(1, Number(f.minutes)) * 60), parse6(f.minRaise), parse6(f.cap || "0")]);
          }}>Open sale</button>
        </div>
      </div>
    </details>
  );
}

function SaleView({ sale, me, now, run, setTx, sdk, send, pending }: {
  sale: Sale & { id: bigint }; me: Hex; now: number;
  run: (fn: () => Promise<void>) => Promise<void>; setTx: (t: string) => void;
  sdk: ReturnType<typeof useZama>["sdk"]; send: ReturnType<typeof useZama>["send"]; pending: string | null;
}) {
  const { publicClient } = useZama();
  const [amount, setAmount] = useState("");
  const [myBid, setMyBid] = useState<Hex | null>(null);
  const [myAlloc, setMyAlloc] = useState<Hex | null>(null);
  const [claimed, setClaimed] = useState(false);
  const [clear, setClear] = useState<Record<string, bigint | boolean>>({});
  const [launcher, setLauncher] = useState("");
  const [encrypting, setEncrypting] = useState(false);

  useEffect(() => {
    if (!publicClient) return;
    void Promise.all([
      publicClient.readContract({ address: SALE, abi: sealedBidLaunchAbi, functionName: "bidOf", args: [sale.id, me] }),
      publicClient.readContract({ address: SALE, abi: sealedBidLaunchAbi, functionName: "allocationOf", args: [sale.id, me] }),
      publicClient.readContract({ address: SALE, abi: sealedBidLaunchAbi, functionName: "hasClaimed", args: [sale.id, me] }),
    ]).then(([b, a, c]) => { setMyBid(b as Hex); setMyAlloc(a as Hex); setClaimed(c as boolean); });
  }, [publicClient, sale, me]);

  const ended = now >= Number(sale.endTime);
  const left = Number(sale.endTime) - now;
  const isCreator = sale.creator.toLowerCase() === me.toLowerCase();
  const hasBid = !!myBid && !/^0x0*$/.test(myBid);
  const step = sale.status === 0 ? (ended ? 1 : 0) : sale.status === 1 ? 2 : sale.status === 2 ? (sale.flapLaunchRequested ? 4 : 3) : 3;

  return (
    <section className="panel">
      <header className="border-b border-rule px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-[20px]">{sale.name} <span className="mono text-[14px] text-ink-3">${sale.symbol}</span></h2>
          <span className={clsx("mono text-[12px] uppercase", sale.status === 3 ? "text-leak" : sale.status === 2 ? "text-ok" : "text-pending")}>
            {STATUS[sale.status]}{sale.status === 0 && !ended ? ` · ${Math.floor(left / 60)}m ${left % 60}s left` : ""}
          </span>
        </div>
        <div className="mt-3"><Steps steps={["Bidding", "Closed", "Reveal total", "Claim", "Public pool"]} current={step} /></div>
      </header>

      <dl className="mono grid grid-cols-2 gap-x-6 gap-y-2 px-4 py-4 text-[13px] sm:grid-cols-4">
        <div><dt className="label">Supply</dt><dd>{fmt6(sale.totalSupplyForSale)}</dd></div>
        <div><dt className="label">Bidders</dt><dd>{sale.bidderCount}</dd></div>
        <div><dt className="label">Total raised</dt><dd>{sale.status >= 2 ? `${fmt6(sale.clearTotal)} cVUSD` : <Redacted width={10} />}</dd></div>
        <div><dt className="label">Cap / min</dt><dd>{sale.perWalletCap === MAX64 ? "∞" : fmt6(sale.perWalletCap)} / {fmt6(sale.minRaise)}</dd></div>
        <div className="col-span-2"><dt className="label">Creator</dt><dd>{short(sale.creator, 6)}{isCreator && " (you)"}</dd></div>
        <div className="col-span-2"><dt className="label">Launch token (ERC-7984)</dt><dd>{short(sale.launchToken, 6)}</dd></div>
      </dl>

      <div className="space-y-4 border-t border-rule px-4 py-4">
        {sale.status === 0 && !ended && (
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <Field label="Your sealed bid (cVUSD)" hint="Encrypted in your browser before it leaves. Bidding again tops up your bid.">
              <input className="field mono" inputMode="decimal" placeholder="250" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <button className="btn btn-primary" disabled={!!pending || encrypting || !amount} onClick={() => run(async () => {
              setEncrypting(true);
              let enc: Awaited<ReturnType<typeof encryptU64>>;
              try {
                const s = await sdk();
                enc = await encryptU64(s, SALE, me, parse6(amount));
              } finally {
                setEncrypting(false);
              }
              setTx(await send("Bid", { address: SALE, abi: sealedBidLaunchAbi, functionName: "bid", args: [sale.id, enc.handle, enc.proof] }));
              setAmount("");
            })}>{encrypting ? "Encrypting… ~20s" : pending === "Bid" ? "Confirm in wallet…" : "Place sealed bid"}</button>
          </div>
        )}

        {hasBid && (
          <div className="flex flex-wrap items-center justify-between gap-3 text-[14px]">
            <span>Your bid: {clear[myBid!.toLowerCase()] !== undefined ? <Redacted value={`${fmt6(clear[myBid!.toLowerCase()] as bigint)} cVUSD`} /> : <Redacted width={10} />}
              {myAlloc && !/^0x0*$/.test(myAlloc) && <> · allocation: {clear[myAlloc.toLowerCase()] !== undefined ? <Redacted value={`${fmt6(clear[myAlloc.toLowerCase()] as bigint)} ${sale.symbol}`} /> : <Redacted width={10} />}</>}
            </span>
            <button className="btn btn-sm" disabled={!!pending} onClick={() => run(async () => {
              const s = await sdk();
              const items = [{ handle: myBid!, contract: SALE }];
              if (myAlloc && !/^0x0*$/.test(myAlloc)) items.push({ handle: myAlloc, contract: SALE });
              setClear(await userDecrypt(s, items));
            })}>Decrypt mine</button>
          </div>
        )}

        {sale.status === 0 && ended && (
          <button className="btn btn-primary" disabled={!!pending} onClick={() => run(async () => {
            setTx(await send("Close sale", { address: SALE, abi: sealedBidLaunchAbi, functionName: "requestSettle", args: [sale.id] }));
          })}>Close sale & request reveal</button>
        )}

        {sale.status === 1 && (
          <div className="space-y-2">
            <p className="text-[13px] text-ink-2">The total is now marked as publicly decryptable. Fetch the KMS-signed decryption and submit it. The contract checks the signatures before it accepts the number.</p>
            <button className="btn btn-primary" disabled={!!pending} onClick={() => run(async () => {
              const s = await sdk();
              const r = await publicDecrypt(s, [sale.totalRaised]);
              const clearTotal = r.clear[sale.totalRaised.toLowerCase()] as bigint;
              setTx(await send("Settle", { address: SALE, abi: sealedBidLaunchAbi, functionName: "settle", args: [sale.id, clearTotal, r.proof] }));
            })}>{pending === "Settle" ? "Verifying…" : "Reveal total & settle"}</button>
          </div>
        )}

        {sale.status === 2 && hasBid && !claimed && (
          <button className="btn btn-primary" disabled={!!pending} onClick={() => run(async () => {
            setTx(await send("Claim", { address: SALE, abi: sealedBidLaunchAbi, functionName: "claim", args: [sale.id] }));
          })}>Claim encrypted allocation</button>
        )}
        {sale.status === 3 && hasBid && !claimed && (
          <button className="btn btn-primary" disabled={!!pending} onClick={() => run(async () => {
            setTx(await send("Refund", { address: SALE, abi: sealedBidLaunchAbi, functionName: "refund", args: [sale.id] }));
          })}>Refund my bid</button>
        )}
        {sale.status === 2 && isCreator && !sale.proceedsWithdrawn && (
          <button className="btn" disabled={!!pending} onClick={() => run(async () => {
            setTx(await send("Withdraw", { address: SALE, abi: sealedBidLaunchAbi, functionName: "withdrawProceeds", args: [sale.id] }));
          })}>Withdraw {fmt6(sale.clearTotal)} cVUSD proceeds</button>
        )}
      </div>

      {sale.status === 2 && (
        <div className="border-t border-rule px-4 py-4">
          <div className="label">Public phase · Flap Pool Launch</div>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-[13px] text-ink-2">
            <li>Call <code className="mono">Portal.newLauncher(VeilLauncherFactory, config)</code> on Flap <span className="mono">0x0000…0000</span> Pool Launch Portal (needs Flap to enable the factory).</li>
            <li>Link the launcher here so <code className="mono">VeilLauncher.launch()</code> can verify this sale settled.</li>
            <li>Launch seeds the BNB pool. Token tax can flow to a <b>PrivateRewardsVault</b> that pays holders as encrypted credits.</li>
          </ol>
          {sale.flapLaunchRequested ? (
            <p className="mono mt-3 text-[13px] text-ok">Linked launcher {short(sale.flapLauncher, 6)}</p>
          ) : isCreator ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <Field label="VeilLauncher address"><input className="field mono text-[13px]" placeholder="0x…" value={launcher} onChange={(e) => setLauncher(e.target.value)} /></Field>
              <button className="btn" disabled={!!pending || !isAddress(launcher)} onClick={() => run(async () => {
                setTx(await send("Link launcher", { address: SALE, abi: sealedBidLaunchAbi, functionName: "requestFlapLaunch", args: [sale.id, launcher as Hex] }));
              })}>Link launcher</button>
            </div>
          ) : null}
          <button className="btn btn-sm mt-4" onClick={() => {
            const cert = {
              kind: "veil.sealed-fair-launch.v1", chainId: 97, contract: SALE, saleId: String(sale.id), name: sale.name, symbol: sale.symbol,
              launchToken: sale.launchToken, totalRaised: String(sale.clearTotal), supply: String(sale.totalSupplyForSale), bidders: sale.bidderCount,
              rules: "bids encrypted (Zama FHE); only the aggregate decrypted, KMS-verified via FHE.checkSignatures; allocation = floor(bid*supply/total)",
            };
            const a = document.createElement("a");
            a.href = URL.createObjectURL(new Blob([JSON.stringify(cert, null, 2)], { type: "application/json" }));
            a.download = `veil-fair-launch-${sale.symbol}-${sale.id}.json`;
            a.click();
          }}>Export fair-launch certificate (for OpenFour listing)</button>
        </div>
      )}
    </section>
  );
}

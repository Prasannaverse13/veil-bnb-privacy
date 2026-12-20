"use client";
import { useState } from "react";
import clsx from "clsx";
import { PageHeader, Notice } from "@/components/ui";
import { useNym } from "@/components/mixnet-toggle";
import {
  CLEARNET_EXCEPTIONS,
  ROUTED_HOSTS,
  clearFlows,
  latencyComparison,
  routedFetch,
  setMixnet,
  setStrict,
  sourceIpCheck,
  type LatencyRow,
} from "@/lib/nym";
import { env } from "@/lib/env";

type IpResult = Awaited<ReturnType<typeof sourceIpCheck>>;
type BypassResult = { attempted: string; outcome: "rerouted" | "blocked" | "leaked"; detail: string };

export default function NetworkPage() {
  const s = useNym();
  const [ip, setIp] = useState<IpResult | null>(null);
  const [lat, setLat] = useState<LatencyRow[] | null>(null);
  const [bypass, setBypass] = useState<BypassResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const run = async (k: string, fn: () => Promise<void>) => {
    setBusy(k);
    setErr(null);
    try {
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  // Bypass test: call window.fetch directly (as a careless SDK would). The leak guard must catch it.
  const testBypass = () =>
    run("bypass", async () => {
      const target = `${env.bscTestnetRpc}`;
      const before = s.flows.length;
      try {
        await window.fetch(target, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
        });
        const { flows } = (await import("@/lib/nym")).getState();
        const last = flows[0];
        const rerouted = flows.length > before && last?.route === "mixnet";
        setBypass({
          attempted: target,
          outcome: rerouted ? "rerouted" : "leaked",
          detail: rerouted ? "The leak guard intercepted the direct fetch and sent it through the mixnet." : "Mixnet mode is off, so the direct request went out over clearnet as expected.",
        });
      } catch (e) {
        setBypass({ attempted: target, outcome: "blocked", detail: e instanceof Error ? e.message : String(e) });
      }
    });

  const report = () => {
    const lines = [
      `# Veil routing report (${new Date().toISOString()})`,
      ``,
      `Mixnet mode: ${s.enabled ? "ON" : "OFF"} · tunnel: ${s.tunnelState} · strict: ${s.strict}`,
      ``,
      `## 1. Outbound flows`,
      `| host | purpose | route | ms | ok | note |`,
      `|---|---|---|---|---|---|`,
      ...s.flows.map((f) => `| ${f.host} | ${f.purpose} | ${f.route} | ${Math.round(f.ms)} | ${f.ok} | ${f.note ?? ""} |`),
      ``,
      `### Routed hosts`,
      ...ROUTED_HOSTS.map((h) => `- ${h}`),
      `### Clearnet exceptions`,
      ...CLEARNET_EXCEPTIONS.map((c) => `- ${c.host}: ${c.reason}`),
      ``,
      `## 2. Source IP (echo: api.ipify.org)`,
      ip ? `- clearnet: ${ip.direct}\n- mixnet: ${ip.viaMixnet || "(failed: " + ip.error + ")"}\n- differ: ${ip.differ}` : `- not run`,
      ``,
      `## 3. Bypass check`,
      bypass ? `- target: ${bypass.attempted}\n- outcome: ${bypass.outcome}\n- ${bypass.detail}` : `- not run`,
      ``,
      `## 4. Latency (ms)`,
      `| flow | clearnet | mixnet |`,
      `|---|---|---|`,
      ...(lat ?? []).map((r) => `| ${r.flow} | ${r.clearnetMs ?? "-"} | ${r.mixnetMs ?? "-"} ${r.error ? "(" + r.error + ")" : ""} |`),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/markdown" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `veil-routing-report-${Date.now()}.md`;
    a.click();
  };

  const counts = {
    mixnet: s.flows.filter((f) => f.route === "mixnet").length,
    clearnet: s.flows.filter((f) => f.route === "clearnet").length,
    blocked: s.flows.filter((f) => f.route === "blocked").length,
  };

  return (
    <div className="space-y-8">
      <PageHeader eyebrow="Route" title="Network privacy" track={["Nym"]}>
        Your RPC provider normally sees your IP next to every balance lookup and transaction you send. Mixnet mode sends Veil&apos;s JSON-RPC and API
        traffic through the Nym mixnet, and this page produces the routing report: flow inventory, source-IP comparison, bypass check and latency.
      </PageHeader>

      <section className="grid gap-4 md:grid-cols-[1fr_auto] md:items-center">
        <div className="flex flex-wrap items-center gap-3">
          <button className={clsx("btn", s.enabled ? "" : "btn-primary")} onClick={() => void setMixnet(!s.enabled)}>
            {s.enabled ? "Turn mixnet off" : "Turn mixnet on"}
          </button>
          <label className="flex items-center gap-2 text-[13px] text-ink-2">
            <input type="checkbox" checked={s.strict} onChange={(e) => setStrict(e.target.checked)} />
            Strict: block instead of falling back to clearnet
          </label>
        </div>
        <div className="mono text-[13px]">
          tunnel <b className={clsx(s.tunnelState === "ready" ? "text-ok" : s.tunnelState === "error" ? "text-leak" : "text-ink-2")}>{s.tunnelState}</b>
        </div>
        {s.tunnelError && (
          <div className="md:col-span-2">
            <Notice tone="error">{s.tunnelError}</Notice>
          </div>
        )}
      </section>

      {err && <Notice tone="error">{err}</Notice>}

      <section className="grid gap-6 lg:grid-cols-3">
        <div className="panel p-4">
          <div className="label">Source IP check</div>
          <p className="mt-1 text-[13px] text-ink-2">Ask an echo service for our IP, once directly and once through the mixnet.</p>
          <button className="btn btn-sm mt-3" disabled={!!busy} onClick={() => run("ip", async () => setIp(await sourceIpCheck()))}>
            {busy === "ip" ? "Checking…" : "Run IP check"}
          </button>
          {ip && (
            <dl className="mono mt-4 space-y-1 text-[13px]">
              <div className="flex justify-between"><dt className="text-ink-3">clearnet</dt><dd className="text-leak">{ip.direct}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-3">mixnet</dt><dd className="text-ok">{ip.viaMixnet || "failed"}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-3">differ</dt><dd>{String(ip.differ)}</dd></div>
              {ip.error && <dd className="text-leak">{ip.error}</dd>}
            </dl>
          )}
        </div>
        <div className="panel p-4">
          <div className="label">Bypass check</div>
          <p className="mt-1 text-[13px] text-ink-2">Call <code className="mono">window.fetch</code> on the RPC directly, the way a careless SDK would. The leak guard should catch it.</p>
          <button className="btn btn-sm mt-3" disabled={!!busy} onClick={testBypass}>
            {busy === "bypass" ? "Testing…" : "Try a bypass"}
          </button>
          {bypass && (
            <p className="mt-4 text-[13px]">
              <b className={clsx("mono uppercase", bypass.outcome === "leaked" ? "text-leak" : "text-ok")}>{bypass.outcome}</b> · {bypass.detail}
            </p>
          )}
        </div>
        <div className="panel p-4">
          <div className="label">Latency, 4 real flows</div>
          <p className="mt-1 text-[13px] text-ink-2">Each flow runs once over clearnet and once over the mixnet. The first mixnet request includes tunnel setup.</p>
          <button className="btn btn-sm mt-3" disabled={!!busy} onClick={() => run("lat", async () => setLat(await latencyComparison(env.bscTestnetRpc)))}>
            {busy === "lat" ? "Measuring…" : "Measure latency"}
          </button>
          {lat && (
            <table className="mono mt-4 w-full text-[12px]">
              <thead className="text-ink-3"><tr><th className="text-left font-normal">flow</th><th className="text-right font-normal">clear</th><th className="text-right font-normal">mix</th></tr></thead>
              <tbody>
                {lat.map((r) => (
                  <tr key={r.flow} title={r.error}>
                    <td className="py-0.5">{r.flow.replace("BSC ", "")}</td>
                    <td className="text-right">{r.clearnetMs ?? "–"}</td>
                    <td className={clsx("text-right", r.error && "text-leak")}>{r.mixnetMs ?? "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-[18px] font-semibold">Outbound flow inventory</h2>
            <p className="text-[13px] text-ink-3">
              {counts.mixnet} mixnet · {counts.clearnet} clearnet · {counts.blocked} blocked · live, newest first
            </p>
          </div>
          <div className="flex gap-2">
            <button className="btn btn-sm" onClick={() => void routedFetch(env.bscTestnetRpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_blockNumber", params: [] }), purpose: "manual probe" }).catch((e) => setErr(String(e)))}>
              Send probe
            </button>
            <button className="btn btn-sm" onClick={clearFlows}>Clear</button>
            <button className="btn btn-sm btn-primary" onClick={report}>Export report (.md)</button>
          </div>
        </div>
        <div className="panel mt-4 max-h-[420px] overflow-auto">
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 bg-surface">
              <tr className="border-b border-rule text-left">
                {["time", "host", "purpose", "route", "ms", "note"].map((h) => (
                  <th key={h} className="label px-3 py-2 font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.flows.length === 0 && (
                <tr><td colSpan={6} className="px-3 py-6 text-center text-ink-3">No requests yet. Use any module or send a probe.</td></tr>
              )}
              {s.flows.map((f) => (
                <tr key={f.id} className="border-b border-rule last:border-b-0">
                  <td className="mono px-3 py-1.5 text-ink-3">{new Date(f.at).toLocaleTimeString()}</td>
                  <td className="mono px-3 py-1.5">{f.host}</td>
                  <td className="px-3 py-1.5 text-ink-2">{f.purpose}</td>
                  <td className={clsx("mono px-3 py-1.5 uppercase", f.route === "mixnet" ? "text-ok" : f.route === "blocked" ? "text-pending" : "text-leak")}>{f.route}</td>
                  <td className="mono px-3 py-1.5 text-right">{Math.round(f.ms)}</td>
                  <td className="px-3 py-1.5 text-[12px] text-ink-3">{f.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="text-[18px] font-semibold">Routed through the mixnet</h2>
          <ul className="mono mt-3 space-y-1 text-[13px]">
            {ROUTED_HOSTS.map((h) => <li key={h}>{h}</li>)}
          </ul>
        </div>
        <div>
          <h2 className="text-[18px] font-semibold">Clearnet exceptions</h2>
          <ul className="mt-3 space-y-3 text-[13px]">
            {CLEARNET_EXCEPTIONS.map((c) => (
              <li key={c.host}><span className="mono">{c.host}</span><br /><span className="text-ink-2">{c.reason}</span></li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

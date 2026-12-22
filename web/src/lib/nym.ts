"use client";
// Network-privacy layer (Nym track).
// Every outbound request the app makes goes through `routedFetch`. When mixnet mode is on,
// requests to routed hosts travel through the Nym mixnet via @nymproject/mix-fetch; every
// request (routed or not) is recorded in the flow log that powers the routing report.

export type Route = "mixnet" | "clearnet" | "blocked";

export type Flow = {
  id: number;
  at: number;
  host: string;
  path: string;
  purpose: string;
  route: Route;
  ms: number;
  ok: boolean;
  note?: string;
};

type Listener = () => void;

const MAX_FLOWS = 300;
let flows: Flow[] = [];
let seq = 0;
const listeners = new Set<Listener>();

// Hosts that carry user-linkable traffic and therefore must go through the mixnet.
// Exceptions (kept on clearnet) are listed with a reason in CLEARNET_EXCEPTIONS.
export const ROUTED_HOSTS = [
  "bsc-dataseed.bnbchain.org",
  "bsc-testnet-dataseed.bnbchain.org",
  "relayer.testnet.zama.org",
  "1click.chaindefuser.com",
  "api.hinkal.io",
  "backend.anoma.money",
  "api-v2.0xbow.io",
  "api.ipify.org",
];

export const CLEARNET_EXCEPTIONS: { host: string; reason: string }[] = [
  { host: "same-origin /api/*", reason: "Calls to this app's own server. The server forwards them, so the user's IP never reaches the third party; turn on mixnet mode to also hide it from this server." },
  { host: "validator.nymtech.net", reason: "Mixnet bootstrap: reading the topology has to happen before the tunnel exists." },
  { host: "wss://*.nym gateways", reason: "The mixnet entry hop. This is the tunnel itself." },
  { host: "WalletConnect relay", reason: "Runs inside the wallet SDK's WebSocket. mix-fetch can't route sockets; use an injected wallet to avoid it." },
];

const STORAGE_KEY = "veil:mixnet";
let enabled = typeof window !== "undefined" && window.localStorage.getItem(STORAGE_KEY) === "1";
let strict = true; // block (instead of leak) when the tunnel is down and mixnet mode is on

type MixFetch = (url: string, init?: RequestInit) => Promise<Response>;
let tunnel: Promise<MixFetch> | null = null;
export type TunnelState = "off" | "connecting" | "ready" | "error";
let tunnelState: TunnelState = "off" as TunnelState;
let tunnelError = "";

// useSyncExternalStore needs a stable snapshot: rebuild it only when state changes.
export type NymState = { enabled: boolean; strict: boolean; tunnelState: TunnelState; tunnelError: string; flows: Flow[] };
let snapshot: NymState = { enabled, strict, tunnelState, tunnelError, flows };

function emit() {
  snapshot = { enabled, strict, tunnelState, tunnelError, flows };
  listeners.forEach((l) => l());
}

export function subscribe(l: Listener) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function getState() {
  return snapshot;
}

export function setStrict(v: boolean) {
  strict = v;
  emit();
}

export async function setMixnet(on: boolean) {
  enabled = on;
  if (typeof window !== "undefined") window.localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
  emit();
  if (on) {
    try {
      await ensureTunnel();
    } catch {
      /* state already recorded */
    }
  }
}

export function ensureTunnel(): Promise<MixFetch> {
  if (tunnel) return tunnel;
  tunnelState = "connecting";
  tunnelError = "";
  emit();
  tunnel = (async () => {
    // Dynamic import keeps the multi-MB WASM worker out of the initial bundle.
    const mod = await import("@nymproject/mix-fetch");
    await mod.setupMixTunnel({ disableCoverTraffic: false });
    tunnelState = "ready";
    emit();
    return mod.mixFetch as unknown as MixFetch;
  })().catch((e: unknown) => {
    tunnel = null; // a failed chunk load must not poison later attempts
    tunnelState = "error";
    tunnelError = e instanceof Error ? e.message : String(e);
    emit();
    throw e;
  });
  return tunnel;
}

function record(f: Omit<Flow, "id" | "at">) {
  flows = [{ ...f, id: ++seq, at: Date.now() }, ...flows].slice(0, MAX_FLOWS);
  emit();
}

export function clearFlows() {
  flows = [];
  emit();
}

function hostOf(url: string) {
  try {
    const u = new URL(url, typeof window !== "undefined" ? window.location.href : "http://x");
    return { host: u.host, path: u.pathname, sameOrigin: typeof window !== "undefined" && u.origin === window.location.origin };
  } catch {
    return { host: url, path: "", sameOrigin: false };
  }
}

// A mixnet exit can't reach localhost, so same-origin calls only use the mixnet on a public deploy.
function isLocalHost() {
  if (typeof window === "undefined") return true;
  return /^(localhost|127\.|\[::1\])/.test(window.location.hostname);
}

export function isRoutedHost(host: string) {
  return ROUTED_HOSTS.some((h) => host === h || host.endsWith("." + h));
}

/**
 * Fetch used by every module. `purpose` labels the flow in the routing report.
 * - mixnet mode on + routed host → mixnet (or blocked in strict mode if the tunnel fails)
 * - otherwise → clearnet
 */
export async function routedFetch(
  input: string,
  init?: RequestInit & { purpose?: string; forceRoute?: Route },
): Promise<Response> {
  const { host, path, sameOrigin } = hostOf(input);
  const purpose = init?.purpose ?? "request";
  const wantMix =
    init?.forceRoute === "mixnet" ||
    (init?.forceRoute !== "clearnet" && enabled && (isRoutedHost(host) || (sameOrigin && !isLocalHost())));
  const t0 = performance.now();

  // mix-fetch can't carry this app's HttpOnly session cookie, so signed-in calls to our own API
  // stay on clearnet (same-origin is already a documented exception; the server forwards onward).
  if (wantMix && sameOrigin && init?.credentials === "include" && init?.forceRoute !== "mixnet") {
    const res = await nativeFetch(input, init);
    record({ host, path, purpose, route: "clearnet", ms: performance.now() - t0, ok: res.ok, note: "signed-in call: needs the session cookie, which mix-fetch can't carry" });
    return res;
  }

  if (wantMix) {
    let mf: MixFetch;
    try {
      mf = await ensureTunnel();
    } catch (e) {
      if (strict) {
        record({ host, path, purpose, route: "blocked", ms: 0, ok: false, note: "tunnel unavailable; request blocked to avoid a clearnet leak" });
        throw new Error("Mixnet tunnel unavailable. The request was blocked so it wouldn't go out over clearnet.");
      }
      const res = await nativeFetch(input, init);
      record({ host, path, purpose, route: "clearnet", ms: performance.now() - t0, ok: res.ok, note: "fallback: tunnel unavailable" });
      return res;
    }
    // mix-fetch honours method, headers, body, redirect only.
    const absolute = sameOrigin ? new URL(input, window.location.href).toString() : input;
    const res = await mf(absolute, {
      method: init?.method,
      headers: init?.headers,
      body: init?.body,
      redirect: init?.redirect,
    });
    record({ host, path, purpose, route: "mixnet", ms: performance.now() - t0, ok: res.ok });
    return res;
  }

  const res = await nativeFetch(input, init);
  record({ host, path, purpose, route: "clearnet", ms: performance.now() - t0, ok: res.ok });
  return res;
}

// Captured before the leak guard wraps window.fetch.
const nativeFetch: typeof fetch =
  typeof window !== "undefined" ? window.fetch.bind(window) : (globalThis.fetch as typeof fetch);

let guardInstalled = false;
/**
 * Bypass detection: wraps window.fetch so any code path (including third-party SDKs) that talks
 * to a routed host directly while mixnet mode is on is caught, logged and (in strict mode) blocked.
 */
export function installLeakGuard() {
  if (guardInstalled || typeof window === "undefined") return;
  guardInstalled = true;
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const { host, path } = hostOf(url);
    if (enabled && isRoutedHost(host)) {
      // Prevention: a third-party SDK called window.fetch directly. Send it through the mixnet instead.
      const t0 = performance.now();
      try {
        const mf = await ensureTunnel();
        const req = input instanceof Request ? input : null;
        const res = await mf(url, {
          method: init?.method ?? req?.method,
          headers: init?.headers ?? (req ? Object.fromEntries(req.headers.entries()) : undefined),
          body: init?.body ?? (req && req.method !== "GET" && req.method !== "HEAD" ? await req.clone().text() : undefined),
          redirect: init?.redirect,
        });
        record({ host, path, purpose: "SDK request (rerouted by leak guard)", route: "mixnet", ms: performance.now() - t0, ok: res.ok, note: "direct fetch intercepted and sent via the mixnet" });
        return res;
      } catch (e) {
        if (strict) {
          record({ host, path, purpose: "bypass attempt", route: "blocked", ms: 0, ok: false, note: "tunnel unavailable; leak guard blocked the direct request" });
          throw e instanceof Error ? e : new Error(String(e));
        }
        record({ host, path, purpose: "bypass detected", route: "clearnet", ms: 0, ok: true, note: "tunnel unavailable; request went out over clearnet" });
      }
    }
    return original(input, init);
  };
}

/** viem-compatible fetch for JSON-RPC transports. */
export const rpcFetch = (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
  return routedFetch(url, { ...init, purpose: "JSON-RPC" });
};

// ---------- routing report ----------

export const ECHO_URL = "https://api.ipify.org?format=json";

export async function sourceIpCheck() {
  const read = async (route: Route) => {
    const r = await routedFetch(ECHO_URL, { purpose: `echo IP (${route})`, forceRoute: route });
    const j = (await r.json()) as { ip: string };
    return j.ip;
  };
  const direct = await read("clearnet");
  let viaMixnet = "";
  let error = "";
  try {
    viaMixnet = await read("mixnet");
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  return { direct, viaMixnet, differ: !!viaMixnet && viaMixnet !== direct, error };
}

export type LatencyRow = { flow: string; clearnetMs: number | null; mixnetMs: number | null; error?: string };

export async function latencyComparison(rpcUrl: string): Promise<LatencyRow[]> {
  const rpc = (method: string, params: unknown[] = []) => ({
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const cases: { flow: string; url: string; init: RequestInit }[] = [
    { flow: "BSC eth_blockNumber", url: rpcUrl, init: rpc("eth_blockNumber") },
    { flow: "BSC eth_gasPrice", url: rpcUrl, init: rpc("eth_gasPrice") },
    { flow: "BSC eth_getBalance", url: rpcUrl, init: rpc("eth_getBalance", ["0x0000000000000000000000000000000000001004", "latest"]) },
    { flow: "NEAR Intents token list", url: "https://1click.chaindefuser.com/v0/tokens", init: { method: "GET" } },
  ];
  const time = async (url: string, init: RequestInit, route: Route, flow: string) => {
    const t0 = performance.now();
    const r = await routedFetch(url, { ...init, purpose: `latency: ${flow}`, forceRoute: route });
    await r.text();
    return Math.round(performance.now() - t0);
  };
  const rows: LatencyRow[] = [];
  for (const c of cases) {
    const row: LatencyRow = { flow: c.flow, clearnetMs: null, mixnetMs: null };
    try {
      row.clearnetMs = await time(c.url, c.init, "clearnet", c.flow);
      row.mixnetMs = await time(c.url, c.init, "mixnet", c.flow);
    } catch (e) {
      row.error = e instanceof Error ? e.message : String(e);
    }
    rows.push(row);
  }
  return rows;
}

import "server-only";
// NEAR Intents 1Click API (server side, keeps the partner key off the client).
// Docs: https://docs.near-intents.org  — OpenAPI: https://1click.chaindefuser.com/docs/v0/openapi.yaml

export const ONECLICK_BASE = process.env.ONECLICK_BASE_URL ?? "https://1click.chaindefuser.com";

function headers(): HeadersInit {
  const h: Record<string, string> = { "content-type": "application/json", accept: "application/json" };
  if (process.env.ONECLICK_API_KEY) h["X-API-Key"] = process.env.ONECLICK_API_KEY;
  if (process.env.ONECLICK_JWT) h["Authorization"] = `Bearer ${process.env.ONECLICK_JWT}`;
  return h;
}

export type OneClickToken = {
  assetId: string;
  decimals: number;
  blockchain: string;
  symbol: string;
  price: number;
  priceUpdatedAt: string;
  contractAddress?: string;
};

export type Confidentiality = "public" | "basic" | "advanced";

export type QuoteInput = {
  dry: boolean;
  originAsset: string;
  destinationAsset: string;
  amount: string; // base units
  recipient: string;
  refundTo: string;
  slippageBps?: number;
  confidentiality?: Confidentiality;
  swapType?: "EXACT_INPUT" | "EXACT_OUTPUT";
};

let tokenCache: { at: number; tokens: OneClickToken[] } | null = null;

export async function getTokens(): Promise<OneClickToken[]> {
  if (tokenCache && Date.now() - tokenCache.at < 5 * 60_000) return tokenCache.tokens;
  const r = await fetch(`${ONECLICK_BASE}/v0/tokens`, { headers: headers(), cache: "no-store" });
  if (!r.ok) throw new Error(`1Click /v0/tokens ${r.status}`);
  // Drop legacy bridge representations (e.g. "USDT(DEPRECATED)"); keep only current routes.
  const tokens = ((await r.json()) as OneClickToken[]).filter((t) => !/DEPRECATED/i.test(t.symbol));
  tokenCache = { at: Date.now(), tokens };
  return tokens;
}

export async function getQuote(q: QuoteInput) {
  const body: Record<string, unknown> = {
    dry: q.dry,
    swapType: q.swapType ?? "EXACT_INPUT",
    slippageTolerance: q.slippageBps ?? 100,
    originAsset: q.originAsset,
    depositType: "ORIGIN_CHAIN",
    destinationAsset: q.destinationAsset,
    amount: q.amount,
    refundTo: q.refundTo,
    refundType: "ORIGIN_CHAIN",
    recipient: q.recipient,
    recipientType: "DESTINATION_CHAIN",
    deadline: new Date(Date.now() + 60 * 60_000).toISOString(),
  };
  // Confidential Intents: settle on the NEAR private shard. Deposit and payout legs stay public.
  if (q.confidentiality && q.confidentiality !== "public") body.confidentiality = q.confidentiality;
  if (process.env.ONECLICK_REFERRAL) body.referral = process.env.ONECLICK_REFERRAL;

  const r = await fetch(`${ONECLICK_BASE}/v0/quote`, { method: "POST", headers: headers(), body: JSON.stringify(body), cache: "no-store" });
  const text = await r.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = { message: text };
  }
  return { ok: r.ok, status: r.status, data: json };
}

export async function getStatus(depositAddress: string, depositMemo?: string) {
  const u = new URL(`${ONECLICK_BASE}/v0/status`);
  u.searchParams.set("depositAddress", depositAddress);
  if (depositMemo) u.searchParams.set("depositMemo", depositMemo);
  const r = await fetch(u, { headers: headers(), cache: "no-store" });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
}

export async function submitDepositTx(txHash: string, depositAddress: string) {
  const r = await fetch(`${ONECLICK_BASE}/v0/deposit/submit`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ txHash, depositAddress }),
    cache: "no-store",
  });
  return { ok: r.ok, status: r.status, data: await r.json().catch(() => ({})) };
}

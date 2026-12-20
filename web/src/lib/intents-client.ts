"use client";
import { routedFetch } from "./nym";

export type Token = { assetId: string; decimals: number; blockchain: string; symbol: string; price: number; contractAddress?: string };

export type Quote = {
  correlationId?: string;
  quote?: {
    depositAddress?: string;
    depositMemo?: string;
    amountIn: string;
    amountInFormatted: string;
    amountInUsd?: string;
    amountOut: string;
    amountOutFormatted: string;
    amountOutUsd?: string;
    minAmountOut?: string;
    deadline?: string;
    timeEstimate?: number;
  };
  message?: string;
  error?: unknown;
};

export async function fetchTokens(chains: string[]): Promise<Token[]> {
  const r = await routedFetch(`/api/intents/tokens?chains=${chains.join(",")}`, { purpose: "NEAR Intents tokens" });
  const d = (await r.json()) as { tokens: Token[]; error?: string };
  if (d.error) throw new Error(d.error);
  return d.tokens.sort((a, b) => a.symbol.localeCompare(b.symbol));
}

export async function requestQuote(body: {
  dry: boolean;
  originAsset: string;
  destinationAsset: string;
  amount: string;
  recipient: string;
  refundTo: string;
  confidentiality: "public" | "basic" | "advanced";
  slippageBps?: number;
}): Promise<Quote> {
  const r = await routedFetch("/api/intents/quote", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    purpose: body.dry ? "NEAR Intents dry quote" : "NEAR Intents quote",
  });
  const d = (await r.json()) as Quote & { error?: unknown; message?: string };
  if (!r.ok) {
    const msg = typeof d.error === "string" ? d.error : d.message ?? JSON.stringify(d.error ?? d);
    throw new Error(msg);
  }
  return d;
}

export async function submitDeposit(txHash: string, depositAddress: string) {
  await routedFetch("/api/intents/submit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ txHash, depositAddress }),
    purpose: "NEAR Intents submit deposit",
  });
}

export type SwapStatus = "KNOWN_DEPOSIT_TX" | "PENDING_DEPOSIT" | "INCOMPLETE_DEPOSIT" | "PROCESSING" | "SUCCESS" | "REFUNDED" | "FAILED";

export async function fetchStatus(depositAddress: string, memo?: string): Promise<{ status?: SwapStatus; [k: string]: unknown }> {
  const u = `/api/intents/status?depositAddress=${encodeURIComponent(depositAddress)}${memo ? `&depositMemo=${encodeURIComponent(memo)}` : ""}`;
  const r = await routedFetch(u, { purpose: "NEAR Intents status" });
  return r.json();
}

export function toBaseUnits(amount: string, decimals: number): string {
  const [w, f = ""] = amount.trim().split(".");
  if (!/^\d*$/.test(w) || !/^\d*$/.test(f)) throw new Error("Invalid amount");
  const frac = (f + "0".repeat(decimals)).slice(0, decimals);
  const v = BigInt((w || "0") + frac);
  if (v <= 0n) throw new Error("Amount must be greater than zero");
  return v.toString();
}

/** BSC side of a 1Click asset, if the asset lives on BSC. */
export function bscTokenAddress(t: Token): `0x${string}` | "native" | null {
  if (t.blockchain !== "bsc") return null;
  if (t.contractAddress && /^0x[0-9a-fA-F]{40}$/.test(t.contractAddress)) return t.contractAddress as `0x${string}`;
  return "native";
}

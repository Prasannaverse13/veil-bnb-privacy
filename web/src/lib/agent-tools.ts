import "server-only";
import { getQuote, getTokens } from "./intents-server";

// Rails the agent can choose between. The agent never signs anything: it proposes an action,
// the user reviews the exposure table and signs in their own wallet.
export const RAILS = {
  zama_fhe: {
    name: "Zama FHE (BSC testnet)",
    hides: ["amounts", "balances", "salaries", "bids"],
    public: ["sender address", "recipient address", "that a transfer happened"],
    decrypt: "Only the holder, plus any address the contract explicitly allows (e.g. an auditor).",
    route: "/app/payroll",
  },
  hinkal: {
    name: "Hinkal shielded pool (BNB mainnet)",
    hides: ["link between deposit and withdrawal", "sender of private transfers", "amounts inside the pool"],
    public: ["deposit address and amount", "withdrawal recipient and amount"],
    decrypt: "Only the owner's viewing key; a read-only nullifying key can be shared with an auditor.",
    route: "/app/shield?rail=hinkal",
  },
  privacy_pools: {
    name: "Privacy Pools v2 (BNB)",
    hides: ["deposit ↔ withdrawal link", "internal transfers"],
    public: ["deposit", "withdrawal", "association-set membership proof (proves funds are not from a flagged set)"],
    decrypt: "Owner only. Compliance comes from association-set proofs, not from disclosure.",
    route: "/app/shield?rail=privacy-pools",
  },
  anoma_pay: {
    name: "AnomaPay shielded transfers (BNB Smart Chain)",
    hides: ["amount", "sender", "receiver inside the pool"],
    public: ["mint (deposit) and burn (withdraw) legs", "total pool balance"],
    decrypt: "Owner's keyring only.",
    route: "/app/shield?rail=anoma",
  },
  near_confidential: {
    name: "NEAR Confidential Intents",
    hides: ["the swap itself, which settles on NEAR's private shard"],
    public: ["the deposit leg and the payout leg (often linkable by amount and timing)"],
    decrypt: "Solver network sees the order; no onchain link between legs is published.",
    route: "/app/swap",
  },
  zcash: {
    name: "Zcash shielded (NoirWallet) → BNB via NEAR Intents",
    hides: ["ZEC sender, amount and memo when the source is a shielded address"],
    public: ["the BNB-side payout"],
    decrypt: "Zcash viewing key holder.",
    route: "/app/zec",
  },
  nym: {
    name: "Nym mixnet (network layer)",
    hides: ["your IP address and request timing from RPC providers and APIs"],
    public: ["everything onchain is unchanged; this protects metadata only"],
    decrypt: "n/a",
    route: "/app/network",
  },
} as const;

export type RailId = keyof typeof RAILS;

export type ToolDef = { name: string; description: string; parameters: Record<string, unknown> };

export const tools: ToolDef[] = [
  {
    name: "list_assets",
    description:
      "List assets supported by NEAR Intents 1Click on given blockchains (e.g. 'bsc', 'zec', 'near', 'eth'). Use it before quoting so you have exact assetIds and decimals.",
    parameters: {
      type: "object",
      properties: { chains: { type: "array", items: { type: "string" }, description: "blockchain ids, e.g. ['bsc','zec']" } },
      required: ["chains"],
      additionalProperties: false,
    },
  },
  {
    name: "quote_swap",
    description:
      "Get an indicative (dry) cross-chain swap quote from NEAR Intents 1Click. amount is in the origin asset's base units (integer string). confidentiality 'basic' or 'advanced' settles on the NEAR private shard.",
    parameters: {
      type: "object",
      properties: {
        originAsset: { type: "string" },
        destinationAsset: { type: "string" },
        amount: { type: "string", description: "integer string, base units" },
        recipient: { type: "string" },
        refundTo: { type: "string" },
        confidentiality: { type: "string", enum: ["public", "basic", "advanced"] },
      },
      required: ["originAsset", "destinationAsset", "amount", "recipient", "refundTo", "confidentiality"],
      additionalProperties: false,
    },
  },
  {
    name: "compare_rails",
    description: "Return what each privacy rail hides, what stays public and who can decrypt. Use it to justify a recommendation.",
    parameters: {
      type: "object",
      properties: { rails: { type: "array", items: { type: "string", enum: Object.keys(RAILS) } } },
      required: ["rails"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_action",
    description:
      "Propose ONE concrete action for the user to review and sign in their wallet. Never claim it was executed. Include an honest exposure summary.",
    parameters: {
      type: "object",
      properties: {
        rail: { type: "string", enum: Object.keys(RAILS) },
        kind: { type: "string", enum: ["private_transfer", "shield", "unshield", "swap", "payroll_add", "payroll_run", "sealed_bid", "enable_mixnet"] },
        title: { type: "string" },
        params: {
          type: "object",
          properties: {
            token: { type: "string" },
            amount: { type: "string" },
            recipient: { type: "string" },
            memo: { type: "string" },
          },
          required: ["token", "amount", "recipient", "memo"],
          additionalProperties: false,
        },
        hidden: { type: "array", items: { type: "string" } },
        visible: { type: "array", items: { type: "string" } },
      },
      required: ["rail", "kind", "title", "params", "hidden", "visible"],
      additionalProperties: false,
    },
  },
];

export type ProposedAction = {
  rail: RailId;
  kind: string;
  title: string;
  params: { token: string; amount: string; recipient: string; memo: string };
  hidden: string[];
  visible: string[];
  route: string;
};

export async function runTool(
  name: string,
  input: Record<string, unknown>,
  actions: ProposedAction[],
): Promise<string> {
  switch (name) {
    case "list_assets": {
      const chains = (input.chains as string[]) ?? [];
      const tokens = (await getTokens()).filter((t) => chains.includes(t.blockchain));
      return JSON.stringify(tokens.slice(0, 30).map((t) => ({ assetId: t.assetId, symbol: t.symbol, chain: t.blockchain, decimals: t.decimals, priceUsd: t.price })));
    }
    case "quote_swap": {
      if (!process.env.ONECLICK_API_KEY && !process.env.ONECLICK_JWT) {
        return JSON.stringify({ error: "Quotes need ONECLICK_API_KEY on the server. Tell the user it is not configured." });
      }
      const r = await getQuote({
        dry: true,
        originAsset: String(input.originAsset),
        destinationAsset: String(input.destinationAsset),
        amount: String(input.amount),
        recipient: String(input.recipient),
        refundTo: String(input.refundTo),
        confidentiality: input.confidentiality as "public" | "basic" | "advanced",
      });
      return JSON.stringify(r.data).slice(0, 6000);
    }
    case "compare_rails": {
      const ids = (input.rails as RailId[]).filter((r) => r in RAILS);
      return JSON.stringify(Object.fromEntries(ids.map((id) => [id, RAILS[id]])));
    }
    case "propose_action": {
      const rail = input.rail as RailId;
      const a: ProposedAction = { ...(input as Omit<ProposedAction, "route">), route: RAILS[rail]?.route ?? "/app" };
      actions.push(a);
      return JSON.stringify({ ok: true, note: "Shown to the user as a review card. They sign it themselves." });
    }
    default:
      return JSON.stringify({ error: `unknown tool ${name}` });
  }
}

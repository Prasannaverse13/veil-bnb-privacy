import OpenAI from "openai";
import { z } from "zod";
import { getSession } from "@/lib/session";
import { runTool, tools, type ProposedAction } from "@/lib/agent-tools";

export const maxDuration = 120;

// Cost controls. All overridable in .env.local.
// A small model is plenty for routing + tool calls; set OPENAI_MODEL to upgrade.
const MODEL = process.env.OPENAI_MODEL || "gpt-5.4-mini";
const MAX_STEPS = Number(process.env.AGENT_MAX_STEPS || 4); // model calls per request
const MAX_OUTPUT_TOKENS = Number(process.env.AGENT_MAX_OUTPUT_TOKENS || 1500); // per model call, incl. reasoning
const HISTORY_TURNS = 8; // only the latest messages are sent
const MAX_MSG_CHARS = 2000;
const MAX_TOOL_CHARS = 4000;
const PER_WALLET_PER_HOUR = Number(process.env.AGENT_PER_WALLET_PER_HOUR || 20);
const DAILY_CAP = Number(process.env.AGENT_DAILY_CAP || 200); // all users, requests per UTC day
const isReasoning = /^(gpt-5|o\d)/.test(MODEL);

// In-memory limits: reset on server restart, which is fine for a single demo server.
const walletHits = new Map<string, number[]>();
let day = "";
let dayCount = 0;
function overLimit(addr: string): string | null {
  const now = Date.now();
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; dayCount = 0; }
  if (dayCount >= DAILY_CAP) return "The agent hit its daily usage cap. Try again tomorrow.";
  const hits = (walletHits.get(addr) ?? []).filter((t) => now - t < 3_600_000);
  if (hits.length >= PER_WALLET_PER_HOUR) return "You've hit the hourly limit for the agent. Try again later.";
  hits.push(now);
  walletHits.set(addr, hits);
  dayCount++;
  return null;
}

const SYSTEM = `You are Veil Agent, a privacy concierge for BNB Chain users.
You help a signed-in user move value privately: shielded transfers, confidential payroll, private swaps (including ZEC), sealed-bid launches, and network-level privacy (Nym mixnet).

How you work:
- Pick the rail that fits the user's goal and say why in one or two sentences, citing what it hides and what stays public (use compare_rails).
- For swaps, call list_assets to get exact assetIds, then quote_swap. Amounts to quote_swap are integer base units.
- Finish with propose_action when the user wants to do something. You cannot sign or send transactions; the user reviews and signs in their wallet.
- Be honest about limits: deposits and withdrawals of shielded pools are public; NEAR confidential swaps keep public deposit and payout legs; the mixnet protects network metadata, not onchain data; Zama FHE hides amounts but not addresses.
- Never invent addresses, balances, transaction hashes or quotes. If a tool fails or is not configured, say so.
- Keep replies short and concrete.`;

const Body = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().max(8000) }))
    .min(1)
    .max(40),
});

const openaiTools: OpenAI.Chat.Completions.ChatCompletionTool[] = tools.map((t) => ({
  type: "function",
  function: { name: t.name, description: t.description, parameters: t.parameters },
}));

export async function POST(req: Request) {
  const session = await getSession();
  if (!session.address) {
    return Response.json({ error: "Sign in with your wallet to use the agent." }, { status: 401 });
  }
  if (!process.env.OPENAI_API_KEY) {
    return Response.json({ error: "The agent isn't configured: add OPENAI_API_KEY to web/.env.local and restart the server." }, { status: 503 });
  }
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad request" }, { status: 400 });
  const limited = overLimit(session.address.toLowerCase());
  if (limited) return Response.json({ error: limited }, { status: 429 });

  const client = new OpenAI(); // reads OPENAI_API_KEY
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM },
    { role: "system", content: `Signed-in wallet: ${session.address} (chain ${session.chainId ?? "unknown"}).` },
    ...parsed.data.messages.slice(-HISTORY_TURNS).map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MSG_CHARS) })),
  ];
  const actions: ProposedAction[] = [];
  const trace: { tool: string; ok: boolean }[] = [];
  const usage = { input: 0, cached: 0, output: 0 };
  const logUsage = () =>
    console.log(`[agent] ${MODEL} ${session.address} in=${usage.input} cached=${usage.cached} out=${usage.output} day=${dayCount}/${DAILY_CAP}`);

  try {
    for (let step = 0; step < MAX_STEPS; step++) {
      const completion = await client.chat.completions.create({
        model: MODEL,
        messages,
        tools: openaiTools,
        tool_choice: "auto",
        max_completion_tokens: MAX_OUTPUT_TOKENS,
        ...(isReasoning ? { reasoning_effort: "none" as const } : {}),
      });
      usage.input += completion.usage?.prompt_tokens ?? 0;
      usage.cached += completion.usage?.prompt_tokens_details?.cached_tokens ?? 0;
      usage.output += completion.usage?.completion_tokens ?? 0;
      const choice = completion.choices[0];
      const msg = choice.message;
      messages.push(msg);

      const calls = (msg.tool_calls ?? []).filter((c) => c.type === "function");
      if (calls.length === 0) {
        logUsage();
        if (choice.finish_reason === "length" && !msg.content) {
          return Response.json({ reply: "That needed a longer answer than the cost limit allows. Try a narrower question.", actions, trace });
        }
        if (msg.refusal) return Response.json({ reply: msg.refusal, actions, trace });
        return Response.json({ reply: (msg.content ?? "").trim(), actions, trace });
      }

      // Run every tool call from this turn, then send all results back together.
      const results = await Promise.all(
        calls.map(async (c) => {
          let out: string;
          try {
            const args = JSON.parse(c.function.arguments || "{}") as Record<string, unknown>;
            out = await runTool(c.function.name, args, actions);
            trace.push({ tool: c.function.name, ok: true });
          } catch (e) {
            trace.push({ tool: c.function.name, ok: false });
            out = JSON.stringify({ error: e instanceof Error ? e.message : "tool failed" });
          }
          return { role: "tool" as const, tool_call_id: c.id, content: out.slice(0, MAX_TOOL_CHARS) };
        }),
      );
      messages.push(...results);
    }
    logUsage();
    return Response.json({ reply: "I ran out of steps before finishing. Try a narrower request.", actions, trace });
  } catch (e) {
    if (e instanceof OpenAI.AuthenticationError) {
      return Response.json({ error: "OpenAI rejected the API key. Check OPENAI_API_KEY in web/.env.local." }, { status: 503 });
    }
    if (e instanceof OpenAI.NotFoundError) {
      return Response.json({ error: `Model "${MODEL}" isn't available to this key. Set OPENAI_MODEL in web/.env.local.` }, { status: 503 });
    }
    if (e instanceof OpenAI.RateLimitError) {
      return Response.json({ error: "Rate limited by OpenAI. Try again in a moment." }, { status: 429 });
    }
    if (e instanceof OpenAI.APIError) {
      return Response.json({ error: `OpenAI API error ${e.status ?? ""}: ${e.message}`.trim() }, { status: 502 });
    }
    return Response.json({ error: e instanceof Error ? e.message : "agent failed" }, { status: 500 });
  }
}

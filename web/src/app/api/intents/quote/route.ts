import { z } from "zod";
import { getQuote } from "@/lib/intents-server";

const Body = z.object({
  dry: z.boolean(),
  originAsset: z.string().min(3),
  destinationAsset: z.string().min(3),
  amount: z.string().regex(/^\d+$/),
  recipient: z.string().min(3),
  refundTo: z.string().min(3),
  slippageBps: z.number().int().min(1).max(5000).optional(),
  confidentiality: z.enum(["public", "basic", "advanced"]).optional(),
});

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues }, { status: 400 });
  if (!process.env.ONECLICK_API_KEY && !process.env.ONECLICK_JWT && !parsed.data.dry) {
    return Response.json({ error: "Set ONECLICK_API_KEY on the server to request live quotes." }, { status: 503 });
  }
  const r = await getQuote(parsed.data);
  return Response.json(r.data, { status: r.status });
}

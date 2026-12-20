import { z } from "zod";
import { submitDepositTx } from "@/lib/intents-server";

const Body = z.object({ txHash: z.string().min(10), depositAddress: z.string().min(3) });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad request" }, { status: 400 });
  const r = await submitDepositTx(parsed.data.txHash, parsed.data.depositAddress);
  return Response.json(r.data, { status: r.status });
}

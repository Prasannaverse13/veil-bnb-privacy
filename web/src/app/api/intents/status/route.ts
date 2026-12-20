import { getStatus } from "@/lib/intents-server";

export async function GET(req: Request) {
  const u = new URL(req.url);
  const depositAddress = u.searchParams.get("depositAddress");
  if (!depositAddress) return Response.json({ error: "depositAddress required" }, { status: 400 });
  const r = await getStatus(depositAddress, u.searchParams.get("depositMemo") ?? undefined);
  return Response.json(r.data, { status: r.status });
}

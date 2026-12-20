import { getTokens } from "@/lib/intents-server";

export async function GET(req: Request) {
  const chains = new URL(req.url).searchParams.get("chains")?.split(",").filter(Boolean);
  try {
    const all = await getTokens();
    const live = all.filter((t) => !/DEPRECATED/i.test(t.symbol));
    const tokens = chains?.length ? live.filter((t) => chains.includes(t.blockchain)) : live;
    return Response.json({ tokens });
  } catch (e) {
    return Response.json({ tokens: [], error: e instanceof Error ? e.message : "failed" }, { status: 502 });
  }
}

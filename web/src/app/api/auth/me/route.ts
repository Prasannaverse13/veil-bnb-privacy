import { getSession } from "@/lib/session";

export async function GET() {
  const s = await getSession();
  return Response.json(
    { address: s.address ?? null, chainId: s.chainId ?? null, issuedAt: s.issuedAt ?? null },
    { headers: { "cache-control": "no-store" } },
  );
}

import { SiweMessage } from "siwe";
import { z } from "zod";
import { getSession } from "@/lib/session";

const Body = z.object({ message: z.string().min(1), signature: z.string().regex(/^0x[0-9a-fA-F]+$/) });

export async function POST(req: Request) {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "bad request" }, { status: 400 });

  const session = await getSession();
  if (!session.nonce) return Response.json({ ok: false, error: "no nonce; request /api/auth/nonce first" }, { status: 422 });

  try {
    const msg = new SiweMessage(parsed.data.message);
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "";
    const { data } = await msg.verify({ signature: parsed.data.signature, nonce: session.nonce, domain: host });
    session.address = data.address as `0x${string}`;
    session.chainId = data.chainId;
    session.issuedAt = new Date().toISOString();
    session.nonce = undefined; // single use
    await session.save();
    return Response.json({ ok: true, address: data.address });
  } catch (e) {
    session.nonce = undefined;
    await session.save();
    return Response.json({ ok: false, error: e instanceof Error ? e.message : "verification failed" }, { status: 401 });
  }
}

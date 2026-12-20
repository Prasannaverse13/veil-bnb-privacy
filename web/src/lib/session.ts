import "server-only";
import { getIronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";

export type SessionData = {
  nonce?: string;
  address?: `0x${string}`;
  chainId?: number;
  issuedAt?: string;
};

const secret = process.env.SESSION_SECRET;
if (!secret && process.env.NODE_ENV === "production") {
  throw new Error("SESSION_SECRET must be set (32+ characters) in production.");
}

export const sessionOptions: SessionOptions = {
  // Development fallback only; production refuses to start without SESSION_SECRET.
  password: secret ?? "veil-dev-only-session-secret-change-me-0000",
  cookieName: "veil_session",
  cookieOptions: {
    secure: process.env.NODE_ENV === "production",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 60 * 60 * 24,
  },
};

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions);
}

export async function requireAddress() {
  const s = await getSession();
  return s.address ?? null;
}

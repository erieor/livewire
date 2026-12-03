import { createHmac } from "crypto";
import { getAuth } from "@/auth";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/runtime-token. Only works when auth is enabled and the visitor is
 * signed in. Returns a 5-minute HMAC-signed actor token (signed with AUTH_SECRET,
 * verified by the runtime). When auth is off: 404 JSON, nothing is required.
 */
export async function GET() {
  const a = getAuth();
  if (!a) return Response.json({ enabled: false, error: "Authentication is not configured" }, { status: 404 });
  const session = await a.auth();
  const u = session?.user as { githubId?: string; githubLogin?: string } | undefined;
  if (!u?.githubId || !u.githubLogin) return Response.json({ error: "Not signed in" }, { status: 401 });
  const expiresAt = Date.now() + 5 * 60_000;
  const body = Buffer.from(JSON.stringify({ id: u.githubId, login: u.githubLogin, exp: expiresAt })).toString("base64url");
  const sig = createHmac("sha256", process.env["AUTH_SECRET"] as string).update(body).digest("base64url");
  return Response.json({ token: `${body}.${sig}`, expiresAt });
}

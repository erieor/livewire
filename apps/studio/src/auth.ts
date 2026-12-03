import NextAuth from "next-auth";
import GitHub from "next-auth/providers/github";
import { isAuthEnabled } from "@/lib/authConfig";

/**
 * Auth.js handlers, built only when AUTH_SECRET, AUTH_GITHUB_ID and
 * AUTH_GITHUB_SECRET are all set (read by Auth.js from the environment).
 * Returns null when auth is off.
 */
let cached: ReturnType<typeof NextAuth> | null | undefined;

export function getAuth() {
  if (cached !== undefined) return cached;
  cached = isAuthEnabled()
    ? NextAuth({ providers: [GitHub], session: { strategy: "jwt" }, trustHost: true })
    : null;
  return cached;
}

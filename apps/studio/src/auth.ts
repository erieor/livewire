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
    ? NextAuth({
        providers: [GitHub],
        session: { strategy: "jwt" },
        trustHost: true,
        callbacks: {
          // Keep the GitHub numeric id + login so the runtime can authorize by them.
          jwt({ token, profile }) {
            if (profile) {
              const p = profile as { id?: number | string; login?: string };
              if (p.id !== undefined) token["githubId"] = String(p.id);
              if (typeof p.login === "string") token["githubLogin"] = p.login;
            }
            return token;
          },
          session({ session, token }) {
            const u = session.user as unknown as Record<string, unknown>;
            if (typeof token["githubId"] === "string") u["githubId"] = token["githubId"];
            if (typeof token["githubLogin"] === "string") u["githubLogin"] = token["githubLogin"];
            return session;
          },
        },
      })
    : null;
  return cached;
}

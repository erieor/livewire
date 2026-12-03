/**
 * Optional authorization. Everything here is a no-op while auth is off
 * (AUTH_SECRET, AUTH_GITHUB_ID, AUTH_GITHUB_SECRET not all set).
 *
 * The studio (Auth.js) mints a short-lived HMAC-signed actor token for the
 * signed-in GitHub user (`/api/auth/runtime-token`). The runtime verifies it
 * with the same AUTH_SECRET. No OAuth credentials are handled here.
 */
import { createHmac, timingSafeEqual } from "crypto";

export type Role = "owner" | "editor" | "viewer";
export type Need = "read" | "write" | "admin";

export interface Actor {
  /** GitHub numeric id as a string. */
  id: string;
  login: string;
}

export interface Collaborator {
  /** "login:<lowercase>" or "id:<number>" */
  principal: string;
  role: Role;
}

export function isAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return ["AUTH_SECRET", "AUTH_GITHUB_ID", "AUTH_GITHUB_SECRET"].every((k) => (env[k] ?? "").trim() !== "");
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sign = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest();

export function mintActorToken(secret: string, actor: Actor, ttlMs = 5 * 60_000, now = Date.now()): string {
  const body = b64u(JSON.stringify({ id: actor.id, login: actor.login, exp: now + ttlMs }));
  return `${body}.${b64u(sign(secret, body))}`;
}

export function verifyActorToken(secret: string, token: string, now = Date.now()): Actor | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = sign(secret, body);
  const got = Buffer.from(sig, "base64url");
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { id?: unknown; login?: unknown; exp?: unknown };
    if (typeof p.id !== "string" || typeof p.login !== "string" || typeof p.exp !== "number" || p.exp < now) return null;
    return { id: p.id, login: p.login };
  } catch {
    return null;
  }
}

/** Actor from `Authorization: Bearer <token>`; null when auth is off or the token is bad. */
export function actorFromHeader(header: string | undefined, env: NodeJS.ProcessEnv = process.env): Actor | null {
  if (!isAuthEnabled(env)) return null;
  const m = /^Bearer\s+(.+)$/i.exec(header ?? "");
  return m ? verifyActorToken(env["AUTH_SECRET"] as string, m[1] as string) : null;
}

export function principalsOf(actor: Actor): string[] {
  return [`login:${actor.login.toLowerCase()}`, `id:${actor.id}`];
}

/**
 * Role of an actor on a document. A document with no owner is open to all
 * (documents created while auth was off), so it behaves as "owner" for everyone.
 */
export function roleFor(actor: Actor | null, ownerId: string | null, collabs: readonly Collaborator[]): Role | null {
  if (!ownerId) return "owner";
  if (!actor) return null;
  if (actor.id === ownerId) return "owner";
  const mine = new Set(principalsOf(actor));
  let best: Role | null = null;
  for (const c of collabs) {
    if (!mine.has(c.principal)) continue;
    if (c.role === "editor") return "editor";
    best = "viewer";
  }
  return best;
}

export function can(role: Role | null, need: Need): boolean {
  if (!role) return false;
  if (need === "read") return true;
  if (need === "write") return role === "owner" || role === "editor";
  return role === "owner";
}

/** Parse an invite target: a GitHub login or a numeric id. */
export function parsePrincipal(input: { login?: unknown; githubId?: unknown }): string | null {
  if (typeof input.login === "string" && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(input.login.trim())) {
    return `login:${input.login.trim().toLowerCase()}`;
  }
  const id = typeof input.githubId === "number" ? String(input.githubId) : input.githubId;
  if (typeof id === "string" && /^[0-9]{1,15}$/.test(id)) return `id:${id}`;
  return null;
}

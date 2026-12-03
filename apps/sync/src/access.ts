/**
 * Optional role enforcement for Yjs rooms.
 *
 * Auth is ON only when AUTH_SECRET, AUTH_GITHUB_ID and AUTH_GITHUB_SECRET are all
 * non-empty (same rule as the studio and runtime). While off, nothing here is
 * consulted: every client may join and write, no token needed.
 *
 * When on, the studio sends the short-lived HMAC actor token (the same one the
 * runtime verifies) as the `token` query parameter. This service verifies the
 * signature and expiry, then asks the runtime (`GET /documents/:id/access`) for the
 * role, so collaborator and owner data stay in one place. If the runtime cannot
 * be reached the connection is refused (fail closed).
 *
 * owner/editor: read + write. viewer: read only (may receive updates and send
 * awareness, but sync step 2 / update messages are dropped). Anyone else: refused.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import * as decoding from "lib0/decoding";

export type Role = "owner" | "editor" | "viewer";

export function isAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return ["AUTH_SECRET", "AUTH_GITHUB_ID", "AUTH_GITHUB_SECRET"].every((k) => (env[k] ?? "").trim() !== "");
}

export function verifyActorToken(secret: string, token: string, now = Date.now()): { id: string; login: string } | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const want = createHmac("sha256", secret).update(body).digest();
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

/** "doc:<id>" -> "<id>"; other room names have no document. */
export function docIdOfRoom(room: string): string | null {
  return room.startsWith("doc:") && room.length > 4 ? room.slice(4) : null;
}

export type Decision =
  | { ok: true; role: Role | "open"; canWrite: boolean }
  | { ok: false; code: 4401 | 4403 | 4404 | 4503; reason: string };

export type RoleFetcher = (docId: string, token: string | null) => Promise<{ status: number; role: Role | null }>;

/** Fetch the caller's role from the runtime. */
export function runtimeRoleFetcher(runtimeUrl: string): RoleFetcher {
  return async (docId, token) => {
    const res = await fetch(`${runtimeUrl.replace(/\/$/, "")}/documents/${encodeURIComponent(docId)}/access`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      signal: AbortSignal.timeout(5000),
    });
    let role: Role | null = null;
    try {
      const j = (await res.json()) as { role?: Role | null };
      role = j.role ?? null;
    } catch {
      /* no body */
    }
    return { status: res.status, role };
  };
}

/** Decide whether (and how) a connection may use a room. */
export async function decideAccess(
  room: string,
  token: string | null,
  fetchRole: RoleFetcher,
  env: NodeJS.ProcessEnv = process.env,
  now = Date.now()
): Promise<Decision> {
  if (!isAuthEnabled(env)) return { ok: true, role: "open", canWrite: true };
  const docId = docIdOfRoom(room);
  if (!docId) return { ok: false, code: 4404, reason: "Only saved document rooms (doc:<id>) are available while auth is on" };
  if (token && !verifyActorToken(env["AUTH_SECRET"] as string, token, now)) {
    return { ok: false, code: 4401, reason: "Invalid or expired token" };
  }
  try {
    const r = await fetchRole(docId, token);
    if (r.status === 404) return { ok: false, code: 4404, reason: "Document not found" };
    if (r.status === 401) return { ok: false, code: 4401, reason: "Sign in required" };
    if (r.status === 403 || !r.role) return { ok: false, code: 4403, reason: "No access to this document" };
    if (r.status >= 300) return { ok: false, code: 4503, reason: "Access check failed" };
    return { ok: true, role: r.role, canWrite: r.role === "owner" || r.role === "editor" };
  } catch {
    return { ok: false, code: 4503, reason: "Access check unavailable" };
  }
}

const MSG_SYNC = 0;
const SYNC_STEP1 = 0;

/**
 * True when a y-websocket message would change the document: sync step 2 or an
 * update. Step 1 (a state-vector request) and awareness are reads.
 */
export function isWriteMessage(buf: Uint8Array): boolean {
  try {
    const d = decoding.createDecoder(buf);
    if (decoding.readVarUint(d) !== MSG_SYNC) return false;
    return decoding.readVarUint(d) !== SYNC_STEP1;
  } catch {
    return true; // unparseable: treat as a write, so it is dropped for read-only clients
  }
}

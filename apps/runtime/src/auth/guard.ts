import type { Context } from "hono";
import { getDb } from "../db/index.js";
import { actorFromHeader, can, isAuthEnabled, roleFor, type Actor, type Collaborator, type Need, type Role } from "./authz.js";

export function actorOf(c: Context): Actor | null {
  return actorFromHeader(c.req.header("authorization"));
}

export async function loadCollaborators(docId: string): Promise<Collaborator[]> {
  const db = await getDb();
  const r = await db.execute({ sql: "SELECT principal, role FROM document_collaborators WHERE doc_id = ?", args: [docId] });
  return r.rows.map((x) => ({ principal: String(x["principal"]), role: String(x["role"]) as Role }));
}

/**
 * Returns a Response to send when access is denied, or null when allowed.
 * Always null while auth is off. A missing document is left to the route (404).
 */
export async function guardDoc(c: Context, docId: string, need: Need): Promise<Response | null> {
  if (!isAuthEnabled()) return null;
  const db = await getDb();
  const r = await db.execute({ sql: "SELECT owner_id FROM documents WHERE id = ?", args: [docId] });
  if (r.rows.length === 0) return null;
  const ownerId = (r.rows[0] as Record<string, unknown>)["owner_id"];
  const actor = actorOf(c);
  const role = roleFor(actor, typeof ownerId === "string" ? ownerId : null, await loadCollaborators(docId));
  if (can(role, need)) return null;
  return actor
    ? c.json({ error: "Forbidden: you do not have access to this document" }, 403)
    : c.json({ error: "Sign in required for this document" }, 401);
}

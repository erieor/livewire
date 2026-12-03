import { Hono } from "hono";
import { getDb } from "../db/index.js";
import { actorOf, loadCollaborators } from "../auth/guard.js";
import { can, isAuthEnabled, roleFor } from "../auth/authz.js";

/**
 * Access + claim routes.
 *
 * GET  /documents/:id/access  role of the caller (used by apps/sync to enforce Yjs roles)
 * POST /documents/:id/claim   first signed-in user takes ownership of an unowned document
 *
 * While auth is off: access reports `enabled:false` (everyone is an owner, no token needed)
 * and claim answers 503. Unowned documents stay fully usable.
 */
export const accessRouter = new Hono();

accessRouter.get("/documents/:id/access", async (c) => {
  const id = c.req.param("id");
  if (!isAuthEnabled()) return c.json({ enabled: false, role: "owner", canWrite: true, claimable: false });
  const db = await getDb();
  const r = await db.execute({ sql: "SELECT owner_id, owner_login FROM documents WHERE id = ?", args: [id] });
  const row = r.rows[0];
  if (!row) return c.json({ enabled: true, error: "Document not found" }, 404);
  const ownerId = typeof row["owner_id"] === "string" ? row["owner_id"] : null;
  const actor = actorOf(c);
  const role = roleFor(actor, ownerId, await loadCollaborators(id));
  if (!role) {
    return actor
      ? c.json({ enabled: true, role: null, error: "Forbidden" }, 403)
      : c.json({ enabled: true, role: null, error: "Sign in required" }, 401);
  }
  return c.json({
    enabled: true,
    role,
    canWrite: can(role, "write"),
    owned: ownerId !== null,
    ownerLogin: (row["owner_login"] as string | null) ?? null,
    // A signed-in user may claim a document that has no owner.
    claimable: ownerId === null && actor !== null,
  });
});

accessRouter.post("/documents/:id/claim", async (c) => {
  if (!isAuthEnabled()) {
    return c.json(
      { enabled: false, error: "Authentication is not configured, so documents cannot be claimed. Unowned documents stay open while auth is off." },
      503
    );
  }
  const actor = actorOf(c);
  if (!actor) return c.json({ error: "Sign in required to claim a document" }, 401);
  const id = c.req.param("id");
  const db = await getDb();
  const r = await db.execute({ sql: "SELECT owner_id, owner_login FROM documents WHERE id = ?", args: [id] });
  const row = r.rows[0];
  if (!row) return c.json({ error: "Document not found" }, 404);
  if (row["owner_id"]) {
    return c.json({ error: "This document already has an owner and cannot be claimed", ownerLogin: row["owner_login"] ?? null }, 409);
  }
  // Compare-and-set: only succeeds while owner_id is still NULL, so two racing claims cannot both win.
  const u = await db.execute({
    sql: "UPDATE documents SET owner_id = ?, owner_login = ? WHERE id = ? AND owner_id IS NULL",
    args: [actor.id, actor.login, id],
  });
  if (u.rowsAffected === 0) return c.json({ error: "This document was just claimed by someone else" }, 409);
  return c.json({ ok: true, owner: { id: actor.id, login: actor.login } });
});

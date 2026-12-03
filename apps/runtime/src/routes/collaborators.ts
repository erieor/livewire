import { Hono } from "hono";
import { getDb } from "../db/index.js";
import { actorOf, guardDoc } from "../auth/guard.js";
import { isAuthEnabled, parsePrincipal } from "../auth/authz.js";

export const collaboratorsRouter = new Hono();

const authOff = () => ({
  enabled: false,
  error: "Authentication is not configured, so collaborator invites are unavailable. Documents are open while auth is off.",
});

// While auth is off every route here reports it honestly. No login is demanded anywhere else.
collaboratorsRouter.use("/documents/:id/collaborators/*", async (c, next) =>
  isAuthEnabled() ? next() : c.json(authOff(), 503)
);
collaboratorsRouter.use("/documents/:id/collaborators", async (c, next) =>
  isAuthEnabled() ? next() : c.json(authOff(), 503)
);

collaboratorsRouter.get("/documents/:id/collaborators", async (c) => {
  const id = c.req.param("id");
  const denied = await guardDoc(c, id, "read");
  if (denied) return denied;
  const db = await getDb();
  const doc = await db.execute({ sql: "SELECT owner_id, owner_login FROM documents WHERE id = ?", args: [id] });
  if (doc.rows.length === 0) return c.json({ error: "Document not found" }, 404);
  const r = await db.execute({
    sql: "SELECT principal, role, created_at FROM document_collaborators WHERE doc_id = ? ORDER BY created_at",
    args: [id],
  });
  return c.json({
    enabled: true,
    owner: { id: doc.rows[0]!["owner_id"] ?? null, login: doc.rows[0]!["owner_login"] ?? null },
    collaborators: r.rows.map((x) => ({ principal: x["principal"], role: x["role"], createdAt: Number(x["created_at"]) })),
  });
});

// POST { login | githubId, role: "editor" | "viewer" } (owner only; upserts)
collaboratorsRouter.post("/documents/:id/collaborators", async (c) => {
  const id = c.req.param("id");
  const denied = await guardDoc(c, id, "admin");
  if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: "Invalid JSON" }, 400);
  }
  const principal = parsePrincipal(body);
  if (!principal) return c.json({ error: "Provide a GitHub login or a numeric githubId" }, 400);
  const role = body["role"];
  if (role !== "editor" && role !== "viewer") return c.json({ error: 'role must be "editor" or "viewer"' }, 400);
  const db = await getDb();
  const doc = await db.execute({ sql: "SELECT owner_id FROM documents WHERE id = ?", args: [id] });
  if (doc.rows.length === 0) return c.json({ error: "Document not found" }, 404);
  if (!doc.rows[0]!["owner_id"]) {
    return c.json({ error: "This document has no owner (created while auth was off). Fork or re-save it while signed in first." }, 409);
  }
  await db.execute({
    sql: `INSERT INTO document_collaborators (doc_id, principal, role, invited_by, created_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(doc_id, principal) DO UPDATE SET role = excluded.role`,
    args: [id, principal, role, actorOf(c)?.login ?? null, Date.now()],
  });
  return c.json({ ok: true, principal, role }, 201);
});

collaboratorsRouter.delete("/documents/:id/collaborators/:principal", async (c) => {
  const id = c.req.param("id");
  const denied = await guardDoc(c, id, "admin");
  if (denied) return denied;
  const db = await getDb();
  const r = await db.execute({
    sql: "DELETE FROM document_collaborators WHERE doc_id = ? AND principal = ?",
    args: [id, decodeURIComponent(c.req.param("principal"))],
  });
  return c.json({ ok: r.rowsAffected > 0 });
});

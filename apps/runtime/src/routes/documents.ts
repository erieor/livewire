import { Hono } from "hono";
import { randomUUID } from "crypto";
import { getDb } from "../db/index.js";
import { compileGraph } from "@livewire/graph-ir";
import { actorOf, guardDoc } from "../auth/guard.js";
import { isAuthEnabled, principalsOf } from "../auth/authz.js";
import { parseAllowed } from "./publish.js";
import { recordRevision } from "../store/revisions.js";

export const documentsRouter = new Hono();

// ---------------------------------------------------------------------------
// GET /documents — list all documents (id, name, updated_at)
// ---------------------------------------------------------------------------
documentsRouter.get("/documents", async (c) => {
  const db = await getDb();
  const result = await db.execute(
    "SELECT id, name, updated_at, owner_id FROM documents ORDER BY updated_at DESC"
  );
  let rows = result.rows as Array<Record<string, unknown>>;
  if (isAuthEnabled()) {
    // Auth on: show unowned docs, docs the actor owns, and docs shared with them.
    const actor = actorOf(c);
    const shared = new Set<string>();
    if (actor) {
      const ps = principalsOf(actor);
      const sh = await db.execute({
        sql: `SELECT doc_id FROM document_collaborators WHERE principal IN (${ps.map(() => "?").join(",")})`,
        args: ps,
      });
      for (const r of sh.rows) shared.add(String(r["doc_id"]));
    }
    rows = rows.filter((r) => !r["owner_id"] || (actor && r["owner_id"] === actor.id) || shared.has(String(r["id"])));
  }
  return c.json(rows.map((r) => ({ id: r["id"], name: r["name"], updated_at: r["updated_at"] })));
});

// ---------------------------------------------------------------------------
// POST /documents — create a document
// ---------------------------------------------------------------------------
documentsRouter.post("/documents", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON" }, 400);
  }

  const b = body as Record<string, unknown>;
  const name = typeof b["name"] === "string" ? b["name"] : "Untitled";
  const graphRaw = b["graph"];
  const viewport =
    typeof b["viewport"] === "object" && b["viewport"] !== null
      ? b["viewport"]
      : {};
  const params =
    typeof b["params"] === "string"
      ? b["params"]
      : JSON.stringify(b["params"] ?? {});

  const allowedParams = Array.isArray(b["allowedParams"])
    ? b["allowedParams"].filter((x): x is string => typeof x === "string")
    : [];

  // Validate graph
  try {
    compileGraph(graphRaw);
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }

  // Auth on: documents belong to the signed-in user, and anonymous create is refused.
  // Auth off: no owner, no login.
  const actor = actorOf(c);
  if (isAuthEnabled() && !actor) {
    return c.json({ error: "Sign in required to save documents" }, 401);
  }

  const id = randomUUID();
  const now = Date.now();

  const db = await getDb();
  await db.execute({
    sql: `INSERT INTO documents (id, name, graph_json, viewport, params, created_at, updated_at, owner_id, owner_login, allowed_params)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      name,
      JSON.stringify(graphRaw),
      JSON.stringify(viewport),
      typeof params === "string" ? params : JSON.stringify(params),
      now,
      now,
      actor?.id ?? null,
      actor?.login ?? null,
      JSON.stringify(allowedParams),
    ],
  });
  await recordRevision(id, "create", actor?.login ?? null);

  return c.json({ docId: id }, 201);
});

// ---------------------------------------------------------------------------
// GET /documents/:id
// ---------------------------------------------------------------------------
documentsRouter.get("/documents/:id", async (c) => {
  const id = c.req.param("id");
  const denied = await guardDoc(c, id, "read");
  if (denied) return denied;
  const db = await getDb();
  const result = await db.execute({
    sql: "SELECT * FROM documents WHERE id = ?",
    args: [id],
  });

  if (result.rows.length === 0) {
    return c.json({ error: `Document "${id}" not found` }, 404);
  }

  const row = result.rows[0] as Record<string, unknown>;
  return c.json({
    id: row["id"],
    name: row["name"],
    graph: JSON.parse(row["graph_json"] as string),
    viewport: JSON.parse(row["viewport"] as string),
    params: row["params"],
    createdAt: row["created_at"],
    updatedAt: row["updated_at"],
    forkedFrom: row["forked_from"] ?? null,
    ownerLogin: row["owner_login"] ?? null,
    owned: row["owner_id"] != null,
    allowedParams: parseAllowed(row["allowed_params"]),
  });
});

// ---------------------------------------------------------------------------
// PUT /documents/:id
// ---------------------------------------------------------------------------
documentsRouter.put("/documents/:id", async (c) => {
  const id = c.req.param("id");
  const denied = await guardDoc(c, id, "write");
  if (denied) return denied;

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON" }, 400);
  }

  const b = body as Record<string, unknown>;
  const db = await getDb();

  // Check exists
  const existing = await db.execute({
    sql: "SELECT id FROM documents WHERE id = ?",
    args: [id],
  });
  if (existing.rows.length === 0) {
    return c.json({ error: `Document "${id}" not found` }, 404);
  }

  const fields: string[] = [];
  const args: (string | number | null)[] = [];

  if (typeof b["name"] === "string") {
    fields.push("name = ?");
    args.push(b["name"]);
  }
  if (b["graph"] !== undefined) {
    try {
      compileGraph(b["graph"]);
    } catch (err) {
      return c.json({ error: String(err) }, 400);
    }
    fields.push("graph_json = ?");
    args.push(JSON.stringify(b["graph"]));
  }
  if (b["viewport"] !== undefined) {
    fields.push("viewport = ?");
    args.push(JSON.stringify(b["viewport"]));
  }
  if (b["params"] !== undefined) {
    fields.push("params = ?");
    args.push(
      typeof b["params"] === "string" ? b["params"] : JSON.stringify(b["params"])
    );
  }

  if (Array.isArray(b["allowedParams"])) {
    fields.push("allowed_params = ?");
    args.push(JSON.stringify(b["allowedParams"].filter((x): x is string => typeof x === "string")));
  }

  if (fields.length === 0) {
    return c.json({ error: "No fields to update" }, 400);
  }

  fields.push("updated_at = ?");
  args.push(Date.now());
  args.push(id);

  await db.execute({
    sql: `UPDATE documents SET ${fields.join(", ")} WHERE id = ?`,
    args,
  });
  const revisionId = await recordRevision(id, "save", actorOf(c)?.login ?? null);

  return c.json({ ok: true, revisionId });
});

// ---------------------------------------------------------------------------
// Revisions: list / read / restore
// ---------------------------------------------------------------------------
documentsRouter.get("/documents/:id/revisions", async (c) => {
  const id = c.req.param("id");
  const denied = await guardDoc(c, id, "read");
  if (denied) return denied;
  const db = await getDb();
  const r = await db.execute({
    sql: `SELECT id, reason, name, author, created_at FROM document_revisions
          WHERE doc_id = ? ORDER BY id DESC LIMIT 100`,
    args: [id],
  });
  return c.json(
    r.rows.map((x) => ({
      id: Number(x["id"]),
      reason: x["reason"],
      name: x["name"],
      author: x["author"] ?? null,
      createdAt: Number(x["created_at"]),
    }))
  );
});

documentsRouter.get("/documents/:id/revisions/:rid", async (c) => {
  const id = c.req.param("id");
  const denied = await guardDoc(c, id, "read");
  if (denied) return denied;
  const db = await getDb();
  const r = await db.execute({
    sql: "SELECT * FROM document_revisions WHERE doc_id = ? AND id = ?",
    args: [id, Number(c.req.param("rid"))],
  });
  const x = r.rows[0] as Record<string, unknown> | undefined;
  if (!x) return c.json({ error: "Revision not found" }, 404);
  return c.json({
    id: Number(x["id"]),
    reason: x["reason"],
    name: x["name"],
    graph: JSON.parse(String(x["graph_json"])),
    viewport: JSON.parse(String(x["viewport"])),
    params: x["params"],
    createdAt: Number(x["created_at"]),
  });
});

documentsRouter.post("/documents/:id/revisions/:rid/restore", async (c) => {
  const id = c.req.param("id");
  const denied = await guardDoc(c, id, "write");
  if (denied) return denied;
  const db = await getDb();
  const r = await db.execute({
    sql: "SELECT * FROM document_revisions WHERE doc_id = ? AND id = ?",
    args: [id, Number(c.req.param("rid"))],
  });
  const x = r.rows[0] as Record<string, unknown> | undefined;
  if (!x) return c.json({ error: "Revision not found" }, 404);
  await db.execute({
    sql: "UPDATE documents SET name = ?, graph_json = ?, viewport = ?, params = ?, updated_at = ? WHERE id = ?",
    args: [String(x["name"]), String(x["graph_json"]), String(x["viewport"]), String(x["params"]), Date.now(), id],
  });
  const revisionId = await recordRevision(id, "restore", actorOf(c)?.login ?? null);
  return c.json({ ok: true, restoredFrom: Number(x["id"]), revisionId });
});

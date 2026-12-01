import { Hono } from "hono";
import { randomUUID } from "crypto";
import { getDb } from "../db/index.js";
import { compileGraph } from "@livewire/graph-ir";

export const documentsRouter = new Hono();

// ---------------------------------------------------------------------------
// GET /documents — list all documents (id, name, updated_at)
// ---------------------------------------------------------------------------
documentsRouter.get("/documents", async (c) => {
  const db = await getDb();
  const result = await db.execute(
    "SELECT id, name, updated_at FROM documents ORDER BY updated_at DESC"
  );
  return c.json(result.rows);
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

  // Validate graph
  try {
    compileGraph(graphRaw);
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }

  const id = randomUUID();
  const now = Date.now();

  const db = await getDb();
  await db.execute({
    sql: `INSERT INTO documents (id, name, graph_json, viewport, params, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [
      id,
      name,
      JSON.stringify(graphRaw),
      JSON.stringify(viewport),
      typeof params === "string" ? params : JSON.stringify(params),
      now,
      now,
    ],
  });

  return c.json({ docId: id }, 201);
});

// ---------------------------------------------------------------------------
// GET /documents/:id
// ---------------------------------------------------------------------------
documentsRouter.get("/documents/:id", async (c) => {
  const id = c.req.param("id");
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
  });
});

// ---------------------------------------------------------------------------
// PUT /documents/:id
// ---------------------------------------------------------------------------
documentsRouter.put("/documents/:id", async (c) => {
  const id = c.req.param("id");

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

  return c.json({ ok: true });
});

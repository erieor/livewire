import { Hono } from "hono";
import { customAlphabet } from "nanoid";
import { getDb } from "../db/index.js";
import { compileGraph } from "@livewire/graph-ir";
import { randomUUID } from "crypto";
import { actorOf, guardDoc } from "../auth/guard.js";
import { isAuthEnabled } from "../auth/authz.js";
import { recordRevision } from "../store/revisions.js";
import { createRun } from "../store/runStore.js";
import { executeGraph } from "../executor/executor.js";
import { mergeParamsIntoPayload, resolveParams } from "../executor/params.js";

const nanoid = customAlphabet("abcdefghijklmnopqrstuvwxyz0123456789", 8);

export const publishRouter = new Hono();

// ---------------------------------------------------------------------------
// POST /publish — publish a graph with a shareable slug
// ---------------------------------------------------------------------------
publishRouter.post("/publish", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON" }, 400);
  }

  const b = body as Record<string, unknown>;
  const graphRaw = b["graph"];
  const name = typeof b["name"] === "string" ? b["name"] : "Untitled";
  const payload =
    typeof b["payload"] === "string" ? b["payload"] : JSON.stringify(b["payload"] ?? {});
  const allowedParams = Array.isArray(b["allowedParams"])
    ? b["allowedParams"].filter((x) => typeof x === "string")
    : [];
  const docId = typeof b["docId"] === "string" ? b["docId"] : null;

  try {
    compileGraph(graphRaw);
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }

  if (docId) {
    const denied = await guardDoc(c, docId, "write");
    if (denied) return denied;
  }

  const slug = nanoid();
  const now = Date.now();
  const db = await getDb();

  await db.execute({
    sql: `INSERT INTO published (slug, name, doc_id, graph_json, payload, allowed_params, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)`,
    args: [
      slug,
      name,
      docId,
      JSON.stringify(graphRaw),
      payload,
      JSON.stringify(allowedParams),
      now,
    ],
  });

  // Snapshot the document at publish time (no-op when the doc does not exist).
  if (docId) await recordRevision(docId, "publish", actorOf(c)?.login ?? null);

  return c.json({ slug, url: `/p/${slug}` }, 201);
});

// ---------------------------------------------------------------------------
// GET /published — list published slugs
// ---------------------------------------------------------------------------
publishRouter.get("/published", async (c) => {
  const db = await getDb();
  const result = await db.execute(
    "SELECT slug, name, created_at FROM published ORDER BY created_at DESC"
  );
  return c.json(result.rows);
});

// ---------------------------------------------------------------------------
// GET /published/:slug
// ---------------------------------------------------------------------------
publishRouter.get("/published/:slug", async (c) => {
  const slug = c.req.param("slug");
  const db = await getDb();
  const result = await db.execute({
    sql: "SELECT * FROM published WHERE slug = ?",
    args: [slug],
  });

  if (result.rows.length === 0) {
    return c.json({ error: `Published page "${slug}" not found` }, 404);
  }

  const row = result.rows[0] as Record<string, unknown>;
  return c.json({
    slug: row["slug"],
    name: row["name"],
    graph: JSON.parse(row["graph_json"] as string),
    payload: row["payload"],
    allowedParams: JSON.parse(row["allowed_params"] as string),
    createdAt: row["created_at"],
  });
});

// ---------------------------------------------------------------------------
// POST /published/:slug/fork — copy a published page into a new editable document
// ---------------------------------------------------------------------------
publishRouter.post("/published/:slug/fork", async (c) => {
  const slug = c.req.param("slug");
  const actor = actorOf(c);
  if (isAuthEnabled() && !actor) {
    return c.json({ error: "Sign in required to fork into a new document" }, 401);
  }
  const db = await getDb();
  const result = await db.execute({ sql: "SELECT * FROM published WHERE slug = ?", args: [slug] });
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) return c.json({ error: `Published page "${slug}" not found` }, 404);

  const graph = JSON.parse(String(row["graph_json"])) as unknown;
  try {
    compileGraph(graph);
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }

  // The document's `params` field holds the trigger payload JSON (as the studio saves it).
  // allowedParams is a publish-time setting and is not copied; the fork owner picks it again.
  const id = randomUUID();
  const now = Date.now();
  const name = `${String(row["name"])} (fork)`;
  await db.execute({
    sql: `INSERT INTO documents (id, name, graph_json, viewport, params, created_at, updated_at, owner_id, owner_login, forked_from)
          VALUES (?, ?, ?, '{}', ?, ?, ?, ?, ?, ?)`,
    args: [id, name, JSON.stringify(graph), String(row["payload"]), now, now, actor?.id ?? null, actor?.login ?? null, slug],
  });
  await recordRevision(id, "fork", actor?.login ?? null);
  return c.json({ docId: id, name, forkedFrom: slug }, 201);
});

// ---------------------------------------------------------------------------
// DELETE /published/:slug
// ---------------------------------------------------------------------------
publishRouter.delete("/published/:slug", async (c) => {
  const slug = c.req.param("slug");
  const db = await getDb();
  await db.execute({ sql: "DELETE FROM published WHERE slug = ?", args: [slug] });
  return c.json({ ok: true });
});

// ---------------------------------------------------------------------------
// POST /h/:slug — webhook: trigger a run of the published graph
// ---------------------------------------------------------------------------
publishRouter.post("/h/:slug", async (c) => {
  const slug = c.req.param("slug");
  const db = await getDb();

  const result = await db.execute({
    sql: "SELECT * FROM published WHERE slug = ?",
    args: [slug],
  });

  if (result.rows.length === 0) {
    return c.json({ error: `Published page "${slug}" not found` }, 404);
  }

  const row = result.rows[0] as Record<string, unknown>;
  const graphRaw = JSON.parse(row["graph_json"] as string) as unknown;

  // Parse the stored default payload
  let basePayload: Record<string, unknown> = {};
  try {
    const stored = row["payload"] as string;
    const parsed = JSON.parse(stored) as unknown;
    if (typeof parsed === "object" && parsed !== null) {
      basePayload = parsed as Record<string, unknown>;
    }
  } catch {
    // ignore
  }

  // Parse override from request body
  let override: Record<string, unknown> = {};
  try {
    const bodyRaw = await c.req.json() as unknown;
    if (typeof bodyRaw === "object" && bodyRaw !== null) {
      override = bodyRaw as Record<string, unknown>;
    }
  } catch {
    // empty body is fine
  }

  // Only allow overrides for allowed params
  const allowedParams = JSON.parse(row["allowed_params"] as string) as string[];
  const mergedPayload: Record<string, unknown> = { ...basePayload };
  for (const key of allowedParams) {
    if (key in override) {
      mergedPayload[key] = override[key];
    }
  }

  let graph;
  try {
    graph = compileGraph(graphRaw);
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }

  // Published runs are never attached to a document (docId null): visitors cannot
  // read or write the owner's state/table data. Param nodes use their defaults.
  const params = resolveParams(graph, undefined);
  const record = createRun(graph, mergeParamsIntoPayload(mergedPayload, params), null, params);
  void executeGraph(record);

  return c.json({ runId: record.runId }, 202);
});

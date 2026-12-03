import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { compileGraph } from "@livewire/graph-ir";
import {
  createRun,
  getRun,
  subscribe,
  TERMINAL_EVENTS,
  TERMINAL_STATUSES,
} from "../store/runStore.js";
import {
  executeGraph,
  pauseRun,
  resumeRun,
  stepRun,
  cancelRun,
} from "../executor/executor.js";
import { buildResume } from "../executor/resume.js";
import { guardDoc } from "../auth/guard.js";
import { mergeParamsIntoPayload, resolveParams } from "../executor/params.js";

export const runsRouter = new Hono();

// ---------------------------------------------------------------------------
// GET /runs — list recent runs
// ---------------------------------------------------------------------------
runsRouter.get("/runs", async (c) => {
  const { getDb } = await import("../db/index.js");
  const db = await getDb();
  const result = await db.execute(
    "SELECT id, doc_id, status, created_at FROM runs ORDER BY created_at DESC LIMIT 50"
  );
  return c.json(result.rows);
});

// ---------------------------------------------------------------------------
// POST /runs — create and start a run
// ---------------------------------------------------------------------------
runsRouter.post("/runs", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Invalid JSON body" }, 400);
  }

  if (
    typeof body !== "object" ||
    body === null ||
    !("graph" in body) ||
    !("payload" in body)
  ) {
    return c.json({ error: "Body must have { graph, payload }" }, 400);
  }

  const {
    graph: rawGraph,
    payload: rawPayload,
    params: suppliedParams,
    docId: rawDocId,
  } = body as {
    graph: unknown;
    payload: unknown;
    params?: unknown;
    docId?: unknown;
  };

  let graph;
  try {
    graph = compileGraph(rawGraph);
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }

  // docId attaches the run to a saved document (needed by state/table nodes).
  let docId: string | null = null;
  if (typeof rawDocId === "string" && rawDocId.trim() !== "") {
    const { getDb } = await import("../db/index.js");
    const db = await getDb();
    const found = await db.execute({ sql: "SELECT id FROM documents WHERE id = ?", args: [rawDocId] });
    if (found.rows.length === 0) {
      return c.json({ error: `Document "${rawDocId}" not found` }, 404);
    }
    const denied = await guardDoc(c, rawDocId, "write");
    if (denied) return denied;
    docId = rawDocId;
  }

  // Param controls: defaults from graph `param` nodes, overridden by body.params.
  const params = resolveParams(graph, suppliedParams);
  const payload = mergeParamsIntoPayload(rawPayload, params);

  const record = createRun(graph, payload, docId, params);

  // Execute asynchronously — don't await
  void executeGraph(record);

  return c.json({ runId: record.runId }, 202);
});

// ---------------------------------------------------------------------------
// GET /runs/:id — status snapshot (+ events)
// ---------------------------------------------------------------------------
runsRouter.get("/runs/:id", (c) => {
  const record = getRun(c.req.param("id"));
  if (!record) return c.json({ error: "Run not found" }, 404);
  const failed = [...record.events].reverse().find((e) => e.type === "node_failed");
  return c.json({
    runId: record.runId,
    docId: record.docId,
    status: record.status,
    params: record.params,
    rerunOf: record.rerunOf ?? null,
    failedNodeId: failed ? (failed.data["nodeId"] as string) : null,
    events: record.events,
  });
});

// ---------------------------------------------------------------------------
// Live controls: pause / resume / step / cancel
// ---------------------------------------------------------------------------
function control(name: "pause" | "resume" | "step" | "cancel", fn: typeof pauseRun) {
  runsRouter.post(`/runs/:id/${name}`, (c) => {
    const record = getRun(c.req.param("id"));
    if (!record) return c.json({ error: "Run not found" }, 404);
    if (!fn(record)) {
      return c.json(
        { error: `Cannot ${name} a run in status "${record.status}"`, status: record.status },
        409
      );
    }
    return c.json({ ok: true, status: record.status });
  });
}
control("pause", pauseRun);
control("resume", resumeRun);
control("step", stepRun);
control("cancel", cancelRun);

// ---------------------------------------------------------------------------
// POST /runs/:id/rerun — start a new run from the failed node (or ?nodeId / body.nodeId)
// ---------------------------------------------------------------------------
runsRouter.post("/runs/:id/rerun", async (c) => {
  const old = getRun(c.req.param("id"));
  if (!old) return c.json({ error: "Run not found" }, 404);
  if (!TERMINAL_STATUSES.has(old.status)) {
    return c.json({ error: `Run is still "${old.status}"; wait for it to end or cancel it` }, 409);
  }
  let nodeId: string | undefined;
  try {
    const b = (await c.req.json()) as { nodeId?: unknown };
    if (typeof b?.nodeId === "string" && b.nodeId) nodeId = b.nodeId;
  } catch {
    // empty body is fine
  }
  const built = buildResume(old, nodeId);
  if (!built.ok) return c.json({ error: built.error }, 400);

  const record = createRun(old.graph, old.payload, old.docId, old.params);
  record.rerunOf = { runId: old.runId, nodeId: built.spec.nodeId };
  void executeGraph(record, { resume: built.spec });
  return c.json({ runId: record.runId, rerunOf: record.rerunOf }, 202);
});

// ---------------------------------------------------------------------------
// GET /runs/:id/events — SSE stream
// ---------------------------------------------------------------------------
runsRouter.get("/runs/:id/events", (c) => {
  const runId = c.req.param("id");
  const record = getRun(runId);

  if (!record) {
    return c.json({ error: `Run "${runId}" not found` }, 404);
  }

  return streamSSE(c, async (stream) => {
    // Helper to write one SSE event
    const writeEvent = async (type: string, data: Record<string, unknown>) => {
      await stream.writeSSE({
        event: type,
        data: JSON.stringify({ ...data, runId }),
      });
    };

    // Flush already-recorded events (catch-up for late subscribers)
    for (const evt of record.events) {
      await writeEvent(evt.type, evt.data);
      if (TERMINAL_EVENTS.has(evt.type)) {
        return;
      }
    }

    // If the run is already done there's nothing more to stream
    if (TERMINAL_STATUSES.has(record.status)) {
      return;
    }

    // Subscribe to future events
    await new Promise<void>((resolve) => {
      const unsub = subscribe(record, async (evt) => {
        try {
          await writeEvent(evt.type, evt.data);
        } catch {
          unsub();
          resolve();
          return;
        }
        if (TERMINAL_EVENTS.has(evt.type)) {
          unsub();
          resolve();
        }
      });

      // Abort if the client disconnects
      c.req.raw.signal.addEventListener("abort", () => {
        unsub();
        resolve();
      });
    });
  });
});

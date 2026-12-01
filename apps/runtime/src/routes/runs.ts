import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { compileGraph } from "@livewire/graph-ir";
import { createRun, getRun, subscribe } from "../store/runStore.js";
import { executeGraph } from "../executor/executor.js";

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

  const { graph: rawGraph, payload } = body as {
    graph: unknown;
    payload: unknown;
  };

  let graph;
  try {
    graph = compileGraph(rawGraph);
  } catch (err) {
    return c.json({ error: String(err) }, 400);
  }

  const record = createRun(graph, payload, null);

  // Execute asynchronously — don't await
  void executeGraph(record);

  return c.json({ runId: record.runId }, 202);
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
      if (evt.type === "run_finished" || evt.type === "run_error") {
        return;
      }
    }

    // If the run is already done there's nothing more to stream
    if (record.status === "finished" || record.status === "error") {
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
        if (evt.type === "run_finished" || evt.type === "run_error") {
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

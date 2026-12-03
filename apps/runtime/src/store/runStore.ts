import type { GraphIR } from "@livewire/graph-ir";
import { redactSecrets } from "../secrets/secretsStore.js";
import { getDb } from "../db/index.js";

// ---------------------------------------------------------------------------
// Run event types
// ---------------------------------------------------------------------------

export type RunEventType =
  | "run_started"
  | "sandbox_ready"
  | "sandbox_unavailable"
  | "node_entered"
  | "node_exited"
  | "edge_fired"
  | "log"
  | "node_failed"
  | "run_paused"
  | "run_resumed"
  | "run_step"
  | "run_cancelled"
  | "run_interrupted"
  | "run_finished"
  | "run_error";

/** Events after which no more events are emitted for a run. */
export const TERMINAL_EVENTS: ReadonlySet<string> = new Set([
  "run_finished",
  "run_error",
  "run_cancelled",
  "run_interrupted",
]);

export interface RunEvent {
  type: RunEventType;
  runId: string;
  timestamp: string;
  data: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Run record
// ---------------------------------------------------------------------------

export type RunStatus =
  | "pending"
  | "running"
  | "paused"
  | "finished"
  | "error"
  | "cancelled"
  | "interrupted";

export const TERMINAL_STATUSES: ReadonlySet<string> = new Set(["finished", "error", "cancelled", "interrupted"]);

export interface RunRecord {
  runId: string;
  docId: string | null;
  graph: GraphIR;
  /** Effective trigger payload (includes `params` when param controls exist). */
  payload: unknown;
  /** Effective param-control values for this run. */
  params: Record<string, unknown>;
  /** Set when this run was started by "rerun from failure". */
  rerunOf?: { runId: string; nodeId: string };
  /** Decrypted document secrets injected into this run. Server memory only: never persisted or sent. */
  secretValues?: string[];
  status: RunStatus;
  events: RunEvent[];
  subscribers: Set<(event: RunEvent) => void>;
}

// ---------------------------------------------------------------------------
// In-memory store (also the write-through cache for active runs)
// ---------------------------------------------------------------------------

const store = new Map<string, RunRecord>();

// ---------------------------------------------------------------------------
// Persistence helpers
// ---------------------------------------------------------------------------

async function persistRun(record: RunRecord): Promise<void> {
  try {
    const db = await getDb();
    await db.execute({
      sql: `INSERT OR REPLACE INTO runs
              (id, doc_id, graph_json, payload, status, events_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?, COALESCE(
              (SELECT created_at FROM runs WHERE id = ?),
              ?
            ))`,
      args: [
        record.runId,
        record.docId,
        JSON.stringify(record.graph),
        JSON.stringify(record.payload),
        record.status,
        JSON.stringify(record.events),
        record.runId,
        Date.now(),
      ],
    });
  } catch {
    // DB errors must not break the runtime
  }
}

// ---------------------------------------------------------------------------
// Store API
// ---------------------------------------------------------------------------

export function createRun(
  graph: GraphIR,
  payload: unknown,
  docId: string | null = null,
  params: Record<string, unknown> = {}
): RunRecord {
  const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const record: RunRecord = {
    runId,
    docId,
    graph,
    payload,
    params,
    status: "pending",
    events: [],
    subscribers: new Set(),
  };
  store.set(runId, record);
  // Persist immediately so the run exists in DB even before first event
  void persistRun(record);
  return record;
}

export function getRun(runId: string): RunRecord | undefined {
  return store.get(runId);
}

export function appendEvent(record: RunRecord, raw: RunEvent): void {
  // Scrub any injected secret value out of everything that leaves the process.
  const event = record.secretValues?.length ? redactSecrets(raw, record.secretValues) : raw;
  record.events.push(event);
  for (const sub of record.subscribers) {
    try {
      sub(event);
    } catch {
      // subscriber errors must not break event propagation
    }
  }
  // Persist asynchronously on each event (status updates tracked too)
  void persistRun(record);
}

export function subscribe(
  record: RunRecord,
  handler: (event: RunEvent) => void
): () => void {
  record.subscribers.add(handler);
  return () => record.subscribers.delete(handler);
}

// ---------------------------------------------------------------------------
// Startup: interrupted-run recovery
// ---------------------------------------------------------------------------

/**
 * Runs execute in the runtime process. If it dies, any run still `pending`,
 * `running` or `paused` in SQLite can never finish. On startup (before the
 * server accepts requests) mark each one `interrupted`, append a
 * `run_interrupted` event, and keep the prior events readable. This is a
 * clear terminal state, not a resume.
 * Returns the number of runs that were marked.
 */
export async function recoverInterruptedRuns(): Promise<number> {
  const db = await getDb();
  const result = await db.execute(
    "SELECT id, status, events_json FROM runs WHERE status IN ('pending','running','paused')"
  );
  let n = 0;
  for (const rawRow of result.rows) {
    const row = rawRow as Record<string, unknown>;
    let events: RunEvent[] = [];
    try {
      events = JSON.parse(String(row["events_json"])) as RunEvent[];
    } catch {
      events = [];
    }
    const runId = String(row["id"]);
    events.push({
      type: "run_interrupted",
      runId,
      timestamp: new Date().toISOString(),
      data: {
        reason: "runtime_restart",
        previousStatus: String(row["status"]),
        message: "The runtime process restarted while this run was in flight. It was not resumed.",
      },
    });
    await db.execute({
      sql: "UPDATE runs SET status = 'interrupted', events_json = ? WHERE id = ? AND status IN ('pending','running','paused')",
      args: [JSON.stringify(events), runId],
    });
    n++;
  }
  return n;
}

// ---------------------------------------------------------------------------
// Startup: load recent runs from DB into memory
// ---------------------------------------------------------------------------

export async function loadRecentRunsFromDb(): Promise<void> {
  try {
    const db = await getDb();
    const result = await db.execute(
      "SELECT * FROM runs ORDER BY created_at DESC LIMIT 100"
    );
    for (const rawRow of result.rows) {
      const row = rawRow as Record<string, unknown>;
      const runId = row["id"] as string;
      if (store.has(runId)) continue; // already in memory

      const events = JSON.parse(row["events_json"] as string) as RunEvent[];
      const loadedPayload = JSON.parse(row["payload"] as string) as unknown;
      const loadedParams =
        typeof loadedPayload === "object" && loadedPayload !== null &&
        typeof (loadedPayload as Record<string, unknown>)["params"] === "object" &&
        (loadedPayload as Record<string, unknown>)["params"] !== null
          ? ((loadedPayload as Record<string, unknown>)["params"] as Record<string, unknown>)
          : {};
      const record: RunRecord = {
        runId,
        docId: (row["doc_id"] as string | null) ?? null,
        graph: JSON.parse(row["graph_json"] as string) as GraphIR,
        payload: loadedPayload,
        params: loadedParams,
        status: row["status"] as RunStatus,
        events,
        subscribers: new Set(), // no live subscribers after restart
      };
      store.set(runId, record);
    }
  } catch {
    // DB not ready yet or error — non-fatal
  }
}

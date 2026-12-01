import type { GraphIR } from "@livewire/graph-ir";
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
  | "run_finished"
  | "run_error";

export interface RunEvent {
  type: RunEventType;
  runId: string;
  timestamp: string;
  data: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Run record
// ---------------------------------------------------------------------------

export type RunStatus = "pending" | "running" | "finished" | "error";

export interface RunRecord {
  runId: string;
  docId: string | null;
  graph: GraphIR;
  payload: unknown;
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
  docId: string | null = null
): RunRecord {
  const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const record: RunRecord = {
    runId,
    docId,
    graph,
    payload,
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

export function appendEvent(record: RunRecord, event: RunEvent): void {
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
      const record: RunRecord = {
        runId,
        docId: (row["doc_id"] as string | null) ?? null,
        graph: JSON.parse(row["graph_json"] as string) as GraphIR,
        payload: JSON.parse(row["payload"] as string) as unknown,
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

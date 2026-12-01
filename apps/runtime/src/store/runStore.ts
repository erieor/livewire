import type { GraphIR } from "@livewire/graph-ir";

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
  graph: GraphIR;
  payload: unknown;
  status: RunStatus;
  events: RunEvent[];
  subscribers: Set<(event: RunEvent) => void>;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

const store = new Map<string, RunRecord>();

export function createRun(graph: GraphIR, payload: unknown): RunRecord {
  const runId = `run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const record: RunRecord = {
    runId,
    graph,
    payload,
    status: "pending",
    events: [],
    subscribers: new Set(),
  };
  store.set(runId, record);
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
}

export function subscribe(
  record: RunRecord,
  handler: (event: RunEvent) => void
): () => void {
  record.subscribers.add(handler);
  return () => record.subscribers.delete(handler);
}

import type { GraphIR, IRNode } from "@livewire/graph-ir";
import { DockerDriver } from "@livewire/sandbox";
import type { SandboxHandle } from "@livewire/sandbox";
import {
  appendEvent,
  type RunRecord,
  type RunEvent,
} from "../store/runStore.js";
import { evalWhen } from "./evalWhen.js";
import { getNodeHandler } from "./nodeHandlers.js";

const sandboxDriver = new DockerDriver();

// ---------------------------------------------------------------------------
// Event helpers
// ---------------------------------------------------------------------------

function emit(record: RunRecord, type: RunEvent["type"], data: Record<string, unknown>): void {
  appendEvent(record, {
    type,
    runId: record.runId,
    timestamp: new Date().toISOString(),
    data,
  });
}

// ---------------------------------------------------------------------------
// Node index
// ---------------------------------------------------------------------------

function indexNodes(graph: GraphIR): Map<string, IRNode> {
  const map = new Map<string, IRNode>();
  for (const node of graph.nodes) {
    map.set(node.id, node);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Main executor
// ---------------------------------------------------------------------------

export async function executeGraph(record: RunRecord): Promise<void> {
  const { runId, graph, payload } = record;

  record.status = "running";

  emit(record, "run_started", { graph, payload });

  // --- Sandbox ---
  let sandbox: SandboxHandle;
  try {
    sandbox = await sandboxDriver.start(runId);
  } catch (err) {
    sandbox = { available: false, reason: String(err) };
  }

  if (sandbox.available) {
    emit(record, "sandbox_ready", {});
  } else {
    emit(record, "sandbox_unavailable", {
      reason: sandbox.reason ?? "unknown reason",
    });
  }

  // --- Graph walk ---
  const nodeIndex = indexNodes(graph);

  // Build adjacency: nodeId → outgoing edges (in definition order)
  const outEdges = new Map<string, typeof graph.edges>();
  for (const node of graph.nodes) {
    outEdges.set(node.id, []);
  }
  for (const edge of graph.edges) {
    const list = outEdges.get(edge.from);
    if (list) list.push(edge);
  }

  const logFn = (message: string, level: "info" | "warn" | "error" = "info") => {
    emit(record, "log", { level, message });
  };

  let currentNodeId: string | null = graph.entry;
  let currentValue: unknown = payload;
  const visitedNodes = new Set<string>();

  try {
    while (currentNodeId !== null) {
      // Guard against infinite loops in dag (should not happen but be safe)
      if (visitedNodes.has(currentNodeId)) {
        logFn(`Cycle detected at node "${currentNodeId}", stopping.`, "warn");
        break;
      }
      visitedNodes.add(currentNodeId);

      const node = nodeIndex.get(currentNodeId);
      if (!node) {
        logFn(`Node "${currentNodeId}" not found in graph, stopping.`, "error");
        break;
      }

      emit(record, "node_entered", { nodeId: currentNodeId, input: currentValue });

      const handler = getNodeHandler(node.type);
      let output: unknown;
      try {
        output = await handler(node, currentValue, {
          runId,
          payload,
          sandbox,
          log: logFn,
        });
      } catch (err) {
        logFn(`Node "${currentNodeId}" threw: ${String(err)}`, "error");
        output = currentValue;
      }

      emit(record, "node_exited", { nodeId: currentNodeId, output });

      // Choose next edge
      const candidates: typeof graph.edges = outEdges.get(currentNodeId) ?? [];
      let nextEdge: (typeof graph.edges)[number] | null = null;

      for (const edge of candidates) {
        if (evalWhen(edge.when, payload, output)) {
          nextEdge = edge;
          break;
        }
      }

      if (nextEdge !== null) {
        emit(record, "edge_fired", {
          edgeId: nextEdge.id,
          from: nextEdge.from,
          to: nextEdge.to,
        });
        currentNodeId = nextEdge.to;
        currentValue = output;
      } else {
        // No edge taken — end of path
        currentValue = output;
        currentNodeId = null;
      }
    }

    emit(record, "run_finished", { output: currentValue });
    record.status = "finished";
  } catch (err) {
    emit(record, "run_error", { error: String(err) });
    record.status = "error";
  } finally {
    try {
      await sandboxDriver.stop(runId);
    } catch {
      // stop errors are non-fatal
    }
  }
}

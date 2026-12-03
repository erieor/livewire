import type { RunRecord } from "../store/runStore.js";
import type { EdgeSeed, ResumeSpec } from "./executor.js";

/**
 * Build a ResumeSpec from a finished (failed) run's recorded events.
 *
 * Resume point: the last `node_failed` node (or an explicit nodeId that was
 * entered in the old run) with the input it received.
 *
 * What is restored: for edges that come from nodes OUTSIDE the region reachable
 * from the resume node, the old run's fired/dead state and values are replayed,
 * so downstream joins still see their other inputs.
 *
 * What is NOT restored (honest limits):
 *  - side effects are not undone: http_call/tool_call/state/table nodes at or after
 *    the resume point run again, and nodes before it are NOT re-run;
 *  - the sandbox is a new container (no in-sandbox state carries over);
 *  - delay nodes before the resume point are not waited again.
 */
export function buildResume(
  old: RunRecord,
  explicitNodeId?: string
): { ok: true; spec: ResumeSpec } | { ok: false; error: string } {
  const events = old.events;
  let nodeId = explicitNodeId;
  let input: unknown;
  let found = false;

  if (!nodeId) {
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]!;
      if (e.type === "node_failed") {
        nodeId = String(e.data["nodeId"]);
        input = e.data["input"];
        found = true;
        break;
      }
    }
    if (!found) return { ok: false, error: "run has no failed node to resume from" };
  } else {
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i]!;
      if (e.type === "node_entered" && e.data["nodeId"] === nodeId) {
        input = e.data["input"];
        found = true;
        break;
      }
    }
    if (!found) return { ok: false, error: `node "${nodeId}" was never entered in run ${old.runId}` };
  }
  if (!old.graph.nodes.some((n) => n.id === nodeId)) {
    return { ok: false, error: `node "${nodeId}" is not in the graph` };
  }

  // Region: nodes reachable from nodeId (inclusive).
  const region = new Set<string>([nodeId!]);
  const stack = [nodeId!];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const e of old.graph.edges) {
      if (e.from === cur && !region.has(e.to)) {
        region.add(e.to);
        stack.push(e.to);
      }
    }
  }

  // Last output per node and set of fired edges in the old run.
  const outputs = new Map<string, unknown>();
  const firedEdges = new Set<string>();
  for (const e of events) {
    if (e.type === "node_exited") outputs.set(String(e.data["nodeId"]), e.data["output"]);
    if (e.type === "edge_fired") firedEdges.add(String(e.data["edgeId"]));
  }
  const seed = new Map<string, EdgeSeed>();
  for (const edge of old.graph.edges) {
    if (region.has(edge.from)) continue;
    seed.set(
      edge.id,
      firedEdges.has(edge.id)
        ? { state: "fired", value: outputs.get(edge.from) }
        : { state: "dead" }
    );
  }
  return { ok: true, spec: { nodeId: nodeId!, input, seed, region } };
}

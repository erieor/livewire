import type { Node, Edge } from "@xyflow/react";
import type { GraphIR } from "@livewire/graph-ir";

/** Serializes the ReactFlow canvas state into a GraphIR document. */
export function serializeGraph(nodes: Node[], edges: Edge[]): GraphIR {
  const irNodes = nodes.map((n) => ({
    id: n.id,
    type: (n.data as Record<string, unknown>)["nodeType"] as string ?? "handler",
    config: ((n.data as Record<string, unknown>)["config"] as Record<string, unknown>) ?? {},
    timeoutMs: undefined,
  }));

  const irEdges = edges.map((e) => ({
    id: e.id,
    from: e.source,
    to: e.target,
    when: ((e.data as Record<string, unknown> | undefined)?.["when"] as string | undefined),
  }));

  // Entry node: prefer the node of type "ingress", else first node with no incoming edges
  const hasIncoming = new Set(edges.map((e) => e.target));
  let entryId =
    nodes.find((n) => (n.data as Record<string, unknown>)["nodeType"] === "ingress")?.id ??
    nodes.find((n) => !hasIncoming.has(n.id))?.id ??
    nodes[0]?.id ??
    "";

  return {
    version: 1,
    kind: "dag",
    entry: entryId,
    nodes: irNodes,
    edges: irEdges,
    params: [],
  };
}

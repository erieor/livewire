import type { Node, Edge } from "@xyflow/react";
import type { GraphIR } from "@livewire/graph-ir";

/** Serializes the ReactFlow canvas state into a GraphIR document. */
export function serializeGraph(
  nodes: Node[],
  edges: Edge[],
  kind: GraphIR["kind"] = "dag"
): GraphIR {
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

  // Entry node: prefer the node of type "ingress", else first node with no incoming edges.
  // Param controls are never entries (they are canvas controls, not flow steps).
  const hasIncoming = new Set(edges.map((e) => e.target));
  const isParam = (n: Node) => (n.data as Record<string, unknown>)["nodeType"] === "param";
  const flowNodes = nodes.filter((n) => !isParam(n));
  const entryId =
    flowNodes.find((n) => (n.data as Record<string, unknown>)["nodeType"] === "ingress")?.id ??
    flowNodes.find((n) => !hasIncoming.has(n.id))?.id ??
    flowNodes[0]?.id ??
    nodes[0]?.id ??
    "";

  const params = nodes.filter(isParam).map((n) => {
    const cfg = ((n.data as Record<string, unknown>)["config"] ?? {}) as Record<string, unknown>;
    return { id: n.id, name: String(cfg["name"] ?? n.id), type: String(cfg["kind"] ?? "text") };
  });

  return {
    version: 1,
    kind,
    entry: entryId,
    nodes: irNodes,
    edges: irEdges,
    params,
  };
}

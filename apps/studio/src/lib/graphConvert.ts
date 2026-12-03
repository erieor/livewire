import type { Node, Edge } from "@xyflow/react";
import type { GraphIR } from "@livewire/graph-ir";

/** Converts a validated GraphIR to canvas nodes/edges. Existing node positions
 *  are kept by id; new nodes are laid out by depth from the entry node. */
export function graphToCanvas(
  graph: GraphIR,
  existing: Node[]
): { nodes: Node[]; edges: Edge[] } {
  const prev = new Map(existing.map((n) => [n.id, n]));

  const depth = new Map<string, number>([[graph.entry, 0]]);
  const queue = [graph.entry];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of graph.edges) {
      if (e.from === id && !depth.has(e.to)) {
        depth.set(e.to, depth.get(id)! + 1);
        queue.push(e.to);
      }
    }
  }
  const rows = new Map<number, number>();

  const nodes: Node[] = graph.nodes.map((n) => {
    const old = prev.get(n.id);
    const label = (n.config["label"] as string | undefined) ?? n.id;
    let position = old?.position;
    if (!position) {
      const d = depth.get(n.id) ?? 0;
      const row = rows.get(d) ?? 0;
      rows.set(d, row + 1);
      position = { x: 80 + d * 230, y: 100 + row * 140 };
    }
    return {
      ...(old ?? {}),
      id: n.id,
      type: "livewireNode",
      position,
      data: { label, nodeType: n.type, config: n.config },
    };
  });

  const edges: Edge[] = graph.edges.map((e) => ({
    id: e.id,
    source: e.from,
    target: e.to,
    type: "livewireEdge",
    label: e.when ?? "",
    data: { when: e.when },
  }));

  return { nodes, edges };
}

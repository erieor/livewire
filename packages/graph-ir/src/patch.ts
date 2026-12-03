import { z } from "zod";
import { compileGraph, type GraphIR, type IRNode, type IREdge } from "./index.js";

// ---------------------------------------------------------------------------
// Graph patch: a small, explicit, JSON edit to a GraphIR.
// Applied atomically: any failure returns an error and the input is untouched.
// ---------------------------------------------------------------------------

const nodeSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  config: z.record(z.unknown()).default({}),
  timeoutMs: z.number().positive().optional(),
});

const edgeSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  when: z.string().optional(),
});

const opSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("add_node"), node: nodeSchema }),
  z.object({ op: z.literal("remove_node"), id: z.string().min(1) }),
  z.object({ op: z.literal("replace_node"), node: nodeSchema }),
  z.object({ op: z.literal("add_edge"), edge: edgeSchema }),
  z.object({ op: z.literal("remove_edge"), id: z.string().min(1) }),
  z.object({ op: z.literal("replace_edge"), edge: edgeSchema }),
  z.object({ op: z.literal("set_entry"), id: z.string().min(1) }),
]);

export const MAX_PATCH_OPS = 100;

export const graphPatchSchema = z.union([
  z.object({
    version: z.literal(1),
    mode: z.literal("replace_graph"),
    nodes: z.array(nodeSchema).min(1),
    edges: z.array(edgeSchema),
    entry: z.string().min(1).optional(),
  }),
  z.object({
    version: z.literal(1),
    mode: z.literal("ops"),
    ops: z.array(opSchema).min(1).max(MAX_PATCH_OPS),
  }),
]);

export type GraphPatch = z.infer<typeof graphPatchSchema>;
export type GraphPatchOp = z.infer<typeof opSchema>;

export type ApplyPatchResult =
  | { ok: true; graph: GraphIR }
  | { ok: false; error: string };

/** Validates untrusted data (e.g. model output) as a GraphPatch. */
export function parseGraphPatch(
  raw: unknown
): { ok: true; patch: GraphPatch } | { ok: false; error: string } {
  const r = graphPatchSchema.safeParse(raw);
  if (!r.success) {
    const msg = r.error.errors
      .slice(0, 5)
      .map((e) => `${e.path.join(".") || "patch"}: ${e.message}`)
      .join("; ");
    return { ok: false, error: `Invalid patch: ${msg}` };
  }
  return { ok: true, patch: r.data };
}

/**
 * Applies a patch to a graph and validates the result with compileGraph.
 * Never mutates `graph`. Removing a node also removes its edges.
 */
export function applyGraphPatch(graph: GraphIR, rawPatch: unknown): ApplyPatchResult {
  const parsed = parseGraphPatch(rawPatch);
  if (!parsed.ok) return parsed;
  const patch = parsed.patch;

  try {
    let nodes: IRNode[] = graph.nodes.map((n) => ({ ...n }));
    let edges: IREdge[] = graph.edges.map((e) => ({ ...e }));
    let entry = graph.entry;

    if (patch.mode === "replace_graph") {
      nodes = patch.nodes as IRNode[];
      edges = patch.edges as IREdge[];
      entry =
        patch.entry ??
        nodes.find((n) => n.type === "ingress")?.id ??
        nodes[0]!.id;
    } else {
      for (const op of patch.ops) {
        switch (op.op) {
          case "add_node":
            if (nodes.some((n) => n.id === op.node.id))
              throw new Error(`add_node: node "${op.node.id}" already exists`);
            nodes.push(op.node as IRNode);
            break;
          case "replace_node": {
            const i = nodes.findIndex((n) => n.id === op.node.id);
            if (i < 0) throw new Error(`replace_node: unknown node "${op.node.id}"`);
            nodes[i] = op.node as IRNode;
            break;
          }
          case "remove_node":
            if (!nodes.some((n) => n.id === op.id))
              throw new Error(`remove_node: unknown node "${op.id}"`);
            nodes = nodes.filter((n) => n.id !== op.id);
            edges = edges.filter((e) => e.from !== op.id && e.to !== op.id);
            break;
          case "add_edge":
            if (edges.some((e) => e.id === op.edge.id))
              throw new Error(`add_edge: edge "${op.edge.id}" already exists`);
            edges.push(op.edge);
            break;
          case "replace_edge": {
            const i = edges.findIndex((e) => e.id === op.edge.id);
            if (i < 0) throw new Error(`replace_edge: unknown edge "${op.edge.id}"`);
            edges[i] = op.edge;
            break;
          }
          case "remove_edge":
            if (!edges.some((e) => e.id === op.id))
              throw new Error(`remove_edge: unknown edge "${op.id}"`);
            edges = edges.filter((e) => e.id !== op.id);
            break;
          case "set_entry":
            entry = op.id;
            break;
        }
      }
    }

    const compiled = compileGraph({
      version: 1,
      kind: graph.kind,
      entry,
      nodes,
      edges,
      params: graph.params,
    });
    return { ok: true, graph: compiled };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Pulls the first JSON object that parses as a patch out of model text. */
export function extractPatchFromText(
  text: string
): { prose: string; patch: unknown | null } {
  const fence = /```(?:json)?\s*([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = fence.exec(text))) {
    try {
      const obj = JSON.parse(m[1]!);
      if (obj && typeof obj === "object" && "mode" in obj) {
        return { prose: text.replace(m[0], "").trim(), patch: obj };
      }
    } catch {
      /* try next block */
    }
  }
  try {
    const obj = JSON.parse(text.trim());
    if (obj && typeof obj === "object" && "mode" in obj) return { prose: "", patch: obj };
  } catch {
    /* plain prose */
  }
  return { prose: text.trim(), patch: null };
}

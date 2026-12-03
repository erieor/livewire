import { z } from "zod";

// ---------------------------------------------------------------------------
// Core types
// ---------------------------------------------------------------------------

export type NodeType =
  | "ingress"
  | "branch"
  | "handler"
  | "response"
  | "code"
  | "http_call"
  | "delay"
  | "join"
  | "state"
  | "table"
  | "param"
  | "machine_state"
  | "tool_call"
  | (string & {});

/** Node types the runtime executes natively. Unknown types run as `handler`. */
export const KNOWN_NODE_TYPES = [
  "ingress",
  "branch",
  "handler",
  "transform",
  "response",
  "code",
  "http_call",
  "delay",
  "join",
  "state",
  "table",
  "param",
  "machine_state",
  "tool_call",
] as const;

export interface IRNode {
  id: string;
  type: NodeType;
  config: Record<string, unknown>;
  timeoutMs?: number;
}

export interface IREdge {
  id: string;
  from: string;
  to: string;
  /** JS expression evaluated by the runtime to decide if this edge is taken.
   *  Variables available: `payload` (original trigger), `output` (current node output).
   *  An absent or empty `when` means "always take this edge" (else/fallback). */
  when?: string;
}

export interface IRParam {
  id: string;
  name: string;
  type: string;
}

export interface GraphIR {
  version: 1;
  kind: "dag" | "state_machine";
  entry: string;
  nodes: IRNode[];
  edges: IREdge[];
  params: IRParam[];
}

// ---------------------------------------------------------------------------
// Zod schema
// ---------------------------------------------------------------------------

const irNodeSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  config: z.record(z.unknown()).default({}),
  timeoutMs: z.number().positive().optional(),
});

const irEdgeSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  when: z.string().optional(),
});

const irParamSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.string().min(1),
});

export const graphIRSchema = z
  .object({
    version: z.literal(1),
    kind: z.enum(["dag", "state_machine"]),
    entry: z.string().min(1),
    nodes: z.array(irNodeSchema),
    edges: z.array(irEdgeSchema),
    params: z.array(irParamSchema).default([]),
  })
  .superRefine((val, ctx) => {
    const nodeIds = new Set(val.nodes.map((n) => n.id));

    // No duplicate node ids
    if (nodeIds.size !== val.nodes.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate node ids detected",
      });
    }

    // Entry node must exist
    if (!nodeIds.has(val.entry)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Entry node "${val.entry}" does not exist in nodes array`,
      });
    }

    // param controls: non-empty, unique names (they become keys of `params`)
    const paramNames = new Set<string>();
    for (const n of val.nodes) {
      if (n.type !== "param") continue;
      const name = String(n.config["name"] ?? "").trim();
      if (!name) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Param node "${n.id}" needs a non-empty config.name`,
        });
      } else if (paramNames.has(name)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate param name "${name}"`,
        });
      }
      paramNames.add(name);
    }

    // No duplicate edge ids
    const edgeIds = new Set(val.edges.map((e) => e.id));
    if (edgeIds.size !== val.edges.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate edge ids detected",
      });
    }

    // Edge from/to must reference existing nodes
    for (const edge of val.edges) {
      if (!nodeIds.has(edge.from)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Edge "${edge.id}" references unknown from-node "${edge.from}"`,
        });
      }
      if (!nodeIds.has(edge.to)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Edge "${edge.id}" references unknown to-node "${edge.to}"`,
        });
      }
    }
  });

// ---------------------------------------------------------------------------
// compileGraph
// ---------------------------------------------------------------------------

export function compileGraph(doc: unknown): GraphIR {
  const result = graphIRSchema.safeParse(doc);
  if (!result.success) {
    const messages = result.error.errors.map((e) => e.message).join("; ");
    throw new Error(`Invalid GraphIR: ${messages}`);
  }
  return result.data as GraphIR;
}

// ---------------------------------------------------------------------------
// Demo graph factory
// ---------------------------------------------------------------------------

export function makeDemoGraph(): GraphIR {
  return {
    version: 1,
    kind: "dag",
    entry: "ingress-1",
    nodes: [
      {
        id: "ingress-1",
        type: "ingress",
        config: { label: "HTTP Request" },
      },
      {
        id: "branch-1",
        type: "branch",
        config: { label: "Branch: kind?" },
      },
      {
        id: "handler-ok",
        type: "handler",
        config: {
          label: "Handle OK",
          transform: "{ ...output, handled: true, path: 'ok' }",
        },
      },
      {
        id: "handler-err",
        type: "handler",
        config: {
          label: "Handle Error",
          transform: "{ ...output, handled: true, path: 'error' }",
        },
      },
      {
        id: "response-1",
        type: "response",
        config: { label: "Response", statusCode: 200 },
      },
    ],
    edges: [
      { id: "e1", from: "ingress-1", to: "branch-1" },
      {
        id: "e2",
        from: "branch-1",
        to: "handler-ok",
        when: `payload.kind === "ok"`,
      },
      {
        id: "e3",
        from: "branch-1",
        to: "handler-err",
        when: `payload.kind !== "ok"`,
      },
      { id: "e4", from: "handler-ok", to: "response-1" },
      { id: "e5", from: "handler-err", to: "response-1" },
    ],
    params: [{ id: "p1", name: "kind", type: "string" }],
  };
}
export * from "./patch.js";

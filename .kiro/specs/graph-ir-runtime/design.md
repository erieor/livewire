# Graph IR & Runtime — Design

## Graph IR Type

```ts
// packages/graph-ir/src/index.ts

export type NodeType = "ingress" | "branch" | "handler" | "response" | "code";

export interface IRNode {
  id: string;
  type: NodeType | string;   // string allows forward-compat
  config: Record<string, unknown>;
  timeoutMs?: number;
}

export interface IREdge {
  id: string;
  from: string;
  to: string;
  when?: string;   // evaluated expression; falsy = always taken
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
```

## Zod Schema (abbreviated)

```ts
const irNodeSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  config: z.record(z.unknown()),
  timeoutMs: z.number().positive().optional(),
});

const irEdgeSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  when: z.string().optional(),
});

const graphIRSchema = z.object({
  version: z.literal(1),
  kind: z.enum(["dag", "state_machine"]),
  entry: z.string().min(1),
  nodes: z.array(irNodeSchema),
  edges: z.array(irEdgeSchema),
  params: z.array(z.object({ id: z.string(), name: z.string(), type: z.string() })),
}).superRefine((val, ctx) => {
  // entry node must exist
  // all edge from/to must reference existing node ids
  // no duplicate ids
});
```

## Runtime Module Layout

```
apps/runtime/src/
├── index.ts            — Hono app bootstrap, port 8787
├── routes/
│   ├── runs.ts         — POST /runs, GET /runs/:id/events
│   └── health.ts       — GET /health
├── executor/
│   ├── executor.ts     — walkGraph(), dispatch events
│   ├── nodeHandlers.ts — per-type handler functions
│   └── evalWhen.ts     — safe expression evaluator for edge `when`
└── store/
    └── runStore.ts     — in-memory Map<runId, RunRecord>
```

## Run Record

```ts
interface RunRecord {
  runId: string;
  graph: GraphIR;
  payload: unknown;
  status: "pending" | "running" | "finished" | "error";
  events: RunEvent[];
  subscribers: Set<(event: RunEvent) => void>;
}
```

## Executor Walk Algorithm

```
walkGraph(graph, payload, emit):
  emit run_started
  sandbox ← await sandboxDriver.start(runId)   // attempt Docker
  emit sandbox_ready | sandbox_unavailable
  
  currentNodeId ← graph.entry
  currentValue  ← payload
  visited       ← Set()
  
  while currentNodeId not null:
    node ← graph.nodes[currentNodeId]
    emit node_entered(nodeId, input=currentValue)
    output ← await nodeHandlers[node.type](node.config, currentValue, ctx)
    emit node_exited(nodeId, output)
    
    outEdges ← graph.edges.filter(e => e.from === currentNodeId)
    nextEdge ← outEdges.find(e => evalWhen(e.when, output, payload)) ?? outEdges[0] ?? null
    
    if nextEdge:
      emit edge_fired(nextEdge.id, from, to)
      currentNodeId ← nextEdge.to
      currentValue  ← output
    else:
      currentNodeId ← null
  
  emit run_finished(output=currentValue)
  await sandboxDriver.stop(runId)
```

## evalWhen

Expressions like `payload.kind === "ok"` are evaluated with:
```ts
const fn = new Function("payload", "output", `return (${expr});`);
return Boolean(fn(payload, output));
```
Errors in evaluation are caught; the edge is treated as not taken.

## SSE Protocol

Each event is sent as:
```
event: <type>\n
data: <JSON>\n
\n
```

The studio opens a standard `EventSource` to `GET /runs/:id/events`. Hono's `streamSSE` helper is used server-side.

## Node Handler Contracts

| Type | Input | Output |
|---|---|---|
| `ingress` | trigger payload | payload (pass-through, may add metadata) |
| `branch` | any value | same value (branching determined by edge `when`) |
| `handler` | any value | transformed value (config.transform JS expr, or identity) |
| `response` | any value | `{ status, body }` object |
| `code` | any value | result of config.code function (milestone 1: stub) |

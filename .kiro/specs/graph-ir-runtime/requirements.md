# Graph IR & Runtime — Requirements

## Feature
The Graph IR is the serializable JSON contract between studio and runtime. The runtime receives a Graph IR document, validates it, and executes it server-side, streaming events to the studio.

## Requirements

### REQ-R1: Graph IR schema
`@livewire/graph-ir` MUST export:
- `GraphIR` TypeScript type
- `graphIRSchema` Zod schema that validates a `GraphIR` object
- `compileGraph(doc: unknown): GraphIR` — validates and returns a typed IR or throws

The schema MUST enforce:
- `version: 1` (literal)
- `kind: "dag" | "state_machine"`
- `entry` references an existing node id
- Each edge `from` and `to` references existing node ids
- No duplicate node ids, no duplicate edge ids

### REQ-R2: Node types in IR
The IR MUST accept these `type` values on nodes: `ingress`, `branch`, `handler`, `response`, `code`. Additional types are allowed and treated as `handler` by the executor.

### REQ-R3: Runtime POST /runs
`POST /runs` MUST:
- Accept `Content-Type: application/json` body `{ graph: unknown, payload: unknown }`.
- Validate the graph with `compileGraph`; return HTTP 400 with error details on failure.
- Create a run record `{ runId, graph, payload, status: "pending", events: [] }`.
- Start graph execution asynchronously (not blocking the HTTP response).
- Return `{ runId }` immediately with HTTP 202.

### REQ-R4: Runtime GET /runs/:id/events
`GET /runs/:id/events` MUST:
- Return `Content-Type: text/event-stream` with `Cache-Control: no-cache`.
- Flush all already-recorded events for the run immediately (catch-up).
- Then stream new events as they are appended until `run_finished` or `run_error`.
- Return HTTP 404 if the run id does not exist.

### REQ-R5: Executor event sequence
The executor MUST emit events in this order per run:
1. `run_started { runId, graph, payload }`
2. `sandbox_ready { runId }` OR `sandbox_unavailable { runId, reason }`
3. For each node visited: `node_entered { runId, nodeId, input }`, then `node_exited { runId, nodeId, output }`
4. For each edge traversed: `edge_fired { runId, edgeId, from, to }`
5. `log { runId, level, message }` — zero or more, interleaved
6. `run_finished { runId, output }` or `run_error { runId, error }`

### REQ-R6: Branch evaluation
Branch nodes MUST evaluate the `when` expression of each outgoing edge in definition order. The first edge whose `when` expression evaluates to truthy MUST be taken. An edge with no `when` is treated as an else/fallback. Expression evaluation MUST happen in the runtime process (never in the browser) using a safe evaluator (e.g. `new Function` with a restricted context, or a micro-expression library).

### REQ-R7: CORS
The runtime MUST set permissive CORS headers on all routes for the development setup (Allow-Origin: `http://localhost:3000`).

### REQ-R8: Health check
`GET /health` MUST return `{ status: "ok", version: "1" }` with HTTP 200.

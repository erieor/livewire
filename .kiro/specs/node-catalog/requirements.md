# Node Catalog — Requirements

Extends the original node set (`ingress`, `branch`, `handler`/`transform`, `response`, `code`) with the v1 catalog. Every type is addable from the studio Node Palette, configurable in the config panel, and executed by the runtime. No stubs.

## User stories

- NC-R1: As a developer I call an external HTTP API from a graph without my browser or the sandbox making the request.
- NC-R2: As a developer I add delays, joins, and persisted state/tables to build async pipelines.
- NC-R3: As a developer I drive a run with slider / switch / text controls on the canvas.
- NC-R4: As a developer I model a state machine with guarded transitions and loops.
- NC-R5: As a developer I declare a tool (HTTP or code) and invoke it from a node.

## Acceptance criteria

1. **http_call**: executed by the runtime process only. Config: `method`, `url`, `headers`, `body`, `timeoutMs`, `failOnStatus`. `{{payload.x}}`, `{{input.x}}`, `{{params.x}}` substitution is documented in `design.md`.
2. **SSRF** (applies to `http_call` and HTTP `tool_call`): http/https only, no URL credentials. Blocks loopback, private, link-local (incl. 169.254.169.254), CGNAT, multicast/reserved, IPv6 loopback/ULA/link-local, IPv4-mapped IPv6, and metadata hostnames. DNS is resolved and every address is checked, and the socket's own lookup re-checks (anti-rebinding). Redirects are capped at 3 and each target is re-checked. Timeout (default 8s, max 15s), response cap 1 MiB, request body cap 256 KiB. There is no switch that allows private ranges.
3. **delay**: waits `config.ms`; hard cap 10 000 ms. Larger values are clamped and a warn log says so. Negative or non-numeric values fail the node.
4. **join**: runs after all incoming edges are resolved. Mode `all` (default) requires every incoming edge to have fired; mode `settled` needs at least one. A skipped join propagates dead edges so nothing deadlocks.
5. **state** (KV: get/set/incr/delete/list) and **table** (insert/select/clear) persist in SQLite (`document_state`, `document_rows`) keyed by the run's `docId`. A run without a `docId` fails the node with an explicit message. Nothing is written to a global scope. Published/webhook runs have no `docId`.
6. **param**: `slider` (min/max/step), `switch`, `text`. Studio sends `params` with Play. The runtime merges effective params into the payload as `payload.params`, and exposes `params` to transforms and guards. Values are coerced to the declared kind (slider clamped, unknown names dropped).
7. **state_machine** (`graph.kind`): nodes are states, edges are transitions, first truthy guard wins, `config.final` ends the machine. Loops run up to `maxHops` (default 100, hard max 1000, set on the entry state). Exceeding it is a `run_error`.
8. **tool_call**: `config.tool = { name, kind: "http" | "code", http | code }`, `config.args`. HTTP tools use the same proxy and SSRF rules. Code tools run in the same per-run sandbox container as `code` nodes; with `sandbox_unavailable` they fail honestly (they do not run on the host).
9. `compileGraph` rejects param nodes with empty or duplicate names. Unknown node types still run as `handler`.
10. The config panel has typed fields per type plus a raw JSON fallback. Edge guards are editable in the studio.
11. Sandbox containers add `--cap-drop ALL`, `--security-opt no-new-privileges`, `--pids-limit 128` to the existing limits. runsc/gVisor is not installed and not claimed.

## Non-goals

- Secrets storage / encrypted secrets (later slice), connector marketplace, E2B, Postgres requirement.
- Letting the sandbox or browser make outbound calls.

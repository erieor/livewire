# Node Catalog — Design

## Executor model (`apps/runtime/src/executor/executor.ts`)

Two engines, chosen by `graph.kind`.

**DAG: token/activation with dead-path elimination.**
- Every edge is `pending | fired | dead`. Nodes run as concurrent async tasks.
- A non-join node runs once, on its first fired incoming edge. Later activations are logged and ignored (this is also the cycle guard).
- After a node runs, outgoing edges are chosen: `branch` fires the first truthy `when`; every other type fires all truthy edges (`config.fanout: "first" | "all"` overrides). Untaken edges become `dead`.
- A `join` is evaluated whenever one of its incoming edges changes. When none is pending: mode `all` runs it only if all fired, mode `settled` if at least one fired. Otherwise it is skipped, its outgoing edges become `dead`, and the check cascades. The join input is `{ [fromNodeId]: value }`.
- The run ends when no tasks remain. `run_finished.output` is the last leaf's output (`leaves` lists all leaves when more than one).
- The demo graph (ingress → branch → handler → response) behaves exactly as before: single path, one leaf.

**State machine.** One token. Run the state, stop if `final`, otherwise take the first outgoing edge whose guard is truthy (guard variables: `payload`, `output`, `params`, `hops`, `state`). No match halts cleanly. `hops` counts executions; exceeding `maxHops` ends in `run_error`. No visited-set, so loops work.

## Node semantics

| type | config | output |
|---|---|---|
| http_call | method, url, headers, body, timeoutMs, failOnStatus | `{ status, ok, url, redirects, headers, body }`. HTTP ≥400 fails the node unless `failOnStatus:false` |
| delay | ms (cap 10000) | input unchanged |
| join | mode `all`\|`settled` | `{ fromId: value }` |
| state | op get/set/incr/delete/list, key, value, by | `{ key, value }`, `{ key, deleted }`, `{ entries }` |
| table | op insert/select/clear, table, row, where, limit | `{ table, id, row }`, `{ table, count, rows:[{id,row}] }`, `{ table, deleted }` |
| param | name, kind, min/max/step, value | input plus `name: value` when reached in a path |
| machine_state | transform, final, maxHops | like `handler` |
| tool_call | tool{name,kind,http\|code}, args | `{ tool, kind, args, result }` |

`code` nodes now fail (`node_failed`) when the snippet throws; with no sandbox they still pass input through and log a warning (unchanged).

## Templating (`templating.ts`)

`{{path}}` with roots `input`, `payload`, `params` (and `args` inside a tool). Dot/`[n]` paths only, no evaluation. A string that is exactly one template yields the raw value. Embedded templates are stringified; in URLs they are `encodeURIComponent`'d. A URL that is exactly one template is used as-is and still goes through the SSRF guard.

## SSRF (`ssrf.ts`)

`safeFetch` uses `node:http(s)` with a custom `lookup`. Each hop: parse URL, check scheme/credentials/hostname, `dns.lookup(all)` and check all addresses, then connect through a lookup that checks again. Redirects are followed manually (max 3), headers `authorization`/`cookie` are dropped on cross-origin redirects. Operator opt-in `LIVEWIRE_HTTP_ALLOW_FAKEIP=1` un-blocks only 198.18.0.0/15, for environments whose DNS returns fake IPs in that range. Loopback, private, link-local and metadata stay blocked.

## Params

Defaults come from graph `param` nodes (`config.value`); `POST /runs { params }` overrides. `resolveParams` coerces. The effective payload is `{...payload, params}` (or `{value: payload, params}` for non-object payloads) and is what ingress receives and what is stored on the run.

## Persistence

`document_state(doc_id, key, value_json, updated_at, PK(doc_id,key))` and `document_rows(id, doc_id, tbl, row_json, created_at)`, created in the existing idempotent libsql migrations. `incr` is a transaction. `POST /runs` accepts `docId` (404 if unknown).

## Studio

`lib/nodeCatalog.ts` drives the palette, default configs and config-panel fields. `ParamBar` shows live controls for param nodes. Toolbar has a Mode selector (DAG / State machine) stored in `graph.kind`. `EdgePanel` edits guards. `collectParams` builds the `params` sent with Play.

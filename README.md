# ⚡ Livewire

> **Developer studio where the canvas is the runtime.**
>
> Draw a protocol / pipeline / state machine. Press Play. The drawing executes on a real
> server-side runtime with an isolated sandbox. The browser only visualizes the run via streaming
> events — it never executes your graph.
>
> Two engineers can open the same saved document and edit it simultaneously: Yjs CRDT keeps both
> canvases in sync, presence cursors show where each person is, and all changes are persisted even
> across service restarts.

---

## Quick start

### Prerequisites

- Node.js ≥ 20
- pnpm ≥ 8  (`npm install -g pnpm`)
- Docker (optional — the runtime works without it; a `sandbox_unavailable` event is emitted instead. See [Sandbox](#sandbox) for the docker-group requirement.)

### Install

```bash
git clone <repo>
cd livewire
pnpm install
```

### Build shared packages

```bash
pnpm --filter @livewire/graph-ir build
pnpm --filter @livewire/sandbox build
pnpm --filter @livewire/canvas-engine build
pnpm --filter @livewire/sync build
pnpm --filter @livewire/runtime build
```

### Run (dev mode)

**All three services at once:**

```bash
pnpm dev
```

This starts sync (port 8788), runtime (port 8787), and studio (port 3000) concurrently. The runtime inherits your shell's groups; for a real Docker sandbox see [Sandbox](#sandbox).

**Or start each service individually:**

```bash
# Terminal 1 — Sync service (Yjs WebSocket server)
node apps/sync/dist/index.js

# Terminal 2 — Runtime API (Hono/Node.js)
node apps/runtime/dist/index.js

# Terminal 3 — Studio (Next.js dev server)
pnpm --filter @livewire/studio dev
```

### URLs

| Service | URL |
|---|---|
| Studio (canvas) | http://localhost:3000 |
| Runtime API | http://localhost:8787 |
| Runtime health | http://localhost:8787/health |
| Sync WebSocket | ws://localhost:8788 |
| Sync health | http://localhost:8788 |

---

## 15-second Play path

1. Open http://localhost:3000 — a demo graph loads automatically.
2. The graph has: `HTTP Request` → `Branch: kind?` → `Handle OK` / `Handle Error` → `Response`.
3. The trigger payload is pre-filled as `{ "kind": "ok" }`. Edit it if you want.
4. Press **▶ Play**.
5. The studio POSTs the graph + payload to the runtime.
6. Watch nodes light up in orange as they execute, edges turn orange as they fire.
7. The Event Log at the bottom shows every `node_entered`, `edge_fired`, `node_exited`, and `run_finished` event.
8. If the sandbox cannot start (Docker missing, or the runtime lacks docker-group access) you'll see a yellow `Sandbox: unavailable` badge. The graph still executes on the server process.

---

## Node catalog and live debug

Every node below is in the studio palette, has typed fields in the config panel, and executes on the runtime. Specs: `.kiro/specs/node-catalog/`, `.kiro/specs/live-debug/`.

| Node | What it does |
|---|---|
| `http_call` | Outbound HTTP made by the **runtime process** (never the sandbox or the browser). `{{payload.x}}`, `{{input.x}}`, `{{params.x}}` work in URL, headers, body. SSRF-guarded (below). HTTP ≥ 400 fails the node unless `failOnStatus` is false. |
| `delay` | Waits `ms`, capped at **10 000 ms** (larger values are clamped with a warning; negative values fail). |
| `join` | Waits for incoming edges. `mode: "all"` (default) needs every edge fired; `"settled"` continues if at least one fired. Output is `{ fromNodeId: value }`. |
| `state` | Per-document key/value (`get`, `set`, `incr`, `delete`, `list`) in SQLite. |
| `table` | Per-document rows (`insert`, `select`, `clear`) in SQLite. |
| `param` | Slider / switch / text control. The studio sends all values as `params` on Play; they appear as `payload.params`, and as `params` in transforms and guards. |
| `machine_state` | A state in a state machine (set **Mode: State machine** in the toolbar). |
| `tool_call` | Declared tool: `{ name, kind: "http" \| "code", http \| code }`. HTTP tools use the same proxy and SSRF rules. Code tools run in the per-run sandbox, and fail with a clear error when the sandbox is unavailable. |

**State and tables need a saved document.** `state`/`table` use the run's `docId` (the studio sends it once you Save or Open a document). A run with no `docId` fails the node with an explicit message; nothing is written globally. Published pages and webhooks never get a `docId`.

**Graph modes.** `dag`: branches fan out in parallel (a `branch` node takes the first truthy edge; other nodes fire every truthy edge) and `join` merges them. `state_machine`: each node is a state, the first truthy edge guard wins, `final: true` ends it, and loops are allowed up to `maxHops` (default 100, max 1000, set on the entry state). Click an edge to edit its guard (`payload`, `output`, `params`, `hops`, `state` are in scope).

**SSRF rules for outbound HTTP.** http/https only, no credentials in the URL. Loopback, private (10/8, 172.16/12, 192.168/16), link-local and cloud metadata (169.254.0.0/16), CGNAT, multicast/reserved, IPv6 loopback/ULA/link-local, IPv4-mapped IPv6 and metadata hostnames are blocked. DNS is resolved and every address is checked, then re-checked on the connecting socket (anti-rebinding). At most 3 redirects, each re-checked. Timeout 8 s default / 15 s max, response limit 1 MiB. If your DNS returns fake IPs in 198.18.0.0/15 (some egress proxies), start the runtime with `LIVEWIRE_HTTP_ALLOW_FAKEIP=1`; that unblocks only that range.

**Live debug.** While a run is active the toolbar shows Pause / Resume / Step / Cancel. Pause is cooperative: no new node starts, and a running `delay` freezes; a `docker exec` or HTTP request already in flight finishes. Step runs one more node, then stays paused. Cancel ends the run as `cancelled` (never `run_finished`). If the runtime process restarts while a run is `pending`, `running` or `paused`, the next startup marks it **`interrupted`** and appends a `run_interrupted` event (`reason: "runtime_restart"`). It is not resumed (node side effects could repeat); its earlier events stay readable through `GET /runs/:id`, the SSE stream and `GET /runs`. A node that throws or an `http_call`/tool that fails emits `node_failed`, is highlighted red with the message, and the run ends with `run_error`. **Rerun from failure** (`POST /runs/:id/rerun`, optional `{ "nodeId" }`) starts a new run at the failed node with the input it received. Limits: side effects are not undone, the sandbox is a new container, and a deterministic failure fails again (pass an upstream `nodeId` to re-execute earlier steps).

```bash
curl -X POST localhost:8787/runs/$RUN/pause     # also: resume, step, cancel, rerun
curl localhost:8787/runs/$RUN                   # status + events
```

Proofs (runtime on :8787, studio on :3000):

```bash
node scripts/v1-nodes-debug-proof.mjs        # API-level checks for every node type and the debug controls
node scripts/studio-nodes-debug-e2e.mjs      # headless Chrome drives the studio (needs google-chrome)
```

---

## Save / open documents

Documents are named graphs stored in SQLite (`data/livewire.sqlite`) and survive restarts.

```bash
# Create a document
curl -X POST http://localhost:8787/documents \
  -H "Content-Type: application/json" \
  -d '{"name":"My Pipeline","graph":{...},"params":"{\"kind\":\"ok\"}"}'
# → {"docId":"uuid"}

# List documents
curl http://localhost:8787/documents
# → [{"id":"...","name":"My Pipeline","updated_at":1234567890}]

# Get a document
curl http://localhost:8787/documents/{id}
# → {id, name, graph, viewport, params, createdAt, updatedAt}

# Update a document
curl -X PUT http://localhost:8787/documents/{id} \
  -H "Content-Type: application/json" \
  -d '{"name":"Renamed","graph":{...}}'
# → {"ok":true}
```

In the Studio: use the **Save** and **Open** buttons in the toolbar.

---

## Fork, history, secrets, collaborators

None of these needs a login. With auth off everything below works anonymously, except the pieces that are explicitly "auth on" or "key on".

### Fork a published page

The **Fork** button on `/p/:slug` copies the published graph and default payload into a new document named `"<name> (fork)"` and opens it in the studio (`/?doc=<id>`). The published `allowedParams` whitelist is copied too, into its own column `documents.allowed_params` (JSON array). `GET /documents/:id` returns it, `PUT /documents/:id {"allowedParams":[...]}` changes it, and `POST /publish` with that `docId` and no `allowedParams` field reuses it, so republishing the fork from the studio keeps the whitelist. API:

```bash
curl -X POST http://localhost:8787/published/{slug}/fork
# → {"docId":"...","name":"... (fork)","forkedFrom":"{slug}","allowedParams":["..."]}
```

With auth on, the caller must be signed in and becomes the owner.

### Revision history

A snapshot is stored after create, save, publish (when a `docId` is given), fork, and restore (newest 100 per document). The **History** toolbar button (shown when a document is open) lists them and restores one; restore adds its own revision.

```bash
curl http://localhost:8787/documents/{id}/revisions
curl http://localhost:8787/documents/{id}/revisions/{rid}
curl -X POST http://localhost:8787/documents/{id}/revisions/{rid}/restore
```

### Encrypted secrets (off unless you set a key)

Per-document secrets are stored as ciphertext in `document_secrets`. The feature is **off** unless the runtime process has `LIVEWIRE_MASTER_KEY` (at least 32 characters). Without it, `GET /secrets/status` returns `{"enabled":false,"reason":...}` and storing a secret returns `503`; nothing is written. No key is shipped or generated by the project.

```bash
# Generate your own key and give it to the runtime process only (do not commit it):
LIVEWIRE_MASTER_KEY="$(openssl rand -base64 32)" sg docker -c 'node apps/runtime/dist/index.js'
```

For local development you may instead point `LIVEWIRE_MASTER_KEY_FILE` at a file under `data/` (gitignored). Keep it out of version control. Losing the key makes stored secrets unreadable; to change it, rotate (below), do not just swap it.

- Algorithm: AES-256-GCM, data key from HKDF-SHA256 over the master key with a random 16-byte salt per value, random 12-byte IV, AAD = document id + secret name.
- API: `GET /documents/:id/secrets` (names only), `PUT /documents/:id/secrets/:name` with `{ "value": "..." }`, `DELETE`. No endpoint returns a value.
- Use: `{{secrets.NAME}}` in an `http_call` (or HTTP `tool_call`) **header** value. The runtime substitutes it server-side for runs attached to the document, and replaces the value with `[REDACTED]` in every event, run snapshot, and persisted run. Published pages and webhook runs get no secrets and show none.
- Redaction: besides the exact value, values of at least 8 characters are also scrubbed in these forms: trimmed copy, base64 and base64url (padded or not), percent and form encoding, JSON string escapes and `\uXXXX` escapes. Quotes, commas, newlines and padding around a match do not keep it visible. Shorter values get exact matching only, so ordinary payloads are not smashed. Not caught: hashes, halves split and reassembled, compression, other transforms, base64 of a longer string containing the value at an unaligned offset.
- Limits: anyone who can run a graph on a document can send its secrets to a public host, so treat write access to a document as access to its secrets.

#### Rotating the master key

Operator action on the runtime host. Keys come only from the environment or key files; they are never sent over HTTP, printed, or logged. There is no HTTP rotate route.

1. Keep the old key as the previous key and add the new one as current: `LIVEWIRE_MASTER_KEY` (or `_FILE`) = new, `LIVEWIRE_PREVIOUS_MASTER_KEY` (or `LIVEWIRE_PREVIOUS_MASTER_KEY_FILE`) = old. Both need at least 32 characters. While both are set, runs decrypt rows on either key, so a restart mid-migration loses nothing.
2. Run `pnpm --filter @livewire/runtime build`, then from the repo root with the same environment: `node apps/runtime/dist/cli/rotateSecrets.js` (run it from the repo root so the default `data/livewire.sqlite` resolves; set `DATABASE_URL` if the runtime uses another database).
3. It prints counts only, for example `{"rotated":3,"alreadyCurrent":0,"failed":0,"skipped":0,"failedNames":[]}`. Exit code 0 = clean, 1 = some rows no key could decrypt (left untouched, listed by document id and name; nothing is deleted), 2 = secrets are off or an error occurred. Running it again is safe and reports `rotated: 0`.
4. When `failed` is 0 and `skipped` is 0, remove the previous key and restart the runtime.

Without a current key the command does nothing (secrets stay off). A previous key alone never turns the feature on. `.env.example` lists no key values.

### Collaborators (auth on only)

With auth enabled, an owner can invite a GitHub user (login or numeric id) as `editor` or `viewer`: `POST /documents/:id/collaborators {"login":"octocat","role":"editor"}`. With auth off these endpoints return `503 {"enabled":false}` and the History panel hides the invite form. For the runtime to enforce roles it needs the same `AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` in its own environment as the studio; the studio sends a short-lived signed token from `/api/auth/runtime-token`. Documents created while auth was off have no owner and stay open. With auth on, a signed-in user can **claim** one (History panel → *Claim this document*, or `POST /documents/:id/claim`). The claim is a compare-and-set on `owner_id IS NULL`: the first caller wins, an already-owned document answers `409` and is never taken over. With auth off the claim route answers `503 {"enabled":false}`. `GET /documents/:id/access` reports the caller's `role`, `canWrite` and `claimable`.

**Yjs rooms (`apps/sync`).** With auth off the sync service accepts any client with no token, as before. With auth on (same three `AUTH_*` values in the sync environment, plus `RUNTIME_URL` if the runtime is not on `http://localhost:8787`), the studio appends `?token=<actor token>` to the WebSocket URL. Sync verifies the HMAC token, asks the runtime for the role, and then: owner/editor read and write; a viewer receives the document and live updates but its update messages are dropped; anyone else is refused (close codes `4401` sign-in/invalid token, `4403` no access, `4404` unknown doc, `4503` runtime unreachable). Roles are re-checked every 30 s (`SYNC_ROLE_RECHECK_MS`). **Viewer lock in the studio:** when auth is on and `GET /documents/:id/access` says the signed-in role is `viewer` (`canWrite:false`), the studio canvas is read-only (no drag, connect or delete), and the palette, Save, Publish, Import, Play, Rerun, node/edge config, Param controls, AI patch apply, secrets and invite forms are disabled. Pan, zoom, inspecting nodes, Open and History stay available. Auth off, owner, editor, or no open document: nothing is locked. The role is re-read when a document is opened and when the tab regains focus. The server still enforces everything; the lock is a UI guard. The real GitHub sign-in flow has not been driven live (it needs the maintainer's OAuth App); the lock is proven with real access payloads and code-level checks (`scripts/studio-viewer-lock-proof.mjs`, `scripts/v1-leftovers-proof.mjs`).

The enabled path has only been tested with fake users and signed test tokens (no GitHub OAuth App was available).

Proof: `node scripts/v1-share-secrets-proof.mjs` (add `--secrets-on` to also start a throwaway runtime with an in-memory key).

Proof for sync roles, claim, fork `allowedParams` and run recovery: `node scripts/v1-leftovers-proof.mjs`. It starts its own runtime and sync on ports 18787/18788 with a temp SQLite file and a clean environment (fake `AUTH_*` values for the auth-on part, no real credentials), kills a throwaway runtime mid-run, and restarts it with `sg docker`.

---

## Publish / playable page

Publish a snapshot of a graph so anyone can run it at a shareable URL.

```bash
# Publish a graph
curl -X POST http://localhost:8787/publish \
  -H "Content-Type: application/json" \
  -d '{"name":"Demo","graph":{...},"payload":"{\"kind\":\"ok\"}","allowedParams":["kind"]}'
# → {"slug":"abc123","url":"http://localhost:3000/p/abc123"}

# View the published page
open http://localhost:3000/p/abc123
```

The playable page `/p/:slug`:
- Shows a **read-only** canvas with the published graph structure.
- Lets the visitor edit the allowed params.
- Presses **Play** to execute server-side — same SSE event stream.
- Does **not** join the multiplayer collab room (read-only).

---

## Webhook

Trigger a run of a published graph via HTTP:

```bash
curl -X POST http://localhost:8787/h/{slug} \
  -H "Content-Type: application/json" \
  -d '{"kind":"error"}'
# → {"runId":"run-..."}

# Then stream the events
curl "http://localhost:8787/runs/{runId}/events"
```

The JSON body may only override params listed in `allowedParams` when the graph was published.

---

## Realtime collaboration

When two browsers open the **same saved document**, they collaborate in real time via Yjs CRDT over
WebSocket through the sync service.

### How it works

1. After you **Save** or **Open** a document, the studio connects to `ws://localhost:8788/doc:{docId}`.
2. Node positions, configs, and edges are stored in a shared `Y.Doc`. Any change either peer makes
   propagates to the other within milliseconds.
3. Each peer's canvas pointer position and display name are broadcast via Yjs Awareness. Other peers
   see a coloured cursor with a name tag.
4. The collab badge in the toolbar shows **● collab** (connected) or **○ collab: offline** (sync
   service unreachable — editing continues locally and auto-reconciles when it reconnects).
5. The sync service persists the full Y.Doc state to `data/sync.sqlite` after every update. If the
   sync service restarts, the next client to connect receives the full document state.

### Quick test

```bash
# Terminal 1: start the sync service
node apps/sync/dist/index.js

# In two browser tabs: open the same saved document (Save first, then Open in second tab)
open http://localhost:3000
```

### Proof test (automated)

Requires the sync service to be running on port 8788.

```bash
cd apps/sync && node collab-proof.mjs
```

Expected output:
```
[proof] ✅ Test 1 PASS — node change propagated from A to B
[proof] ✅ Test 2 PASS — awareness state received by client B
[proof] ✅ Test 3 PASS — node change propagated from B to A
[proof] ✅ Test 4 PASS — room state recovered after client reconnect
[proof] ✅ All tests PASSED
```

### Environment variables

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8788` | Sync service WebSocket port |
| `SYNC_DB_URL` | `file:data/sync.sqlite` | libsql URL for room persistence |
| `RUNTIME_URL` | `http://localhost:8787` | Runtime used for role lookups (auth on only) |
| `SYNC_ROLE_RECHECK_MS` | `30000` | Role re-check interval for joined sockets (auth on only) |
| `AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | unset | All three set = role enforcement on; any missing = open rooms |
| `NEXT_PUBLIC_SYNC_URL` | `ws://localhost:8788` | Sync URL used by the studio client |

---

## Persistence

| Data | File | Env override |
|---|---|---|
| Documents, runs, published pages | `data/livewire.sqlite` | `DATABASE_URL` or `LIBSQL_URL` |
| Yjs room state | `data/sync.sqlite` | `SYNC_DB_URL` |

Both files are created automatically on first run and are gitignored. Both support libsql remote
URLs (e.g. `libsql://your-db.turso.io`) when you set the env var.

---

## Runtime API reference

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Returns `{ status: "ok", version: "1" }` |
| `POST` | `/runs` | Accepts `{ graph: GraphIR, payload }`, returns `{ runId }` |
| `GET` | `/runs/:id/events` | SSE stream of run events |
| `GET` | `/documents` | List all documents |
| `POST` | `/documents` | Create a document |
| `GET` | `/documents/:id` | Get a document |
| `PUT` | `/documents/:id` | Update a document |
| `GET` | `/documents/:id/revisions` | List revisions (`/:rid` to read one) |
| `POST` | `/documents/:id/revisions/:rid/restore` | Restore a revision |
| `GET` / `PUT` / `DELETE` | `/documents/:id/secrets[/:name]` | Secret names / store / delete (`503` without a master key; never returns values) |
| `GET` | `/secrets/status` | `{ enabled, reason? }` |
| `GET` / `POST` / `DELETE` | `/documents/:id/collaborators[/:principal]` | Invites (`503` while auth is off) |
| `POST` | `/publish` | Publish a graph, returns `{ slug, url }` |
| `GET` | `/published/:slug` | Get published graph by slug |
| `POST` | `/published/:slug/fork` | Copy a published page into a new document |
| `POST` | `/h/:slug` | Webhook: trigger a run of a published graph |

---

## Graph IR

```ts
{
  version: 1,
  kind: "dag" | "state_machine",
  entry: string,          // id of the first node
  nodes: Array<{
    id: string,
    type: "ingress" | "branch" | "handler" | "response" | "code" | string,
    config: Record<string, unknown>,
    timeoutMs?: number
  }>,
  edges: Array<{
    id: string,
    from: string,
    to: string,
    when?: string         // JS expression; variables: payload, output
  }>,
  params: Array<{ id: string, name: string, type: string }>
}
```

---

## Project structure

```
livewire/
├── .kiro/
│   ├── steering/           # product.md, tech.md, structure.md
│   ├── specs/              # livewire-studio/, graph-ir-runtime/, sandbox-container/,
│   │                       # canvas-engine/, persist-and-publish/, realtime-collab/,
│   │                       # fork-published/, collab-invites/, document-revisions/, document-secrets/,
│   │                       # auth-optional/, ai-graph-patch/, traffic-import/
│   └── hooks/              # Automated checks (secret-scan, typecheck)
├── apps/
│   ├── studio/             # Next.js 15 canvas surface (port 3000)
│   ├── runtime/            # Hono Node.js execution server (port 8787)
│   └── sync/               # y-websocket sync server + SQLite persistence (port 8788)
├── extensions/
│   └── traffic-capture/    # MV3 DevTools panel: capture/select traffic -> graph JSON
├── packages/
│   ├── traffic-import/     # HAR/OpenAPI -> Graph IR + credential redaction
│   ├── graph-ir/           # Shared IR types + Zod validation
│   ├── sandbox/            # SandboxDriver interface + DockerDriver
│   └── canvas-engine/      # Livewire visual canvas (nodes, edges, overlays)
├── data/
│   ├── livewire.sqlite     # Runtime persistence (gitignored)
│   └── sync.sqlite         # Yjs room state (gitignored)
├── scripts/
│   ├── collab-proof.mjs    # Collab proof test
│   ├── v1-leftovers-proof.mjs    # Sync roles, claim, fork allowedParams, run recovery
│   └── traffic-import-proof.mjs  # Import fixtures and Play them on the runtime
├── docker-compose.yml
├── pnpm-workspace.yaml
└── README.md
```

---

## Sandbox

For every run the runtime asks `DockerDriver` (`packages/sandbox`) to start a container. The container is the execution target for `code` nodes. All other node types are evaluated by the runtime process itself.

**When Docker works**, the runtime emits `sandbox_ready` and starts the container with:

- image `node:20-alpine` (must already be pulled; `docker pull node:20-alpine`)
- `--rm --detach --network none --memory 128m --cpus 0.5 --cap-drop ALL --security-opt no-new-privileges --pids-limit 128`
- no `/var/run/docker.sock` mount (and no other host mounts)

The container is stopped when the run ends.

**When Docker does not work**, the runtime emits `sandbox_unavailable` with a `reason` string, and the graph still executes on the host Node.js process. `code` nodes then return their input unchanged and log that the sandbox was unavailable (code `tool_call`s fail instead). This is expected behaviour, not a hidden fallback: the event stream and the studio badge say so. Causes include: Docker not installed, daemon not running, the runtime process lacking permission on the Docker socket, `node:20-alpine` missing and not pullable, or a start timeout. The `reason` is the error text from `docker info` / `docker run`.

### Starting the runtime with Docker access

Being a member of the `docker` group is not enough. A process only gets the group if it was started with it. A runtime started from a shell that was opened before you were added to the group (or by a service manager without the group) gets `permission denied while trying to connect to the Docker daemon socket` from `docker info`, and emits `sandbox_unavailable`.

From the repo root, after building the packages:

```bash
sg docker -c 'node apps/runtime/dist/index.js'
```

Any equivalent works: `newgrp docker` then start the runtime, or log out and back in.

`pnpm dev` runs sync, runtime, and studio under one `concurrently` process, so the runtime inherits that shell's groups. Nothing in the scripts adds the `docker` group. If your shell lacks it, `pnpm dev` gives you a runtime that reports `sandbox_unavailable`. For a real sandbox, start the runtime separately with `sg docker` as above (and run sync and studio individually or via `pnpm --filter`), or start the whole `pnpm dev` under `sg docker -c 'pnpm dev'`.

### Isolation level and gVisor

The sandbox is a hardened `runc` container: `--network none --memory 128m --cpus 0.5 --cap-drop ALL --security-opt no-new-privileges --pids-limit 128`, no `docker.sock`, no host mounts. It shares the host kernel. **gVisor (`runsc`) is not installed on the development host and the project does not use it**: enabling it means registering a runtime in `/etc/docker/daemon.json` and restarting the Docker daemon, which stops every running container on a shared machine, so it was left alone. An operator who installs `runsc` themselves gets a stronger boundary only after a `--runtime runsc` option is added to `DockerDriver` (not implemented). E2B or any hosted sandbox is not required; Docker is the only backend, and without it the run continues on the host with an honest `sandbox_unavailable` event.

To check what a runtime got, run a graph and look for `sandbox_ready` or `sandbox_unavailable` (with its reason) in the event stream or the Event Log.

---

## Optional sign-in (Auth.js + GitHub)

Authentication is off by default and nothing in the studio or runtime requires a login. It turns on only when all three variables are set and non-empty in the studio's environment (for example `apps/studio/.env.local`, which is gitignored):

| Variable | Meaning |
|---|---|
| `AUTH_SECRET` | Auth.js session signing secret (generate your own random value) |
| `AUTH_GITHUB_ID` | Client ID of your own GitHub OAuth App |
| `AUTH_GITHUB_SECRET` | Client secret of that OAuth App |

`.env.example` lists the names with blank values. If any one is unset or empty, auth stays off.

```bash
curl http://localhost:3000/api/auth/status   # {"enabled":false} or {"enabled":true}
```

When enabled, the toolbar shows "Sign in with GitHub" / "Sign out" and Auth.js serves `/api/auth/*`. The GitHub OAuth App callback URL is `http://localhost:3000/api/auth/callback/github`. With auth on and the same three variables in the runtime environment, the runtime verifies a signed actor token and enforces document ownership and collaborator roles (see Collaborators above). With auth off, the runtime ignores that header and nothing is gated.

---

## Optional AI chat and vision (graph patches)

Off by default. Nothing in the studio, Play, save/open, publish, collab or auth depends on it. It turns on only when you supply a key:

| Variable | Purpose |
|---|---|
| `OPENROUTER_API_KEY` | Your own OpenRouter key (studio environment, e.g. `apps/studio/.env.local`) |
| `LIVEWIRE_AI_MODELS` | Optional comma-separated model ids offered in the panel |
| `LIVEWIRE_AI_BASE_URL` | Optional other OpenAI-compatible endpoint (default OpenRouter) |

You can instead paste a key into the AI panel; it stays in browser memory for that tab and is never stored. `.env.example` lists the names with blank values.

Click **AI** in the toolbar. Without a key the panel says "AI is off". With a key, describe a pipeline (or attach a whiteboard photo to a vision-capable model). The model replies with prose and a JSON patch; **Apply to canvas** validates it against the current canvas and swaps it in (one-level **Undo patch**). Then press Play as usual. Invalid patches are rejected and the canvas is untouched.

```bash
curl http://localhost:3000/api/ai/status   # {"enabled":false,"models":[...]} with no key
```

Patch schema (`@livewire/graph-ir`, `applyGraphPatch`):

```json
{ "version": 1, "mode": "replace_graph", "nodes": [], "edges": [], "entry": "ingress-1" }
{ "version": 1, "mode": "ops", "ops": [ { "op": "add_node", "node": { "id": "h2", "type": "handler", "config": {} } } ] }
```

Ops: `add_node`, `replace_node`, `remove_node`, `add_edge`, `replace_edge`, `remove_edge`, `set_entry` (max 100). Spec: `.kiro/specs/ai-graph-patch/`. The key-on path has not been tested against a live model yet.

## Traffic import (HAR, OpenAPI, Chrome extension)

Turn observed or described HTTP traffic into a runnable graph, then press Play. The graph
replays the recorded (or documented) responses locally in the runtime. It does **not** call
the original servers, and it is **not** design-to-code or Remix-the-Web: no page HTML or CSS
is read, and no frontend code is generated.

Shape of the output: `ingress` (method, URL, redacted headers, body as the default payload)
→ `branch` on method + path (only when several items are selected) → one `handler`
(recorded response body) → `response` (recorded status) per route, plus a 404 fallback.
Two recordings of the same method + path become variants selected by `payload.status`.

### Import a file in the studio

Click **Import** in the toolbar, choose a `.har`, an OpenAPI 3 `.json`/`.yaml`, or a graph JSON
file, tick the entries to import, and click **Import to canvas**. The default payload is the
first selected request. Edit `method` and `path` in the payload to hit other routes.

### Credential redaction

Default: on. `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie`, and any header,
query, form or JSON key whose name contains api-key, token, secret, password, bearer,
credential, session, signature or auth get the value `[REDACTED]`. `Bearer x`/`Basic x` text
and `user:pass@` URLs are redacted too. The **Include credentials** checkbox (unchecked by
default, in both the extension and the studio) turns this off. Redaction is name-based, so
review a graph before sharing it.

### Chrome extension (Manifest V3, DevTools panel)

```bash
pnpm install
pnpm --filter @livewire/traffic-capture build     # bundles build/panel.js
```

1. Open `chrome://extensions`, enable **Developer mode**.
2. **Load unpacked** and choose `extensions/traffic-capture`.
3. Open DevTools on any page (F12), reload the page, and open the **Livewire** tab.
4. Tick the requests to import. Leave **Include credentials** off unless you need them.
5. **Download graph JSON**, then in the studio use **Import** and pick the file.

The extension requests no permissions and no host access. It only listens to
`chrome.devtools.network` while DevTools is open. You can also load a HAR/OpenAPI file in the panel.

Tested: HAR/OpenAPI file import (package tests and `scripts/traffic-import-proof.mjs`). Not yet tested: live capture in a real Chrome with the unpacked extension loaded.

### Proofs

```bash
pnpm --filter @livewire/traffic-import test       # redaction + HAR/OpenAPI -> compileGraph
node scripts/traffic-import-proof.mjs             # imports fixtures and Plays them on the runtime (:8787)
```

Fixtures (`packages/traffic-import/fixtures/`) use fake values such as `secret-example` and `cookie-example`.

## Stack

| Layer | Choice |
|---|---|
| Monorepo | pnpm workspaces |
| Studio | Next.js 15, TypeScript, Tailwind CSS |
| Runtime | Hono on Node.js |
| Sync | Node.js HTTP + ws, Yjs CRDT, y-protocols |
| Graph IR | `@livewire/graph-ir` (Zod-validated) |
| Sandbox | `@livewire/sandbox` (DockerDriver) |
| Canvas | `@livewire/canvas-engine` (custom skin on @xyflow/react) |
| Streaming | Server-Sent Events (SSE) |
| Persistence | @libsql/client (SQLite default, libsql remote optional) |

---

## License

MIT

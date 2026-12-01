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
- Docker (optional — the runtime works without it; a `sandbox_unavailable` event is emitted instead)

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

This starts sync (port 8788), runtime (port 8787), and studio (port 3000) concurrently.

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
8. If Docker is not installed you'll see a yellow `Sandbox: unavailable` badge — the graph still executes on the server process.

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
| `POST` | `/publish` | Publish a graph, returns `{ slug, url }` |
| `GET` | `/published/:slug` | Get published graph by slug |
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
│   │                       # canvas-engine/, persist-and-publish/, realtime-collab/
│   └── hooks/              # Automated checks (secret-scan, typecheck)
├── apps/
│   ├── studio/             # Next.js 15 canvas surface (port 3000)
│   ├── runtime/            # Hono Node.js execution server (port 8787)
│   └── sync/               # y-websocket sync server + SQLite persistence (port 8788)
├── packages/
│   ├── graph-ir/           # Shared IR types + Zod validation
│   ├── sandbox/            # SandboxDriver interface + DockerDriver
│   └── canvas-engine/      # Livewire visual canvas (nodes, edges, overlays)
├── data/
│   ├── livewire.sqlite     # Runtime persistence (gitignored)
│   └── sync.sqlite         # Yjs room state (gitignored)
├── scripts/
│   └── collab-proof.mjs    # Collab proof test
├── docker-compose.yml
├── pnpm-workspace.yaml
└── README.md
```

---

## Sandbox

The runtime attempts to start a Docker container for every run:
- Image: `node:20-alpine`
- Flags: `--rm --network none --memory 128m --cpus 0.5`
- No `/var/run/docker.sock` mount

If Docker is unavailable, `sandbox_unavailable` is emitted with the reason and the graph continues
executing on the host process. This is the expected behaviour in environments without Docker.

---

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

# ⚡ Livewire

> **Developer studio where the canvas is the runtime.**
>
> Draw a protocol / pipeline / state machine. Press Play. The drawing executes on a real server-side runtime with an isolated sandbox. The browser only visualizes the run via streaming events — it never executes your graph.

---

## Quick start

### Prerequisites

- Node.js ≥ 20
- pnpm ≥ 8 (`npm install -g pnpm`)
- Docker (optional — the runtime works without it; a `sandbox_unavailable` event is emitted instead)

### Install dependencies

```bash
git clone <repo>
cd livewire
pnpm install
```

### Build shared packages

```bash
pnpm --filter @livewire/graph-ir build
pnpm --filter @livewire/sandbox build
```

### Run everything (dev mode)

Open two terminals:

**Terminal 1 — Runtime** (port 8787):
```bash
pnpm --filter @livewire/runtime build && node apps/runtime/dist/index.js
```

Or with file-watch rebuild:
```bash
pnpm --filter @livewire/runtime dev
```

**Terminal 2 — Studio** (port 3000):
```bash
pnpm --filter @livewire/studio dev
```

Or start both together from root:
```bash
pnpm dev
```

### URLs

| Service | URL |
|---|---|
| Studio (canvas) | http://localhost:3000 |
| Runtime API | http://localhost:8787 |
| Health check | http://localhost:8787/health |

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

## Verify with curl

```bash
# Health check
curl http://localhost:8787/health

# Start a run
curl -X POST http://localhost:8787/runs \
  -H "Content-Type: application/json" \
  -d '{
    "graph": {
      "version": 1,
      "kind": "dag",
      "entry": "ingress-1",
      "nodes": [
        { "id": "ingress-1", "type": "ingress",  "config": { "label": "Ingress" } },
        { "id": "branch-1",  "type": "branch",   "config": { "label": "Branch" } },
        { "id": "handler-ok","type": "handler",  "config": { "label": "OK", "transform": "{ ...output, path: \"ok\" }" } },
        { "id": "handler-err","type":"handler",  "config": { "label": "Err", "transform": "{ ...output, path: \"error\" }" } },
        { "id": "response-1","type": "response", "config": { "statusCode": 200 } }
      ],
      "edges": [
        { "id": "e1", "from": "ingress-1", "to": "branch-1" },
        { "id": "e2", "from": "branch-1", "to": "handler-ok",  "when": "payload.kind === \"ok\"" },
        { "id": "e3", "from": "branch-1", "to": "handler-err", "when": "payload.kind !== \"ok\"" },
        { "id": "e4", "from": "handler-ok",  "to": "response-1" },
        { "id": "e5", "from": "handler-err", "to": "response-1" }
      ],
      "params": []
    },
    "payload": { "kind": "ok" }
  }'
# → {"runId":"run-..."}

# Stream events (replace RUN_ID)
curl "http://localhost:8787/runs/RUN_ID/events"
```

Expected event sequence:
```
event: run_started
event: sandbox_ready          ← (or sandbox_unavailable if Docker absent)
event: node_entered  nodeId=ingress-1
event: node_exited   nodeId=ingress-1
event: edge_fired    edgeId=e1
event: node_entered  nodeId=branch-1
event: node_exited   nodeId=branch-1
event: edge_fired    edgeId=e2  (payload.kind === "ok" → true)
event: node_entered  nodeId=handler-ok
event: node_exited   nodeId=handler-ok   output={kind:"ok",path:"ok"}
event: edge_fired    edgeId=e4
event: node_entered  nodeId=response-1
event: node_exited   nodeId=response-1
event: run_finished
```

---

## Project structure

```
livewire/
├── .kiro/
│   ├── steering/           # product.md, tech.md, structure.md
│   ├── specs/              # livewire-studio/, graph-ir-runtime/, sandbox-container/
│   └── hooks/              # Automated checks (gitignore, secret-scan, typecheck)
├── apps/
│   ├── studio/             # Next.js 15 canvas surface
│   └── runtime/            # Hono Node.js execution server
├── packages/
│   ├── graph-ir/           # Shared IR types + Zod validation
│   └── sandbox/            # SandboxDriver interface + DockerDriver
├── docker-compose.yml
├── pnpm-workspace.yaml
└── README.md
```

## Runtime API

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Returns `{ status: "ok", version: "1" }` |
| `POST` | `/runs` | Accepts `{ graph: GraphIR, payload: unknown }`, returns `{ runId }` |
| `GET` | `/runs/:id/events` | SSE stream of run events |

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

## Sandbox

The runtime attempts to start a Docker container for every run:
- Image: `node:20-alpine`
- Flags: `--rm --network none --memory 128m --cpus 0.5`
- No `/var/run/docker.sock` mount

If Docker is unavailable, `sandbox_unavailable` is emitted with the reason and the graph continues executing on the host process. This is the expected behavior in environments without Docker.

## Stack

- **Monorepo**: pnpm workspaces
- **Studio**: Next.js 15, TypeScript, Tailwind CSS, @xyflow/react
- **Runtime**: Hono on Node.js
- **Shared**: `@livewire/graph-ir` (Zod-validated IR), `@livewire/sandbox` (DockerDriver)

## License

MIT

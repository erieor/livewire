# Livewire — Tech Steering

## Stack

| Layer | Choice | Notes |
|---|---|---|
| Monorepo | pnpm workspaces | Root `pnpm-workspace.yaml` |
| Studio | Next.js 15 + TypeScript + Tailwind CSS | `apps/studio` |
| Runtime | Hono on Node.js | `apps/runtime`, port 8787 |
| Graph IR | Shared TypeScript package | `packages/graph-ir` |
| Sandbox | Shared TypeScript package | `packages/sandbox` |
| Canvas Engine | `@livewire/canvas-engine` | `packages/canvas-engine`, custom visual layer on @xyflow/react |
| Container | Docker (SandboxDriver) | Graceful `sandbox_unavailable` if Docker absent |
| Streaming | Server-Sent Events (SSE) | Native fetch EventSource in studio |
| Persistence | Drizzle ORM + better-sqlite3 | SQLite default; Postgres when DATABASE_URL is set |

## Key Constraints

- **Runtime is authoritative.** The browser serializes the graph and sends it. The runtime validates, compiles, and executes it. The browser only renders streaming events.
- **SandboxDriver must be real.** The Docker driver must attempt `docker run` with resource limits and no host socket mounted into the sandbox. If Docker is unavailable, emit `sandbox_unavailable` with reason and continue graph execution on the host process.
- **Graph IR is serializable JSON.** It must be stable across versions; bump `version` field on breaking changes.
- **No secrets in code.** Use environment variables for any credentials. Secret scan hook enforces this.
- **TypeScript strict mode** everywhere (`"strict": true`).
- **Canvas engine is Livewire's.** @xyflow/react is used only as a low-level substrate for pan/zoom, hit-testing, and edge routing. All skins, animations, and inspect UI are owned by packages/canvas-engine.
- **Persistence survives restarts.** Documents, runs, and published slugs must be loadable after the runtime process restarts.

## Ports

- Studio: `http://localhost:3000`
- Runtime: `http://localhost:8787`

## Package boundaries

```
packages/graph-ir      — GraphIR type, validation, compile from studio document
packages/sandbox       — SandboxDriver interface + DockerDriver implementation
packages/canvas-engine — Livewire visual canvas: nodes, edges, overlays, useRunOverlay
apps/studio            — Next.js canvas surface, SSE consumer, save/open/publish UI
apps/runtime           — Hono server, run manager, graph executor, SSE producer, DB
```

## Runtime execution model

1. `POST /runs` — accept `{ graph: GraphIR, payload: unknown }`, return `{ runId }`.
2. `GET /runs/:id/events` — SSE stream for the run.
3. Graph executor walks the IR depth-first from the entry node, calling each node's handler.
4. Each node handler receives `(nodeConfig, inputValue, runContext)` and returns an output value.
5. Branch nodes evaluate the `when` expression of each outgoing edge; first truthy edge wins.
6. All events are appended to both in-memory (for active SSE) and SQLite (for persistence).

## Persistence model

- **Documents**: named graphs saved by the user; survive restarts.
- **Runs**: each run record (graph, payload, status, events) is persisted so recent runs can be listed and replayed.
- **Published**: a published page has a slug, the graph at publish time, a default payload, and an allowedParams list.
- **Webhook**: `POST /h/:slug` triggers a run of the published graph, returns `{ runId }`.

## Publish / playable page

- Studio: "Publish" button → POST /publish → returns slug.
- Shareable URL: `http://localhost:3000/p/:slug`
- The page fetches the published graph from the runtime, shows a read-only canvas, lets the visitor edit allowed params, and presses Play to execute server-side.

## Dependencies (approved, no paid services)

- `hono` — runtime HTTP + SSE
- `zod` — IR validation
- `@xyflow/react` — canvas substrate (pan/zoom, routing, hit-testing only)
- `tailwindcss` — styling
- `drizzle-orm` — ORM for SQLite and Postgres
- `better-sqlite3` — SQLite driver for local dev
- `nanoid` — slug generation
- No paid APIs, no paid hosted services

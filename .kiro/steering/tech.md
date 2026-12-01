# Livewire — Tech Steering

## Stack

| Layer | Choice | Notes |
|---|---|---|
| Monorepo | pnpm workspaces | Root `pnpm-workspace.yaml` |
| Studio | Next.js 15 + TypeScript + Tailwind CSS | `apps/studio` |
| Runtime | Hono on Node.js | `apps/runtime`, port 8787 |
| Graph IR | Shared TypeScript package | `packages/graph-ir` |
| Sandbox | Shared TypeScript package | `packages/sandbox` |
| Container | Docker (SandboxDriver) | Graceful `sandbox_unavailable` if Docker absent |
| Streaming | Server-Sent Events (SSE) | Native fetch EventSource in studio |

## Key Constraints

- **Runtime is authoritative.** The browser serializes the graph and sends it. The runtime validates, compiles, and executes it. The browser only renders streaming events.
- **SandboxDriver must be real.** The Docker driver must attempt `docker run` with resource limits and no host socket mounted into the sandbox. If Docker is unavailable, emit `sandbox_unavailable` with reason and continue graph execution on the host process.
- **Graph IR is serializable JSON.** It must be stable across versions; bump `version` field on breaking changes.
- **No secrets in code.** Use environment variables for any credentials. Secret scan hook enforces this.
- **TypeScript strict mode** everywhere (`"strict": true`).

## Ports

- Studio: `http://localhost:3000`
- Runtime: `http://localhost:8787`

## Package boundaries

```
packages/graph-ir    — GraphIR type, validation, compile from studio document
packages/sandbox     — SandboxDriver interface + DockerDriver implementation
apps/studio          — Next.js canvas surface, SSE consumer
apps/runtime         — Hono server, run manager, graph executor, SSE producer
```

## Runtime execution model

1. `POST /runs` — accept `{ graph: GraphIR, payload: unknown }`, return `{ runId }`.
2. `GET /runs/:id/events` — SSE stream for the run.
3. Graph executor walks the IR depth-first from the entry node, calling each node's handler.
4. Each node handler receives `(nodeConfig, inputValue, runContext)` and returns an output value.
5. Branch nodes evaluate the `when` expression of each outgoing edge; first truthy edge wins.
6. All events are appended to an in-memory event log per run (retained for the session).

## Dependencies (approved, no paid services)

- `hono` — runtime HTTP + SSE
- `zod` — IR validation
- `reactflow` or `@xyflow/react` — canvas in studio
- `tailwindcss` — styling
- No paid APIs, no paid hosted services

# Livewire — Tech Steering

## Stack

| Layer | Choice | Notes |
|---|---|---|
| Monorepo | pnpm workspaces | Root `pnpm-workspace.yaml` |
| Studio | Next.js 15 + TypeScript + Tailwind CSS | `apps/studio` |
| Runtime | Hono on Node.js | `apps/runtime`, port 8787 |
| Sync | y-websocket + ws on Node.js | `apps/sync`, port 8788; Yjs CRDT multiplayer |
| Graph IR | Shared TypeScript package | `packages/graph-ir` |
| Sandbox | Shared TypeScript package | `packages/sandbox` |
| Canvas Engine | `@livewire/canvas-engine` | `packages/canvas-engine`, custom visual layer on @xyflow/react |
| Container | Docker (SandboxDriver): `node:20-alpine`, `--network none --memory 128m --cpus 0.5 --cap-drop ALL --security-opt no-new-privileges --pids-limit 128`, no socket mount | Graceful `sandbox_unavailable` if Docker absent |
| Streaming | Server-Sent Events (SSE) | Native fetch EventSource in studio |
| Realtime collab | Yjs CRDT + WebSocket | `y-websocket` server in `apps/sync`; `yjs` + `y-websocket` client in studio |
| Auth (optional) | next-auth v5 (Auth.js) + GitHub provider | `apps/studio`; off unless `AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` are all non-empty |
| AI (optional) | OpenRouter via studio route handlers | `apps/studio/src/app/api/ai/*`; off unless `OPENROUTER_API_KEY` set or key typed in panel; patch schema in `packages/graph-ir` |
| Traffic import | `packages/traffic-import` + `extensions/traffic-capture` (MV3) | HAR / OpenAPI 3 / DevTools requests -> Graph IR. Redaction on by default. `yaml` is the only runtime dependency. No host permissions; never reads page HTML/CSS |
| Node catalog | `apps/runtime/src/executor/*` | `http_call` (runtime-side proxy, SSRF-guarded), `delay` (cap 10 s), `join`, `state`/`table` (SQLite per `docId`), `param`, `machine_state` + `graph.kind: "state_machine"`, `tool_call`. Specs: `.kiro/specs/node-catalog/`, `.kiro/specs/live-debug/` |
| Share / history | `apps/runtime/src/routes/{publish,documents}.ts`, `store/revisions.ts` | Fork a published page (`POST /published/:slug/fork`), revisions on create/save/publish/fork/restore (`document_revisions`, newest 100 kept). Specs: `.kiro/specs/fork-published/`, `document-revisions/` |
| Collaborators | `apps/runtime/src/auth/*`, `routes/{collaborators,access}.ts`, `apps/sync/src/access.ts` | owner/editor/viewer by GitHub login or id; claim of unowned docs; Yjs room roles. Only when auth is enabled; `503 {enabled:false}` otherwise. Specs: `.kiro/specs/collab-invites/`, `sync-roles/`, `document-claim/` |
| Secrets | `apps/runtime/src/secrets/*`, `routes/secrets.ts` | AES-256-GCM, HKDF-SHA256 per record, master key only from `LIVEWIRE_MASTER_KEY` (or dev-only `LIVEWIRE_MASTER_KEY_FILE`). OFF without a key. Rotation via operator CLI `apps/runtime/dist/cli/rotateSecrets.js` with `LIVEWIRE_PREVIOUS_MASTER_KEY(_FILE)` (no HTTP route). Redaction covers the exact value plus base64/base64url/percent/JSON-escaped forms for values of 8+ characters. Spec: `.kiro/specs/document-secrets/` |
| Persistence | @libsql/client + better-sqlite3 | SQLite default (`data/livewire.sqlite`, `data/sync.sqlite`); libsql remote when LIBSQL_URL is set |

## Key Constraints

- **Runtime is authoritative.** The browser serializes the graph and sends it. The runtime validates, compiles, and executes it. The browser only renders streaming events.
- **Docker group.** The runtime process must be started with the `docker` group (`sg docker -c 'node apps/runtime/dist/index.js'`) to reach the Docker socket; group membership alone is not enough. `pnpm dev` does not add the group, so it can yield `sandbox_unavailable`. That is honest and expected. Never fake `sandbox_ready`.
- **SandboxDriver must be real.** The Docker driver must attempt `docker run` with resource limits and no host socket mounted into the sandbox. If Docker is unavailable, emit `sandbox_unavailable` with reason and continue graph execution on the host process.
- **Graph IR is serializable JSON.** It must be stable across versions; bump `version` field on breaking changes.
- **No secrets in code.** Use environment variables for any credentials. Secret scan hook enforces this.
- **TypeScript strict mode** everywhere (`"strict": true`).
- **Canvas engine is Livewire's.** @xyflow/react is used only as a low-level substrate for pan/zoom, hit-testing, and edge routing. All skins, animations, and inspect UI are owned by packages/canvas-engine.
- **Persistence survives restarts.** Documents, runs, and published slugs must be loadable after the runtime process restarts.

## Auth (optional)

- Enabled only when `AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` are all set and non-empty. Any missing or empty value means auth is off.
- Auth off: no login, no redirects. Demo, Play, save/open, publish, and collab work as before. `GET /api/auth/status` returns `{"enabled":false}`.
- Auth on: Auth.js handlers serve `/api/auth/*` (sign-in, sign-out, session) in the studio. The runtime does not check sessions in this milestone.
- Credentials live in `apps/studio/.env.local` (gitignored). `.env.example` lists names only. The secret-scan hook stays on.

## Traffic import

- Conversion and redaction live only in `packages/traffic-import`; the extension and the studio Import modal both call it.
- Credentials (Authorization, Cookie, Set-Cookie, Proxy-Authorization, and names matching api-key, token, secret, password, bearer, session, auth) become `[REDACTED]` unless the user ticks "Include credentials". Unchecked is the default.
- Imported graphs replay recorded/documented responses (handler nodes). They never re-hit the original server, which matters because the sandbox runs with `--network none`.
- This is not design-to-code and not Remix-the-Web.

## Share, accounts, secrets

- **Fork** copies the published snapshot (graph + default payload + `allowedParams`) into a new document, with no login while auth is off. The whitelist is stored in `documents.allowed_params` (JSON array, separate from `params`); `POST /publish` with a `docId` and no `allowedParams` field reuses it.
- **Revisions** are written after create, save, publish (with `docId`), fork, and restore. Restore is a write and adds its own revision.
- **Collaborators / ownership** are enforced only when auth is enabled (`AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET`). The studio mints an HMAC actor token at `/api/auth/runtime-token`; the runtime verifies it with the same `AUTH_SECRET` and ignores the header while auth is off. Documents without an owner stay open until a signed-in user claims them (`POST /documents/:id/claim`, compare-and-set, `409` if already owned, `503` while auth is off). `apps/sync` verifies the same token (`?token=` on the WebSocket URL) and asks the runtime `GET /documents/:id/access` for the role: owner/editor write, viewer read-only, others refused. While auth is off sync needs no token and never calls the runtime. The studio also locks its canvas and mutating controls for a signed-in viewer (`apps/studio/src/lib/editLock.ts`, driven only by `GET /documents/:id/access`; auth off, owner, editor, or no open document are never locked; Play stays disabled for viewers).
- **Secrets** are off unless a master key (>= 32 chars) is in the runtime environment. Never commit a key; never return a value from an API; never put secrets on published pages. Values are injected into `http_call`/HTTP `tool_call` header values only (`{{secrets.NAME}}`), for runs that have a `docId`, and scrubbed (exact and common encodings) from all events. Rotate with `LIVEWIRE_PREVIOUS_MASTER_KEY(_FILE)` and the CLI; never send keys over HTTP. Published/webhook runs get none.
- **Sandbox**: hardened `runc` Docker only. `runsc`/gVisor is not installed on the dev host (it needs a Docker daemon restart); E2B is not required and has no driver.

## Ports

- Studio: `http://localhost:3000`
- Runtime: `http://localhost:8787`
- Sync: `ws://localhost:8788`

## Package boundaries

```
packages/graph-ir      — GraphIR type, validation, compile from studio document
packages/sandbox       — SandboxDriver interface + DockerDriver implementation
packages/canvas-engine — Livewire visual canvas: nodes, edges, overlays, useRunOverlay
apps/studio            — Next.js canvas surface, SSE consumer, save/open/publish UI, collab client
apps/runtime           — Hono server, run manager, graph executor, SSE producer, DB
apps/sync              — y-websocket server, Yjs room persistence (SQLite), presence relay
```

## Realtime collaboration model

1. Studio connects `WebsocketProvider` to `ws://localhost:8788/doc:{docId}` when a document is open.
2. Canvas nodes and edges are stored in a shared `Y.Doc` as `Y.Map` entries.
3. `y-websocket` server in `apps/sync` relays CRDT updates between all peers in the room.
4. Yjs Awareness carries pointer position and display name; studio renders peer cursors.
5. Sync service persists `Y.encodeStateAsUpdate(doc)` to `data/sync.sqlite` after every update.
6. If the sync service is unreachable, studio continues editing locally and reconnects automatically.
7. Auth on only: the studio adds `?token=<actor token>`; sync refuses forged/expired tokens and non-members (close codes 4401/4403/4404/4503), drops write messages from viewers, and re-checks roles every 30 s. Sync needs `RUNTIME_URL` (default `http://localhost:8787`) and the same `AUTH_*` env as the runtime.

## Runtime execution model

1. `POST /runs` — accept `{ graph: GraphIR, payload: unknown, params?: object, docId?: string }`, return `{ runId }`. `docId` attaches the run to a saved document (needed by `state`/`table`).
2. `GET /runs/:id/events` — SSE stream for the run. `GET /runs/:id` — status snapshot with events.
3. `kind: "dag"`: token/activation executor. Nodes run concurrently; a non-join node runs once on its first fired incoming edge; `join` waits for all incoming edges to resolve (dead-path elimination skips untaken branches). `kind: "state_machine"`: one token, guarded transitions, loops allowed up to `maxHops` (default 100, max 1000).
4. Each node handler receives `(node, inputValue, runContext)` and returns an output value. A thrown error emits `node_failed` and ends the run with `run_error`.
5. `branch` fires the first truthy edge `when`; other node types fire every truthy edge (`config.fanout` overrides).
6. All events are appended to both in-memory (for active SSE) and SQLite (for persistence).
7. Live controls: `POST /runs/:id/{pause,resume,step,cancel}` (cooperative) and `POST /runs/:id/rerun` (from the failed node). Statuses: `pending|running|paused|finished|error|cancelled|interrupted`.
8. Restart recovery: on startup, before serving, runs still `pending|running|paused` in SQLite are marked `interrupted` and get a `run_interrupted` event (`reason: "runtime_restart"`). They are not resumed; prior events stay readable via GET/SSE/list. Spec: `.kiro/specs/run-recovery/`.

## Outbound HTTP (SSRF)

- `http_call` and HTTP `tool_call` are performed by the runtime process only, never by the sandbox (`--network none`) or the browser.
- Every hop is checked: http/https only; no URL credentials; blocked hostnames; DNS resolved and all addresses checked; the connection's own lookup re-checks; max 3 redirects, each re-checked; timeout ≤15 s; response ≤1 MiB.
- Blocked: loopback, private, link-local/metadata (169.254.0.0/16), CGNAT, multicast/reserved, IPv6 loopback/ULA/link-local, IPv4-mapped IPv6.
- `LIVEWIRE_HTTP_ALLOW_FAKEIP=1` is an operator opt-in that un-blocks only 198.18.0.0/15 (fake-IP DNS proxies). Off by default.
- Published/webhook runs never get a `docId`, so visitors cannot read or write a document's state.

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
- `@libsql/client` — SQLite driver (local file + libsql remote)
- `nanoid` — slug generation
- `yjs` — CRDT engine for realtime collaboration
- `y-websocket` — WebSocket provider (client) and server utilities
- `ws` — WebSocket server used by `apps/sync`
- No paid APIs, no paid hosted services

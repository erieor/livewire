# Livewire — Repository Structure Steering

## Directory Layout

```
livewire/
├── .kiro/
│   ├── steering/
│   │   ├── product.md          # Vision, non-goals, success metrics
│   │   ├── tech.md             # Stack, ports, package boundaries
│   │   └── structure.md        # This file — layout conventions
│   ├── specs/
│   │   ├── livewire-studio/    # Canvas surface feature spec
│   │   ├── graph-ir-runtime/   # IR types + runtime execution spec
│   │   ├── sandbox-container/  # Docker SandboxDriver spec
│   │   ├── canvas-engine/      # Custom visual canvas engine spec
│   │   ├── node-catalog/       # http_call, delay, join, state/table, param, state_machine, tool_call
│   │   ├── live-debug/         # pause/step/cancel, node_failed, rerun from failure
│   │   ├── ai-graph-patch/     # Optional key-gated chat/vision -> Graph IR patches
│   │   ├── persist-and-publish/ # Persistence + publishable playable pages
│   │   ├── realtime-collab/    # Yjs multiplayer collab spec
│   │   ├── traffic-import/     # HAR/OpenAPI/DevTools traffic -> Graph IR
│   │   ├── fork-published/     # Fork a published page into an editable document
│   │   ├── collab-invites/     # Owner/editor/viewer invites by GitHub account (auth on only)
│   │   ├── document-revisions/ # Snapshots on save/publish, list + restore
│   │   ├── document-secrets/   # Encrypted per-document secrets (off without LIVEWIRE_MASTER_KEY)
│   │   ├── sync-roles/         # Yjs room role enforcement (auth on only)
│   │   ├── document-claim/     # Claim an unowned document (auth on only)
│   │   └── run-recovery/       # Mark in-flight runs interrupted on runtime restart
│   └── hooks/                  # Automated check hooks (JSON)
├── apps/
│   ├── studio/                 # Next.js 15 app (canvas + SSE consumer)
│   │   ├── src/app/            # App Router pages and layouts
│   │   │   └── p/[slug]/       # Playable published page
│   │   ├── src/components/     # Canvas, NodePanel, EventLog, PlayBar, CollabCursors, modals
│   │   └── src/lib/            # Graph serializer, SSE client helpers, API client, collab hooks
│   ├── runtime/                # Hono Node.js server
│   │   ├── src/index.ts        # Entry point, route registration
│   │   ├── src/routes/         # /runs, /documents (+revisions), /publish, /published (+fork), /h/:slug, collaborators, access (+claim), secrets
│   │   ├── src/auth/           # authz.ts (roles, actor tokens), guard.ts (guardDoc; no-op while auth is off)
│   │   ├── src/secrets/        # crypto.ts (AES-256-GCM), secretsStore.ts (DB, redaction, rotation)
│   │   ├── src/cli/            # rotateSecrets.ts (operator master-key rotation)
│   │   ├── src/executor/       # executor (DAG tokens + state machine), nodeHandlers, ssrf, control, resume, params, templating
│   │   ├── src/store/          # run store + docState (per-document KV/table rows) + revisions
│   │   └── src/db/             # libsql client, migrations
│   └── sync/                   # y-websocket server + Yjs persistence
│       ├── src/index.ts        # Entry point: HTTP + WebSocket server on port 8788
│       ├── src/access.ts       # optional role gate: token verify, runtime role lookup, viewer read-only
│       └── src/db.ts           # libsql client, sync_rooms table, loadRoom/saveRoom
├── extensions/
│   └── traffic-capture/        # MV3 DevTools panel (manifest.json, panel.html, src/panel.ts)
├── packages/
│   ├── graph-ir/               # Shared IR types, Zod schema, compile()
│   │   └── src/index.ts
│   ├── sandbox/                # SandboxDriver interface + DockerDriver
│   │   └── src/index.ts
│   ├── traffic-import/         # HAR/OpenAPI -> Graph IR, credential redaction, fixtures, tests
│   └── canvas-engine/          # Livewire visual canvas (nodes, edges, overlays)
│       └── src/
│           ├── LivewireCanvas.tsx
│           ├── nodes/          # LivewireNode, nodeTypes registry
│           ├── edges/          # LivewireEdge, edgeTypes registry
│           ├── useRunOverlay.ts
│           └── index.ts
├── data/                       # Runtime local data (gitignored)
│   ├── livewire.sqlite         # Runtime documents, runs, published pages
│   └── sync.sqlite             # Yjs room state (sync service)
├── docker-compose.yml
├── pnpm-workspace.yaml
├── package.json                # Root (private, scripts)
├── tsconfig.base.json
├── .gitignore
├── LICENSE
└── README.md
```

## Conventions

- Each `apps/*` and `packages/*` has its own `package.json` and `tsconfig.json` that extends `tsconfig.base.json`.
- Package names follow `@livewire/<name>` (e.g. `@livewire/graph-ir`, `@livewire/sandbox`, `@livewire/canvas-engine`).
- Internal packages are referenced via workspace protocol: `"@livewire/graph-ir": "workspace:*"`.
- All TypeScript is compiled with `"strict": true`.
- Runtime and studio are started independently (`pnpm --filter runtime dev`, `pnpm --filter studio dev`), or together via `pnpm dev` from root.
- No circular dependencies between packages. Dependency direction: `sandbox` → none; `graph-ir` → none; `canvas-engine` → `graph-ir`; `runtime` → `graph-ir`, `sandbox`; `studio` → `graph-ir`, `canvas-engine`; `sync` → none; `traffic-import` → none at runtime (`graph-ir` types and tests only); `studio` and `extensions/traffic-capture` → `traffic-import`.
- Environment variables live in `.env` files at the app level, never committed (covered by `.gitignore`).
- All source files use `.ts` or `.tsx`; no `.js` in `src/`.
- Persistence: SQLite (`data/livewire.sqlite`) is the default on-disk store for the runtime. The sync service uses `data/sync.sqlite`. Both are gitignored.

## File Naming

- React components: `PascalCase.tsx`
- Utilities and modules: `camelCase.ts`
- Spec directories: `kebab-case`
- Hook files: `kebab-case.json`

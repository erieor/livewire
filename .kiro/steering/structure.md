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
│   │   └── sandbox-container/  # Docker SandboxDriver spec
│   └── hooks/                  # Automated check hooks (JSON)
├── apps/
│   ├── studio/                 # Next.js 15 app (canvas + SSE consumer)
│   │   ├── src/app/            # App Router pages and layouts
│   │   ├── src/components/     # Canvas, NodePanel, EventLog, PlayBar
│   │   └── src/lib/            # Graph serializer, SSE client helpers
│   └── runtime/                # Hono Node.js server
│       ├── src/index.ts        # Entry point, route registration
│       ├── src/routes/         # /runs POST, /runs/:id/events GET
│       ├── src/executor/       # Graph executor (walks IR, fires events)
│       └── src/store/          # In-memory run store
├── packages/
│   ├── graph-ir/               # Shared IR types, Zod schema, compile()
│   │   └── src/index.ts
│   └── sandbox/                # SandboxDriver interface + DockerDriver
│       └── src/index.ts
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
- Package names follow `@livewire/<name>` (e.g. `@livewire/graph-ir`, `@livewire/sandbox`).
- Internal packages are referenced via workspace protocol: `"@livewire/graph-ir": "workspace:*"`.
- All TypeScript is compiled with `"strict": true`.
- Runtime and studio are started independently (`pnpm --filter runtime dev`, `pnpm --filter studio dev`), or together via `pnpm dev` from root.
- No circular dependencies between packages. Dependency direction: `sandbox` → none; `graph-ir` → none; `runtime` → both; `studio` → `graph-ir`.
- Environment variables live in `.env` files at the app level, never committed (covered by `.gitignore`).
- All source files use `.ts` or `.tsx`; no `.js` in `src/`.

## File Naming

- React components: `PascalCase.tsx`
- Utilities and modules: `camelCase.ts`
- Spec directories: `kebab-case`
- Hook files: `kebab-case.json`

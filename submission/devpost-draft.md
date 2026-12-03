# Devpost draft — Livewire (Kiroween 2026)

**Status:** Draft only. Do not submit this form until the YouTube demo URL is added and the owner confirms any hosted app URL. This text is in English as required by the official rules.

Replace the placeholder fields in brackets before submitting.

---

## Project name

Livewire

## Tagline / elevator (short)

The canvas is the runtime: draw a protocol, press Play, and the drawing executes on a real server-side runtime.

## Category (track)

Frankenstein — a developer studio that stitches a visual canvas, a Hono graph runtime, an isolated Docker sandbox, Yjs collaboration, optional Auth.js, optional multi-model chat, and an MV3 traffic-import extension into one app. The unexpected part is not another design-to-code front-end generator: the drawing itself is what runs.

## Built with Kiro?

Yes. The project was specified and implemented with the official **Kiro CLI** (and the same official agent stack). The public repository contains a committed `/.kiro` directory at the repo root, with steering, feature specs, and hooks. `.kiro` is not in `.gitignore`.

## Repository

- Public GitHub: https://github.com/erieor/livewire
- License: MIT (license file at the repository root)
- Current main at the time this draft was written: `210d4811a9f14a49c6ce770a9175f0fc9087d81c` (update if you commit more before submitting)

## Demonstration video

- Required: a public YouTube video, under 3 minutes, showing the app actually running.
- Script: `submission/demo-script.md` in this repo.
- URL: [PASTE YOUTUBE URL AFTER THE OWNER UPLOADS IT]
- Not uploaded from this environment: YouTube phone 2FA is still blocked.

## URL of the functional application

Judges can run the app locally from the public repo (instructions below). There is **no approved hosted deploy** in this draft.

- Local studio: `http://localhost:3000`
- Runtime API: `http://localhost:8787`
- Published playable pages (after you publish a graph): `http://localhost:3000/p/<slug>`
- Hosted demo URL: [ONLY IF THE OWNER APPROVES AND DEPLOYS — otherwise leave blank and point judges at local run]

Login is **not required**. Optional GitHub OAuth stays off unless the operator sets `AUTH_SECRET`, `AUTH_GITHUB_ID`, and `AUTH_GITHUB_SECRET`. Do not invent those credentials for judges.

## What it does

Livewire is a developer studio where **the canvas is the runtime**. A developer draws a protocol, pipeline, or state machine — boxes, arrows, and branches — and presses Play. The studio serializes the drawing into a versioned Graph IR and sends it to a long-running Hono runtime. The runtime validates the graph, starts an isolated Docker sandbox when it can, executes the graph server-side, and streams events back over SSE (`run_started`, `sandbox_ready` or `sandbox_unavailable`, `node_entered`, `edge_fired`, `node_exited`, `run_finished`). The browser only visualizes the run. It never executes the user graph.

Around that core loop:

- **Documents** persist in SQLite and can be saved and reopened.
- **Publish** creates a shareable, read-only playable page at `/p/:slug`, plus an optional webhook `POST /h/:slug`.
- **Realtime collaboration** uses Yjs over a self-hosted WebSocket sync service, including presence cursors, when two people open the same saved document.
- **Optional Auth.js + GitHub OAuth** is off by default and does not block Play.
- **Optional multi-model chat/vision** (OpenRouter or another OpenAI-compatible endpoint, or a key typed in the panel) can propose a validated Graph IR patch. The user applies it to the canvas and presses Play. With no key, AI stays off and the rest of the studio still works.
- **Traffic import:** a shared converter (and a Manifest V3 Chrome DevTools extension) turns selected HTTP captures, HAR files, or OpenAPI 3 documents into a runnable graph. Credentials are redacted unless the user explicitly checks “Include credentials.” This is import of traffic onto the canvas, not Remix-the-Web or design-to-code.

## The 15-second path

1. Open `http://localhost:3000`. A demo graph is already there: HTTP Request → Branch (`payload.kind === "ok"`) → Handle OK / Handle Error → Response.
2. The trigger payload is pre-filled as `{"kind":"ok"}`.
3. Press **Play**.
4. The studio POSTs the graph and payload to the runtime.
5. Watch nodes light up and edges fire as the server executes the graph.
6. The Event Log shows the stream through `run_finished`.
7. If Docker cannot start (missing, daemon down, or the runtime lacks docker-group access), a `sandbox_unavailable` badge appears with a reason; the graph still runs on the server process.
8. Publish the graph and share `http://localhost:3000/p/<slug>` so someone else can run the same snapshot.

## How I built it (how Kiro was used)

The official **Kiro CLI** wrote the product artifacts and the application source in successive sessions:

- **Steering** (`.kiro/steering/product.md`, `tech.md`, `structure.md`) fixed the thesis and the hard non-goals (no design-to-code, no paid E2B as the only sandbox, no invented credentials).
- **Specs** under `.kiro/specs/` (each with `requirements.md`, `design.md`, `tasks.md`) cover the studio, Graph IR and runtime, Docker sandbox, canvas engine, persistence and publish, Yjs collab, optional auth, optional AI graph patches, and traffic import.
- **Hooks** under `.kiro/hooks/`: `secret-scan` (no hardcoded secrets), `check-gitignore-kiro` (`.kiro` must stay committed), and `typecheck-graph-ir`.

Implementation followed those specs on a pnpm monorepo: Next.js 15 studio, Hono runtime, Yjs sync service, shared TypeScript packages (`graph-ir`, `sandbox`, `canvas-engine`, `traffic-import`), and the MV3 extension. Features that need secrets (GitHub OAuth, model keys) are env-gated and remain fully usable when unset.

## Stack

| Layer | Choice |
|---|---|
| Monorepo | pnpm workspaces |
| Studio | Next.js 15, TypeScript, Tailwind CSS |
| Runtime | Hono on Node.js, SSE |
| Sync | Node.js + `ws`, Yjs CRDT |
| Graph IR | `@livewire/graph-ir` (Zod) |
| Sandbox | `@livewire/sandbox` Docker driver (`node:20-alpine`, `--network none`, 128 MiB, 0.5 CPU, no docker.sock) |
| Canvas | `@livewire/canvas-engine` on `@xyflow/react` |
| Persistence | `@libsql/client` / SQLite |
| Auth (optional) | Auth.js (next-auth v5) + GitHub |
| AI (optional) | OpenRouter-compatible chat that emits Graph IR patches |
| Traffic import | `@livewire/traffic-import` + MV3 DevTools extension |
| License | MIT |

## Testing instructions (for judges)

Requires Node.js ≥ 20 and pnpm ≥ 8. Docker is optional but recommended.

```bash
git clone https://github.com/erieor/livewire.git
cd livewire
pnpm install
pnpm --filter @livewire/graph-ir build
pnpm --filter @livewire/sandbox build
pnpm --filter @livewire/canvas-engine build
pnpm --filter @livewire/traffic-import build
pnpm --filter @livewire/sync build
pnpm --filter @livewire/runtime build

# For a real sandbox, start the runtime with docker-group access:
sg docker -c 'node apps/runtime/dist/index.js'

# Other terminals:
node apps/sync/dist/index.js
pnpm --filter @livewire/studio dev
```

Open `http://localhost:3000`, press **Play**. No account is required.

To confirm traffic redaction and import:

```bash
pnpm --filter @livewire/traffic-import test
node scripts/traffic-import-proof.mjs   # needs the runtime on :8787
```

To load the unpacked extension (optional): `pnpm --filter @livewire/traffic-capture build`, then Chrome → `chrome://extensions` → Developer mode → Load unpacked → `extensions/traffic-capture`. Open DevTools → **Livewire** tab. Leave **Include credentials** off unless you intend to copy secrets into a graph.

## Challenges I ran into

- A runtime process only talks to Docker if it is started with the `docker` group (`sg docker`). Group membership on the user account is not enough. The product reports `sandbox_unavailable` honestly when permission is missing, instead of faking a container.
- Optional features (auth, AI) had to stay completely off without credentials, including no login wall and no failed Auth.js secret errors.
- The sandbox has `--network none`, so imported HTTP traffic is replayed from recorded or documented responses as a local protocol graph, not by silently re-hitting third-party servers.

## Accomplishments that I am proud of

- A 15-second Play path that is a real server-side execution, not a client-side animation.
- Official Kiro artifacts that match the running code and are committed at `/.kiro`.
- Honest sandbox behavior, default credential redaction on traffic import, and a studio that remains useful with auth and AI turned off.

## What I learned

Spec-first work in Kiro (steering, requirements, hooks) kept a multi-package monorepo aligned with a single thesis: the canvas is the runtime. Optional, env-gated features are safer to ship in a hackathon than features that stall the demo on secrets the judges do not have.

## What's next

- A maintainer-owned GitHub OAuth App so the auth-on path can be demonstrated end-to-end.
- A live-model pass of the chat/vision patch flow with a user-supplied key.
- Loading the MV3 extension in Chrome for a recorded DevTools capture (file import is already proven in Node).
- A hosted demo only after the owner approves deploy and DNS.

## Bonus categories (only if the owner qualifies)

Fill these only with facts the owner confirms. Leave blank otherwise.

- **Best Student Project:** requires confirmation that the entrant (and any teammates) attend a recognised academic institution, plus LinkedIn profiles, student emails, year and degree, and school name. [NOT FILLED — needs the owner]
- **Startup / Kiro Crew / Social Blitz / Blog / Ghost of Kiroween Past:** [only if applicable and verified]

## Built-with tags (suggested)

Kiro, TypeScript, Next.js, Hono, Docker, Yjs, Zod, Auth.js, Chrome Extension, OpenAPI, HAR

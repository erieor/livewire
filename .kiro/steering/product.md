# Livewire — Product Steering

## Vision

Livewire is a developer studio where **the canvas is the runtime**. A developer draws a protocol, pipeline, or state machine — boxes, arrows, branches — and presses Play. The drawing itself executes on a real server-side runtime inside an isolated sandbox. The browser only visualizes the run (token flow, node values) via streaming events. The browser never executes the user graph.

## Core Loop

1. Developer opens the studio in a browser.
2. Developer places nodes and edges on the canvas (or loads a demo graph).
3. Developer optionally edits the trigger payload JSON.
4. Developer presses **Play**.
5. Studio serializes the graph into Graph IR and POSTs it to the runtime with the payload.
6. Runtime creates a run, starts a sandbox container, and executes the graph server-side.
7. Runtime streams events (SSE): `run_started`, `sandbox_ready` / `sandbox_unavailable`, `node_entered`, `edge_fired`, `node_exited`, `log`, `run_finished`.
8. Studio visualizes: highlights active nodes, shows input/output values per node, marks fired edges.

## Hard Non-Goals (do not implement, do not add)

- No design-to-code, no wireframe-to-UI, no generating frontend pages or production UI code
- No Remix-the-Web / capturing HTML/CSS from websites into frontend
- No connector marketplace / thinner n8n
- No paid E2B (Docker is the sandbox; E2B must never be the only one), Clerk, Convex, or paid model budgets
- No .github/workflows CI files
- No required login. Auth.js + GitHub OAuth is allowed only as an optional feature that is OFF unless `AUTH_SECRET`, `AUTH_GITHUB_ID`, and `AUTH_GITHUB_SECRET` are all set (spec: `.kiro/specs/auth-optional/`). Never invent or commit OAuth credentials; no paid auth vendors.
- No Remix-the-Web / design-to-code via any surface, including a browser extension. A Manifest V3 **traffic-import** extension is allowed: it reads selected HTTP request/response data (DevTools network, HAR, OpenAPI) and imports it as a Graph IR. It must never capture page HTML/CSS or generate frontend code, and it redacts credentials by default (spec: `.kiro/specs/traffic-import/`). Yjs multiplayer is implemented (see realtime-collab).
- Collaborator invites, document ownership and per-document secrets are optional and must never put a login wall in front of Play, save, open, publish, fork, collab, or import. Invites need auth enabled; secrets need `LIVEWIRE_MASTER_KEY`. Never invent or commit OAuth credentials or master keys (specs: `.kiro/specs/collab-invites/`, `document-secrets/`).
- Chat/vision AI is allowed only as optional, key-gated, and OFF when no user-supplied key exists (`OPENROUTER_API_KEY` or an in-memory key typed in the panel; spec: `.kiro/specs/ai-graph-patch/`). Its output is a validated Graph IR patch applied to the canvas, never generated frontend code. Never invent or commit keys; no paid model budgets are provisioned by the project.

## Users

Backend and platform engineers who want to reason about and test async pipelines, protocol handlers, and state machines visually without writing orchestration boilerplate.

## Success Metric (Milestone 1)

The 15-second Play path works end-to-end: draw (or load) a graph → Play → see nodes light up in sequence with real server-side execution events streaming back to the browser.

# Realtime Collaboration — Tasks

## T1 — `apps/sync` scaffold
- Create `apps/sync/package.json` (`@livewire/sync`, type module, scripts: dev/build/start).
- Create `apps/sync/tsconfig.json` extending `tsconfig.base.json`.
- Add `y-websocket`, `yjs`, `ws`, `@libsql/client`, `tsx` dependencies.
- Add `apps/sync` to pnpm workspace (already covered by `apps/*` glob).

## T2 — Sync service implementation
- `apps/sync/src/index.ts`: HTTP + WebSocket server on port 8788.
- `apps/sync/src/db.ts`: libsql client, `sync_rooms` table, `loadRoom` / `saveRoom` helpers.
- Use `y-websocket` server utilities to handle the Yjs sync protocol.
- Persist Y.Doc state on every document update.

## T3 — Studio collab hooks
- `apps/studio/src/lib/useCollabProvider.ts`: `WebsocketProvider` lifecycle tied to `docId`.
- `apps/studio/src/lib/useCollabNodes.ts`: bidirectional binding between ReactFlow state and
  shared `Y.Map<YNode>` / `Y.Map<YEdge>`.

## T4 — Presence overlay
- `apps/studio/src/components/CollabCursors.tsx`: renders peer cursors over the canvas.
- `StudioShell` wires awareness state into `CollabCursors`.
- Each peer gets a stable colour derived from their client ID.

## T5 — Wire into StudioShell
- When `docId` is set, initialise `useCollabProvider` and `useCollabNodes`.
- Show collab status badge in `Toolbar` (connected / offline).
- Publish flow unchanged; published page does not join room.

## T6 — Update root scripts
- Root `package.json`: add `sync` to the `dev` concurrently command.
- Document commands in README.

## T7 — Typecheck and build
- `pnpm --filter @livewire/sync build` passes.
- `pnpm --filter @livewire/studio typecheck` passes.

## T8 — Proof test
- Script `scripts/collab-proof.mjs`: connects two Yjs WebSocket clients to the same room, makes a
  change from client A, asserts the change appears in client B within 2 s, and prints the result.
- Also proves awareness state is exchanged between the two clients.

## Status

- [ ] T1 — scaffold
- [ ] T2 — sync service
- [ ] T3 — studio hooks
- [ ] T4 — presence overlay
- [ ] T5 — wire StudioShell
- [ ] T6 — root scripts
- [ ] T7 — typecheck
- [ ] T8 — proof test

# Realtime Collaboration — Design

## Overview

We add a lightweight sync service (`apps/sync`) that hosts a y-websocket WebSocket server and
persists Y.Doc updates to SQLite. The studio connects to it via `y-websocket`'s `WebsocketProvider`
whenever a document is open. The canvas state (nodes, edges) lives in a `Y.Map` inside the shared
doc; Awareness carries pointer and display-name data.

```
Browser A                 apps/sync (port 8788)         Browser B
  │                            │                            │
  │──── WebSocket /doc:XYZ ───►│◄─── WebSocket /doc:XYZ ───│
  │  Yjs updates (CRDT)        │  Yjs updates (CRDT)        │
  │◄─── sync back ─────────────│────── sync forward ────────►│
  │  Awareness (cursor pos)    │  Awareness (cursor pos)    │
```

## Packages and apps

| Path | Role |
|---|---|
| `apps/sync/` | y-websocket server + SQLite persistence |
| `packages/canvas-engine/` | adds `useCollabCanvas` hook that wraps ReactFlow state with Yjs bindings |
| `apps/studio/` | wires `useCollabCanvas` when `docId` is set |

## `apps/sync`

### Dependencies
- `ws` — WebSocket server
- `y-websocket` (server utils from `y-websocket/bin/utils.js`) — protocol handling
- `yjs` — Y.Doc, encoding
- `@libsql/client` — SQLite persistence
- `typescript`, `tsx` — build/dev

### Entry point: `apps/sync/src/index.ts`

1. Create an HTTP server on `PORT` (default 8788).
2. Mount a `WebSocketServer` on the same port.
3. For each connection, derive room name from the WebSocket URL path (`/doc:DOCID`).
4. Load the persisted Y.Doc update from SQLite (`sync_rooms` table, column `update_bin BLOB`).
5. Apply updates to a fresh `Y.Doc`, then use `setupWSConnection` from `y-websocket/bin/utils.js`
   to handle the protocol.
6. After every update, store the encoded state vector back to SQLite (upsert by room name).

### SQLite schema

```sql
CREATE TABLE IF NOT EXISTS sync_rooms (
  room        TEXT PRIMARY KEY,
  update_bin  BLOB NOT NULL,
  updated_at  INTEGER NOT NULL
);
```

### Persistence strategy

We use `Y.encodeStateAsUpdate(doc)` on every update and store it as a BLOB. On load we apply it
with `Y.applyUpdate(doc, stored)`. This keeps the table small (single row per room, not an append
log) while still surviving restarts.

## Studio integration

### `useCollabProvider` hook (`apps/studio/src/lib/useCollabProvider.ts`)

```ts
function useCollabProvider(docId: string | null): {
  provider: WebsocketProvider | null;
  awareness: Awareness | null;
  ydoc: Y.Doc | null;
}
```

- Returns `null` values when `docId` is null (no open document).
- When `docId` changes, creates a new `WebsocketProvider` for `doc:{docId}`.
- Cleans up (destroys provider) when `docId` changes or component unmounts.
- Connects to `NEXT_PUBLIC_SYNC_URL` (default `ws://localhost:8788`).

### `useCollabNodes` hook (`apps/studio/src/lib/useCollabNodes.ts`)

Wraps the ReactFlow `useNodesState` / `useEdgesState` calls to sync changes through a shared
`Y.Map<YNode>` and `Y.Map<YEdge>` stored in the Y.Doc.

- On local change → write to Yjs map.
- On remote Yjs change → update ReactFlow state.
- Handles initial hydration from the Y.Doc when the provider first syncs.

### Awareness / cursors

`StudioShell` reads `awareness.getStates()` and renders a `<CollabCursors>` overlay on the canvas
with absolute-positioned coloured name tags.

## `packages/canvas-engine` additions

We keep canvas-engine at the ReactFlow level. The collab hooks live in `apps/studio` to avoid adding
Yjs as a dependency to `canvas-engine` (which must stay importable in Next.js without server-only
modules).

## Data flow on edit

```
User drags node
  → ReactFlow onNodesChange (position delta)
  → useCollabNodes writes new position to Y.Map
  → Yjs CRDT propagates delta to sync service
  → Sync service broadcasts to other peers
  → Peer's useCollabNodes observer fires
  → Peer's ReactFlow setNodes called with updated position
```

## Fallback (sync service offline)

`WebsocketProvider` retries by default. If it cannot connect, `ydoc.isSynced` stays false. The
studio shows a "Collab: offline" badge but editing continues locally. When the sync service comes
back, Yjs reconciles diverged states automatically via CRDT merge.

## Port map (updated)

| Service | Default port |
|---|---|
| Studio | 3000 |
| Runtime | 8787 |
| Sync | 8788 |

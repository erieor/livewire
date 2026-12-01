# Realtime Collaboration — Requirements

## Context

Livewire documents are saved to the runtime's SQLite database. Currently only one browser window
operates on a document at a time. This spec covers adding Yjs-based realtime multiplayer so two or
more browsers editing the same saved document see each other's changes and presence cursors
immediately, without page refresh or manual conflict resolution.

## Requirements

### R1 — Conflict-free shared state
When two clients have a saved document open (identified by its `docId`), every node position change,
node config edit, edge addition, and edge deletion made by either client must be reflected on the
other client's canvas within 500 ms on a local network. Conflict resolution must be automatic and
consistent: Yjs CRDT semantics apply, so concurrent edits converge to the same state on all peers.

### R2 — Presence and cursors
Each connected client broadcasts its display name (or a random guest name) and a canvas viewport
pointer position via Yjs Awareness. Other clients render a coloured cursor with the peer's name at
that position. Cursors disappear when a peer disconnects.

### R3 — Self-hosted sync service
A new `apps/sync` application runs the WebSocket server (`y-websocket` provider or equivalent).
It runs on **port 8788** by default, overridable via `PORT` env var. It must be startable with:

```bash
node apps/sync/dist/index.js
```

or in dev mode:

```bash
pnpm --filter @livewire/sync dev
```

No Docker and no paid hosted service are required to run it.

### R4 — Room naming
The WebSocket room name is derived from the document id: `doc:{docId}`. Studio connects to the sync
service only when a document is open (i.e. `docId !== null`). An unsaved canvas has no room.

### R5 — Persistence across restarts
The sync service persists Y.Doc binary updates to a local SQLite file (`data/sync.sqlite`) so that a
newly connecting client, or a service restart, can recover the latest document state without
requiring a client to be online. If `SYNC_DB_URL` env var is set, that value is used as the libsql
URL instead.

### R6 — Publish pages are read-only, not collaborative
The `/p/:slug` playable page loads the graph published at that time and does not join the Yjs room.
The play path there is unchanged.

### R7 — Auth not required
Any client that opens a room by document id is allowed to join. No tokens or OAuth are required for
this slice. Future auth integration is out of scope here.

### R8 — No regression
The 15-second Play path, document save/open, publish, and webhook must all continue to work as
before. The sync service is a sidecar; nothing depends on it being available. When the sync service
is unreachable, the studio falls back to local-only editing.

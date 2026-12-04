# Sync Roles — Design

| File | Role |
|---|---|
| `apps/sync/src/access.ts` | `isAuthEnabled`, `verifyActorToken` (same HMAC-SHA256 format as `apps/runtime/src/auth/authz.ts`), `decideAccess(room, token, fetchRole, env)`, `isWriteMessage(buf)`, `runtimeRoleFetcher(RUNTIME_URL)` |
| `apps/sync/src/index.ts` | On connection: parse `?token=`, queue early messages, `decideAccess`, then join the room with `{ canWrite }`. Drops write messages from read-only sockets. Periodic re-check while auth is on |
| `apps/runtime/src/routes/access.ts` | `GET /documents/:id/access` returns `{ enabled, role, canWrite, owned, ownerLogin, claimable }` |
| `apps/studio/src/lib/useCollabProvider.ts` | Adds `params: { token }` only when `/api/auth/status` says enabled; refreshes the token on reconnect |

## Why the runtime decides the role
Owners and collaborators live in the runtime database (`documents.owner_id`, `document_collaborators`). The sync service verifies the token locally (rejecting forgeries without a network call) and then asks the runtime with the same token, so there is one source of truth for roles. `RUNTIME_URL` (default `http://localhost:8787`) configures the lookup.

## Message classification
y-websocket messages are `[type, ...]`. Type `0` (sync) has a subtype: `0` step 1 (state vector request, read), `1` step 2 and `2` update (both change the document). Type `1` is awareness. For a read-only socket, sync subtypes other than `0` are dropped before `readSyncMessage`. Unparseable messages are treated as writes.

## Limits
- The studio locks the canvas and mutating controls for a viewer (see "Studio viewer lock" below). The lock is a convenience; the server remains the authority and still drops viewer writes. A viewer who bypasses the UI (devtools) can change their own local Y.Doc, and those edits are never accepted by the server.
- Signed-in GitHub login and the unpacked Chrome extension were not driven live; the lock is proven with real access payloads and code-level checks, not a browser OAuth session.
- Awareness from viewers is relayed (cursors are not document data).

## Also fixed
`getOrCreateRoom` awaited the SQLite load before registering the room, so two clients joining a fresh room at the same moment could each get a separate in-memory room. Loads are now shared through a pending-promise map.

## Studio viewer lock (SR-8)

Role source: only `GET /documents/:id/access` (`getDocAccess`). `apps/studio/src/lib/editLock.ts` maps `{ enabled, role, canWrite }` to `{ locked, reason }`:

| State | Locked |
|---|---|
| No document open | no |
| Access not loaded / request failed | no (server still enforces) |
| Auth off (`enabled:false`, `canWrite:true`) | no |
| owner / editor | no |
| viewer, or `canWrite:false` with auth on | yes |

`StudioShell` fetches access when `docId` changes and on window focus, so an upgrade unlocks and a downgrade locks without reload. `DocumentPanelModal` applies the same helper to its own access result.

When locked:
- `LivewireCanvas readOnly`: no drag, connect, change handlers, or delete key (`deleteKeyCode={null}`). Pan, zoom and click-to-inspect remain.
- Disabled: node palette, toolbar Save / Publish / Import / Play / Rerun, node config panel (disabled fieldset), edge guard editor, ParamBar controls, AI patch apply/undo, History Restore, Secrets add/delete, collaborator invite/remove. Open and the History panel stay usable for inspection.
- Handlers (`handleNodesChange`, `handleEdgesChange`, `onConnect`, `handleAddNode`, `handleUpdateConfig`, `handleEdgeWhen`, AI apply/undo, import, save, publish, `handlePlay`, `handleRerun`) check a ref and return without acting, so invoking them still fails closed. The viewer's local state is not pushed into the Yjs room. Play stays a write action on the server (`guardDoc(..., "write")`); there is no viewer-can-play path.
- Test ids: `toolbar`, `canvas-wrapper` and `livewire-canvas` (both carry `data-readonly="true|false"`), `viewer-lock-banner`, `btn-save`, `btn-publish`, `btn-import`, `btn-play`, `node-palette`, `param-bar`, `node-config-panel`, `doc-readonly-note`.

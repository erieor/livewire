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
- The viewer's own local Y.Doc can still change in its browser; those edits are never accepted by the server. The studio does not yet disable editing controls for viewers.
- Awareness from viewers is relayed (cursors are not document data).

## Also fixed
`getOrCreateRoom` awaited the SQLite load before registering the room, so two clients joining a fresh room at the same moment could each get a separate in-memory room. Loads are now shared through a pending-promise map.

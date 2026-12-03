# Collaborator Invites (auth-gated) — Requirements

## Feature
When optional auth is ON, the owner of a document can invite GitHub users as `editor` or `viewer`. When auth is OFF nothing requires a login and invites report that auth is disabled.

### REQ-CI1: Roles
- `owner`: the creating user (`documents.owner_id`). Read, write, manage collaborators, manage secrets.
- `editor`: read and write (save, publish from the doc, run with the doc, restore revisions, manage secrets).
- `viewer`: read only.
- A document with no owner (created while auth was off) is open to everyone, even after auth is turned on. Invites on such a document return `409`.

### REQ-CI2: Invite by GitHub login or id
`POST /documents/:id/collaborators { login | githubId, role }` (owner only, upsert). Stored as principal `login:<lowercase>` or `id:<number>`. An actor matches by either.

### REQ-CI3: API
`GET /documents/:id/collaborators`, `POST` (above), `DELETE /documents/:id/collaborators/:principal`.

### REQ-CI4: Auth off
All three return `503 { enabled: false, error }`. Play, save, open, publish, fork, collab and import are untouched and need no login. The studio History panel shows "Invites are unavailable" instead of an invite form.

### REQ-CI5: Identity
The runtime trusts only an `Authorization: Bearer <token>` actor token signed with `AUTH_SECRET` (HMAC-SHA256, 5-minute expiry). The studio route `GET /api/auth/runtime-token` mints it for the signed-in session. While auth is off the header is ignored.

### REQ-CI6: Enforcement when auth is on
Owned documents: `GET` needs read; `PUT`, revisions restore, secrets, publish with `docId`, and `POST /runs` with `docId` need write. `POST /documents` and fork need a signed-in actor. `GET /documents` lists only unowned, owned-by-me and shared-with-me documents.

### REQ-CI7: Yjs rooms and claim
Role checks in `apps/sync` are specified in `.kiro/specs/sync-roles/` (viewers read-only, uninvited users refused, open while auth is off). Claiming an unowned document is specified in `.kiro/specs/document-claim/`.

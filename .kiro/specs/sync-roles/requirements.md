# Sync Roles (Yjs room enforcement) — Requirements

## Feature
`apps/sync` enforces document roles on Yjs rooms when auth is enabled, and stays fully open when it is not.

### REQ-SR1: Auth off (default)
Auth is off unless `AUTH_SECRET`, `AUTH_GITHUB_ID` and `AUTH_GITHUB_SECRET` are all non-empty in the sync process environment. While off: any client may join any room and write, no token is required, and the runtime is never consulted. Existing open collaboration on a saved document keeps working.

### REQ-SR2: Token
When auth is on, the studio sends the short-lived HMAC actor token (`/api/auth/runtime-token`, the same token the runtime verifies) as the `token` query parameter on the WebSocket URL. The studio sends no token while auth is off.

### REQ-SR3: Join
When auth is on:
- Only `doc:<id>` rooms are available. Other room names are refused.
- A forged or expired token is refused (close code `4401`).
- The caller's role comes from the runtime (`GET /documents/:id/access`). No role: refused (`4401` without a token, `4403` with one). Unknown document: `4404`. Runtime unreachable: refused (`4503`, fail closed).

### REQ-SR4: Write
`owner` and `editor` may write. A `viewer` joins read-only: it receives the full state and live updates and may send awareness (cursor) and sync step 1, but its sync step 2 and update messages are dropped and never reach other peers or `data/sync.sqlite`.

### REQ-SR5: Revocation
While auth is on, each socket re-checks its role every `SYNC_ROLE_RECHECK_MS` (default 30 000). A removed collaborator is disconnected; a downgrade to viewer makes the socket read-only. A transient runtime error does not disconnect.

### REQ-SR6: Proof
Auth-off: two real `y-websocket` clients on a saved document exchange updates without tokens. Auth-on: unit tests with fake users and signed test tokens plus a throwaway sync + runtime with fake `AUTH_*` values. No live OAuth.

### REQ-SR8: Studio viewer lock
While auth is on and the open document's access reports `viewer` (`canWrite:false`), the studio canvas is read-only and mutating controls (palette, Save, Publish, Import, Play, Rerun, node/edge config, ParamBar, AI patch apply, secrets and invite forms, Restore) are disabled; pan, zoom, inspect, Open and History stay. With auth off, for owner/editor, or with no document open, nothing is locked. The role comes only from `GET /documents/:id/access`. Access is re-fetched on open and on window focus. Play is never enabled for a viewer.

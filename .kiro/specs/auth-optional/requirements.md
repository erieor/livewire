# Optional Auth — Requirements

## Feature
Optional sign-in with Auth.js (next-auth v5) and the GitHub OAuth provider in `apps/studio`. It is disabled unless configured. Milestone 1 had no auth; this feature must not change the no-login experience.

## Requirements

### REQ-AU1: Env-gated activation
Auth is enabled if and only if `AUTH_SECRET`, `AUTH_GITHUB_ID`, and `AUTH_GITHUB_SECRET` are all set to non-empty (non-whitespace) values. If any is unset or empty, auth is disabled.

### REQ-AU2: No login wall when disabled
When disabled, the studio and runtime MUST work with no session: demo graph, Play, save/open, publish, `/p/:slug`, and collab. No route redirects to a login page and no request errors because of missing auth config.

### REQ-AU3: Observable state
`GET /api/auth/status` returns HTTP 200 `{ "enabled": boolean }`, requires no credentials, and reflects REQ-AU1.

### REQ-AU4: Enabled path
When enabled, Auth.js serves its standard endpoints under `/api/auth/*` (sign-in, sign-out, session, GitHub callback) with a JWT session. The toolbar shows "Sign in with GitHub" or the user name with "Sign out".

### REQ-AU5: Disabled endpoints
When disabled, `/api/auth/*` other than `/status` returns 404 JSON `{ enabled: false, error }`. It does not throw.

### REQ-AU6: No secrets in the repo
No credentials, client IDs, or realistic placeholders are committed. `.env.example` lists names with blank values. `.env` and `.env.local` stay gitignored. The secret-scan hook is unchanged.

### REQ-AU7: Scope limits
No paid auth vendor (Clerk etc.). The runtime does not verify sessions in this milestone. Auth must not delay the Play path.

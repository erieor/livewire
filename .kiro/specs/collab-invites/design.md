# Collaborator Invites — Design

| File | Role |
|---|---|
| `apps/runtime/src/auth/authz.ts` | Pure helpers: `isAuthEnabled`, `mintActorToken`/`verifyActorToken`, `roleFor`, `can`, `parsePrincipal` |
| `apps/runtime/src/auth/guard.ts` | `guardDoc(c, docId, need)`: returns a 401/403 `Response` or `null`. Always `null` while auth is off |
| `apps/runtime/src/routes/collaborators.ts` | Invite API. A router-level check returns the 503 JSON when auth is off |
| `apps/runtime/src/db/index.ts` | `document_collaborators (doc_id, principal, role, invited_by, created_at)` |
| `apps/studio/src/auth.ts` | `jwt`/`session` callbacks keep GitHub `id` and `login` |
| `apps/studio/src/app/api/auth/runtime-token/route.ts` | Signs the actor token (404 JSON when auth is off) |
| `apps/studio/src/lib/api.ts` | `authHeaders()` attaches the token only when `/api/auth/status` says enabled |
| `apps/studio/src/components/DocumentPanelModal.tsx` | Collaborators section, hidden behind the auth status |

Why a signed token: the browser calls the runtime directly, and the runtime cannot read the Auth.js cookie. A short HMAC token over `AUTH_SECRET` avoids a shared session store and adds no dependency.

## Tested without credentials
`scripts/v1-share-secrets-proof.mjs` unit-checks role resolution, permission levels, principal parsing and token mint/verify/expiry/tamper with fake in-memory users. No GitHub call is made.

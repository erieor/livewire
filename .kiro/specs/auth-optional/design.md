# Optional Auth — Design

## Files (apps/studio)

| File | Role |
|---|---|
| `src/lib/authConfig.ts` | `isAuthEnabled(env)`: true only if all three vars are non-empty |
| `src/auth.ts` | `getAuth()`: builds `NextAuth({ providers: [GitHub], session: { strategy: "jwt" }, trustHost: true })` lazily, only when enabled; otherwise `null` |
| `src/app/api/auth/status/route.ts` | `GET` returns `{ enabled }`. Static segment, so it wins over the catch-all |
| `src/app/api/auth/[...nextauth]/route.ts` | Delegates `GET`/`POST` to Auth.js handlers when enabled, else 404 JSON |
| `src/components/AuthButton.tsx` | Client component in the Toolbar. Fetches `/api/auth/status`; renders nothing when off; when on, reads `/api/auth/session` and shows sign-in/out links |

## Decisions

- **Lazy construction.** Auth.js throws `MissingSecret` per request when `AUTH_SECRET` is absent. Building it only when enabled keeps the disabled path error-free.
- **No middleware.** No `middleware.ts`, so no route can redirect to login. Sessions are only read by `AuthButton`.
- **Env names.** Auth.js v5 reads `AUTH_SECRET`, `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` by convention, so no secrets pass through our code.
- **Runtime unchanged.** Studio-only sessions cannot be trusted by the runtime without a shared verification scheme. Deferred.

## Flow (enabled)

```
Toolbar -> GET /api/auth/status {enabled:true}
        -> GET /api/auth/session -> user | null
click "Sign in with GitHub" -> /api/auth/signin -> GitHub -> /api/auth/callback/github
```

## Flow (disabled)

```
Toolbar -> GET /api/auth/status {enabled:false} -> render nothing
```

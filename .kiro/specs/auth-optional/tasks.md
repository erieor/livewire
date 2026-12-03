# Optional Auth — Tasks

- [x] AU-1: Add `next-auth@beta` (v5) to `apps/studio`
- [x] AU-2: `isAuthEnabled()` requiring all three env vars non-empty
- [x] AU-3: Lazy `getAuth()` with GitHub provider and JWT sessions
- [x] AU-4: `GET /api/auth/status`
- [x] AU-5: Catch-all `/api/auth/[...nextauth]` with 404 JSON when disabled
- [x] AU-6: `AuthButton` in Toolbar (hidden when disabled)
- [x] AU-7: `.env.example` with blank names only
- [x] AU-8: Update steering (product, tech, structure) and README
- [x] AU-9: Verify auth-off: status `enabled:false`, studio page 200, runtime Play events stream
- [ ] AU-10: Verify enabled path end to end with a real GitHub OAuth App (needs credentials owned by the maintainer)
- [ ] AU-11: Runtime-side session verification (out of scope for this milestone)

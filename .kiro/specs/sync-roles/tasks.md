# Sync Roles — Tasks

- [x] SR-1: `apps/sync/src/access.ts` (token verify, access decision, write classification)
- [x] SR-2: Runtime `GET /documents/:id/access`
- [x] SR-3: Sync connection gate, read-only viewers, periodic re-check
- [x] SR-4: Studio sends `?token=` only when auth is on
- [x] SR-5: Fix concurrent first-join room race
- [x] SR-6: Proof `scripts/v1-leftovers-proof.mjs` (auth off: two real clients; auth on: fake users, signed test tokens, throwaway processes)
- [ ] SR-7: Live proof with a real GitHub OAuth App and two accounts (needs the maintainer's credentials)
- [ ] SR-8: Studio hides/locks editing controls for viewers (server already rejects their writes)

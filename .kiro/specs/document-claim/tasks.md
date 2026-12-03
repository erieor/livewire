# Claim an Unowned Document — Tasks

- [x] DC-1: `POST /documents/:id/claim` with compare-and-set, 503 while auth is off
- [x] DC-2: `GET /documents/:id/access` with `owned` / `claimable`
- [x] DC-3: Studio Claim control (auth on + claimable only)
- [x] DC-4: Proof with fake users: unowned, claim, racing claim, already-owned 409, auth-off 503 (`scripts/v1-leftovers-proof.mjs`)
- [ ] DC-5: Live proof with a real GitHub sign-in (needs the maintainer's OAuth app)

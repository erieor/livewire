# Fork a Published Page — Tasks

- [x] FP-1: Columns `owner_id`, `owner_login`, `forked_from` on `documents`
- [x] FP-2: `POST /published/:slug/fork`
- [x] FP-3: Drop `docId` from the public published JSON
- [x] FP-4: Fork button on the playable page, `?doc=` open in the studio
- [x] FP-5: Proof: publish -> fork -> GET -> PUT with auth off (`scripts/v1-share-secrets-proof.mjs`)
- [ ] FP-6: Prove the auth-on ownership path with a real GitHub sign-in (needs the maintainer's OAuth app)
- [x] FP-7: Copy `allowedParams` to `documents.allowed_params`; publish falls back to it (`scripts/v1-leftovers-proof.mjs`)

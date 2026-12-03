# Claim an Unowned Document — Requirements

## Feature
Documents saved while auth was off have no owner (`owner_id` NULL) and are open to everyone. Once auth is enabled, a signed-in user can explicitly claim such a document and become its owner.

### REQ-DC1: Auth off
`POST /documents/:id/claim` returns `503 { enabled: false, error }`. The unowned document stays fully usable: open, save, Play, publish, fork, collab.

### REQ-DC2: Claim
With auth on, a caller with a valid actor token may claim a document whose `owner_id` is NULL. The runtime sets `owner_id`/`owner_login` with a compare-and-set (`UPDATE ... WHERE owner_id IS NULL`), so two racing claims cannot both win. Response `200 { ok, owner }`.

### REQ-DC3: No steal
- Already owned (by anyone, including the caller): `409` with `ownerLogin`.
- Lost race: `409`.
- No token: `401`. Unknown document: `404`.

### REQ-DC4: Access report
`GET /documents/:id/access` includes `owned` and `claimable` (`true` only when auth is on, the doc has no owner and the caller is signed in). While auth is off it returns `{ enabled:false, role:"owner", canWrite:true, claimable:false }`.

### REQ-DC5: Studio
The document panel shows a **Claim this document** control only when auth is on and `claimable` is true.

### REQ-DC6: Not automatic
Nothing claims implicitly. Saving or opening an unowned document while signed in does not change its owner.

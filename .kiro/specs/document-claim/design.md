# Claim an Unowned Document — Design

| File | Role |
|---|---|
| `apps/runtime/src/routes/access.ts` | `GET /documents/:id/access`, `POST /documents/:id/claim` |
| `apps/runtime/src/auth/authz.ts` | `roleFor` unchanged: an unowned document is "owner" for everyone, which is what makes it accessible and therefore claimable |
| `apps/studio/src/lib/api.ts` | `getDocAccess()`, `claimDocument()` |
| `apps/studio/src/components/DocumentPanelModal.tsx` | Ownership section with the Claim button |

After a claim the document behaves like any owned document: non-collaborators get `403`, the owner can invite editors/viewers (the invite route returns `409` for unowned docs, so claiming is the path to inviting).

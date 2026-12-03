# Fork a Published Page — Design

| File | Role |
|---|---|
| `apps/runtime/src/routes/publish.ts` | `POST /published/:slug/fork`; inserts into `documents` (`owner_id`, `owner_login`, `forked_from`), records a `fork` revision |
| `apps/runtime/src/db/index.ts` | `ALTER TABLE documents ADD COLUMN owner_id / owner_login / forked_from / allowed_params TEXT NOT NULL DEFAULT '[]'` (idempotent, errors ignored when present) |
| `apps/runtime/src/routes/documents.ts` | Reads/writes `allowedParams` on GET/POST/PUT |
| `apps/studio/src/components/PlayablePage.tsx` | Fork button, calls `forkPublished(slug)` and navigates |
| `apps/studio/src/components/StudioShell.tsx` | On mount reads `?doc=<id>` and runs `handleOpen(id)` |
| `apps/studio/src/lib/api.ts` | `forkPublished()` |

The fork reads the published snapshot, never the live source document, so later edits to the source do not change what a visitor forks.

`allowed_params` is its own column (JSON string array), separate from `params`, which keeps holding the trigger payload JSON. `parseAllowed()` in `publish.ts` turns malformed values into `[]`.

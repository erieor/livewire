# Document Revision History — Design

| File | Role |
|---|---|
| `apps/runtime/src/db/index.ts` | `document_revisions` + index on `(doc_id, id)`, in the existing idempotent migrations |
| `apps/runtime/src/store/revisions.ts` | `recordRevision(docId, reason, author)` copies the current document row, then prunes to 100 |
| `apps/runtime/src/routes/documents.ts` | Calls `recordRevision` after create/save; revision list/get/restore routes |
| `apps/runtime/src/routes/publish.ts` | `publish` and `fork` snapshots |
| `apps/studio/src/components/DocumentPanelModal.tsx` | History list + Restore |

Snapshots are taken after the write, so the newest revision always equals the current document and the previous entry is the state before the last change. Restore is itself a write, so history is append-only and a restore can be undone by restoring a later entry.

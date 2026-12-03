# Document Revision History — Requirements

### REQ-DR1: Snapshots
A snapshot (name, graph, viewport, params) is stored in `document_revisions` after each of these writes: `create` (POST /documents), `save` (PUT /documents/:id), `publish` (POST /publish with an existing `docId`), `fork` (new document from a published page), `restore`.

### REQ-DR2: Not snapshotted
Run results, state/table rows, secrets, and live Yjs edits are not revisions. A revision is written only when a save request succeeds.

### REQ-DR3: API
- `GET /documents/:id/revisions` -> newest first, metadata only (`id, reason, name, author, createdAt`), max 100.
- `GET /documents/:id/revisions/:rid` -> full snapshot.
- `POST /documents/:id/revisions/:rid/restore` -> overwrites the document with the snapshot and records a `restore` revision. Missing revision: `404`.

### REQ-DR4: Retention
The newest 100 revisions per document are kept.

### REQ-DR5: Studio
A **History** toolbar button (visible when a document is open) lists revisions with a Restore button. After restore the studio reloads the document. Same node positions caveat as Open: positions are not stored in the IR.

### REQ-DR6: Auth
Read needs read access, restore needs write access (enforced only when auth is on).

# Fork a Published Page — Requirements

## Feature
A visitor of a playable page (`/p/:slug`) can copy its graph into a new, editable saved document.

### REQ-FP1: Fork API
`POST /published/:slug/fork` creates a document from the published row and returns `201 { docId, name, forkedFrom }`. Unknown slug returns `404`.

### REQ-FP2: What is copied
- The published graph (re-validated with `compileGraph`).
- The default payload, stored in the document's `params` field (where the studio keeps the trigger payload JSON).
- Not copied: `allowedParams` (a publish-time choice the new owner makes again), secrets, state/table data, collaborators.
- The name is `"<published name> (fork)"`. The document records `forked_from = slug`.

### REQ-FP3: Auth off
No login, no header, no cookie is needed. The document has no owner and behaves like any other document.

### REQ-FP4: Auth on
With auth enabled the caller must present a valid actor token (otherwise `401`). The new document is owned by that GitHub user (`owner_id`, `owner_login`).

### REQ-FP5: Studio
The playable page shows a **Fork** button. On success it navigates to `/?doc=<docId>`, and the studio opens that document. A failure shows the runtime's error message on the page.

### REQ-FP6: No leak
The public `GET /published/:slug` response no longer includes the source `docId`.

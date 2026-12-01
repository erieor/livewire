# Persist and Publish — Requirements

## Overview

The runtime persists documents, runs, and published pages to disk so they survive process restarts. Studio users can save their graph as a named document and publish it to get a shareable URL. Anyone with the URL sees a playable, read-only-structure page that hits the real server runtime.

## Requirements

### REQ-PP-1: On-disk persistence
- The runtime persists all state to SQLite (`data/livewire.sqlite`) by default.
- The SQLite file is gitignored.
- When `DATABASE_URL` env var is set (pointing to Postgres), the runtime uses Postgres instead (via the same Drizzle ORM schema).
- After the runtime process restarts, all saved documents, runs, and published slugs are still accessible.

### REQ-PP-2: Document persistence
- A document stores: id (UUID), name (string), graph (GraphIR as JSON), viewport (ReactFlow viewport), params (trigger payload), created_at, updated_at.
- `POST /documents` — creates a new document, returns `{ docId }`.
- `PUT /documents/:id` — updates name, graph, viewport, params.
- `GET /documents/:id` — returns the document.
- `GET /documents` — returns a list (id, name, updated_at).

### REQ-PP-3: Run persistence
- Run records (runId, docId if applicable, graph, payload, status, events) are persisted.
- `GET /runs` — returns recent runs (last 50), reverse chronological.
- `GET /runs/:id` — returns the run record including events.
- Run events are stored in the events column as a JSON array.

### REQ-PP-4: Publish
- `POST /publish` — accepts `{ docId?, graph, payload, name, allowedParams: string[] }`, creates a published page with a unique slug, returns `{ slug, url }`.
- `GET /published/:slug` — returns the published page metadata (graph, name, allowedParams).
- `DELETE /published/:slug` — removes the published page.
- `GET /published` — lists all published slugs (slug, name, created_at).

### REQ-PP-5: Webhook trigger
- `POST /h/:slug` — triggers a run of the published graph. Accepts a JSON body that overrides allowed params in the payload. Returns `{ runId }`. The run proceeds asynchronously; the caller can then GET /runs/:runId/events for SSE.

### REQ-PP-6: Studio save/publish UI
- Studio toolbar gains "Save" and "Publish" buttons.
- Save opens a modal to name the document and POST to /documents (or PUT if already saved).
- Publish calls POST /publish with the current graph and shows the resulting share URL.
- Published URL copies to clipboard on click.

### REQ-PP-7: Playable page
- Route `/p/:slug` in apps/studio is a Next.js page that loads the published graph.
- The graph is displayed read-only (no dragging nodes, no adding/removing nodes/edges).
- The trigger payload field is editable (or if allowedParams is set, only those fields are editable).
- Play button posts to the runtime and streams SSE, visualizing exactly as the studio does.
- No login required.

### REQ-PP-8: Document list / open dialog
- Studio toolbar gains an "Open" button showing recent documents.
- Clicking a document loads it into the canvas (nodes, edges, viewport, payload).

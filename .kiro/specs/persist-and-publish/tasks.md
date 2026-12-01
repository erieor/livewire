# Persist and Publish — Tasks

## Task 1: Database layer
- [ ] Add `better-sqlite3`, `drizzle-orm`, `drizzle-kit` to runtime dependencies
- [ ] Create `apps/runtime/src/db/schema.ts` with documents, runs, published tables
- [ ] Create `apps/runtime/src/db/index.ts` with db initialization and runMigrations()
- [ ] Create initial migration file in `apps/runtime/drizzle/`
- [ ] Add `data/` to .gitignore

## Task 2: Hybrid run store
- [ ] Update `runStore.ts` to persist run + events to SQLite on each appendEvent
- [ ] Add loadRunsFromDb() called at startup to restore recent runs
- [ ] Ensure in-memory subscriber Set is not persisted (re-constructed on load)

## Task 3: Document routes
- [ ] Create `apps/runtime/src/routes/documents.ts`
- [ ] Register routes in index.ts
- [ ] Wire POST/GET/PUT /documents with DB calls

## Task 4: Publish routes
- [ ] Create `apps/runtime/src/routes/publish.ts`
- [ ] POST /publish: generate slug (nanoid), insert, return slug
- [ ] GET /published, GET /published/:slug, DELETE /published/:slug
- [ ] POST /h/:slug: load published graph, merge allowed params, start run

## Task 5: Studio API client
- [ ] Create `apps/studio/src/lib/api.ts` with typed wrappers for all endpoints

## Task 6: Studio save/open UI
- [ ] Add docId state to StudioShell
- [ ] Save button + SaveDocumentModal component
- [ ] Open button + OpenDocumentModal component
- [ ] Load document into canvas (nodes, edges, viewport, payload)

## Task 7: Studio publish UI
- [ ] Publish button in Toolbar
- [ ] PublishModal: show URL, copy button, webhook URL

## Task 8: Playable page
- [ ] `apps/studio/src/app/p/[slug]/page.tsx` — server component fetching published metadata
- [ ] `apps/studio/src/components/PlayablePage.tsx` — client component, read-only canvas + play

## Task 9: Verify
- [ ] Build runtime with `pnpm --filter @livewire/runtime build`
- [ ] Typecheck studio
- [ ] Save doc, restart runtime, GET /documents/:id still returns
- [ ] Publish, open /p/:slug, play

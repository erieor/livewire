# Persist and Publish — Design

## Database: Drizzle ORM + SQLite (default) / Postgres (via DATABASE_URL)

### Schema (`apps/runtime/src/db/schema.ts`)

```ts
// documents table
{
  id:          text primary key,          // UUID v4
  name:        text not null,
  graph_json:  text not null,             // JSON.stringify(GraphIR)
  viewport:    text not null default '{}',
  params:      text not null default '{}', // trigger payload JSON
  created_at:  integer not null,          // unix epoch ms
  updated_at:  integer not null
}

// runs table
{
  id:          text primary key,          // "run-{ts}-{random}"
  doc_id:      text,                      // nullable FK → documents.id
  graph_json:  text not null,
  payload:     text not null,             // JSON
  status:      text not null,             // 'pending'|'running'|'finished'|'error'
  events_json: text not null default '[]', // JSON array of RunEvent
  created_at:  integer not null
}

// published table
{
  slug:        text primary key,          // 6-char nanoid
  name:        text not null,
  doc_id:      text,                      // nullable
  graph_json:  text not null,
  payload:     text not null,
  allowed_params: text not null default '[]', // JSON string[]
  created_at:  integer not null
}
```

### Drizzle setup (`apps/runtime/src/db/index.ts`)

```ts
// If DATABASE_URL starts with "postgres", use drizzle-orm/pg-core + postgres driver
// Otherwise use drizzle-orm/better-sqlite3 with better-sqlite3 driver
// Export: db, runMigrations()
```

Migrations are managed via `drizzle-kit` and stored in `apps/runtime/drizzle/`.

### RunStore hybrid (`apps/runtime/src/store/runStore.ts`)

The in-memory store is kept for active runs (SSE subscribers, real-time event delivery). On `appendEvent` and status change, the run record is also written to SQLite. On process start, the store loads recent runs from SQLite into memory for GET /runs/:id lookups.

### Routes

**Documents (`apps/runtime/src/routes/documents.ts`)**
- `GET /documents` → list from DB
- `POST /documents` → insert, return `{ docId }`
- `GET /documents/:id` → fetch from DB
- `PUT /documents/:id` → update graph_json, viewport, params, name, updated_at

**Publish (`apps/runtime/src/routes/publish.ts`)**
- `POST /publish` → insert into published, return `{ slug }`
- `GET /published` → list slugs
- `GET /published/:slug` → fetch
- `DELETE /published/:slug` → delete
- `POST /h/:slug` → trigger run (look up published graph, POST internally, return { runId })

### Studio additions

**`src/lib/api.ts`** — typed fetch wrappers for all runtime endpoints

**`src/components/SaveDocumentModal.tsx`** — name input + save button

**`src/components/PublishModal.tsx`** — shows slug URL, copy button

**`src/components/OpenDocumentModal.tsx`** — list of saved documents, click to load

**`src/app/p/[slug]/page.tsx`** — SSR: fetch published metadata server-side, render `<PlayablePage>` client component

**`src/components/PlayablePage.tsx`** — read-only canvas (canvas-engine with `readOnly` prop), editable payload panel, Play button, EventLog, same SSE visualization as studio

## Data flow for publish → play

```
Studio                   Runtime              /p/:slug visitor
  │                         │                        │
  ├─POST /publish──────────▶│                        │
  │◀──{ slug }──────────────┤                        │
  │                         │                        │
  │  (copy slug to user)     │                        │
  │                         │                        │
  │                         │◀──GET /published/slug──┤
  │                         ├──{ graph, payload }───▶│
  │                         │                        │
  │                         │◀──POST /runs───────────┤
  │                         ├──{ runId }─────────────▶│
  │                         │                        │
  │                         │◀──GET /runs/:id/events─┤
  │                         ├──SSE stream────────────▶│
```

## Webhook flow

```
External caller
  │
  ├─POST /h/:slug  { body: { key: "value" } }
  │
  ▼
Runtime: look up published slug, merge body into allowed params in payload
  │
  ├─create run record
  ├─start executeGraph (async)
  │
  └─respond { runId }
```

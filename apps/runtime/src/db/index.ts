/**
 * Database layer.
 *
 * Uses @libsql/client which works with:
 *   - Local SQLite file (default: data/livewire.sqlite)
 *   - Turso / libsql remote when LIBSQL_URL + LIBSQL_AUTH_TOKEN are set
 *
 * When DATABASE_URL starts with "libsql://" or "file:", it's used directly.
 */

import { createClient, type Client } from "@libsql/client";
import { mkdir } from "fs/promises";
import { dirname } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------------------
// Determine DB URL
// ---------------------------------------------------------------------------

function resolveDbUrl(): string {
  const env = process.env["DATABASE_URL"] ?? process.env["LIBSQL_URL"];
  if (env) return env;

  // Default: file relative to process cwd (where the runtime is started from)
  // apps/runtime/data/livewire.sqlite
  return `file:data/livewire.sqlite`;
}

// ---------------------------------------------------------------------------
// Singleton client
// ---------------------------------------------------------------------------

let _db: Client | null = null;

export async function getDb(): Promise<Client> {
  if (_db) return _db;

  const url = resolveDbUrl();

  // Ensure the data directory exists for file: URLs
  if (url.startsWith("file:")) {
    const filePath = url.replace(/^file:/, "");
    // Resolve relative paths from cwd
    const absPath = filePath.startsWith("/")
      ? filePath
      : `${process.cwd()}/${filePath}`;
    await mkdir(dirname(absPath), { recursive: true }).catch(() => {});
  }

  _db = createClient({ url });
  await runMigrations(_db);
  return _db;
}

// ---------------------------------------------------------------------------
// Migrations (idempotent DDL)
// ---------------------------------------------------------------------------

async function runMigrations(db: Client): Promise<void> {
  // Documents
  await db.execute(`
    CREATE TABLE IF NOT EXISTS documents (
      id          TEXT PRIMARY KEY,
      name        TEXT NOT NULL,
      graph_json  TEXT NOT NULL,
      viewport    TEXT NOT NULL DEFAULT '{}',
      params      TEXT NOT NULL DEFAULT '{}',
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL
    )
  `);

  // Runs
  await db.execute(`
    CREATE TABLE IF NOT EXISTS runs (
      id          TEXT PRIMARY KEY,
      doc_id      TEXT,
      graph_json  TEXT NOT NULL,
      payload     TEXT NOT NULL,
      status      TEXT NOT NULL,
      events_json TEXT NOT NULL DEFAULT '[]',
      created_at  INTEGER NOT NULL
    )
  `);

  // Published pages
  await db.execute(`
    CREATE TABLE IF NOT EXISTS published (
      slug           TEXT PRIMARY KEY,
      name           TEXT NOT NULL,
      doc_id         TEXT,
      graph_json     TEXT NOT NULL,
      payload        TEXT NOT NULL,
      allowed_params TEXT NOT NULL DEFAULT '[]',
      created_at     INTEGER NOT NULL
    )
  `);

  // Per-document key/value state (state node)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS document_state (
      doc_id      TEXT NOT NULL,
      key         TEXT NOT NULL,
      value_json  TEXT NOT NULL,
      updated_at  INTEGER NOT NULL,
      PRIMARY KEY (doc_id, key)
    )
  `);

  // Per-document table rows (table node)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS document_rows (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_id      TEXT NOT NULL,
      tbl         TEXT NOT NULL,
      row_json    TEXT NOT NULL,
      created_at  INTEGER NOT NULL
    )
  `);
  await db.execute(
    `CREATE INDEX IF NOT EXISTS idx_document_rows_doc_tbl ON document_rows (doc_id, tbl, id)`
  );

  // Document ownership + fork provenance (added after v1; ALTER is not idempotent)
  for (const col of [
    "owner_id TEXT",
    "owner_login TEXT",
    "forked_from TEXT",
    // JSON array of param names: the play-parameter whitelist carried by a fork / used by publish.
    "allowed_params TEXT NOT NULL DEFAULT '[]'",
  ]) {
    try {
      await db.execute(`ALTER TABLE documents ADD COLUMN ${col}`);
    } catch {
      /* column already exists */
    }
  }

  // Revision history (snapshot of the document after an important write)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS document_revisions (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      doc_id      TEXT NOT NULL,
      reason      TEXT NOT NULL,
      name        TEXT NOT NULL,
      graph_json  TEXT NOT NULL,
      viewport    TEXT NOT NULL DEFAULT '{}',
      params      TEXT NOT NULL DEFAULT '{}',
      author      TEXT,
      created_at  INTEGER NOT NULL
    )
  `);
  await db.execute(
    `CREATE INDEX IF NOT EXISTS idx_document_revisions_doc ON document_revisions (doc_id, id)`
  );

  // Collaborators (used only when auth is enabled)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS document_collaborators (
      doc_id     TEXT NOT NULL,
      principal  TEXT NOT NULL,
      role       TEXT NOT NULL,
      invited_by TEXT,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (doc_id, principal)
    )
  `);

  // Encrypted secrets (ciphertext only; see secrets/crypto.ts)
  await db.execute(`
    CREATE TABLE IF NOT EXISTS document_secrets (
      doc_id      TEXT NOT NULL,
      name        TEXT NOT NULL,
      ciphertext  TEXT NOT NULL,
      created_at  INTEGER NOT NULL,
      updated_at  INTEGER NOT NULL,
      PRIMARY KEY (doc_id, name)
    )
  `);
}

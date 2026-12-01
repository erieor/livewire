/**
 * SQLite persistence for Yjs room state.
 *
 * Uses @libsql/client. By default writes to data/sync.sqlite relative to cwd.
 * Override with SYNC_DB_URL env var (libsql:// or file: URL).
 */

import { createClient, type Client } from "@libsql/client";
import { mkdir } from "fs/promises";
import { dirname } from "path";

function resolveDbUrl(): string {
  const env = process.env["SYNC_DB_URL"];
  if (env) return env;
  return "file:data/sync.sqlite";
}

let _db: Client | null = null;

export async function getDb(): Promise<Client> {
  if (_db) return _db;

  const url = resolveDbUrl();

  if (url.startsWith("file:")) {
    const filePath = url.replace(/^file:/, "");
    const absPath = filePath.startsWith("/")
      ? filePath
      : `${process.cwd()}/${filePath}`;
    await mkdir(dirname(absPath), { recursive: true }).catch(() => {});
  }

  _db = createClient({ url });
  await runMigrations(_db);
  return _db;
}

async function runMigrations(db: Client): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS sync_rooms (
      room        TEXT PRIMARY KEY,
      update_bin  BLOB NOT NULL,
      updated_at  INTEGER NOT NULL
    )
  `);
}

/**
 * Load the persisted Y.Doc binary update for a room.
 * Returns null if no state has been saved yet.
 */
export async function loadRoom(room: string): Promise<Uint8Array | null> {
  const db = await getDb();
  const result = await db.execute({
    sql: "SELECT update_bin FROM sync_rooms WHERE room = ?",
    args: [room],
  });
  if (result.rows.length === 0) return null;
  const val = result.rows[0]!["update_bin"];
  if (val == null) return null;
  // libsql returns BLOB as Uint8Array or Buffer
  if (val instanceof Uint8Array) return val;
  if (Buffer.isBuffer(val)) return new Uint8Array(val);
  // Might be ArrayBuffer
  if (val instanceof ArrayBuffer) return new Uint8Array(val);
  return null;
}

/**
 * Persist the current Y.Doc state for a room (upsert).
 */
export async function saveRoom(room: string, update: Uint8Array): Promise<void> {
  const db = await getDb();
  await db.execute({
    sql: `INSERT INTO sync_rooms (room, update_bin, updated_at)
          VALUES (?, ?, ?)
          ON CONFLICT(room) DO UPDATE SET update_bin = excluded.update_bin, updated_at = excluded.updated_at`,
    args: [room, update, Date.now()],
  });
}

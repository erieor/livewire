import { getDb } from "../db/index.js";

/** Persistent per-document state (KV) and tables (rows), stored in SQLite/libsql. */

export async function stateGet(docId: string, key: string): Promise<unknown> {
  const db = await getDb();
  const r = await db.execute({ sql: "SELECT value_json FROM document_state WHERE doc_id = ? AND key = ?", args: [docId, key] });
  const row = r.rows[0];
  return row ? (JSON.parse(String(row["value_json"])) as unknown) : null;
}

export async function stateSet(docId: string, key: string, value: unknown): Promise<void> {
  const db = await getDb();
  await db.execute({
    sql: `INSERT INTO document_state (doc_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)
          ON CONFLICT(doc_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    args: [docId, key, JSON.stringify(value ?? null), Date.now()],
  });
}

/** Atomic add on a numeric key (missing key counts as 0). Returns the new value. */
export async function stateIncr(docId: string, key: string, by: number): Promise<number> {
  const db = await getDb();
  const tx = await db.transaction("write");
  try {
    const r = await tx.execute({ sql: "SELECT value_json FROM document_state WHERE doc_id = ? AND key = ?", args: [docId, key] });
    const cur = r.rows[0] ? JSON.parse(String(r.rows[0]["value_json"])) : 0;
    if (typeof cur !== "number") throw new Error(`state key "${key}" holds a non-number; cannot incr`);
    const next = cur + by;
    await tx.execute({
      sql: `INSERT INTO document_state (doc_id, key, value_json, updated_at) VALUES (?, ?, ?, ?)
            ON CONFLICT(doc_id, key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      args: [docId, key, JSON.stringify(next), Date.now()],
    });
    await tx.commit();
    return next;
  } catch (err) {
    await tx.rollback();
    throw err;
  } finally {
    tx.close();
  }
}

export async function stateDelete(docId: string, key: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.execute({ sql: "DELETE FROM document_state WHERE doc_id = ? AND key = ?", args: [docId, key] });
  return r.rowsAffected > 0;
}

export async function stateList(docId: string): Promise<Record<string, unknown>> {
  const db = await getDb();
  const r = await db.execute({ sql: "SELECT key, value_json FROM document_state WHERE doc_id = ? ORDER BY key LIMIT 500", args: [docId] });
  const out: Record<string, unknown> = {};
  for (const row of r.rows) out[String(row["key"])] = JSON.parse(String(row["value_json"])) as unknown;
  return out;
}

export async function rowInsert(docId: string, table: string, row: unknown): Promise<number> {
  const db = await getDb();
  const r = await db.execute({
    sql: "INSERT INTO document_rows (doc_id, tbl, row_json, created_at) VALUES (?, ?, ?, ?)",
    args: [docId, table, JSON.stringify(row ?? null), Date.now()],
  });
  return Number(r.lastInsertRowid);
}

export async function rowSelect(
  docId: string,
  table: string,
  where: Record<string, unknown> | undefined,
  limit: number
): Promise<Array<{ id: number; row: unknown }>> {
  const db = await getDb();
  const r = await db.execute({
    sql: "SELECT id, row_json FROM document_rows WHERE doc_id = ? AND tbl = ? ORDER BY id DESC LIMIT 1000",
    args: [docId, table],
  });
  const out: Array<{ id: number; row: unknown }> = [];
  for (const rr of r.rows) {
    const row = JSON.parse(String(rr["row_json"])) as unknown;
    if (where && Object.keys(where).length > 0) {
      if (typeof row !== "object" || row === null) continue;
      const o = row as Record<string, unknown>;
      if (!Object.entries(where).every(([k, v]) => JSON.stringify(o[k]) === JSON.stringify(v))) continue;
    }
    out.push({ id: Number(rr["id"]), row });
    if (out.length >= limit) break;
  }
  return out;
}

export async function rowClear(docId: string, table: string): Promise<number> {
  const db = await getDb();
  const r = await db.execute({ sql: "DELETE FROM document_rows WHERE doc_id = ? AND tbl = ?", args: [docId, table] });
  return r.rowsAffected;
}

import { getDb } from "../db/index.js";

export type RevisionReason = "create" | "save" | "publish" | "restore" | "fork";

/** Oldest revisions beyond this count are pruned per document. */
export const MAX_REVISIONS_PER_DOC = 100;

/** Snapshot the current state of a document. Returns the revision id, or null if the doc is missing. */
export async function recordRevision(docId: string, reason: RevisionReason, author: string | null = null): Promise<number | null> {
  const db = await getDb();
  const r = await db.execute({
    sql: "SELECT name, graph_json, viewport, params FROM documents WHERE id = ?",
    args: [docId],
  });
  const d = r.rows[0] as Record<string, unknown> | undefined;
  if (!d) return null;
  const ins = await db.execute({
    sql: `INSERT INTO document_revisions (doc_id, reason, name, graph_json, viewport, params, author, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [docId, reason, String(d["name"]), String(d["graph_json"]), String(d["viewport"]), String(d["params"]), author, Date.now()],
  });
  await db.execute({
    sql: `DELETE FROM document_revisions WHERE doc_id = ? AND id NOT IN
          (SELECT id FROM document_revisions WHERE doc_id = ? ORDER BY id DESC LIMIT ?)`,
    args: [docId, docId, MAX_REVISIONS_PER_DOC],
  });
  return Number(ins.lastInsertRowid);
}

import { getDb } from "../db/index.js";
import { decryptSecret, encryptSecret, readMasterKey } from "./crypto.js";

export const SECRET_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
export const MAX_SECRET_BYTES = 8192;

export class SecretsDisabledError extends Error {
  constructor(reason: string) {
    super(`Secrets are disabled: ${reason}`);
  }
}

function needKey(): string {
  const { key, reason } = readMasterKey();
  if (!key) throw new SecretsDisabledError(reason ?? "no master key");
  return key;
}

export async function setSecret(docId: string, name: string, value: string): Promise<void> {
  const key = needKey();
  const ciphertext = encryptSecret(key, docId, name, value);
  const db = await getDb();
  const now = Date.now();
  await db.execute({
    sql: `INSERT INTO document_secrets (doc_id, name, ciphertext, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(doc_id, name) DO UPDATE SET ciphertext = excluded.ciphertext, updated_at = excluded.updated_at`,
    args: [docId, name, ciphertext, now, now],
  });
}

/** Names and timestamps only. Never values. */
export async function listSecretNames(docId: string): Promise<Array<{ name: string; updatedAt: number }>> {
  const db = await getDb();
  const r = await db.execute({
    sql: "SELECT name, updated_at FROM document_secrets WHERE doc_id = ? ORDER BY name",
    args: [docId],
  });
  return r.rows.map((row) => ({ name: String(row["name"]), updatedAt: Number(row["updated_at"]) }));
}

export async function deleteSecret(docId: string, name: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.execute({ sql: "DELETE FROM document_secrets WHERE doc_id = ? AND name = ?", args: [docId, name] });
  return r.rowsAffected > 0;
}

/**
 * Server-side only: decrypt every secret of a document for run injection.
 * Returns an empty map when the feature is off. Skips undecryptable rows.
 */
export async function loadDecryptedSecrets(docId: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const { key } = readMasterKey();
  if (!key) return out;
  const db = await getDb();
  const r = await db.execute({ sql: "SELECT name, ciphertext FROM document_secrets WHERE doc_id = ?", args: [docId] });
  for (const row of r.rows) {
    const name = String(row["name"]);
    try {
      out.set(name, decryptSecret(key, docId, name, String(row["ciphertext"])));
    } catch {
      /* wrong key or tampered: skip, never throw plaintext-bearing errors */
    }
  }
  return out;
}

/** Replace every occurrence of any secret value inside strings of a JSON-like value. */
export function redactSecrets<T>(value: T, secrets: readonly string[]): T {
  const list = secrets.filter((s) => s.length >= 1).sort((a, b) => b.length - a.length);
  if (list.length === 0) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      let s = v;
      for (const sec of list) if (s.includes(sec)) s = s.split(sec).join("[REDACTED]");
      return s;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      const o: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) o[k] = walk(x);
      return o;
    }
    return v;
  };
  return walk(value) as T;
}

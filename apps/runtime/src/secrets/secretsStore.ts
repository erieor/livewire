import { getDb } from "../db/index.js";
import { decryptSecret, encryptSecret, readMasterKey, readPreviousMasterKey } from "./crypto.js";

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
 * Returns an empty map when the feature is off. Rows are tried under the
 * current key first, then under the previous key (mid-rotation). Undecryptable
 * rows are skipped.
 */
export async function loadDecryptedSecrets(docId: string): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const { key } = readMasterKey();
  if (!key) return out;
  const prev = readPreviousMasterKey().key;
  const db = await getDb();
  const r = await db.execute({ sql: "SELECT name, ciphertext FROM document_secrets WHERE doc_id = ?", args: [docId] });
  for (const row of r.rows) {
    const name = String(row["name"]);
    const ct = String(row["ciphertext"]);
    const v = tryDecrypt(key, prev, docId, name, ct);
    if (v) out.set(name, v.value);
  }
  return out;
}

function tryDecrypt(
  key: string,
  prev: string | null,
  docId: string,
  name: string,
  ct: string
): { value: string; usedPrevious: boolean } | null {
  try {
    return { value: decryptSecret(key, docId, name, ct), usedPrevious: false };
  } catch {
    /* fall through to the previous key */
  }
  if (prev && prev !== key) {
    try {
      return { value: decryptSecret(prev, docId, name, ct), usedPrevious: true };
    } catch {
      /* undecryptable */
    }
  }
  return null;
}

export interface RotateResult {
  rotated: number;
  alreadyCurrent: number;
  /** Rows no key could decrypt. Left untouched. Names only, never values. */
  failed: number;
  failedNames: Array<{ docId: string; name: string }>;
  /** Rows that changed while rotating (compare-and-set lost); run again. */
  skipped: number;
}

/**
 * Re-encrypt every document_secrets row under the current master key.
 * Operator action (CLI). Counts and names only; never values or keys.
 * Idempotent: a second run reports every healthy row as alreadyCurrent.
 */
export async function rotateSecrets(): Promise<RotateResult> {
  const key = needKey();
  const prev = readPreviousMasterKey().key;
  const db = await getDb();
  const res: RotateResult = { rotated: 0, alreadyCurrent: 0, failed: 0, failedNames: [], skipped: 0 };
  const rows = await db.execute("SELECT doc_id, name, ciphertext FROM document_secrets ORDER BY doc_id, name");
  for (const row of rows.rows) {
    const docId = String(row["doc_id"]);
    const name = String(row["name"]);
    const old = String(row["ciphertext"]);
    const d = tryDecrypt(key, prev, docId, name, old);
    if (!d) {
      res.failed++;
      res.failedNames.push({ docId, name });
      continue;
    }
    if (!d.usedPrevious) {
      res.alreadyCurrent++;
      continue;
    }
    const fresh = encryptSecret(key, docId, name, d.value);
    let ok = false;
    try {
      ok = decryptSecret(key, docId, name, fresh) === d.value; // verify before writing
    } catch {
      ok = false;
    }
    if (!ok) {
      res.failed++;
      res.failedNames.push({ docId, name });
      continue;
    }
    const u = await db.execute({
      sql: "UPDATE document_secrets SET ciphertext = ?, updated_at = ? WHERE doc_id = ? AND name = ? AND ciphertext = ?",
      args: [fresh, Date.now(), docId, name, old],
    });
    if (u.rowsAffected > 0) res.rotated++;
    else res.skipped++;
  }
  return res;
}

/** Derived (encoded) forms are only built for values at least this long. Shorter values: exact match only. */
export const MIN_DERIVED_LENGTH = 8;

function jsonEscaped(v: string, asciiU: boolean): string {
  let out = JSON.stringify(v).slice(1, -1);
  if (asciiU) {
    // \u00xx for every non-alphanumeric ASCII char (some encoders do this)
    out = Array.from(v)
      .map((ch) => (/[A-Za-z0-9]/.test(ch) ? ch : "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0")))
      .join("");
  }
  return out;
}

/** All strings to scrub for one secret value: exact, trimmed, and (for long enough values) encodings. */
export function redactionForms(secret: string): string[] {
  const forms = new Set<string>();
  if (secret.length >= 1) forms.add(secret);
  const trimmed = secret.trim();
  if (trimmed.length >= MIN_DERIVED_LENGTH) forms.add(trimmed);
  for (const base of new Set([secret, trimmed])) {
    if (base.length < MIN_DERIVED_LENGTH) continue;
    const buf = Buffer.from(base, "utf8");
    const b64 = buf.toString("base64");
    const b64u = buf.toString("base64url");
    forms.add(b64);
    forms.add(b64.replace(/=+$/, ""));
    forms.add(b64u);
    forms.add(b64u + "=".repeat((4 - (b64u.length % 4)) % 4));
    const uri = encodeURIComponent(base);
    forms.add(uri);
    forms.add(uri.replace(/%[0-9A-F]{2}/g, (m) => m.toLowerCase()));
    const form = uri.replace(/%20/g, "+");
    forms.add(form);
    forms.add(form.replace(/%[0-9A-F]{2}/g, (m) => m.toLowerCase()));
    forms.add(jsonEscaped(base, false));
    forms.add(jsonEscaped(base, true));
    forms.add(jsonEscaped(base, true).replace(/\\u([0-9a-f]{4})/g, (_m, h: string) => "\\u" + h.toUpperCase()));
  }
  // Derived forms must be long enough on their own to be safe to scrub.
  return [...forms].filter((f) => f === secret || f === trimmed || f.length >= MIN_DERIVED_LENGTH);
}

const formsCache = new WeakMap<readonly string[], string[]>();

function formsFor(secrets: readonly string[]): string[] {
  let list = formsCache.get(secrets);
  if (!list) {
    const all = new Set<string>();
    for (const s of secrets) for (const f of redactionForms(s)) all.add(f);
    list = [...all].sort((a, b) => b.length - a.length);
    formsCache.set(secrets, list);
  }
  return list;
}

/**
 * Replace every occurrence of any secret value, and its common encodings
 * (base64, base64url, percent/form encoding, JSON escapes), inside strings of
 * a JSON-like value. Quotes, commas, newlines and padding around a match are
 * not part of it, so the value is replaced in place and the rest is kept.
 * Not covered: hashes, split or reassembled pieces, compression, other
 * transforms, base64 of text that merely contains the value at an unaligned
 * offset.
 */
export function redactSecrets<T>(value: T, secrets: readonly string[]): T {
  const list = formsFor(secrets);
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

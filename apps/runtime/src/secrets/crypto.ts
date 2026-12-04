/**
 * Document secret encryption.
 *
 * AES-256-GCM. The data key is derived per record with HKDF-SHA256 from the
 * operator's master key (random 16-byte salt). The document id and secret name
 * are bound as AAD, so a ciphertext cannot be moved to another document/name.
 *
 * Master key source (never stored in the repo or DB):
 *   1. LIVEWIRE_MASTER_KEY
 *   2. the file named by LIVEWIRE_MASTER_KEY_FILE (dev only; keep it gitignored)
 * If neither yields a key of at least 32 characters, the feature is OFF.
 *
 * Rotation (operator only): the previous key comes from LIVEWIRE_PREVIOUS_MASTER_KEY
 * or the file named by LIVEWIRE_PREVIOUS_MASTER_KEY_FILE. It is used only to
 * decrypt rows that are not yet under the current key. It never enables the
 * feature on its own.
 *
 * Stored format: v1.<salt>.<iv>.<tag>.<ciphertext>  (base64url parts)
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "crypto";
import { readFileSync } from "fs";

export const MIN_KEY_LENGTH = 32;
const INFO = "livewire-doc-secret-v1";

export interface SecretsStatus {
  enabled: boolean;
  reason?: string;
}

function readKeyFrom(
  env: NodeJS.ProcessEnv,
  names: { direct: string; file: string }
): { key: string | null; reason?: string } {
  let key = (env[names.direct] ?? "").trim();
  let source = names.direct;
  if (!key) {
    const file = (env[names.file] ?? "").trim();
    if (file) {
      source = names.file;
      try {
        key = readFileSync(file, "utf8").trim();
      } catch {
        return { key: null, reason: `${names.file} is set but unreadable` };
      }
    }
  }
  if (!key) return { key: null, reason: `${names.direct} is not set` };
  if (key.length < MIN_KEY_LENGTH) {
    return { key: null, reason: `${source} must be at least ${MIN_KEY_LENGTH} characters` };
  }
  return { key };
}

export function readMasterKey(env: NodeJS.ProcessEnv = process.env): { key: string | null; reason?: string } {
  return readKeyFrom(env, { direct: "LIVEWIRE_MASTER_KEY", file: "LIVEWIRE_MASTER_KEY_FILE" });
}

/** Previous key for rotation. Null when unset or too short. */
export function readPreviousMasterKey(env: NodeJS.ProcessEnv = process.env): { key: string | null; reason?: string } {
  return readKeyFrom(env, { direct: "LIVEWIRE_PREVIOUS_MASTER_KEY", file: "LIVEWIRE_PREVIOUS_MASTER_KEY_FILE" });
}

export function secretsStatus(env: NodeJS.ProcessEnv = process.env): SecretsStatus {
  const { key, reason } = readMasterKey(env);
  return key ? { enabled: true } : { enabled: false, reason: reason ?? "disabled" };
}

function dataKey(master: string, salt: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha256", Buffer.from(master, "utf8"), salt, INFO, 32));
}

const b64 = (b: Buffer) => b.toString("base64url");

export function encryptSecret(master: string, docId: string, name: string, plaintext: string): string {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", dataKey(master, salt), iv);
  c.setAAD(Buffer.from(`${docId}\u0000${name}`, "utf8"));
  const ct = Buffer.concat([c.update(plaintext, "utf8"), c.final()]);
  return ["v1", b64(salt), b64(iv), b64(c.getAuthTag()), b64(ct)].join(".");
}

export function decryptSecret(master: string, docId: string, name: string, stored: string): string {
  const [v, salt, iv, tag, ct] = stored.split(".");
  if (v !== "v1" || !salt || !iv || !tag || ct === undefined) throw new Error("unsupported secret format");
  const d = createDecipheriv("aes-256-gcm", dataKey(master, Buffer.from(salt, "base64url")), Buffer.from(iv, "base64url"));
  d.setAAD(Buffer.from(`${docId}\u0000${name}`, "utf8"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
}

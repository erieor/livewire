import { Hono, type Context } from "hono";
import { getDb } from "../db/index.js";
import { guardDoc } from "../auth/guard.js";
import { secretsStatus } from "../secrets/crypto.js";
import {
  MAX_SECRET_BYTES,
  SECRET_NAME_RE,
  SecretsDisabledError,
  deleteSecret,
  listSecretNames,
  setSecret,
} from "../secrets/secretsStore.js";

export const secretsRouter = new Hono();

// GET /secrets/status -> { enabled, reason? }. Never reveals key material.
secretsRouter.get("/secrets/status", (c) => c.json(secretsStatus()));

function disabled(c: Context) {
  const s = secretsStatus();
  return c.json({ enabled: false, error: `Secrets are disabled: ${s.reason ?? "no master key"}` }, 503);
}

async function docExists(id: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.execute({ sql: "SELECT 1 FROM documents WHERE id = ?", args: [id] });
  return r.rows.length > 0;
}

// GET /documents/:id/secrets -> names only. There is no endpoint that returns a value.
secretsRouter.get("/documents/:id/secrets", async (c) => {
  const id = c.req.param("id");
  if (!secretsStatus().enabled) return disabled(c);
  const denied = await guardDoc(c, id, "write");
  if (denied) return denied;
  if (!(await docExists(id))) return c.json({ error: "Document not found" }, 404);
  return c.json({ enabled: true, secrets: await listSecretNames(id) });
});

// PUT /documents/:id/secrets/:name { value }
secretsRouter.put("/documents/:id/secrets/:name", async (c) => {
  const id = c.req.param("id");
  const name = c.req.param("name");
  if (!secretsStatus().enabled) return disabled(c); // before reading the body: nothing is persisted
  if (!SECRET_NAME_RE.test(name)) return c.json({ error: "Secret name must match [A-Za-z_][A-Za-z0-9_]{0,63}" }, 400);
  const denied = await guardDoc(c, id, "write");
  if (denied) return denied;
  let body: Record<string, unknown>;
  try {
    body = (await c.req.json()) as Record<string, unknown>;
  } catch {
    return c.json({ error: "Invalid JSON" }, 400);
  }
  const value = body["value"];
  if (typeof value !== "string" || value === "") return c.json({ error: "value must be a non-empty string" }, 400);
  if (Buffer.byteLength(value, "utf8") > MAX_SECRET_BYTES) return c.json({ error: `value exceeds ${MAX_SECRET_BYTES} bytes` }, 413);
  if (!(await docExists(id))) return c.json({ error: "Document not found" }, 404);
  try {
    await setSecret(id, name, value);
  } catch (err) {
    if (err instanceof SecretsDisabledError) return disabled(c);
    return c.json({ error: "Could not store secret" }, 500);
  }
  return c.json({ ok: true, name }, 200);
});

secretsRouter.delete("/documents/:id/secrets/:name", async (c) => {
  const id = c.req.param("id");
  if (!secretsStatus().enabled) return disabled(c);
  const denied = await guardDoc(c, id, "write");
  if (denied) return denied;
  return c.json({ ok: await deleteSecret(id, c.req.param("name")) });
});

#!/usr/bin/env node
/**
 * Proof for share / revisions / secrets / optional-auth slice
 * (.kiro/specs/fork-published, document-revisions, document-secrets, collab-invites).
 *
 *   node scripts/v1-share-secrets-proof.mjs              # against the running runtime (secrets OFF expected)
 *   node scripts/v1-share-secrets-proof.mjs --secrets-on # also spawns a throwaway runtime with an ephemeral key
 *
 * Needs the runtime built (apps/runtime/dist) and, for the live checks, a runtime on :8787
 * and the studio on :3000. No real credentials are used. The --secrets-on key is generated
 * in memory, handed to the child process only, and never printed or written to disk.
 * Exit code 0 only if every check passes.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { makeDemoGraph } from "../packages/graph-ir/dist/index.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RT = process.env.RUNTIME_URL ?? "http://localhost:8787";
const STUDIO = process.env.STUDIO_URL ?? "http://localhost:3000";
const DB_FILE = process.env.LIVEWIRE_DB_FILE ?? join(ROOT, "data", "livewire.sqlite");
const SECRETS_ON = process.argv.includes("--secrets-on");

const { createClient } = createRequire(join(ROOT, "apps/runtime/package.json"))("@libsql/client");
const rtDist = (p) => import(join(ROOT, "apps/runtime/dist", p));

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const skip = (name, why) => console.log(`SKIP  ${name}  — ${why}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const N = (id, type, config = {}) => ({ id, type, config });
const G = (nodes, edges) => ({ version: 1, kind: "dag", entry: nodes[0].id, nodes, edges, params: [] });

function api(base) {
  const call = async (method, path, body) => {
    const r = await fetch(base + path, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, json, text };
  };
  const finish = async (runId) => {
    for (let i = 0; i < 1500; i++) {
      const { json } = await call("GET", `/runs/${runId}`);
      if (["finished", "error", "cancelled"].includes(json?.status)) return json;
      await sleep(40);
    }
    throw new Error("run timeout");
  };
  const run = async (graph, payload = {}, extra = {}) => {
    const r = await call("POST", "/runs", { graph, payload, ...extra });
    if (r.status !== 202) throw new Error(`POST /runs -> ${r.status} ${r.text}`);
    return finish(r.json.runId);
  };
  return { call, run };
}

// ---------------------------------------------------------------------------
// Unit checks on the compiled runtime modules (no network, fake in-memory users)
// ---------------------------------------------------------------------------
async function unitChecks() {
  console.log("\n-- unit: authorization helpers (fake users) --");
  const A = await rtDist("auth/authz.js");
  const alice = { id: "1", login: "Alice" };
  const bob = { id: "2", login: "bob" };
  const eve = { id: "3", login: "eve" };
  const collabs = [
    { principal: "login:bob", role: "editor" },
    { principal: "id:3", role: "viewer" },
  ];
  check("owner role", A.roleFor(alice, "1", collabs) === "owner");
  check("editor by login (case-insensitive)", A.roleFor({ id: "2", login: "BOB" }, "1", collabs) === "editor");
  check("viewer by numeric id", A.roleFor(eve, "1", collabs) === "viewer");
  check("stranger has no role", A.roleFor({ id: "9", login: "zed" }, "1", collabs) === null);
  check("anonymous has no role on an owned doc", A.roleFor(null, "1", collabs) === null);
  check("unowned doc is open", A.roleFor(null, null, []) === "owner");
  check("viewer can read, cannot write", A.can("viewer", "read") && !A.can("viewer", "write"));
  check("editor can write, cannot admin", A.can("editor", "write") && !A.can("editor", "admin"));
  check("only owner can admin", A.can("owner", "admin"));
  check("parsePrincipal login / id / junk", A.parsePrincipal({ login: "Octo-Cat" }) === "login:octo-cat" && A.parsePrincipal({ githubId: 42 }) === "id:42" && A.parsePrincipal({ login: "a b" }) === null);

  const secret = "unit-test-secret-" + randomBytes(6).toString("hex");
  const tok = A.mintActorToken(secret, bob);
  check("actor token verifies", A.verifyActorToken(secret, tok)?.login === "bob");
  check("actor token rejects wrong secret", A.verifyActorToken("other-secret", tok) === null);
  check("actor token rejects tampering", A.verifyActorToken(secret, tok.replace(/^./, (c) => (c === "A" ? "B" : "A"))) === null);
  check("actor token rejects expiry", A.verifyActorToken(secret, A.mintActorToken(secret, bob, 1, Date.now() - 10_000)) === null);
  check("auth header is ignored while auth is off", A.actorFromHeader(`Bearer ${tok}`, {}) === null);
  check("auth header accepted when auth env is set", A.actorFromHeader(`Bearer ${A.mintActorToken("s", bob)}`, { AUTH_SECRET: "s", AUTH_GITHUB_ID: "x", AUTH_GITHUB_SECRET: "y" })?.id === "2");

  console.log("\n-- unit: secret encryption --");
  const C = await rtDist("secrets/crypto.js");
  const S = await rtDist("secrets/secretsStore.js");
  const master = randomBytes(32).toString("base64url"); // throwaway, in memory only
  const ct = C.encryptSecret(master, "doc1", "API", "plain-value-123");
  check("ciphertext has no plaintext, v1 AES-GCM format", !ct.includes("plain-value-123") && ct.startsWith("v1.") && ct.split(".").length === 5);
  check("decrypt round trip", C.decryptSecret(master, "doc1", "API", ct) === "plain-value-123");
  check("same plaintext encrypts differently (random salt/iv)", C.encryptSecret(master, "doc1", "API", "plain-value-123") !== ct);
  let bound = false;
  try { C.decryptSecret(master, "doc2", "API", ct); } catch { bound = true; }
  check("ciphertext is bound to doc id + name (AAD)", bound);
  let wrong = false;
  try { C.decryptSecret(randomBytes(32).toString("base64url"), "doc1", "API", ct); } catch { wrong = true; }
  check("wrong master key fails", wrong);
  check("key unset -> disabled", C.secretsStatus({}).enabled === false);
  check("short key -> disabled", C.secretsStatus({ LIVEWIRE_MASTER_KEY: "short" }).enabled === false);
  check("32+ char key -> enabled", C.secretsStatus({ LIVEWIRE_MASTER_KEY: master }).enabled === true);
  const red = S.redactSecrets({ a: ["x plain-value-123 y"], b: { c: "ok" } }, ["plain-value-123"]);
  check("redactSecrets scrubs nested strings", JSON.stringify(red) === '{"a":["x [REDACTED] y"],"b":{"c":"ok"}}');
}

// ---------------------------------------------------------------------------
// Live checks (secrets OFF runtime on :8787, auth OFF studio on :3000)
// ---------------------------------------------------------------------------
async function liveOffChecks() {
  const { call, run } = api(RT);
  console.log(`\n-- live: runtime ${RT}, studio ${STUDIO} --`);

  // 1. baseline
  const r = await run(makeDemoGraph(), { kind: "ok" });
  const sb = r.events.find((e) => e.type === "sandbox_ready" || e.type === "sandbox_unavailable");
  check("demo Play reaches run_finished", r.status === "finished" && r.events.some((e) => e.type === "run_finished"));
  check("honest sandbox event present", !!sb, sb?.type);
  const as = await fetch(`${STUDIO}/api/auth/status`).then((x) => x.json());
  const ai = await fetch(`${STUDIO}/api/ai/status`).then((x) => x.json());
  check("GET /api/auth/status enabled:false", as.enabled === false);
  check("GET /api/ai/status enabled:false", ai.enabled === false);
  const home = await fetch(STUDIO, { redirect: "manual" });
  check("studio / is 200, no login redirect", home.status === 200, `HTTP ${home.status}`);
  const pageRt = await fetch(`${STUDIO}/api/auth/runtime-token`);
  check("runtime-token route is 404 JSON while auth is off", pageRt.status === 404);

  // 2. fork
  const g1 = G([N("a", "ingress"), N("b", "transform", { label: "B" })], [{ id: "e1", from: "a", to: "b" }]);
  const pub = await call("POST", "/publish", { name: "Proof page", graph: g1, payload: JSON.stringify({ hello: "world" }), allowedParams: [] });
  check("publish returns slug", pub.status === 201 && !!pub.json?.slug);
  const fork = await call("POST", `/published/${pub.json.slug}/fork`);
  check("fork returns docId with no login", fork.status === 201 && !!fork.json?.docId && fork.json.forkedFrom === pub.json.slug);
  const doc = await call("GET", `/documents/${fork.json.docId}`);
  check("forked document has the published graph + payload", doc.json?.graph?.nodes?.length === 2 && doc.json.params === JSON.stringify({ hello: "world" }) && doc.json.forkedFrom === pub.json.slug);
  const g2 = G([N("a", "ingress"), N("b", "transform", { label: "B" }), N("c", "transform", { label: "C" })], [{ id: "e1", from: "a", to: "b" }, { id: "e2", from: "b", to: "c" }]);
  const upd = await call("PUT", `/documents/${fork.json.docId}`, { graph: g2, name: "Edited fork" });
  const doc2 = await call("GET", `/documents/${fork.json.docId}`);
  check("fork is editable", upd.status === 200 && doc2.json.graph.nodes.length === 3 && doc2.json.name === "Edited fork");
  check("fork of a missing slug is 404", (await call("POST", "/published/nope0000/fork")).status === 404);
  const pubAfter = await call("GET", `/published/${pub.json.slug}`);
  check("original published page unchanged by the fork edit", pubAfter.json.graph.nodes.length === 2);
  check("published JSON does not expose docId", !("docId" in pubAfter.json));

  // 3. revisions
  const created = await call("POST", "/documents", { name: "rev v1", graph: g1, params: "{}" });
  const id = created.json.docId;
  await call("PUT", `/documents/${id}`, { name: "rev v2", graph: g2 });
  await call("POST", "/publish", { name: "rev v2", graph: g2, payload: "{}", docId: id });
  let revs = (await call("GET", `/documents/${id}/revisions`)).json;
  check("revisions recorded for create, save, publish", revs.map((x) => x.reason).join(",") === "publish,save,create", revs.map((x) => x.reason).join(","));
  const oldest = revs[revs.length - 1];
  const detail = await call("GET", `/documents/${id}/revisions/${oldest.id}`);
  check("revision detail has the old graph", detail.json.graph.nodes.length === 2 && detail.json.name === "rev v1");
  const rest = await call("POST", `/documents/${id}/revisions/${oldest.id}/restore`);
  const after = await call("GET", `/documents/${id}`);
  check("restore puts the old content back", rest.status === 200 && after.json.name === "rev v1" && after.json.graph.nodes.length === 2);
  revs = (await call("GET", `/documents/${id}/revisions`)).json;
  check("restore itself records a revision", revs[0].reason === "restore" && revs.length === 4);
  check("restore of a missing revision is 404", (await call("POST", `/documents/${id}/revisions/999999/restore`)).status === 404);

  // 4. secrets OFF
  const st = await call("GET", "/secrets/status");
  check("secrets status reports disabled", st.json?.enabled === false && typeof st.json.reason === "string", st.json?.reason);
  const put = await call("PUT", `/documents/${id}/secrets/API_TOKEN`, { value: "off-path-plaintext-xyz" });
  check("storing a secret without a key fails honestly (503)", put.status === 503 && put.json?.enabled === false);
  const lst = await call("GET", `/documents/${id}/secrets`);
  check("listing secrets without a key is 503, no crash", lst.status === 503);
  const db = createClient({ url: `file:${DB_FILE}` });
  const rows = await db.execute({ sql: "SELECT COUNT(*) AS n FROM document_secrets WHERE doc_id = ?", args: [id] });
  check("no secret row written", Number(rows.rows[0].n) === 0);
  const hits = await db.execute({ sql: "SELECT (SELECT COUNT(*) FROM documents WHERE graph_json LIKE ? OR params LIKE ?) + (SELECT COUNT(*) FROM document_revisions WHERE graph_json LIKE ? OR params LIKE ?) + (SELECT COUNT(*) FROM document_secrets WHERE ciphertext LIKE ?) AS n", args: Array(5).fill("%off-path-plaintext-xyz%") });
  check("plaintext appears nowhere in the DB", Number(hits.rows[0].n) === 0);
  const pj = await call("GET", `/published/${pub.json.slug}`);
  check("published page JSON has no secret value", !pj.text.includes("off-path-plaintext-xyz"));
  const gHeader = G([N("in", "ingress"), N("h", "http_call", { url: "https://example.com/", headers: { Authorization: "Bearer {{secrets.API_TOKEN}}" } })], [{ id: "e", from: "in", to: "h" }]);
  const offRun = await run(gHeader, {}, { docId: id });
  const nf = offRun.events.find((e) => e.type === "node_failed");
  check("{{secrets.X}} with the feature off fails the node, never sends it", offRun.status === "error" && /not available/.test(nf?.data?.error ?? ""), nf?.data?.error?.slice(0, 80));
  db.close();

  // 5. invites while auth is off
  for (const [m, p, b] of [["GET", `/documents/${id}/collaborators`], ["POST", `/documents/${id}/collaborators`, { login: "octocat", role: "editor" }], ["DELETE", `/documents/${id}/collaborators/login:octocat`]]) {
    const x = await call(m, p, b);
    check(`${m} collaborators reports auth disabled (503)`, x.status === 503 && x.json?.enabled === false);
  }
  const noAuthSave = await call("PUT", `/documents/${id}`, { name: "still saves" });
  const noAuthPub = await call("POST", "/publish", { name: "x", graph: g1, payload: "{}", docId: id });
  check("save, publish, run, fork all work with no Authorization header", noAuthSave.status === 200 && noAuthPub.status === 201);
}

// ---------------------------------------------------------------------------
// Optional: secrets ON with an ephemeral key in a child runtime
// ---------------------------------------------------------------------------
async function secretsOnChecks() {
  console.log("\n-- live: secrets ON (child runtime, ephemeral key, temp DB) --");
  const tmp = mkdtempSync(join(tmpdir(), "lw-secrets-"));
  const dbFile = join(tmp, "proof.sqlite");
  const port = 8797;
  const key = randomBytes(32).toString("base64url"); // never printed, never written
  const child = spawn("node", ["apps/runtime/dist/index.js"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), DATABASE_URL: `file:${dbFile}`, LIVEWIRE_MASTER_KEY: key, LIVEWIRE_HTTP_ALLOW_FAKEIP: "1", AUTH_SECRET: "", AUTH_GITHUB_ID: "", AUTH_GITHUB_SECRET: "" },
    stdio: "ignore",
  });
  try {
    const base = `http://localhost:${port}`;
    for (let i = 0; i < 60; i++) {
      try { if ((await fetch(`${base}/health`)).ok) break; } catch { /* starting */ }
      await sleep(100);
    }
    const { call, run } = api(base);
    check("child runtime reports secrets enabled", (await call("GET", "/secrets/status")).json?.enabled === true);

    const g = G([N("in", "ingress")], []);
    const id = (await call("POST", "/documents", { name: "secret doc", graph: g, params: "{}" })).json.docId;
    const VALUE = "sk-throwaway-" + randomBytes(8).toString("hex");
    const put = await call("PUT", `/documents/${id}/secrets/API_TOKEN`, { value: VALUE });
    check("secret stored", put.status === 200 && put.json?.name === "API_TOKEN" && !put.text.includes(VALUE));
    const lst = await call("GET", `/documents/${id}/secrets`);
    check("list returns names only", lst.json.secrets.length === 1 && lst.json.secrets[0].name === "API_TOKEN" && !lst.text.includes(VALUE));
    const doc = await call("GET", `/documents/${id}`);
    check("document JSON has no secret value", !doc.text.includes(VALUE));
    check("no endpoint returns the value (GET /secrets/API_TOKEN is 404)", (await call("GET", `/documents/${id}/secrets/API_TOKEN`)).status === 404);
    check("bad secret name rejected", (await call("PUT", `/documents/${id}/secrets/bad-name`, { value: "x" })).status === 400);

    const db = createClient({ url: `file:${dbFile}` });
    const row = (await db.execute({ sql: "SELECT ciphertext FROM document_secrets WHERE doc_id = ? AND name = 'API_TOKEN'", args: [id] })).rows[0];
    check("DB holds AES-GCM ciphertext, not the value", !!row && String(row.ciphertext).startsWith("v1.") && !String(row.ciphertext).includes(VALUE));
    const all = await db.execute("SELECT (SELECT group_concat(graph_json || params) FROM documents) AS d, (SELECT group_concat(events_json) FROM runs) AS r");
    check("value appears in no other table so far", !String(all.rows[0].d ?? "").includes(VALUE) && !String(all.rows[0].r ?? "").includes(VALUE));

    const pub = await call("POST", "/publish", { name: "with secrets", graph: g, payload: "{}", docId: id });
    const pj = await call("GET", `/published/${pub.json.slug}`);
    check("published page JSON has no value, names, or docId", !pj.text.includes(VALUE) && !pj.text.includes("API_TOKEN") && !("docId" in pj.json));

    const hook = await call("POST", `/h/${pub.json.slug}`, {});
    check("webhook run on a published page starts (no docId, so no secrets)", hook.status === 202);

    // Injection: header substitution on the server. Needs outbound HTTP to a public echo host.
    const gEcho = G([N("in", "ingress"), N("h", "http_call", { url: "https://httpbin.org/headers", headers: { "X-Proof-Token": "{{secrets.API_TOKEN}}" }, failOnStatus: false })], [{ id: "e", from: "in", to: "h" }]);
    const r = await run(gEcho, {}, { docId: id });
    const sent = JSON.stringify(r.events);
    const reached = r.events.some((e) => e.type === "node_exited" && e.data.nodeId === "h" && e.data.output?.status === 200);
    if (reached) {
      const body = JSON.stringify(r.events.find((e) => e.type === "node_exited" && e.data.nodeId === "h").data.output.body);
      check("injected header reached the echo server (value redacted in events)", body.includes("[REDACTED]"));
      check("run events never contain the raw secret", !sent.includes(VALUE));
      const snap = await call("GET", `/runs/${r.runId}`);
      check("GET /runs/:id never contains the raw secret", !snap.text.includes(VALUE));
      const dbRun = (await db.execute({ sql: "SELECT events_json FROM runs WHERE id = ?", args: [r.runId] })).rows[0];
      check("persisted run events never contain the raw secret", !!dbRun && !String(dbRun.events_json).includes(VALUE));
    } else {
      skip("header injection against an echo host", `echo host not reachable from this machine (${r.status}: ${r.events.find((e) => e.type === "node_failed")?.data?.error?.slice(0, 60) ?? "no failure message"})`);
      check("run events never contain the raw secret (failure path)", !sent.includes(VALUE));
    }

    // Missing secret name fails the node and does not leak.
    const gMiss = G([N("in", "ingress"), N("h", "http_call", { url: "https://httpbin.org/headers", headers: { X: "{{secrets.NOPE}}" } })], [{ id: "e", from: "in", to: "h" }]);
    const miss = await run(gMiss, {}, { docId: id });
    check("unknown secret name fails the node", miss.status === "error" && /"NOPE" is not available/.test(miss.events.find((e) => e.type === "node_failed")?.data?.error ?? ""));

    check("delete removes the secret", (await call("DELETE", `/documents/${id}/secrets/API_TOKEN`)).json?.ok === true && (await call("GET", `/documents/${id}/secrets`)).json.secrets.length === 0);
    db.close();
  } finally {
    child.kill("SIGTERM");
    await sleep(200);
    rmSync(tmp, { recursive: true, force: true });
  }
}

await unitChecks();
await liveOffChecks();
if (SECRETS_ON) await secretsOnChecks();
else skip("secrets ON proof", "run with --secrets-on");
console.log(failed === 0 ? "\nALL CHECKS PASSED" : `\n${failed} CHECK(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);

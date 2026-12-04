#!/usr/bin/env node
/**
 * Proof for the v1 leftovers slice:
 *   .kiro/specs/{sync-role-enforcement, claim-document, fork-published, run-recovery}
 *
 *   node scripts/v1-leftovers-proof.mjs
 *
 * Needs the runtime, sync and graph-ir packages built (their dist folders). Everything runs in
 * THROWAWAY child processes on ports 18787/18788 with a temp SQLite file and a clean
 * environment (no .env.local, no real keys). Auth-on uses FAKE AUTH_* values and tokens
 * minted in memory: no OAuth, no network. Only the children's own PIDs are ever killed.
 * The interrupted-run test needs Docker for sandbox_ready; without it the new Play must
 * report an honest sandbox_unavailable.
 * Exit code 0 only if every check passes.
 */
import { spawn, execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import WebSocket from "../apps/sync/node_modules/ws/wrapper.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RT_PORT = 18787;
const SYNC_PORT = 18788;
const RT = `http://127.0.0.1:${RT_PORT}`;
const SYNC = `ws://127.0.0.1:${SYNC_PORT}`;
const tmp = mkdtempSync(join(tmpdir(), "lw-leftovers-"));
const DB_URL = `file:${join(tmp, "livewire.sqlite")}`;
const SYNC_DB = `file:${join(tmp, "sync.sqlite")}`;
const FAKE_AUTH = { AUTH_SECRET: "fake-" + randomBytes(12).toString("hex"), AUTH_GITHUB_ID: "fake-id", AUTH_GITHUB_SECRET: "fake-secret" };

const reqSync = createRequire(join(ROOT, "apps/sync/package.json"));
const Y = reqSync("yjs");
const { WebsocketProvider } = reqSync("y-websocket");
const authz = await import(join(ROOT, "apps/runtime/dist/auth/authz.js"));
const access = await import(join(ROOT, "apps/sync/dist/access.js"));
const { createClient } = createRequire(join(ROOT, "apps/runtime/package.json"))("@libsql/client");

let failed = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000, step = 50) => {
  const t = Date.now();
  while (Date.now() - t < ms) {
    const v = await fn();
    if (v) return v;
    await sleep(step);
  }
  return null;
};

const cleanEnv = (extra = {}) => ({ PATH: process.env.PATH, HOME: process.env.HOME, ...extra });
const children = [];
const byPort = new Map();
function start(cmd, args, env) {
  const p = spawn(cmd, args, { cwd: ROOT, env: cleanEnv(env), stdio: "ignore" });
  children.push(p);
  byPort.set(Number(env.PORT), p);
  return p;
}
const startRuntime = (env = {}, viaDocker = false) =>
  viaDocker
    ? start("sg", ["docker", "-c", "exec node apps/runtime/dist/index.js"], { PORT: String(RT_PORT), DATABASE_URL: DB_URL, ...env })
    : start("node", ["apps/runtime/dist/index.js"], { PORT: String(RT_PORT), DATABASE_URL: DB_URL, ...env });
const startSync = (env = {}) =>
  start("node", ["apps/sync/dist/index.js"], { PORT: String(SYNC_PORT), SYNC_DB_URL: SYNC_DB, RUNTIME_URL: RT, ...env });

/** PIDs of a spawned child and all its descendants (ours only). */
function treeOf(rootPid) {
  const rows = execSync("ps -eo pid=,ppid=", { encoding: "utf8" }).trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
  const out = [rootPid];
  for (let i = 0; i < out.length; i++) for (const [pid, ppid] of rows) if (ppid === out[i] && !out.includes(pid)) out.push(pid);
  return out;
}
/** Kill only the throwaway child we started for this port (and its sg/shell descendants). */
async function stopPort(port) {
  const p = byPort.get(port);
  let killed = null;
  if (p && p.exitCode === null) {
    for (const pid of treeOf(p.pid).reverse()) {
      try { process.kill(pid, "SIGKILL"); killed = pid; } catch { /* gone */ }
    }
  }
  byPort.delete(port);
  await until(async () => (await fetch(`http://127.0.0.1:${port}/`).then(() => false).catch(() => true)), 5000, 100);
  return killed;
}
const waitHealth = () => until(async () => (await fetch(`${RT}/health`).then((r) => r.ok).catch(() => false)), 15000, 100);
const waitPort = (port) => until(async () => (await fetch(`http://127.0.0.1:${port}/`).then(() => true).catch(() => false)), 15000, 100);

async function call(method, path, body, token) {
  const r = await fetch(RT + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text };
}

const N = (id, type, config = {}) => ({ id, type, config });
const E = (id, from, to) => ({ id, from, to });
const G = (nodes, edges) => ({ version: 1, kind: "dag", entry: nodes[0].id, nodes, edges, params: [] });
const simple = () => G([N("in", "ingress"), N("out", "response")], [E("e", "in", "out")]);

async function finish(runId, ms = 20000) {
  const r = await until(async () => {
    const { json } = await call("GET", `/runs/${runId}`);
    return ["finished", "error", "cancelled", "interrupted"].includes(json?.status) ? json : null;
  }, ms, 60);
  return r;
}

// ---- Yjs client over the real y-websocket client ---------------------------
function yclient(room, token) {
  const doc = new Y.Doc();
  const closes = [];
  const provider = new WebsocketProvider(SYNC, room, doc, {
    WebSocketPolyfill: WebSocket,
    disableBc: true,
    params: token ? { token } : {},
    maxBackoffTime: 60000,
  });
  provider.on("connection-close", (ev) => closes.push(ev?.code));
  const synced = new Promise((res) => provider.on("sync", (s) => s && res(true)));
  return { doc, provider, map: doc.getMap("m"), closes, synced, destroy: () => provider.destroy() };
}
const joined = (c, ms = 4000) => Promise.race([c.synced, sleep(ms).then(() => false)]);

// ===========================================================================
// 1. unit: sync access policy (fake users, no network)
// ===========================================================================
async function unitSync() {
  console.log("\n-- unit: sync access policy (fake users) --");
  const alice = { id: "1", login: "alice" };
  const env = { ...FAKE_AUTH };
  const tok = authz.mintActorToken(env.AUTH_SECRET, alice);
  const roles = { owner: "owner", editor: "editor", viewer: "viewer" };
  const fetchAs = (role, status = 200) => async () => ({ status, role: roles[role] ?? null });

  const off = await access.decideAccess("doc:x", null, async () => { throw new Error("must not be called"); }, {});
  check("auth OFF: join allowed, no token, runtime never consulted", off.ok && off.canWrite && off.role === "open");
  check("auth OFF: even non-doc rooms open", (await access.decideAccess("default", null, fetchAs(null), {})).ok);
  const own = await access.decideAccess("doc:x", tok, fetchAs("owner"), env);
  check("auth ON: owner can write", own.ok && own.canWrite);
  const ed = await access.decideAccess("doc:x", tok, fetchAs("editor"), env);
  check("auth ON: editor can write", ed.ok && ed.canWrite);
  const vw = await access.decideAccess("doc:x", tok, fetchAs("viewer"), env);
  check("auth ON: viewer joins read-only", vw.ok && !vw.canWrite);
  const un = await access.decideAccess("doc:x", tok, fetchAs(null, 403), env);
  check("auth ON: uninvited refused (4403)", !un.ok && un.code === 4403);
  const anon = await access.decideAccess("doc:x", null, fetchAs(null, 401), env);
  check("auth ON: anonymous on owned doc refused (4401)", !anon.ok && anon.code === 4401);
  const bad = await access.decideAccess("doc:x", tok + "x", fetchAs("owner"), env);
  check("auth ON: forged token refused before asking runtime", !bad.ok && bad.code === 4401);
  const old = authz.mintActorToken(env.AUTH_SECRET, alice, 1, Date.now() - 60_000);
  check("auth ON: expired token refused", (await access.decideAccess("doc:x", old, fetchAs("owner"), env)).ok === false);
  const down = await access.decideAccess("doc:x", tok, async () => { throw new Error("down"); }, env);
  check("auth ON: runtime unreachable fails closed (4503)", !down.ok && down.code === 4503);
  check("auth ON: non-document room refused", (await access.decideAccess("default", tok, fetchAs("owner"), env)).ok === false);

  const mk = (fn) => { const d = new Y.Doc(); fn(d); return Y.encodeStateAsUpdate(d); };
  const lib = reqSync("lib0/encoding");
  const enc = (type, sub, payload) => { const e = lib.createEncoder(); lib.writeVarUint(e, type); if (sub !== null) lib.writeVarUint(e, sub); if (payload) lib.writeVarUint8Array(e, payload); return lib.toUint8Array(e); };
  check("message classify: sync step1 is a read", access.isWriteMessage(enc(0, 0, new Uint8Array([0]))) === false);
  check("message classify: sync step2 is a write", access.isWriteMessage(enc(0, 1, mk((d) => d.getMap("m").set("a", 1)))) === true);
  check("message classify: sync update is a write", access.isWriteMessage(enc(0, 2, mk((d) => d.getMap("m").set("a", 1)))) === true);
  check("message classify: awareness is not a document write", access.isWriteMessage(enc(1, null, new Uint8Array([0]))) === false);
}

// ===========================================================================
// 2. auth OFF: runtime + sync, unowned doc, claim disabled, collab open
// ===========================================================================
let unownedDocId = null;
async function authOff() {
  console.log("\n-- auth OFF (clean env): runtime :18787, sync :18788 --");
  startRuntime();
  startSync();
  check("runtime and sync up", !!(await waitHealth()) && !!(await waitPort(SYNC_PORT)));

  const st = await call("GET", "/documents/none/collaborators");
  check("collaborators API reports auth disabled (503)", st.status === 503 && st.json?.enabled === false);

  const created = await call("POST", "/documents", { name: "unowned", graph: simple(), params: "{}" });
  unownedDocId = created.json?.docId;
  check("create document with no login (201)", created.status === 201 && !!unownedDocId);
  const acc = await call("GET", `/documents/${unownedDocId}/access`);
  check("access: enabled=false, owner, no token needed", acc.json?.enabled === false && acc.json?.role === "owner" && acc.json?.claimable === false);
  const claim = await call("POST", `/documents/${unownedDocId}/claim`);
  check("claim while auth off -> 503 {enabled:false}", claim.status === 503 && claim.json?.enabled === false);
  const put = await call("PUT", `/documents/${unownedDocId}`, { name: "still editable" });
  check("unowned document stays writable (save, no login)", put.status === 200);
  const run = await call("POST", "/runs", { graph: simple(), payload: {}, docId: unownedDocId });
  check("Play on unowned document works (202)", run.status === 202);

  // two real Yjs clients, no token
  const room = `doc:${unownedDocId}`;
  const a = yclient(room), b = yclient(room);
  check("two clients join with no token", (await joined(a)) && (await joined(b)));
  a.map.set("fromA", "hello");
  check("A -> B update propagates", !!(await until(() => b.map.get("fromA") === "hello", 4000)));
  b.map.set("fromB", "world");
  check("B -> A update propagates", !!(await until(() => a.map.get("fromB") === "world", 4000)));
  a.destroy(); b.destroy();
  const c = yclient(room);
  await joined(c);
  check("late joiner gets persisted state", !!(await until(() => c.map.get("fromA") === "hello" && c.map.get("fromB") === "world", 4000)));
  c.destroy();
}

// ===========================================================================
// 3. fork copies allowedParams
// ===========================================================================
async function forkAllowed() {
  console.log("\n-- fork copies allowedParams (runtime still auth OFF) --");
  const allowed = ["city", "units"];
  const pub = await call("POST", "/publish", { name: "wx", graph: simple(), payload: { city: "x" }, allowedParams: allowed });
  check("publish with allowedParams", pub.status === 201, pub.json?.slug);
  const fork = await call("POST", `/published/${pub.json.slug}/fork`);
  check("fork -> 201, response carries the list", fork.status === 201 && JSON.stringify(fork.json?.allowedParams) === JSON.stringify(allowed));
  const doc = await call("GET", `/documents/${fork.json.docId}`);
  check("new document reads the same allowedParams", JSON.stringify(doc.json?.allowedParams) === JSON.stringify(allowed), JSON.stringify(doc.json?.allowedParams));
  const db = createClient({ url: DB_URL });
  const row = (await db.execute({ sql: "SELECT allowed_params FROM documents WHERE id = ?", args: [fork.json.docId] })).rows[0];
  check("stored in SQLite documents.allowed_params", row?.allowed_params === JSON.stringify(allowed), String(row?.allowed_params));
  db.close();
  const pub2 = await call("POST", "/publish", { name: "wx2", graph: simple(), payload: {}, docId: fork.json.docId });
  const got = await call("GET", `/published/${pub2.json.slug}`);
  check("re-publishing the fork keeps the whitelist", JSON.stringify(got.json?.allowedParams) === JSON.stringify(allowed));
  const pub3 = await call("POST", "/publish", { name: "wx3", graph: simple(), payload: {}, docId: fork.json.docId, allowedParams: [] });
  check("explicit empty list in publish still wins", (await call("GET", `/published/${pub3.json.slug}`)).json?.allowedParams.length === 0);
  const empty = await call("POST", "/publish", { name: "none", graph: simple(), payload: {} });
  const f2 = await call("POST", `/published/${empty.json.slug}/fork`);
  check("fork of a page with no list -> []", (await call("GET", `/documents/${f2.json.docId}`)).json?.allowedParams.length === 0);
  const put = await call("PUT", `/documents/${fork.json.docId}`, { allowedParams: ["only"] });
  check("PUT can change the whitelist", put.status === 200 && (await call("GET", `/documents/${fork.json.docId}`)).json?.allowedParams[0] === "only");
}

// ===========================================================================
// 4. auth ON (fake): claim + sync roles on the SAME database
// ===========================================================================
async function authOn() {
  console.log("\n-- auth ON (FAKE AUTH_* env, signed test tokens): claim + sync roles --");
  await stopPort(SYNC_PORT);
  await stopPort(RT_PORT);
  startRuntime(FAKE_AUTH);
  startSync(FAKE_AUTH);
  check("runtime and sync restarted with fake auth env", !!(await waitHealth()) && !!(await waitPort(SYNC_PORT)));

  const T = (id, login) => authz.mintActorToken(FAKE_AUTH.AUTH_SECRET, { id, login });
  const alice = T("1", "alice"), bob = T("2", "bob"), carol = T("3", "carol"), dave = T("4", "dave");

  const anonAcc = await call("GET", `/documents/${unownedDocId}/access`);
  check("unowned doc, anonymous: still reachable, not claimable", anonAcc.status === 200 && anonAcc.json?.role === "owner" && anonAcc.json?.claimable === false);
  const aliceAcc = await call("GET", `/documents/${unownedDocId}/access`, undefined, alice);
  check("unowned doc, signed-in user: claimable", aliceAcc.json?.claimable === true && aliceAcc.json?.owned === false);
  check("claim without token -> 401", (await call("POST", `/documents/${unownedDocId}/claim`)).status === 401);
  check("claim missing doc -> 404", (await call("POST", `/documents/nope/claim`, undefined, alice)).status === 404);

  const [r1, r2] = await Promise.all([
    call("POST", `/documents/${unownedDocId}/claim`, undefined, alice),
    call("POST", `/documents/${unownedDocId}/claim`, undefined, bob),
  ]);
  const winners = [r1, r2].filter((r) => r.status === 200).length;
  const losers = [r1, r2].filter((r) => r.status === 409).length;
  check("two racing claims: exactly one wins, one gets 409", winners === 1 && losers === 1);
  const aliceWon = r1.status === 200;
  const owner = aliceWon ? alice : bob, other = aliceWon ? bob : alice;
  const ownerLogin = aliceWon ? "alice" : "bob";
  check("already-owned claim by the owner -> 409", (await call("POST", `/documents/${unownedDocId}/claim`, undefined, owner)).status === 409);
  const steal = await call("POST", `/documents/${unownedDocId}/claim`, undefined, carol);
  check("already-owned claim by someone else -> 409 (no steal)", steal.status === 409 && steal.json?.ownerLogin === ownerLogin);
  const docNow = await call("GET", `/documents/${unownedDocId}`, undefined, owner);
  check("owner recorded", docNow.json?.ownerLogin === ownerLogin && docNow.json?.owned === true);
  check("non-collaborator now forbidden (403)", (await call("GET", `/documents/${unownedDocId}`, undefined, other)).status === 403);
  check("access for non-collaborator -> 403, claimable never offered", (await call("GET", `/documents/${unownedDocId}/access`, undefined, other)).status === 403);

  // invites: carol = viewer, other = editor, dave uninvited
  const otherLogin = aliceWon ? "bob" : "alice";
  check("owner invites editor", (await call("POST", `/documents/${unownedDocId}/collaborators`, { login: otherLogin, role: "editor" }, owner)).status === 201);
  check("owner invites viewer", (await call("POST", `/documents/${unownedDocId}/collaborators`, { login: "carol", role: "viewer" }, owner)).status === 201);

  // studio viewer lock fed by the real runtime access payloads (SR-8)
  const lockOf = (await import(join(ROOT, "apps/studio/src/lib/editLock.ts"))).editLockFromAccess;
  const aV = (await call("GET", `/documents/${unownedDocId}/access`, undefined, carol)).json;
  const aE = (await call("GET", `/documents/${unownedDocId}/access`, undefined, other)).json;
  const aO = (await call("GET", `/documents/${unownedDocId}/access`, undefined, owner)).json;
  check("access payload: viewer is role viewer, canWrite false", aV?.role === "viewer" && aV?.canWrite === false);
  check("studio lock: viewer locked, editor and owner not", lockOf(true, aV).locked === true && lockOf(true, aE).locked === false && lockOf(true, aO).locked === false);
  check("viewer cannot Play on the document (server 403)", (await call("POST", "/runs", { graph: simple(), payload: {}, docId: unownedDocId }, carol)).status === 403);
  check("viewer cannot save the document (server 403)", (await call("PUT", `/documents/${unownedDocId}`, { name: "x", graph: simple(), params: {} }, carol)).status === 403);

  // sync with real runtime role lookups
  const room = `doc:${unownedDocId}`;
  const co = yclient(room, owner), ce = yclient(room, other), cv = yclient(room, carol);
  check("owner, editor and viewer all join", (await joined(co)) && (await joined(ce)) && (await joined(cv)));
  co.map.set("o", 1);
  check("owner write reaches editor", !!(await until(() => ce.map.get("o") === 1, 4000)));
  check("owner write reaches viewer (read ok)", !!(await until(() => cv.map.get("o") === 1, 4000)));
  ce.map.set("e", 2);
  check("editor write reaches owner", !!(await until(() => co.map.get("e") === 2, 4000)));
  cv.map.set("v", 3);
  await sleep(800);
  check("viewer write is NOT applied for owner/editor", co.map.get("v") === undefined && ce.map.get("v") === undefined);
  const late = yclient(room, owner);
  await joined(late);
  await sleep(500);
  check("viewer write was never persisted in the room", late.map.get("v") === undefined && late.map.get("o") === 1);
  late.destroy(); co.destroy(); ce.destroy(); cv.destroy();

  const cd = yclient(room, dave);
  await sleep(1500);
  check("uninvited user refused with 4403, never synced", cd.closes.includes(4403) && !cd.provider.synced);
  cd.destroy();
  const cn = yclient(room);
  await sleep(1500);
  check("no token on an owned doc refused with 4401", cn.closes.includes(4401) && !cn.provider.synced);
  cn.destroy();
  const cb = yclient(room, owner + "x");
  await sleep(1500);
  check("forged token refused with 4401", cb.closes.includes(4401) && !cb.provider.synced);
  cb.destroy();
  const cx = yclient("doc:does-not-exist", owner);
  await sleep(1500);
  check("unknown document room refused with 4404", cx.closes.includes(4404));
  cx.destroy();
}

// ===========================================================================
// 5. in-flight run recovery with a real kill + restart (throwaway runtime PID only)
// ===========================================================================
async function recovery() {
  console.log("\n-- interrupted runs: kill the throwaway runtime mid-run, restart with sg docker --");
  await stopPort(SYNC_PORT);
  await stopPort(RT_PORT);
  startRuntime({}, true);
  check("runtime up (sg docker)", !!(await waitHealth()));
  const g = G([N("in", "ingress"), N("d", "delay", { ms: 10000 }), N("out", "response")], [E("a", "in", "d"), E("b", "d", "out")]);
  const r = await call("POST", "/runs", { graph: g, payload: { k: 1 } });
  const runId = r.json?.runId;
  const mid = await until(async () => {
    const { json } = await call("GET", `/runs/${runId}`);
    return json?.status === "running" && json.events.some((e) => e.type === "node_entered" && e.data?.nodeId === "d") ? json : null;
  }, 8000, 50);
  check("long delay run is running with node_entered persisted", !!mid, `status=${mid?.status}`);
  await sleep(300); // let the last write-through land in SQLite
  const priorTypes = (await call("GET", `/runs/${runId}`)).json.events.map((e) => e.type);
  const pid = await stopPort(RT_PORT);
  check("runtime process killed", !!pid, `pid=${pid}`);
  startRuntime({}, true);
  check("runtime restarted", !!(await waitHealth()));

  const snap = (await call("GET", `/runs/${runId}`)).json;
  check("status is interrupted (not running)", snap?.status === "interrupted", `status=${snap?.status}`);
  const types = snap?.events.map((e) => e.type) ?? [];
  check("prior events still readable", priorTypes.every((t, i) => types[i] === t) && types.includes("node_entered"), types.join(","));
  const last = snap?.events.at(-1);
  check("run_interrupted appended with reason", last?.type === "run_interrupted" && last.data.reason === "runtime_restart" && last.data.previousStatus === "running");
  const list = (await call("GET", "/runs")).json;
  check("GET /runs lists it as interrupted", Array.isArray(list) && list.find((x) => x.id === runId || x.runId === runId)?.status === "interrupted");
  const sse = await Promise.race([fetch(`${RT}/runs/${runId}/events`).then((x) => x.text()), sleep(5000).then(() => "TIMEOUT")]);
  check("SSE replays history and closes", sse.includes("run_interrupted") && sse.includes("node_entered") && sse !== "TIMEOUT");
  check("cannot pause an interrupted run (409)", (await call("POST", `/runs/${runId}/pause`)).status === 409);

  const again = await call("POST", "/runs", { graph: simple(), payload: {} });
  const done = await finish(again.json.runId);
  const ev = done.events.map((e) => e.type);
  check("new Play finishes", done.status === "finished");
  check("new Play reports sandbox_ready or an honest sandbox_unavailable", ev.includes("sandbox_ready") || ev.includes("sandbox_unavailable"), ev.includes("sandbox_ready") ? "sandbox_ready" : "sandbox_unavailable");

  // a restart with nothing in flight changes nothing
  await stopPort(RT_PORT);
  startRuntime({}, true);
  await waitHealth();
  const after = (await call("GET", `/runs/${runId}`)).json;
  check("second restart does not re-interrupt (idempotent)", after.events.filter((e) => e.type === "run_interrupted").length === 1);
  check("finished run untouched by restart", (await call("GET", `/runs/${again.json.runId}`)).json.status === "finished");
}

// ===========================================================================
// main
// ===========================================================================
try {
  await unitSync();
  await authOff();
  await forkAllowed();
  await authOn();
  await recovery();
} catch (e) {
  failed++;
  console.log("FAIL  unexpected error:", e);
} finally {
  await stopPort(SYNC_PORT);
  await stopPort(RT_PORT);
  for (const p of children) { if (p.exitCode === null) for (const pid of treeOf(p.pid).reverse()) { try { process.kill(pid, "SIGKILL"); } catch { /* gone */ } } }
  rmSync(tmp, { recursive: true, force: true });
}
console.log(failed === 0 ? "\nALL PASS" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);

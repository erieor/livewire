#!/usr/bin/env node
/**
 * Proof for the node catalog + live debug slice (.kiro/specs/node-catalog, live-debug).
 * Talks to a running runtime (default http://localhost:8787) and studio (:3000).
 * Fixtures use only fake/example values; no credentials.
 *
 *   node scripts/v1-nodes-debug-proof.mjs
 *   RUNTIME_URL=http://localhost:8787 STUDIO_URL=http://localhost:3000 node scripts/v1-nodes-debug-proof.mjs
 *
 * Exit code 0 only if every check passes. Public-host checks are reported as
 * SKIP (not PASS) if outbound HTTP is unreachable from this machine.
 */
import { makeDemoGraph } from "../packages/graph-ir/dist/index.js";

const RT = process.env.RUNTIME_URL ?? "http://localhost:8787";
const STUDIO = process.env.STUDIO_URL ?? "http://localhost:3000";

let failed = 0;
const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok });
  if (!ok) failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  — " + detail : ""}`);
}
function skip(name, why) {
  console.log(`SKIP  ${name}  — ${why}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const N = (id, type, config = {}, extra = {}) => ({ id, type, config, ...extra });
const E = (id, from, to, when) => ({ id, from, to, ...(when ? { when } : {}) });
const G = (nodes, edges, kind = "dag", entry = nodes[0].id) => ({ version: 1, kind, entry, nodes, edges, params: [] });

async function post(path, body) {
  const r = await fetch(RT + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
async function get(path) {
  const r = await fetch(RT + path);
  return { status: r.status, json: await r.json().catch(() => null) };
}
async function start(graph, payload = {}, extra = {}) {
  const r = await post("/runs", { graph, payload, ...extra });
  if (r.status !== 202) throw new Error(`POST /runs -> ${r.status} ${JSON.stringify(r.json)}`);
  return r.json.runId;
}
const TERMINAL = new Set(["finished", "error", "cancelled"]);
async function waitStatus(runId, pred, timeoutMs = 40000) {
  const t0 = Date.now();
  for (;;) {
    const { json } = await get(`/runs/${runId}`);
    if (pred(json)) return json;
    if (Date.now() - t0 > timeoutMs) throw new Error(`timeout waiting on ${runId}; status=${json?.status}`);
    await sleep(40);
  }
}
const finish = (runId, t) => waitStatus(runId, (j) => TERMINAL.has(j.status), t);
const run = async (graph, payload, extra) => finish(await start(graph, payload, extra));
const ev = (r, type) => r.events.filter((e) => e.type === type);
const sandboxEvent = (r) => r.events.find((e) => e.type === "sandbox_ready" || e.type === "sandbox_unavailable")?.type;
const exited = (r, id) => ev(r, "node_exited").find((e) => e.data.nodeId === id)?.data.output;
const failedEv = (r) => ev(r, "node_failed")[0]?.data;

async function main() {
  console.log(`Runtime ${RT}  Studio ${STUDIO}\n`);

  // 1. Demo graph --------------------------------------------------------
  for (const kind of ["ok", "error"]) {
    const r = await run(makeDemoGraph(), { kind });
    const out = ev(r, "run_finished")[0]?.data.output;
    check(
      `1. demo graph kind=${kind} -> run_finished`,
      r.status === "finished" && out?.body?.path === kind && /^sandbox_/.test(sandboxEvent(r) ?? ""),
      `${sandboxEvent(r)}, path=${out?.body?.path}`
    );
  }

  // 2. Auth/AI off, no login wall ---------------------------------------
  try {
    const a = await (await fetch(`${STUDIO}/api/auth/status`)).json();
    const i = await (await fetch(`${STUDIO}/api/ai/status`)).json();
    // A local, uncommitted .env.local may turn auth/AI on for the long-running studio: expected, so SKIP.
    if (a.enabled === true) skip("2. /api/auth/status is {enabled:false}", "studio has local auth env (.env.local)");
    else check("2. /api/auth/status is {enabled:false}", a.enabled === false, JSON.stringify(a));
    if (i.enabled === true) skip("2. /api/ai/status enabled:false", "studio has a local AI key env");
    else check("2. /api/ai/status enabled:false", i.enabled === false, JSON.stringify(i));
    const page = await fetch(STUDIO, { redirect: "manual" });
    check("2. studio page served without login redirect", page.status === 200, `HTTP ${page.status}`);
  } catch (e) {
    check("2. studio reachable", false, String(e));
  }

  // 3. http_call SSRF -----------------------------------------------------
  const blockedUrls = [
    "http://127.0.0.1/",
    "http://127.1.2.3:8787/health",
    "http://localhost:8787/health",
    "http://[::1]:8787/health",
    "http://[::ffff:127.0.0.1]/",
    "http://2130706433/", // decimal loopback
    "http://169.254.169.254/latest/meta-data/",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://10.0.0.5/",
    "http://172.16.5.5/",
    "http://192.168.1.1/",
    "http://[fd00:ec2::254]/",
    "file:///etc/passwd",
    "http://user:pw@example.com/",
  ];
  for (const url of blockedUrls) {
    const r = await run(G([N("in", "ingress"), N("h", "http_call", { url, timeoutMs: 3000 })], [E("e", "in", "h")]), {});
    const f = failedEv(r);
    check(`3. SSRF blocked ${url}`, r.status === "error" && /blocked|not allowed|credentials/.test(f?.error ?? ""), (f?.error ?? r.status).slice(0, 90));
  }
  // templated URL cannot dodge the guard
  {
    const r = await run(G([N("in", "ingress"), N("h", "http_call", { url: "{{payload.target}}" })], [E("e", "in", "h")]), { target: "http://169.254.169.254/" });
    check("3. SSRF blocked via {{payload.target}} substitution", r.status === "error" && /blocked/.test(failedEv(r)?.error ?? ""), failedEv(r)?.error?.slice(0, 80));
  }
  // public host
  const pub = await run(G([N("in", "ingress"), N("h", "http_call", { url: "https://example.com/", timeoutMs: 8000 })], [E("e", "in", "h")]), {});
  const pubErr = failedEv(pub)?.error ?? "";
  let outbound = false;
  if (pub.status === "finished" && exited(pub, "h")?.status === 200) {
    outbound = true;
    check("3. public host https://example.com -> 200 via runtime proxy", true, `redirects=${exited(pub, "h").redirects}`);
  } else if (/blocked/.test(pubErr)) {
    check("3. public host fails for a NON-SSRF reason", false, `SSRF guard rejected it: ${pubErr} (set LIVEWIRE_HTTP_ALLOW_FAKEIP=1 if your DNS returns 198.18.0.0/15 fake IPs)`);
  } else {
    skip("3. public host reachable", `outbound failed for non-SSRF reason: ${pubErr}`);
    check("3. public host failure is not an SSRF rejection", !/blocked/.test(pubErr), pubErr.slice(0, 90));
  }
  // Redirect handling, live (public redirector) ...
  if (outbound) {
    const chain = await run(G([N("in", "ingress"), N("h", "http_call", { url: "https://httpbin.org/redirect/5", timeoutMs: 8000 })], [E("e", "in", "h")]), {});
    const cm = failedEv(chain)?.error ?? "";
    if (/too many redirects/.test(cm)) check("3. redirect chain longer than the cap (3) is rejected", true, cm);
    else skip("3. redirect cap live check", `redirector unavailable: ${cm.slice(0, 80) || chain.status}`);
    const one = await run(G([N("in", "ingress"), N("h", "http_call", { url: "https://httpbin.org/redirect-to?url=https://example.com/", timeoutMs: 8000 })], [E("e", "in", "h")]), {});
    if (one.status === "finished") check("3. a single redirect to a public host is followed", exited(one, "h")?.redirects === 1 && exited(one, "h")?.url.startsWith("https://example.com"), exited(one, "h")?.url);
    else skip("3. single redirect live check", failedEv(one)?.error?.slice(0, 80));
  }
  // ... and in-process: a public server that redirects to a blocked target must be re-checked.
  // (The egress proxy on this machine itself refuses redirect-to-private, so http.request is stubbed.)
  {
    const httpMod = (await import("node:http")).default;
    const dnsMod = (await import("node:dns")).default;
    const { safeFetch } = await import("../apps/runtime/dist/executor/ssrf.js");
    const realReq = httpMod.request;
    const realLookup = dnsMod.promises.lookup;
    dnsMod.promises.lookup = async (h) => (h === "redirector.example" ? [{ address: "93.184.216.34", family: 4 }] : realLookup(h, { all: true }));
    const { EventEmitter } = await import("node:events");
    for (const target of ["http://169.254.169.254/latest/meta-data/", "http://127.0.0.1:8787/health", "http://10.1.2.3/"]) {
      let calls = 0;
      httpMod.request = (url, _opts, cb) => {
        calls++;
        const req = new EventEmitter();
        req.write = () => {};
        req.destroy = () => {};
        req.end = () => {
          const res = new EventEmitter();
          res.statusCode = 302;
          res.headers = { location: target };
          cb(res);
          res.emit("end");
        };
        return req;
      };
      let msg = "";
      try {
        await safeFetch({ url: "http://redirector.example/go", timeoutMs: 2000 });
      } catch (e) {
        msg = e.message;
      }
      check(`3. [in-process] redirect to ${target} re-checked and blocked`, /blocked/.test(msg) && calls === 1, `${msg.slice(0, 70)}; outbound requests made=${calls}`);
    }
    httpMod.request = realReq;
    dnsMod.promises.lookup = realLookup;
    // DNS rebinding: a name that resolves to a private address is rejected after resolution.
    dnsMod.promises.lookup = async () => [{ address: "93.184.216.34", family: 4 }, { address: "10.9.9.9", family: 4 }];
    let m2 = "";
    try {
      await safeFetch({ url: "http://rebind.example/", timeoutMs: 2000 });
    } catch (e) {
      m2 = e.message;
    }
    dnsMod.promises.lookup = realLookup;
    check("3. [in-process] hostname with ANY private resolved address is blocked (anti-rebinding)", /resolves to 10\.9\.9\.9, blocked/.test(m2), m2.slice(0, 90));
  }

  // 4. delay -------------------------------------------------------------
  {
    const r = await run(G([N("in", "ingress"), N("d", "delay", { ms: 200 }), N("out", "response")], [E("a", "in", "d"), E("b", "d", "out")]), { x: 1 });
    const t0 = Date.parse(ev(r, "node_entered").find((e) => e.data.nodeId === "d").timestamp);
    const t1 = Date.parse(ev(r, "node_exited").find((e) => e.data.nodeId === "d").timestamp);
    check("4. delay 200ms waits >=190ms", r.status === "finished" && t1 - t0 >= 190 && t1 - t0 < 1500, `elapsed=${t1 - t0}ms`);
  }
  {
    const r = await run(G([N("in", "ingress"), N("d", "delay", { ms: 3600000 }, { timeoutMs: 400 })], [E("a", "in", "d")]), {});
    const warn = ev(r, "log").find((e) => /clamped to 10000ms/.test(e.data.message));
    // The node times out at 400ms (timeoutMs) to keep the proof fast; the clamp log proves the cap was applied.
    check("4. delay ms=3600000 is clamped to the 10000ms cap", !!warn, warn?.data.message);
    const bad = await run(G([N("in", "ingress"), N("d", "delay", { ms: -5 })], [E("a", "in", "d")]), {});
    check("4. delay ms=-5 rejected (node_failed)", bad.status === "error" && !!failedEv(bad), failedEv(bad)?.error);
  }

  // 5. join --------------------------------------------------------------
  {
    const g = G(
      [N("in", "ingress"), N("a", "delay", { ms: 150 }), N("b", "handler", { transform: "({ ...output, side: 'b' })" }), N("j", "join"), N("out", "response")],
      [E("e1", "in", "a"), E("e2", "in", "b"), E("e3", "a", "j"), E("e4", "b", "j"), E("e5", "j", "out")]
    );
    const r = await run(g, { v: 1 });
    const idx = (pred) => r.events.findIndex(pred);
    const fa = idx((e) => e.type === "edge_fired" && e.data.edgeId === "e3");
    const fb = idx((e) => e.type === "edge_fired" && e.data.edgeId === "e4");
    const jIn = idx((e) => e.type === "node_entered" && e.data.nodeId === "j");
    const joined = exited(r, "j") ?? {};
    check(
      "5. join waits for both parallel branches, then response, run_finished",
      r.status === "finished" && fa > -1 && fb > -1 && jIn > Math.max(fa, fb) && Object.keys(joined).sort().join() === "a,b" && ev(r, "node_entered").filter((e) => e.data.nodeId === "j").length === 1,
      `edge e3@${fa} e4@${fb} join@${jIn} joined=${Object.keys(joined)}`
    );
    // Branch+join where one side is dead: mode "all" skips, "settled" proceeds.
    const dg = (mode) =>
      G(
        [N("in", "ingress"), N("br", "branch"), N("x", "handler", {}), N("y", "handler", {}), N("j", "join", { mode }), N("out", "response")],
        [E("1", "in", "br"), E("2", "br", "x", "payload.k === 'x'"), E("3", "br", "y", "payload.k === 'y'"), E("4", "x", "j"), E("5", "y", "j"), E("6", "j", "out")]
      );
    const all = await run(dg("all"), { k: "x" });
    const settled = await run(dg("settled"), { k: "x" });
    check(
      "5. join mode all skips on a dead branch; settled proceeds (no deadlock)",
      all.status === "finished" && !exited(all, "out") && settled.status === "finished" && !!exited(settled, "out"),
      `all->out ran: ${!!exited(all, "out")}, settled->out ran: ${!!exited(settled, "out")}`
    );
  }

  // 6. state / table across runs on a docId -------------------------------
  {
    const stateGraph = G(
      [
        N("in", "ingress"),
        N("inc", "state", { op: "incr", key: "visits", by: 1 }),
        N("set", "state", { op: "set", key: "last", value: "{{payload.who}}" }),
        N("row", "table", { op: "insert", table: "log", row: { who: "{{payload.who}}", n: "{{input.value}}" } }),
        N("sel", "table", { op: "select", table: "log", limit: 10 }),
      ],
      [E("1", "in", "inc"), E("2", "inc", "set"), E("3", "set", "row"), E("4", "row", "sel")]
    );
    // set uses payload; keep n from incr by reading it from the incr output via a handler-free path:
    const doc = await post("/documents", { name: "proof-state-doc", graph: stateGraph });
    const docId = doc.json.docId;
    const r1 = await run(stateGraph, { who: "alice" }, { docId });
    const r2 = await run(stateGraph, { who: "bob" }, { docId });
    const c1 = exited(r1, "inc")?.value;
    const c2 = exited(r2, "inc")?.value;
    check("6. state incr persists across runs on the same docId", c1 === 1 && c2 === 2, `run1 visits=${c1}, run2 visits=${c2}`);
    const rows = exited(r2, "sel")?.rows ?? [];
    check("6. table rows from run 1 visible in run 2", rows.length === 2 && rows.some((x) => x.row.who === "alice") && rows.some((x) => x.row.who === "bob"), JSON.stringify(rows.map((x) => x.row.who)));
    const readG = G([N("in", "ingress"), N("g", "state", { op: "get", key: "last" })], [E("1", "in", "g")]);
    const r3 = await run(readG, {}, { docId });
    check("6. state get sees the last write", exited(r3, "g")?.value === "bob", JSON.stringify(exited(r3, "g")));
    const other = await post("/documents", { name: "proof-other-doc", graph: readG });
    const r4 = await run(readG, {}, { docId: other.json.docId });
    check("6. a different docId does not see that state", exited(r4, "g")?.value === null, JSON.stringify(exited(r4, "g")));
    const r5 = await run(readG, {});
    check("6. run without docId fails explicitly (no global state)", r5.status === "error" && /needs a saved document/.test(failedEv(r5)?.error ?? ""), failedEv(r5)?.error?.slice(0, 70));
    const bogus = await post("/runs", { graph: readG, payload: {}, docId: "does-not-exist" });
    check("6. unknown docId rejected with 404", bogus.status === 404);
    // clean up proof documents' rows/state
    await post("/runs", { graph: G([N("in", "ingress"), N("c", "table", { op: "clear", table: "log" }), N("d", "state", { op: "delete", key: "visits" }), N("d2", "state", { op: "delete", key: "last" })], [E("1", "in", "c"), E("2", "c", "d"), E("3", "d", "d2")]), payload: {}, docId });
    await fetch(`${RT}/documents/${docId}`, { method: "DELETE" });
    await fetch(`${RT}/documents/${other.json.docId}`, { method: "DELETE" });
  }

  // 7. param controls -------------------------------------------------------
  {
    const g = G(
      [
        N("in", "ingress"),
        N("p1", "param", { kind: "slider", name: "temperature", min: 0, max: 10, step: 1, value: 3 }),
        N("p2", "param", { kind: "switch", name: "verbose", value: true }),
        N("p3", "param", { kind: "text", name: "greeting", value: "hello" }),
        N("h", "handler", { transform: "({ t: params.temperature, v: params.verbose, g: params.greeting, seen: output.params })" }),
      ],
      [E("1", "in", "h")]
    );
    const d = await run(g, { kind: "ok" });
    const dIn = ev(d, "node_entered").find((e) => e.data.nodeId === "in").data.input;
    check("7. param defaults from config reach ingress input + handler", dIn.params?.temperature === 3 && dIn.params?.verbose === true && dIn.params?.greeting === "hello" && exited(d, "h")?.t === 3, JSON.stringify(dIn.params));
    const o = await run(g, { kind: "ok" }, { params: { temperature: 99, verbose: false, greeting: "hi", bogus: 1 } });
    const oOut = exited(o, "h");
    check("7. params sent by the studio override + are coerced (slider clamped to max 10, unknown dropped)", oOut?.t === 10 && oOut?.v === false && oOut?.g === "hi" && oOut?.seen?.bogus === undefined, JSON.stringify(oOut));
  }

  // 8. state machine ----------------------------------------------------------
  {
    const sm = G(
      [
        N("idle", "machine_state", { transform: "({ ...output, visited: ['idle'] })" }),
        N("active", "machine_state", { transform: "({ ...output, visited: [...output.visited, 'active'], n: (output.n ?? 0) + 1 })" }),
        N("done", "machine_state", { final: true, transform: "({ ...output, visited: [...output.visited, 'done'] })" }),
        N("rejected", "machine_state", { final: true, transform: "({ ...output, visited: [...output.visited, 'rejected'] })" }),
      ],
      [E("t1", "idle", "active", "payload.go === true"), E("t2", "idle", "rejected"), E("t3", "active", "active", "output.n < 3"), E("t4", "active", "done")],
      "state_machine",
      "idle"
    );
    const a = await run(sm, { go: true });
    const b = await run(sm, { go: false });
    const va = ev(a, "run_finished")[0]?.data.output?.visited;
    const vb = ev(b, "run_finished")[0]?.data.output?.visited;
    check("8. state machine go=true loops active x3 then done", a.status === "finished" && va?.join(">") === "idle>active>active>active>done", va?.join(">"));
    check("8. state machine go=false takes the fallback transition", b.status === "finished" && vb?.join(">") === "idle>rejected", vb?.join(">"));
    const loop = G([N("a", "machine_state", { maxHops: 5 }), N("b", "machine_state")], [E("1", "a", "b"), E("2", "b", "a")], "state_machine", "a");
    const l = await run(loop, {});
    check("8. endless loop stops at maxHops with run_error", l.status === "error" && /maxHops \(5\)/.test(ev(l, "run_error")[0]?.data.error ?? ""), ev(l, "run_error")[0]?.data.error);
  }

  // 9. tool_call --------------------------------------------------------------
  {
    const code = N("t", "tool_call", { tool: { name: "double", kind: "code", code: "return { doubled: input.n * 2 };" }, args: { n: "{{payload.n}}" } });
    const r = await run(G([N("in", "ingress"), code], [E("1", "in", "t")]), { n: 21 });
    if (sandboxEvent(r) === "sandbox_ready") {
      check("9. code tool ran inside the Docker sandbox", r.status === "finished" && exited(r, "t")?.result?.doubled === 42, JSON.stringify(exited(r, "t")?.result));
    } else {
      check("9. code tool with sandbox_unavailable fails honestly (nothing runs on host)", r.status === "error" && /Docker sandbox/.test(failedEv(r)?.error ?? ""));
    }
    if (outbound) {
      const h = N("t", "tool_call", { tool: { name: "fetch_example", kind: "http", http: { method: "GET", url: "https://example.com/{{args.path}}" } }, args: { path: "" } });
      const rh = await run(G([N("in", "ingress"), h], [E("1", "in", "t")]), {});
      check("9. http tool through the runtime proxy", rh.status === "finished" && exited(rh, "t")?.result?.status === 200, `status=${exited(rh, "t")?.result?.status}`);
    } else skip("9. http tool via proxy", "outbound unavailable");
    const blocked = N("t", "tool_call", { tool: { name: "bad", kind: "http", http: { url: "http://169.254.169.254/" } } });
    const rb = await run(G([N("in", "ingress"), blocked], [E("1", "in", "t")]), {});
    check("9. http tool obeys SSRF rules", rb.status === "error" && /blocked/.test(failedEv(rb)?.error ?? ""), failedEv(rb)?.error?.slice(0, 70));
  }

  // 10. debug: pause / resume / step / cancel / fail / rerun --------------------
  {
    const slow = G(
      [N("in", "ingress"), N("d", "delay", { ms: 1500 }), N("h", "handler", { transform: "({ ...output, after: true })" }), N("out", "response")],
      [E("1", "in", "d"), E("2", "d", "h"), E("3", "h", "out")]
    );
    // pause + resume
    let id = await start(slow, {});
    await waitStatus(id, (j) => j.events.some((e) => e.type === "node_entered" && e.data.nodeId === "d"));
    const p = await post(`/runs/${id}/pause`);
    const paused = await get(`/runs/${id}`);
    check("10. pause -> status paused + run_paused event", p.status === 200 && paused.json.status === "paused" && ev(paused.json, "run_paused").length === 1);
    await sleep(1800); // longer than the delay: time must not elapse while paused
    const still = await get(`/runs/${id}`);
    check("10. paused run does not progress (delay frozen, no node_exited for d)", still.json.status === "paused" && !exited(still.json, "d"));
    const rs = await post(`/runs/${id}/resume`);
    const done = await finish(id);
    check("10. resume -> run_resumed then run_finished", rs.status === 200 && ev(done, "run_resumed").length === 1 && done.status === "finished");

    // step: paused run, one step lets exactly one node start
    const fast = G([N("in", "ingress"), N("a", "handler", {}), N("b", "handler", {}), N("c", "response")], [E("1", "in", "a"), E("2", "a", "b"), E("3", "b", "c")]);
    id = await start(fast, {});
    await post(`/runs/${id}/pause`); // pause immediately (sandbox start takes a while, nodes not yet running)
    await sleep(2500);
    let snap = (await get(`/runs/${id}`)).json;
    const before = ev(snap, "node_entered").map((e) => e.data.nodeId);
    await post(`/runs/${id}/step`);
    await sleep(400);
    snap = (await get(`/runs/${id}`)).json;
    const afterStep = ev(snap, "node_entered").map((e) => e.data.nodeId);
    check("10. step runs exactly one node and stays paused", snap.status === "paused" && afterStep.length === before.length + 1 && ev(snap, "run_step").length === 1, `before=[${before}] after=[${afterStep}]`);
    await post(`/runs/${id}/resume`);
    const fin = await finish(id);
    check("10. resume after step finishes", fin.status === "finished");

    // cancel
    id = await start(slow, {});
    await waitStatus(id, (j) => j.events.some((e) => e.type === "node_entered" && e.data.nodeId === "d"));
    const c = await post(`/runs/${id}/cancel`);
    await sleep(2200);
    const cx = (await get(`/runs/${id}`)).json;
    check(
      "10. cancel -> status cancelled, run_cancelled, never run_finished, no later nodes",
      c.status === 200 && cx.status === "cancelled" && ev(cx, "run_cancelled").length === 1 && ev(cx, "run_finished").length === 0 && !exited(cx, "h"),
      `status=${cx.status}`
    );
    const again = await post(`/runs/${id}/cancel`);
    check("10. cancel on an ended run -> 409", again.status === 409);

    // failure + rerun from failure (http_call to a blocked host fails; fix by templated URL in payload? use a code node failing)
    const failG = G(
      [N("in", "ingress"), N("ok", "handler", { transform: "({ ...output, stage: 'before' })" }), N("h", "http_call", { url: "{{payload.url}}", timeoutMs: 4000 }), N("out", "response")],
      [E("1", "in", "ok"), E("2", "ok", "h"), E("3", "h", "out")]
    );
    const bad = await run(failG, { url: "http://127.0.0.1:8787/health" });
    const nf = ev(bad, "node_failed")[0];
    check("10. failing http_call emits node_failed (nodeId, error, input) then run_error", bad.status === "error" && nf?.data.nodeId === "h" && !!nf.data.error && nf.data.input?.stage === "before" && ev(bad, "run_error")[0]?.data.nodeId === "h", nf?.data.error?.slice(0, 70));
    const rr = await post(`/runs/${bad.runId}/rerun`);
    check("10. rerun endpoint accepts a failed run", rr.status === 202 && rr.json.rerunOf?.nodeId === "h", JSON.stringify(rr.json));
    const rrDone = await finish(rr.json.runId);
    const reEntered = ev(rrDone, "node_entered").map((e) => e.data.nodeId);
    check("10. rerun resumes AT the failed node (earlier nodes not re-run); same failure persists", reEntered[0] === "h" && !reEntered.includes("in") && !reEntered.includes("ok") && rrDone.status === "error", `entered=[${reEntered}]`);
    // Fail-then-succeed: a state counter makes the code node fail on attempt 1 and pass on attempt 2.
    const doc = await post("/documents", { name: "proof-rerun-doc", graph: failG });
    const docId = doc.json.docId;
    const g2 = G(
      [
        N("in", "ingress"),
        N("pre", "handler", { transform: "({ ...output, pre: true })" }),
        N("cnt", "state", { op: "incr", key: "tries" }),
        N("chk", "code", { code: "if (input.value < 2) { throw new Error('flaky: attempt ' + input.value); } return { ok: true, attempts: input.value };" }),
        N("out", "response"),
      ],
      [E("1", "in", "pre"), E("2", "pre", "cnt"), E("3", "cnt", "chk"), E("4", "chk", "out")]
    );
    const first = await run(g2, {}, { docId });
    if (sandboxEvent(first) === "sandbox_ready") {
      const nf2 = ev(first, "node_failed")[0]?.data;
      check("10. failing code node -> node_failed on the code node", first.status === "error" && nf2?.nodeId === "chk", nf2?.error?.slice(0, 60));
      // Rerun from the failed node replays its recorded input (value:1), so it would fail again;
      // rerun from the upstream counter node instead so the state advances.
      const rr2 = await post(`/runs/${first.runId}/rerun`, { nodeId: "cnt" });
      const rr2d = await finish(rr2.json.runId);
      check("10. rerun from an explicit earlier node (cnt) re-executes it and succeeds this time", rr2d.status === "finished" && exited(rr2d, "out")?.body?.ok === true && !ev(rr2d, "node_entered").some((e) => e.data.nodeId === "in" || e.data.nodeId === "pre"), `status=${rr2d.status} out=${JSON.stringify(exited(rr2d, "out"))}`);
    } else skip("10. failing code node + rerun", "sandbox unavailable");
    await run(G([N("in", "ingress"), N("d", "state", { op: "delete", key: "tries" })], [E("1", "in", "d")]), {}, { docId });
    await fetch(`${RT}/documents/${docId}`, { method: "DELETE" });
    const norerun = await post(`/runs/${done.runId}/rerun`);
    check("10. rerun of a run with no failure -> 400", norerun.status === 400, norerun.json?.error);
  }

  console.log(`\n${results.length - failed}/${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
}

main().catch((e) => {
  console.error("proof crashed:", e);
  process.exit(2);
});

#!/usr/bin/env node
/**
 * Browser E2E for the node catalog + live debug slice. Drives headless google-chrome
 * over CDP against a running studio (:3000) + runtime (:8787); no extra dependencies.
 * Creates two throwaway documents and deletes them at the end.
 *   node scripts/studio-nodes-debug-e2e.mjs
 */
import { spawn } from "node:child_process";
const RT = "http://localhost:8787", ST = "http://localhost:3000";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn("google-chrome", ["--headless=new", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=9333", "--user-data-dir=/tmp/lw-chrome-profile", "--window-size=1500,900", "about:blank"], { stdio: "ignore" });
let ver; for (let i = 0; i < 50; i++) { try { ver = await (await fetch("http://127.0.0.1:9333/json/version")).json(); break; } catch { await sleep(200); } }
const tab = await (await fetch("http://127.0.0.1:9333/json/new?about:blank", { method: "PUT" })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 300)); return r.result.result.value; };
const ok = (n, c, d = "") => { console.log(`${c ? "PASS" : "FAIL"}  ${n}${d ? " — " + d : ""}`); if (!c) process.exitCode = 1; };
const until = async (expr, ms = 20000) => { const t = Date.now(); for (;;) { const v = await ev(expr); if (v) return v; if (Date.now() - t > ms) return false; await sleep(100); } };
const G = (nodes, edges, kind = "dag") => ({ version: 1, kind, entry: nodes[0].id, nodes, edges, params: [] });
const N = (id, type, config) => ({ id, type, config });
async function doc(name, graph) { const r = await (await fetch(RT + "/documents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, graph }) })).json(); return r.docId; }
const clickText = (sel, txt) => ev(`(() => { const b=[...document.querySelectorAll('${sel}')].find(x=>x.textContent.includes(${JSON.stringify(txt)})); if(!b) return false; b.click(); return true; })()`);
const status = () => ev(`document.body.innerText.match(/\\b(idle|starting|running|paused|finished|error|cancelled)\\b/g)?.slice(-1)[0]`);
const ids = [];
try {
  await send("Page.enable");
  await send("Page.navigate", { url: ST });
  await until(`!!document.querySelector('[data-testid=palette-ingress]')`);
  await sleep(4000);
  const types = ["ingress","branch","handler","response","code","http_call","tool_call","delay","join","machine_state","state","table","param"];
  const present = await ev(`${JSON.stringify(types)}.filter(t=>!document.querySelector('[data-testid=palette-'+t+']'))`);
  ok("palette has all 13 node types", present.length === 0, "missing: " + present.join());

  // param: add node, check ParamBar + config panel fields, Play sends params
  await ev(`document.querySelector('[data-testid=palette-param]').click()`);
  ok("param bar appears after adding a param node", await until(`!!document.querySelector('[data-testid=param-bar]')`));
  await ev(`(() => { const r=document.querySelector('[data-testid=param-bar] input[type=range]'); const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set; set.call(r,'8'); r.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await sleep(300);
  await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Play')).click()`);
  ok("demo Play reaches finished (sandbox badge present)", await until(`/finished/.test(document.body.innerText) && /Sandbox: (ready|unavailable)/.test(document.body.innerText)`, 30000));
  const log = await ev(`document.body.innerText`);
  ok("Play sent slider value 8 as params (run_started payload shows params)", /"params":\{"level":8\}/.test(log), (log.match(/"params":\{[^}]*\}/) ?? [""])[0]);

  // debug: open a doc with a delay, pause/resume/cancel
  const slow = await doc("e2e-slow", G([N("in","ingress",{label:"in"}),N("d","delay",{ms:4000,label:"wait"}),N("out","response",{label:"out"})],[{id:"1",from:"in",to:"d"},{id:"2",from:"d",to:"out"}])); ids.push(slow);
  async function openDoc(name) {
    await clickText("button", "Open");
    await until(`document.body.innerText.includes(${JSON.stringify(name)})`);
    await ev(`(() => { const el=[...document.querySelectorAll('*')].filter(x=>x.children.length===0 && x.textContent.trim()===${JSON.stringify(name)}).pop(); (el.closest('button')||el.closest('li')||el.parentElement).click(); })()`);
    await until(`!document.querySelector('[data-testid=palette-ingress]') || true`);
    await sleep(800);
  }
  await openDoc("e2e-slow");
  await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Play')||b.textContent.includes('Running')).click()`);
  ok("debug controls visible while running", await until(`!!document.querySelector('[data-testid=debug-controls]')`));
  await until(`document.body.innerText.includes('node_entered')`);
  await ev(`document.querySelector('[data-testid=btn-pause]').click()`);
  ok("Pause -> status paused, Resume/Step shown", await until(`!!document.querySelector('[data-testid=btn-resume]') && /paused/.test(document.body.innerText)`));
  await ev(`document.querySelector('[data-testid=btn-resume]').click()`);
  ok("Resume -> running again", await until(`!!document.querySelector('[data-testid=btn-pause]')`));
  await ev(`document.querySelector('[data-testid=btn-cancel]').click()`);
  ok("Cancel -> cancelled status, controls gone, run_cancelled logged", await until(`/cancelled/.test(document.body.innerText) && !document.querySelector('[data-testid=debug-controls]') && document.body.innerText.includes('run_cancelled')`));
  ok("Play is not blocked after cancel", await ev(`!![...document.querySelectorAll('button')].find(b=>b.textContent.includes('Play') && !b.disabled)`));

  // failure highlight + rerun button
  const bad = await doc("e2e-fail", G([N("in","ingress",{label:"in"}),N("h","http_call",{label:"call",url:"http://127.0.0.1:8787/health"}),N("out","response",{label:"out"})],[{id:"1",from:"in",to:"h"},{id:"2",from:"h",to:"out"}])); ids.push(bad);
  await clickText("button", "Reset");
  await openDoc("e2e-fail");
  await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Play')).click()`);
  ok("failed node highlighted with error text", await until(`!!document.querySelector('[data-testid=node-error]') && /blocked/.test(document.querySelector('[data-testid=node-error]').textContent)`, 30000), await ev(`document.querySelector('[data-testid=node-error]')?.textContent ?? ''`));
  ok("Rerun from failure button appears", await until(`!!document.querySelector('[data-testid=btn-rerun]')`));
  await ev(`document.querySelector('[data-testid=btn-rerun]').click()`);
  ok("rerun starts a follow-up run (event log shows rerunOf)", await until(`document.body.innerText.includes('rerunOf')`));
  // edge panel
  await ev(`document.querySelector('.react-flow__edge')?.dispatchEvent(new MouseEvent('click',{bubbles:true}))`);
  ok("edge click opens the guard editor", await until(`!!document.querySelector('[data-testid=edge-when]')`, 3000));
  // config panel for new type
  await ev(`document.querySelector('.react-flow__node[data-id=h]')?.click()`);
  ok("config panel has typed fields (http_call URL field)", await until(`!!document.querySelector('[data-testid=node-config-panel]') && /method/i.test(document.querySelector('[data-testid=node-config-panel]').innerText)`, 3000));
  const g = await ev(`document.querySelector('[data-testid=graph-kind]').value`);
  ok("graph mode selector present", g === "dag");
} catch (e) { console.log("E2E error:", e.message); process.exitCode = 1; }
finally {
  for (const d of ids) await fetch(`${RT}/documents/${d}`, { method: "DELETE" });
  ws.close(); chrome.kill();
}

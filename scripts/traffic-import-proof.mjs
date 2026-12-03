/**
 * Proof: HAR / OpenAPI -> Graph IR -> compileGraph -> POST /runs -> SSE events.
 * Needs the runtime on RUNTIME_URL (default http://localhost:8787) and built packages
 * (`pnpm --filter @livewire/graph-ir build && pnpm --filter @livewire/traffic-import build`).
 * Usage: node scripts/traffic-import-proof.mjs
 */
import { readFileSync } from "node:fs";
import { compileGraph } from "../packages/graph-ir/dist/index.js";
import { importTraffic } from "../packages/traffic-import/dist/index.js";

const RUNTIME = process.env.RUNTIME_URL ?? "http://localhost:8787";
const fx = (n) => readFileSync(new URL(`../packages/traffic-import/fixtures/${n}`, import.meta.url), "utf8");

async function play(label, graph, payload) {
  compileGraph(graph);
  const res = await fetch(`${RUNTIME}/runs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ graph, payload }),
  });
  if (!res.ok) throw new Error(`POST /runs ${res.status}: ${await res.text()}`);
  const { runId } = await res.json();
  const ev = await fetch(`${RUNTIME}/runs/${runId}/events`);
  const text = await ev.text();
  const events = [];
  for (const block of text.split("\n\n")) {
    const type = /^event: (.+)$/m.exec(block)?.[1];
    const data = /^data: (.+)$/m.exec(block)?.[1];
    if (type) events.push({ type, data: data ? JSON.parse(data) : {} });
  }
  const types = events.map((e) => e.type);
  const sandbox = types.includes("sandbox_ready") ? "sandbox_ready" : "sandbox_unavailable";
  const fin = events.find((e) => e.type === "run_finished");
  if (!fin) throw new Error(`${label}: no run_finished. Events: ${types.join(",")}`);
  const entered = events.filter((e) => e.type === "node_entered").map((e) => e.data.data?.nodeId ?? e.data.nodeId);
  console.log(`\n[${label}] runId=${runId}`);
  console.log(`  events: ${types.join(" > ")}`);
  console.log(`  ${sandbox}; nodes: ${entered.join(" > ")}`);
  console.log(`  output: ${JSON.stringify(fin.data.data?.output ?? fin.data.output)}`);
}

const har = importTraffic(fx("sample.har"));
await play("HAR GET /users/42 (default payload)", har.graph, har.payload);
await play("HAR POST /login", har.graph, { method: "POST", path: "/login" });
await play("HAR unknown route -> 404", har.graph, { method: "GET", path: "/nope" });
const oa = importTraffic(fx("petstore.yaml"));
await play("OpenAPI GET /pets/{petId}", oa.graph, { method: "GET", path: "/pets/9" });
console.log("\nPASS");

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compileGraph } from "@livewire/graph-ir";
import { importTraffic, detect, listItems, REDACTED } from "../dist/index.js";

const har = readFileSync(new URL("../fixtures/sample.har", import.meta.url), "utf8");
const yaml = readFileSync(new URL("../fixtures/petstore.yaml", import.meta.url), "utf8");
const FAKES = [
  "secret-example", "cookie-example", "setcookie-example", "apikey-example",
  "xapikey-example", "proxy-example", "password-example", "resptoken-example",
];

test("HAR default: no credential value appears anywhere in the IR or payload", () => {
  const out = importTraffic(har);
  const text = JSON.stringify(out);
  for (const f of FAKES) assert.ok(!text.includes(f), `leaked ${f}`);
  assert.ok(text.includes(REDACTED));
  assert.equal(out.payload.headers.Authorization, REDACTED);
  assert.equal(out.payload.headers.Cookie, REDACTED);
  assert.equal(out.payload.query.api_key, REDACTED);
  assert.equal(out.payload.query.verbose, "1");
  assert.equal(out.payload.headers.Accept, "application/json");
  compileGraph(out.graph);
});

test("HAR with includeCredentials: values may appear", () => {
  const out = importTraffic(har, { includeCredentials: true });
  const text = JSON.stringify(out);
  assert.ok(text.includes("Bearer secret-example"));
  assert.ok(text.includes("cookie-example"));
  assert.ok(text.includes("setcookie-example"));
  assert.ok(text.includes("password-example"));
  compileGraph(out.graph);
});

test("HAR selection yields a single-route graph and multi-route graph with 404 fallback", () => {
  const items = listItems(detect(har));
  assert.equal(items.length, 3);
  const one = importTraffic(har, { select: [items[1].id] });
  assert.deepEqual(one.graph.nodes.map((n) => n.type), ["ingress", "handler", "response"]);
  const all = importTraffic(har);
  assert.ok(all.graph.nodes.some((n) => n.type === "branch"));
  assert.ok(all.graph.edges.some((e) => e.to === "handler-404" && !e.when));
  assert.throws(() => importTraffic(har, { select: [] }), /at least one/);
});

test("OpenAPI YAML -> GraphIR compiles; default redaction applies", () => {
  const out = importTraffic(yaml);
  compileGraph(out.graph);
  assert.equal(out.items.length, 3);
  const text = JSON.stringify(out);
  assert.ok(!text.includes("apikey-example"));
  assert.ok(!text.includes("password-example"));
  assert.ok(text.includes("Rex"));
  const inc = JSON.stringify(importTraffic(yaml, { includeCredentials: true }));
  assert.ok(inc.includes("apikey-example"));
});

test("OpenAPI JSON form is accepted too", async () => {
  const { parse } = await import("yaml");
  const out = importTraffic(JSON.stringify(parse(yaml)));
  compileGraph(out.graph);
});

test("detect rejects unknown files", () => {
  assert.throws(() => detect('{"hello":1}'), /Unrecognized/);
});

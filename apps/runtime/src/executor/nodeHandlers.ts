import type { IRNode } from "@livewire/graph-ir";
import type { SandboxHandle } from "@livewire/sandbox";
import { safeFetch, type SafeFetchResponse } from "./ssrf.js";
import { renderDeep, renderString, type TemplateScope } from "./templating.js";
import type { RunControl } from "./control.js";
import { coerceParam } from "./params.js";
import {
  stateGet,
  stateSet,
  stateIncr,
  stateDelete,
  stateList,
  rowInsert,
  rowSelect,
  rowClear,
} from "../store/docState.js";

/** Hard cap for the `delay` node. Larger requests are clamped (and logged). */
export const MAX_DELAY_MS = 10_000;

export interface NodeContext {
  runId: string;
  /** Document the run belongs to; null when the run is not attached to a saved document. */
  docId: string | null;
  payload: unknown;
  params: Record<string, unknown>;
  sandbox: SandboxHandle;
  control: RunControl;
  log: (message: string, level?: "info" | "warn" | "error") => void;
  /** Decrypted document secrets (server-side only; empty when the feature is off or the run has no document). */
  secrets: ReadonlyMap<string, string>;
}

const SECRET_REF = /\{\{\s*secrets\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

/**
 * Substitute {{secrets.NAME}} in a header value. Secrets are accepted in headers only
 * (not url/body), and the substituted value is scrubbed from every emitted event.
 */
function injectSecrets(value: string, ctx: NodeContext): string {
  return value.replace(SECRET_REF, (_m, name: string) => {
    const v = ctx.secrets.get(name);
    if (v === undefined) {
      throw new Error(
        `secret "${name}" is not available (needs a saved document, LIVEWIRE_MASTER_KEY on the runtime, and a stored secret with that name)`
      );
    }
    return v;
  });
}

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function scopeOf(input: unknown, ctx: NodeContext, extra: TemplateScope = {}): TemplateScope {
  return { input, payload: ctx.payload, params: ctx.params, ...extra };
}

export type NodeHandler = (
  node: IRNode,
  input: unknown,
  ctx: NodeContext
) => Promise<unknown>;

// ---------------------------------------------------------------------------
// ingress — passes the trigger payload through, optionally enriches it
// ---------------------------------------------------------------------------
const ingressHandler: NodeHandler = async (_node, input, _ctx) => {
  return input;
};

// ---------------------------------------------------------------------------
// branch — passes value through; routing is handled by edge `when` evaluation
// ---------------------------------------------------------------------------
const branchHandler: NodeHandler = async (_node, input, _ctx) => {
  return input;
};

// ---------------------------------------------------------------------------
// handler / transform — applies a JS expression from config.transform
// ---------------------------------------------------------------------------
const handlerHandler: NodeHandler = async (node, input, ctx) => {
  const transform = node.config["transform"] as string | undefined;
  if (!transform || transform.trim() === "") return input;

  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function(
      "output",
      "payload",
      "params",
      `"use strict"; return (${transform});`
    );
    return fn(input, ctx.payload, ctx.params);
  } catch (err) {
    ctx.log(`handler transform error: ${String(err)}`, "warn");
    return input;
  }
};

// ---------------------------------------------------------------------------
// response — wraps output in a response envelope
// ---------------------------------------------------------------------------
const responseHandler: NodeHandler = async (node, input, _ctx) => {
  return {
    status: (node.config["statusCode"] as number | undefined) ?? 200,
    body: input,
  };
};

// ---------------------------------------------------------------------------
// code — executes config.code inside the sandbox (if available)
// ---------------------------------------------------------------------------
const codeHandler: NodeHandler = async (node, input, ctx) => {
  const code = node.config["code"] as string | undefined;
  if (!code || code.trim() === "") return input;

  if (!ctx.sandbox.available || !ctx.sandbox.exec) {
    ctx.log(
      "code node: sandbox unavailable, returning input unchanged",
      "warn"
    );
    return input;
  }

  // A failing snippet fails the node (node_failed); it is not swallowed.
  return await ctx.sandbox.exec(code, input);
};

// ---------------------------------------------------------------------------
// http_call — outbound HTTP via the runtime proxy (SSRF-guarded, see ssrf.ts)
// ---------------------------------------------------------------------------
interface HttpSpec {
  method?: unknown;
  url?: unknown;
  headers?: unknown;
  body?: unknown;
  timeoutMs?: unknown;
  failOnStatus?: unknown;
}

async function performHttp(spec: HttpSpec, scope: TemplateScope, ctx: NodeContext) {
  const rawUrl = typeof spec.url === "string" ? spec.url : "";
  if (!rawUrl.trim()) throw new Error("http: config.url is required");
  const url = String(renderString(rawUrl.trim(), scope, true));

  const headers: Record<string, string> = {};
  if (isObj(spec.headers)) {
    for (const [k, v] of Object.entries(spec.headers)) {
      const r = renderString(injectSecrets(String(v), ctx), scope);
      headers[k] = typeof r === "string" ? r : JSON.stringify(r);
    }
  }

  let body: string | undefined;
  if (spec.body !== undefined && spec.body !== null && spec.body !== "") {
    const rendered = renderDeep(spec.body, scope);
    if (typeof rendered === "string") body = rendered;
    else {
      body = JSON.stringify(rendered);
      if (!Object.keys(headers).some((h) => h.toLowerCase() === "content-type")) {
        headers["content-type"] = "application/json";
      }
    }
  }

  const method = String(spec.method ?? "GET").toUpperCase();
  const res: SafeFetchResponse = await safeFetch({
    method,
    url,
    headers,
    body: method === "GET" || method === "HEAD" ? undefined : body,
    timeoutMs: typeof spec.timeoutMs === "number" ? spec.timeoutMs : undefined,
    signal: ctx.control.signal,
  });
  ctx.log(`http ${method} ${res.url} -> ${res.status}${res.redirects ? ` (${res.redirects} redirect(s))` : ""}`);
  if (!res.ok && spec.failOnStatus !== false) {
    throw new Error(`HTTP ${res.status} from ${res.url}: ${res.bodyText.slice(0, 200)}`);
  }
  return {
    status: res.status,
    ok: res.ok,
    url: res.url,
    redirects: res.redirects,
    headers: res.headers,
    body: res.body,
  };
}

const httpCallHandler: NodeHandler = async (node, input, ctx) => {
  return performHttp(node.config as HttpSpec, scopeOf(input, ctx), ctx);
};

// ---------------------------------------------------------------------------
// delay — cooperative wait, hard-capped at MAX_DELAY_MS (clamped, logged)
// ---------------------------------------------------------------------------
const delayHandler: NodeHandler = async (node, input, ctx) => {
  const requested = Number(node.config["ms"] ?? 0);
  if (!Number.isFinite(requested) || requested < 0) {
    throw new Error(`delay: config.ms must be a non-negative number (got ${String(node.config["ms"])})`);
  }
  const ms = Math.min(requested, MAX_DELAY_MS);
  if (ms < requested) {
    ctx.log(`delay: ${requested}ms exceeds the ${MAX_DELAY_MS}ms cap; clamped to ${ms}ms`, "warn");
  }
  const t0 = Date.now();
  await ctx.control.sleep(ms);
  ctx.log(`delay: waited ${Date.now() - t0}ms (requested ${requested}ms, applied ${ms}ms)`);
  return input;
};

// ---------------------------------------------------------------------------
// join — input is assembled by the executor ({ [fromNodeId]: value }); pass through
// ---------------------------------------------------------------------------
const joinHandler: NodeHandler = async (_node, input) => input;

// ---------------------------------------------------------------------------
// state — per-document key/value, persisted in SQLite (document_state)
// ---------------------------------------------------------------------------
function requireDoc(ctx: NodeContext, what: string): string {
  if (!ctx.docId) {
    throw new Error(
      `${what} node needs a saved document: this run has no docId, so nothing is read or written. ` +
        `Save the graph (or pass docId to POST /runs) and run again.`
    );
  }
  return ctx.docId;
}

const stateHandler: NodeHandler = async (node, input, ctx) => {
  const docId = requireDoc(ctx, "state");
  const op = String(node.config["op"] ?? "get");
  const scope = scopeOf(input, ctx);
  if (op === "list") return { entries: await stateList(docId) };
  const keyRaw = renderString(String(node.config["key"] ?? ""), scope);
  const key = typeof keyRaw === "string" ? keyRaw.trim() : String(keyRaw ?? "").trim();
  if (!key) throw new Error("state: config.key is required");
  switch (op) {
    case "get":
      return { key, value: await stateGet(docId, key) };
    case "set": {
      const value = renderDeep(node.config["value"] ?? "{{input}}", scope);
      await stateSet(docId, key, value);
      return { key, value };
    }
    case "incr": {
      const by = Number(renderDeep(node.config["by"] ?? 1, scope));
      if (!Number.isFinite(by)) throw new Error("state: config.by must be a number");
      return { key, value: await stateIncr(docId, key, by) };
    }
    case "delete":
      return { key, deleted: await stateDelete(docId, key) };
    default:
      throw new Error(`state: unknown op "${op}" (get|set|incr|delete|list)`);
  }
};

// ---------------------------------------------------------------------------
// table — per-document rows, persisted in SQLite (document_rows)
// ---------------------------------------------------------------------------
const tableHandler: NodeHandler = async (node, input, ctx) => {
  const docId = requireDoc(ctx, "table");
  const op = String(node.config["op"] ?? "select");
  const scope = scopeOf(input, ctx);
  const table = String(renderString(String(node.config["table"] ?? ""), scope)).trim();
  if (!table) throw new Error("table: config.table is required");
  switch (op) {
    case "insert": {
      const row = renderDeep(node.config["row"] ?? "{{input}}", scope);
      const id = await rowInsert(docId, table, row);
      return { table, id, row };
    }
    case "select": {
      const where = renderDeep(node.config["where"], scope);
      const limit = Math.min(Math.max(Number(node.config["limit"] ?? 20) || 20, 1), 100);
      const rows = await rowSelect(docId, table, isObj(where) ? where : undefined, limit);
      return { table, count: rows.length, rows };
    }
    case "clear":
      return { table, deleted: await rowClear(docId, table) };
    default:
      throw new Error(`table: unknown op "${op}" (insert|select|clear)`);
  }
};

// ---------------------------------------------------------------------------
// param — canvas control (slider / switch / text); value comes from ctx.params
// ---------------------------------------------------------------------------
const paramHandler: NodeHandler = async (node, input, ctx) => {
  const name = String(node.config["name"] ?? "").trim();
  if (!name) return input;
  const value = Object.prototype.hasOwnProperty.call(ctx.params, name)
    ? ctx.params[name]
    : coerceParam(node.config, node.config["value"]);
  return isObj(input) ? { ...input, [name]: value } : { value: input, [name]: value };
};

// ---------------------------------------------------------------------------
// tool_call — declared HTTP tool (runtime proxy) or code tool (sandbox)
// ---------------------------------------------------------------------------
const toolCallHandler: NodeHandler = async (node, input, ctx) => {
  const tool = node.config["tool"];
  if (!isObj(tool)) throw new Error("tool_call: config.tool must be an object { name, kind, http | code }");
  const name = String(tool["name"] ?? "").trim();
  const kind = String(tool["kind"] ?? "");
  if (!name) throw new Error("tool_call: tool.name is required");

  const argsRaw = node.config["args"];
  const args = argsRaw === undefined || argsRaw === "" ? input : renderDeep(argsRaw, scopeOf(input, ctx));

  if (kind === "http") {
    const http = tool["http"];
    if (!isObj(http)) throw new Error(`tool_call "${name}": tool.http is required for kind "http"`);
    const result = await performHttp(http as HttpSpec, scopeOf(input, ctx, { args }), ctx);
    return { tool: name, kind, args, result };
  }
  if (kind === "code") {
    const code = typeof tool["code"] === "string" ? (tool["code"] as string) : "";
    if (!code.trim()) throw new Error(`tool_call "${name}": tool.code is required for kind "code"`);
    if (!ctx.sandbox.available || !ctx.sandbox.exec) {
      throw new Error(
        `tool_call "${name}": code tools run only in the Docker sandbox, which is unavailable (${ctx.sandbox.reason ?? "unknown"}). ` +
          `Nothing was executed on the host.`
      );
    }
    const result = await ctx.sandbox.exec(code, args);
    return { tool: name, kind, args, result };
  }
  throw new Error(`tool_call "${name}": tool.kind must be "http" or "code" (got "${kind}")`);
};

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

const handlers: Record<string, NodeHandler> = {
  ingress: ingressHandler,
  branch: branchHandler,
  handler: handlerHandler,
  transform: handlerHandler,
  response: responseHandler,
  code: codeHandler,
  machine_state: handlerHandler,
  http_call: httpCallHandler,
  delay: delayHandler,
  join: joinHandler,
  state: stateHandler,
  table: tableHandler,
  param: paramHandler,
  tool_call: toolCallHandler,
};

export function getNodeHandler(type: string): NodeHandler {
  return handlers[type] ?? handlerHandler; // unknown types treated as handler
}

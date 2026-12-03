import type { GraphIR, IREdge, IRNode } from "@livewire/graph-ir";
import type { TrafficItem } from "./types.js";

export interface BuiltImport {
  graph: GraphIR;
  /** Default trigger payload: the first selected request. */
  payload: Record<string, unknown>;
}

/** JS expression literal for a JSON value (safe inside `new Function`). */
function lit(v: unknown): string {
  return (JSON.stringify(v === undefined ? null : v) ?? "null")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function pathCondition(item: TrafficItem): string {
  if (item.pathTemplate && item.pathTemplate.includes("{")) {
    const src =
      "^" +
      item.pathTemplate
        .split(/\{[^}]+\}/)
        .map(escapeRe)
        .join("[^/]+") +
      "/?$";
    return `new RegExp(${lit(src)}).test(payload.path)`;
  }
  return `payload.path === ${lit(item.path)}`;
}

function requestPayload(item: TrafficItem): Record<string, unknown> {
  const p: Record<string, unknown> = {
    method: item.method,
    url: item.url,
    path: item.path,
    query: item.query,
    headers: item.requestHeaders,
  };
  if (item.requestBody !== undefined) p["body"] = item.requestBody;
  return p;
}

/**
 * Build a runnable Graph IR from selected traffic items.
 *
 *   one item:   ingress → handler(recorded response) → response
 *   many items: ingress → branch → [handler → response] per route, plus a 404 fallback
 *
 * Responses are replayed from the recorded or documented data. Nothing calls the
 * original server, so the graph runs inside the `--network none` sandbox setup.
 */
export function buildGraph(items: TrafficItem[], name = "Imported traffic"): BuiltImport {
  if (items.length === 0) throw new Error("Select at least one request or operation to import");
  const first = items[0]!;
  const nodes: IRNode[] = [];
  const edges: IREdge[] = [];
  let e = 0;
  const edge = (from: string, to: string, when?: string) => {
    const ed: IREdge = { id: `e${++e}`, from, to };
    if (when) ed.when = when;
    edges.push(ed);
  };

  nodes.push({
    id: "ingress-1",
    type: "ingress",
    config: {
      label: items.length === 1 ? `${first.method} ${first.path}` : `HTTP ingress (${items.length} routes)`,
      importName: name,
      method: first.method,
      url: first.url,
      headers: first.requestHeaders,
      body: first.requestBody ?? null,
    },
  });

  const handlerFor = (item: TrafficItem, n: number): string => {
    const hid = `handler-${n}`;
    const rid = `response-${n}`;
    nodes.push({
      id: hid,
      type: "handler",
      config: {
        label: `${item.method} ${item.pathTemplate ?? item.path}`,
        transform: lit(item.responseBody ?? null),
        recordedFrom: item.source,
        responseHeaders: item.responseHeaders,
      },
    });
    nodes.push({
      id: rid,
      type: "response",
      config: { label: `${item.status}`, statusCode: item.status },
    });
    edge(hid, rid);
    return hid;
  };

  if (items.length === 1) {
    edge("ingress-1", handlerFor(first, 1));
  } else {
    nodes.push({
      id: "branch-1",
      type: "branch",
      config: { label: "Route: method + path" },
    });
    edge("ingress-1", "branch-1");

    // First item per method+path is the default; later duplicates are chosen by payload.status.
    const seen = new Set<string>();
    const defaults: Array<[TrafficItem, number]> = [];
    const variants: Array<[TrafficItem, number]> = [];
    items.forEach((it, i) => {
      const key = `${it.method} ${it.pathTemplate ?? it.path}`;
      (seen.has(key) ? variants : defaults).push([it, i + 1]);
      seen.add(key);
    });
    for (const [it, n] of variants) {
      const hid = handlerFor(it, n);
      edge("branch-1", hid, `payload.method === ${lit(it.method)} && ${pathCondition(it)} && payload.status === ${it.status}`);
    }
    for (const [it, n] of defaults) {
      const hid = handlerFor(it, n);
      edge("branch-1", hid, `payload.method === ${lit(it.method)} && ${pathCondition(it)}`);
    }
    nodes.push({
      id: "handler-404",
      type: "handler",
      config: {
        label: "No imported route",
        transform: `({ error: "no imported route matches", method: payload.method, path: payload.path })`,
      },
    });
    nodes.push({ id: "response-404", type: "response", config: { label: "404", statusCode: 404 } });
    edge("branch-1", "handler-404"); // no `when`: fallback, listed last
    edge("handler-404", "response-404");
  }

  const graph: GraphIR = {
    version: 1,
    kind: "dag",
    entry: "ingress-1",
    nodes,
    edges,
    params: [
      { id: "p-method", name: "method", type: "string" },
      { id: "p-path", name: "path", type: "string" },
    ],
  };
  return { graph, payload: requestPayload(first) };
}

export { requestPayload };

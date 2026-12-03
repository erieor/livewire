import { harEntriesToItems, isHar, parseHar } from "./har.js";
import { isOpenApi, parseJsonOrYaml, parseOpenApi } from "./openapi.js";
import { buildGraph, requestPayload, type BuiltImport } from "./graph.js";
import type { ImportOptions, TrafficItem } from "./types.js";

export * from "./types.js";
export * from "./redact.js";
export { parseHar, harEntriesToItems, isHar, parseBody } from "./har.js";
export { parseOpenApi, isOpenApi, parseJsonOrYaml, sampleFromSchema } from "./openapi.js";
export { buildGraph, requestPayload, type BuiltImport } from "./graph.js";

export type DetectedKind = "har" | "openapi" | "graph";

export interface Detected {
  kind: DetectedKind;
  /** Parsed document (HAR / OpenAPI / Graph IR). */
  doc: unknown;
}

/** Parse text (JSON, or YAML for OpenAPI) and tell what it is. */
export function detect(text: string): Detected {
  let doc: unknown;
  try {
    doc = parseJsonOrYaml(text);
  } catch (err) {
    throw new Error(`Could not parse file as JSON or YAML: ${String(err)}`);
  }
  if (isHar(doc)) return { kind: "har", doc };
  if (isOpenApi(doc)) return { kind: "openapi", doc };
  // The extension saves `{ graph, payload }`; plain Graph IR is accepted as well.
  const wrapped = (doc as { graph?: unknown } | null)?.graph;
  if (wrapped && typeof wrapped === "object" && "nodes" in wrapped) return { kind: "graph", doc };
  const g = doc as { version?: unknown; nodes?: unknown; entry?: unknown } | null;
  if (g && g.version === 1 && Array.isArray(g.nodes) && typeof g.entry === "string") {
    return { kind: "graph", doc };
  }
  throw new Error("Unrecognized file: expected a HAR, an OpenAPI 3 document, or Livewire graph JSON");
}

/** Pull `{ graph, payload? }` out of a graph-kind document (wrapped or plain). */
export function unwrapGraphFile(doc: unknown): { graph: unknown; payload?: unknown } {
  const w = doc as { graph?: unknown; payload?: unknown } | null;
  if (w && w.graph && typeof w.graph === "object") return { graph: w.graph, payload: w.payload };
  return { graph: doc };
}

/** List the importable items of a HAR or OpenAPI document (redacted per options). */
export function listItems(detected: Detected, options?: ImportOptions): TrafficItem[] {
  if (detected.kind === "har") return parseHar(detected.doc, options);
  if (detected.kind === "openapi") return parseOpenApi(detected.doc, options);
  return [];
}

/**
 * One-call import: parse, select (ids; default all) and build a graph.
 * `includeCredentials` defaults to false.
 */
export function importTraffic(
  text: string,
  options?: ImportOptions & { select?: string[]; name?: string }
): BuiltImport & { items: TrafficItem[] } {
  const d = detect(text);
  if (d.kind === "graph") throw new Error("Graph JSON needs no conversion; load it directly");
  const all = listItems(d, options);
  const chosen = options?.select ? all.filter((i) => options.select!.includes(i.id)) : all;
  return { ...buildGraph(chosen, options?.name), items: chosen };
}

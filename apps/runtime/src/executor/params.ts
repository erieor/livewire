import type { GraphIR } from "@livewire/graph-ir";

export type ParamKind = "slider" | "switch" | "text";

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Coerce a raw value to what a param node declares. */
export function coerceParam(config: Record<string, unknown>, raw: unknown): unknown {
  const kind = (config["kind"] as ParamKind | undefined) ?? "text";
  if (kind === "slider") {
    const min = Number(config["min"] ?? 0);
    const max = Number(config["max"] ?? 100);
    let n = Number(raw);
    if (!Number.isFinite(n)) n = Number(config["value"] ?? min);
    if (!Number.isFinite(n)) n = min;
    return Math.min(Math.max(n, Math.min(min, max)), Math.max(min, max));
  }
  if (kind === "switch") return raw === true || raw === "true" || raw === 1;
  return String(raw ?? "").slice(0, 10_000);
}

/**
 * Effective params = defaults from the graph's `param` nodes (config.value),
 * overridden by explicitly supplied values, each coerced to the declared kind.
 * Values for names with no param node are ignored.
 */
export function resolveParams(graph: GraphIR, supplied: unknown): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const given = isObj(supplied) ? supplied : {};
  for (const n of graph.nodes) {
    if (n.type !== "param") continue;
    const name = String(n.config["name"] ?? "").trim();
    if (!name) continue;
    const raw = Object.prototype.hasOwnProperty.call(given, name) ? given[name] : n.config["value"];
    out[name] = coerceParam(n.config, raw);
  }
  return out;
}

/** Merge params into the trigger payload as `payload.params` (only when any exist). */
export function mergeParamsIntoPayload(payload: unknown, params: Record<string, unknown>): unknown {
  if (Object.keys(params).length === 0) return payload;
  if (isObj(payload)) return { ...payload, params };
  return { value: payload, params };
}

/** Studio-side catalog: palette entries, default configs, and config field specs. */

export type FieldKind = "text" | "number" | "select" | "textarea" | "json" | "checkbox";

export interface FieldSpec {
  /** Dot path into node config; `tool.http.url` writes nested objects. */
  path: string;
  label: string;
  kind: FieldKind;
  options?: string[];
  placeholder?: string;
  help?: string;
  /** Show only when another field has one of these values. */
  when?: { path: string; in: string[] };
}

export interface CatalogEntry {
  type: string;
  label: string;
  icon: string;
  color: string;
  group: "Core" | "I/O" | "Flow" | "Data" | "Controls";
  defaults: Record<string, unknown>;
  fields: FieldSpec[];
}

const HTTP_FIELDS = (prefix: string): FieldSpec[] => [
  { path: `${prefix}method`, label: "Method", kind: "select", options: ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] },
  { path: `${prefix}url`, label: "URL", kind: "text", placeholder: "https://example.com/items/{{input.id}}", help: "Runtime-side request. {{payload.x}} {{input.x}} {{params.x}} substitution; private/loopback/metadata hosts are blocked." },
  { path: `${prefix}headers`, label: "Headers (JSON)", kind: "json", placeholder: '{ "accept": "application/json" }' },
  { path: `${prefix}body`, label: "Body", kind: "textarea", placeholder: '{"q":"{{input.q}}"}  (JSON object or text)' },
  { path: `${prefix}timeoutMs`, label: "Timeout ms (max 15000)", kind: "number" },
];

export const CATALOG: CatalogEntry[] = [
  { type: "ingress", label: "HTTP Ingress", icon: "→", color: "border-blue-500 text-blue-400", group: "Core", defaults: { label: "HTTP Request" }, fields: [] },
  { type: "branch", label: "Branch", icon: "⑂", color: "border-purple-500 text-purple-400", group: "Core", defaults: { label: "Branch" }, fields: [] },
  {
    type: "handler", label: "Handler", icon: "⚙", color: "border-zinc-400 text-zinc-300", group: "Core",
    defaults: { label: "Handler", transform: "{ ...output }" },
    fields: [{ path: "transform", label: "Transform (JS expression)", kind: "textarea", help: "Variables: output, payload, params" }],
  },
  {
    type: "response", label: "Response", icon: "←", color: "border-teal-500 text-teal-400", group: "Core",
    defaults: { label: "Response", statusCode: 200 },
    fields: [{ path: "statusCode", label: "Status code", kind: "number" }],
  },
  {
    type: "code", label: "Code (sandbox)", icon: "</>", color: "border-yellow-500 text-yellow-400", group: "Core",
    defaults: { label: "Code", code: "return input;" },
    fields: [{ path: "code", label: "Code (function body, use `return`)", kind: "textarea", help: "Runs in the per-run Docker sandbox with `input`." }],
  },
  {
    type: "http_call", label: "HTTP Call", icon: "⇄", color: "border-sky-500 text-sky-400", group: "I/O",
    defaults: { label: "HTTP Call", method: "GET", url: "https://example.com/", headers: {}, timeoutMs: 8000 },
    fields: [
      ...HTTP_FIELDS(""),
      { path: "failOnStatus", label: "Fail node on HTTP status ≥ 400", kind: "checkbox" },
    ],
  },
  {
    type: "tool_call", label: "Tool Call", icon: "🛠", color: "border-amber-500 text-amber-400", group: "I/O",
    defaults: { label: "Tool Call", tool: { name: "my_tool", kind: "code", code: "return { echoed: input };" }, args: "" },
    fields: [
      { path: "tool.name", label: "Tool name", kind: "text" },
      { path: "tool.kind", label: "Tool kind", kind: "select", options: ["code", "http"] },
      { path: "tool.code", label: "Code (sandbox; `input` = args)", kind: "textarea", when: { path: "tool.kind", in: ["code"] } },
      ...HTTP_FIELDS("tool.http.").map((f) => ({ ...f, when: { path: "tool.kind", in: ["http"] } })),
      { path: "args", label: "Args (JSON, default: node input)", kind: "json", placeholder: '{ "n": "{{payload.n}}" }' },
    ],
  },
  {
    type: "delay", label: "Delay", icon: "⏱", color: "border-orange-500 text-orange-400", group: "Flow",
    defaults: { label: "Delay", ms: 500 },
    fields: [{ path: "ms", label: "Wait (ms, max 10000)", kind: "number", help: "Larger values are clamped to 10000. Pausing freezes the wait." }],
  },
  {
    type: "join", label: "Join", icon: "⋈", color: "border-fuchsia-500 text-fuchsia-400", group: "Flow",
    defaults: { label: "Join", mode: "all" },
    fields: [{ path: "mode", label: "Mode", kind: "select", options: ["all", "settled"], help: "all: every incoming edge must fire. settled: wait for all to resolve, continue if ≥1 fired." }],
  },
  {
    type: "machine_state", label: "Machine State", icon: "◉", color: "border-lime-500 text-lime-400", group: "Flow",
    defaults: { label: "State", transform: "{ ...output }" },
    fields: [
      { path: "transform", label: "On enter (JS expression)", kind: "textarea", help: "Used when graph mode is State machine. Variables: output, payload, params." },
      { path: "final", label: "Final state", kind: "checkbox" },
      { path: "maxHops", label: "Max hops (entry state only, ≤1000)", kind: "number" },
    ],
  },
  {
    type: "state", label: "State (KV)", icon: "🗄", color: "border-indigo-500 text-indigo-400", group: "Data",
    defaults: { label: "State", op: "incr", key: "counter", by: 1 },
    fields: [
      { path: "op", label: "Operation", kind: "select", options: ["get", "set", "incr", "delete", "list"] },
      { path: "key", label: "Key", kind: "text", when: { path: "op", in: ["get", "set", "incr", "delete"] } },
      { path: "value", label: "Value (JSON or {{template}})", kind: "json", when: { path: "op", in: ["set"] } },
      { path: "by", label: "Increment by", kind: "number", when: { path: "op", in: ["incr"] } },
    ],
  },
  {
    type: "table", label: "Table (rows)", icon: "▤", color: "border-cyan-500 text-cyan-400", group: "Data",
    defaults: { label: "Table", op: "insert", table: "events", row: "{{input}}" },
    fields: [
      { path: "op", label: "Operation", kind: "select", options: ["insert", "select", "clear"] },
      { path: "table", label: "Table name", kind: "text" },
      { path: "row", label: "Row (JSON or {{template}})", kind: "json", when: { path: "op", in: ["insert"] } },
      { path: "where", label: "Where (JSON equality)", kind: "json", when: { path: "op", in: ["select"] } },
      { path: "limit", label: "Limit (≤100)", kind: "number", when: { path: "op", in: ["select"] } },
    ],
  },
  {
    type: "param", label: "Param Control", icon: "🎚", color: "border-rose-500 text-rose-400", group: "Controls",
    defaults: { label: "Param", kind: "slider", name: "level", min: 0, max: 10, step: 1, value: 5 },
    fields: [
      { path: "name", label: "Name (key in params)", kind: "text" },
      { path: "kind", label: "Control", kind: "select", options: ["slider", "switch", "text"] },
      { path: "min", label: "Min", kind: "number", when: { path: "kind", in: ["slider"] } },
      { path: "max", label: "Max", kind: "number", when: { path: "kind", in: ["slider"] } },
      { path: "step", label: "Step", kind: "number", when: { path: "kind", in: ["slider"] } },
    ],
  },
];

export const CATALOG_BY_TYPE: Record<string, CatalogEntry> = Object.fromEntries(CATALOG.map((c) => [c.type, c]));

// ---------------------------------------------------------------------------
// Path helpers
// ---------------------------------------------------------------------------

export function getPath(obj: Record<string, unknown>, path: string): unknown {
  let cur: unknown = obj;
  for (const k of path.split(".")) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

export function setPath(obj: Record<string, unknown>, path: string, value: unknown): Record<string, unknown> {
  const [head, ...rest] = path.split(".");
  const key = head as string;
  const next = { ...obj };
  if (rest.length === 0) {
    if (value === undefined) delete next[key];
    else next[key] = value;
    return next;
  }
  const child = typeof obj[key] === "object" && obj[key] !== null ? (obj[key] as Record<string, unknown>) : {};
  next[key] = setPath(child, rest.join("."), value);
  return next;
}

/** Param controls on the canvas -> `params` object sent with Play. */
export function collectParams(
  nodes: Array<{ data: unknown }>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const n of nodes) {
    const d = n.data as Record<string, unknown>;
    if (d["nodeType"] !== "param") continue;
    const cfg = (d["config"] ?? {}) as Record<string, unknown>;
    const name = String(cfg["name"] ?? "").trim();
    if (name) out[name] = cfg["value"];
  }
  return out;
}

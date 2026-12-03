/**
 * Safe `{{path}}` substitution for node config strings. No code is evaluated.
 *
 * Roots: input, payload, params, args (tool args), state is NOT a root.
 * Paths: dot / [index] access, e.g. {{payload.user.id}}, {{input.items[0].name}}.
 *
 * - A string that is exactly one template ("{{input.n}}") resolves to the raw
 *   JSON value (number, object, ...).
 * - Templates embedded in longer strings are stringified (objects as JSON).
 * - In URLs (`urlMode`), embedded values are encodeURIComponent'd; a URL that is
 *   exactly one template is used as-is.
 * - Missing paths resolve to "" inside strings and undefined for whole-value templates.
 */

export type TemplateScope = Record<string, unknown>;

const WHOLE = /^\s*\{\{\s*([^{}]+?)\s*\}\}\s*$/;
const ANY = /\{\{\s*([^{}]+?)\s*\}\}/g;

function lookup(path: string, scope: TemplateScope): unknown {
  const parts = path.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
  let cur: unknown = scope;
  for (const p of parts) {
    if (p === "__proto__" || p === "constructor" || p === "prototype") return undefined;
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  return cur;
}

export function renderString(s: string, scope: TemplateScope, urlMode = false): unknown {
  const whole = s.match(WHOLE);
  if (whole) {
    const v = lookup(whole[1]!, scope);
    // A fully templated URL is used as-is (the SSRF guard still checks it).
    return urlMode ? (v === undefined || v === null ? "" : String(v)) : v;
  }
  return s.replace(ANY, (_m, path: string) => {
    const v = lookup(path, scope);
    const str = v === undefined || v === null ? "" : typeof v === "string" ? v : JSON.stringify(v);
    return urlMode ? encodeURIComponent(str) : str;
  });
}

export function renderDeep(value: unknown, scope: TemplateScope): unknown {
  if (typeof value === "string") return renderString(value, scope);
  if (Array.isArray(value)) return value.map((v) => renderDeep(v, scope));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = renderDeep(v, scope);
    return out;
  }
  return value;
}

/** Marker that replaces every credential-looking value unless the user opts in. */
export const REDACTED = "[REDACTED]";

const EXACT_SENSITIVE = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-csrf-token",
  "x-xsrf-token",
]);

const SENSITIVE_PATTERN =
  /(api[-_]?key|apikey|token|secret|passw(or)?d|passwd|bearer|credential|session|signature|private[-_]?key|auth)/i;

/** True when a header, query, form or JSON key name looks like a credential. */
export function isSensitiveName(name: string): boolean {
  const n = name.trim().toLowerCase();
  if (EXACT_SENSITIVE.has(n)) return true;
  return SENSITIVE_PATTERN.test(n);
}

const BEARER_IN_TEXT = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{4,}/gi;

/** Redact a free-text value: `Bearer xyz` and `Basic xyz` tokens. */
export function redactText(text: string): string {
  return text.replace(BEARER_IN_TEXT, (_m, scheme: string) => `${scheme} ${REDACTED}`);
}

export interface RedactOptions {
  includeCredentials: boolean;
}

/** Redact headers (`name -> value`). Names are kept so the shape stays readable. */
export function redactHeaders(
  headers: Record<string, string>,
  opts: RedactOptions
): Record<string, string> {
  if (opts.includeCredentials) return { ...headers };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) {
    out[k] = isSensitiveName(k) ? REDACTED : redactText(v);
  }
  return out;
}

/** Redact query values. */
export function redactQuery(
  query: Record<string, string>,
  opts: RedactOptions
): Record<string, string> {
  return redactHeaders(query, opts);
}

/** Redact `user:pass@` userinfo and sensitive query values inside a URL string. */
export function redactUrl(url: string, opts: RedactOptions): string {
  if (opts.includeCredentials) return url;
  const q = url.indexOf("?");
  const hashAt = url.indexOf("#");
  let head = q >= 0 ? url.slice(0, q) : hashAt >= 0 ? url.slice(0, hashAt) : url;
  head = head.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/@]*@/i, `$1${REDACTED}@`);
  let tail = "";
  if (q >= 0) {
    const end = hashAt > q ? hashAt : url.length;
    const parts = url
      .slice(q + 1, end)
      .split("&")
      .filter((p) => p !== "")
      .map((p) => {
        const eq = p.indexOf("=");
        if (eq < 0) return p;
        const key = p.slice(0, eq);
        let decoded = key;
        try {
          decoded = decodeURIComponent(key.replace(/\+/g, " "));
        } catch {
          /* keep raw key */
        }
        return isSensitiveName(decoded) ? `${key}=${REDACTED}` : redactText(p);
      });
    tail = parts.length ? `?${parts.join("&")}` : "";
  }
  return head + tail;
}

/** Deep-redact a parsed JSON value by key name and bearer text. */
export function redactValue(value: unknown, opts: RedactOptions): unknown {
  if (opts.includeCredentials) return value;
  if (typeof value === "string") return redactText(value);
  if (Array.isArray(value)) return value.map((v) => redactValue(v, opts));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = isSensitiveName(k) && v !== null ? REDACTED : redactValue(v, opts);
    }
    return out;
  }
  return value;
}

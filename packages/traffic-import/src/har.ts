import {
  redactHeaders,
  redactQuery,
  redactUrl,
  redactValue,
  redactText,
  isSensitiveName,
  REDACTED,
} from "./redact.js";
import { resolveOptions, type ImportOptions, type TrafficItem } from "./types.js";

interface HarNameValue {
  name: string;
  value: string;
}
interface HarEntry {
  request?: {
    method?: string;
    url?: string;
    headers?: HarNameValue[];
    queryString?: HarNameValue[];
    postData?: { mimeType?: string; text?: string; params?: HarNameValue[] };
  };
  response?: {
    status?: number;
    headers?: HarNameValue[];
    content?: { mimeType?: string; text?: string; encoding?: string };
  };
}

export function isHar(doc: unknown): boolean {
  const log = (doc as { log?: { entries?: unknown } } | null)?.log;
  return !!log && Array.isArray(log.entries);
}

function toRecord(list: HarNameValue[] | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const h of list ?? []) {
    if (h && typeof h.name === "string") out[h.name] = String(h.value ?? "");
  }
  return out;
}

/** Decode and parse a body. JSON bodies become values; everything else stays text. */
export function parseBody(
  text: string | undefined,
  mime: string | undefined,
  encoding: string | undefined,
  includeCredentials: boolean,
  maxChars: number
): unknown {
  if (text === undefined || text === "") return undefined;
  let raw = text;
  if (encoding === "base64") {
    try {
      const bin = atob(text);
      raw = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } catch {
      return "[binary body omitted]";
    }
  }
  if (raw.length > maxChars) return `[body omitted: ${raw.length} chars]`;
  const m = (mime ?? "").toLowerCase();
  const opts = { includeCredentials };
  if (m.includes("json") || /^\s*[[{]/.test(raw)) {
    try {
      return redactValue(JSON.parse(raw), opts);
    } catch {
      /* fall through to text */
    }
  }
  if (m.includes("x-www-form-urlencoded")) {
    const out: Record<string, string> = {};
    for (const [k, v] of new URLSearchParams(raw)) {
      out[k] = !includeCredentials && isSensitiveName(k) ? REDACTED : v;
    }
    return out;
  }
  return includeCredentials ? raw : redactText(raw);
}

/** Convert HAR entries (or live `chrome.devtools.network` entries) to TrafficItems. */
export function parseHar(doc: unknown, options?: ImportOptions): TrafficItem[] {
  if (!isHar(doc)) throw new Error("Not a HAR document: missing log.entries");
  const o = resolveOptions(options);
  const entries = (doc as { log: { entries: HarEntry[] } }).log.entries;
  return harEntriesToItems(entries, options);
}

export function harEntriesToItems(
  entries: unknown[],
  options?: ImportOptions
): TrafficItem[] {
  const o = resolveOptions(options);
  const opts = { includeCredentials: o.includeCredentials };
  const items: TrafficItem[] = [];
  (entries as HarEntry[]).forEach((e, idx) => {
    const req = e.request;
    if (!req?.url) return;
    const method = (req.method ?? "GET").toUpperCase();
    let path = "/";
    let query: Record<string, string> = {};
    try {
      const u = new URL(req.url);
      path = u.pathname || "/";
      query = Object.fromEntries(u.searchParams.entries());
    } catch {
      path = req.url.split("?")[0] ?? "/";
    }
    if (req.queryString?.length) query = toRecord(req.queryString);
    const res = e.response;
    const status = typeof res?.status === "number" && res.status > 0 ? res.status : 200;
    const requestBody = req.postData
      ? req.postData.text !== undefined
        ? parseBody(req.postData.text, req.postData.mimeType, undefined, o.includeCredentials, o.maxBodyChars)
        : req.postData.params
        ? redactValue(toRecord(req.postData.params), opts)
        : undefined
      : undefined;
    const item: TrafficItem = {
      id: `#${idx} ${method} ${path}`,
      source: "har",
      method,
      url: redactUrl(req.url, opts),
      path,
      query: redactQuery(query, opts),
      requestHeaders: redactHeaders(toRecord(req.headers), opts),
      status,
      responseHeaders: redactHeaders(toRecord(res?.headers), opts),
      summary: `${method} ${path} → ${status}`,
    };
    if (requestBody !== undefined) item.requestBody = requestBody;
    const rb = parseBody(
      res?.content?.text,
      res?.content?.mimeType,
      res?.content?.encoding,
      o.includeCredentials,
      o.maxBodyChars
    );
    if (rb !== undefined) item.responseBody = rb;
    items.push(item);
  });
  return items;
}

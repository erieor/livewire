/**
 * SSRF guard + outbound HTTP proxy used by `http_call` and HTTP `tool_call`.
 *
 * Outbound HTTP is performed ONLY by the runtime process (never the sandbox,
 * never the browser). Every hop (initial request and each redirect):
 *   1. is limited to http/https, no URL credentials;
 *   2. has its hostname checked against blocked names;
 *   3. is resolved via DNS, and EVERY resolved address is checked;
 *   4. is connected to using a `lookup` hook that re-validates the address the
 *      socket actually uses (anti DNS-rebinding: no second, unchecked lookup).
 */

import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net from "node:net";

export const HTTP_LIMITS = {
  maxRedirects: 3,
  defaultTimeoutMs: 8_000,
  maxTimeoutMs: 15_000,
  maxResponseBytes: 1_048_576, // 1 MiB
  maxRequestBodyBytes: 262_144, // 256 KiB
} as const;

export class SsrfError extends Error {
  readonly code = "SSRF_BLOCKED";
  constructor(message: string) {
    super(message);
    this.name = "SsrfError";
  }
}

// ---------------------------------------------------------------------------
// Address classification
// ---------------------------------------------------------------------------

function ipv4ToInt(ip: string): number {
  const p = ip.split(".").map(Number);
  return ((p[0]! << 24) | (p[1]! << 16) | (p[2]! << 8) | p[3]!) >>> 0;
}

const V4_BLOCKS: Array<[string, number, string]> = [
  ["0.0.0.0", 8, "unspecified/this-network"],
  ["10.0.0.0", 8, "private (10/8)"],
  ["100.64.0.0", 10, "carrier-grade NAT"],
  ["127.0.0.0", 8, "loopback"],
  ["169.254.0.0", 16, "link-local / cloud metadata"],
  ["172.16.0.0", 12, "private (172.16/12)"],
  ["192.0.0.0", 24, "IETF protocol assignments"],
  ["192.168.0.0", 16, "private (192.168/16)"],
  ["198.18.0.0", 15, "benchmarking"],
  ["224.0.0.0", 4, "multicast"],
  ["240.0.0.0", 4, "reserved"],
];

/** Returns a reason string if the IP must not be contacted, else null. */
export function blockedIpReason(ip: string): string | null {
  const family = net.isIP(ip);
  if (family === 4) {
    const n = ipv4ToInt(ip);
    for (const [base, bits, reason] of V4_BLOCKS) {
      // Operator opt-in for environments whose DNS returns "fake-IP" answers in
      // 198.18.0.0/15 (some egress proxies/VPNs). Only that range is affected;
      // loopback, private, link-local and metadata ranges stay blocked.
      if (base === "198.18.0.0" && process.env["LIVEWIRE_HTTP_ALLOW_FAKEIP"] === "1") continue;
      const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
      if ((n & mask) === (ipv4ToInt(base) & mask)) return reason;
    }
    return null;
  }
  if (family === 6) {
    const lower = ip.toLowerCase();
    // IPv4-mapped (::ffff:a.b.c.d or ::ffff:hhhh:hhhh) and IPv4-compatible
    const dotted = lower.match(/^(?:::ffff:|::)(\d+\.\d+\.\d+\.\d+)$/);
    if (dotted) return blockedIpReason(dotted[1]!) ?? "IPv4-mapped IPv6";
    const hex = lower.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hex) {
      const hi = parseInt(hex[1]!, 16);
      const lo = parseInt(hex[2]!, 16);
      const v4 = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
      return blockedIpReason(v4) ?? "IPv4-mapped IPv6";
    }
    if (lower === "::" || lower === "::1") return "unspecified/loopback";
    const first = parseInt(lower.split(":")[0] || "0", 16);
    if ((first & 0xfe00) === 0xfc00) return "unique-local (fc00::/7, includes fd00:ec2::254 metadata)";
    if ((first & 0xffc0) === 0xfe80) return "link-local (fe80::/10)";
    if ((first & 0xff00) === 0xff00) return "multicast";
    if (lower.startsWith("64:ff9b:")) return "NAT64";
    return null;
  }
  return "not an IP address";
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "metadata",
  "metadata.google.internal",
  "instance-data",
  "instance-data.ec2.internal",
  "metadata.azure.com",
  "kubernetes.default.svc",
]);

function blockedHostnameReason(host: string): string | null {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (BLOCKED_HOSTNAMES.has(h)) return "blocked hostname";
  if (h.endsWith(".localhost") || h.endsWith(".internal") || h.endsWith(".local") || h.endsWith(".localdomain")) {
    return "internal-only hostname suffix";
  }
  return null;
}

// ---------------------------------------------------------------------------
// URL + DNS checks
// ---------------------------------------------------------------------------

export function parseOutboundUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`invalid URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SsrfError(`scheme "${url.protocol}" is not allowed (http/https only)`);
  }
  if (url.username || url.password) {
    throw new SsrfError("credentials embedded in the URL are not allowed; use headers");
  }
  return url;
}

/**
 * Validates a URL: scheme, hostname, and all DNS-resolved addresses.
 * Throws SsrfError when blocked. Returns the validated addresses.
 */
export async function assertUrlAllowed(url: URL): Promise<string[]> {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const nameReason = blockedHostnameReason(host);
  if (nameReason) throw new SsrfError(`host "${host}" blocked: ${nameReason}`);

  if (net.isIP(host)) {
    const reason = blockedIpReason(host);
    if (reason) throw new SsrfError(`address ${host} blocked: ${reason}`);
    return [host];
  }

  let addrs: dns.LookupAddress[];
  try {
    addrs = await dns.promises.lookup(host, { all: true, verbatim: true });
  } catch (err) {
    throw new Error(`DNS lookup failed for ${host}: ${(err as Error).message}`);
  }
  if (addrs.length === 0) throw new Error(`DNS returned no addresses for ${host}`);
  for (const a of addrs) {
    const reason = blockedIpReason(a.address);
    if (reason) {
      throw new SsrfError(`host "${host}" resolves to ${a.address}, blocked: ${reason}`);
    }
  }
  return addrs.map((a) => a.address);
}

/** `lookup` used by the socket: re-validates at connect time (anti-rebinding). */
function guardedLookup(
  hostname: string,
  options: dns.LookupOptions,
  callback: (err: NodeJS.ErrnoException | null, address: string | dns.LookupAddress[], family?: number) => void
): void {
  dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addrs) => {
    if (err) return callback(err, "", 0);
    const list = addrs as dns.LookupAddress[];
    for (const a of list) {
      const reason = blockedIpReason(a.address);
      if (reason) {
        return callback(
          new SsrfError(`host "${hostname}" resolved to ${a.address} at connect time, blocked: ${reason}`),
          "",
          0
        );
      }
    }
    if (options.all) return callback(null, list);
    const first = list[0]!;
    callback(null, first.address, first.family);
  });
}

// ---------------------------------------------------------------------------
// safeFetch
// ---------------------------------------------------------------------------

export interface SafeFetchRequest {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface SafeFetchResponse {
  status: number;
  ok: boolean;
  url: string;
  redirects: number;
  headers: Record<string, string>;
  body: unknown;
  bodyText: string;
}

const ALLOWED_METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"]);
const STRIP_REQUEST_HEADERS = new Set(["host", "content-length", "connection", "transfer-encoding"]);
const SENSITIVE_ON_CROSS_ORIGIN = ["authorization", "cookie", "proxy-authorization"];

function once(
  url: URL,
  method: string,
  headers: Record<string, string>,
  body: string | undefined,
  timeoutMs: number,
  signal?: AbortSignal
): Promise<{ status: number; headers: http.IncomingHttpHeaders; text: string }> {
  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    const req = mod.request(
      url,
      { method, headers, lookup: guardedLookup as unknown as net.LookupFunction, timeout: timeoutMs },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > HTTP_LIMITS.maxResponseBytes) {
            req.destroy(new Error(`response exceeds ${HTTP_LIMITS.maxResponseBytes} bytes`));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") })
        );
        res.on("error", reject);
      }
    );
    const timer = setTimeout(() => req.destroy(new Error(`request timed out after ${timeoutMs}ms`)), timeoutMs);
    req.on("timeout", () => req.destroy(new Error(`request timed out after ${timeoutMs}ms`)));
    req.on("close", () => clearTimeout(timer));
    req.on("error", reject);
    const onAbort = () => req.destroy(new Error("request aborted (run cancelled)"));
    if (signal) {
      if (signal.aborted) return onAbort();
      signal.addEventListener("abort", onAbort, { once: true });
    }
    if (body !== undefined) req.write(body);
    req.end();
  });
}

export async function safeFetch(input: SafeFetchRequest): Promise<SafeFetchResponse> {
  const method = (input.method ?? "GET").toUpperCase();
  if (!ALLOWED_METHODS.has(method)) throw new Error(`method "${method}" is not allowed`);
  const timeoutMs = Math.min(
    Math.max(Number(input.timeoutMs ?? HTTP_LIMITS.defaultTimeoutMs) || HTTP_LIMITS.defaultTimeoutMs, 100),
    HTTP_LIMITS.maxTimeoutMs
  );
  if (input.body !== undefined && Buffer.byteLength(input.body) > HTTP_LIMITS.maxRequestBodyBytes) {
    throw new Error(`request body exceeds ${HTTP_LIMITS.maxRequestBodyBytes} bytes`);
  }

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) {
    if (!STRIP_REQUEST_HEADERS.has(k.toLowerCase())) headers[k] = String(v);
  }
  if (!Object.keys(headers).some((k) => k.toLowerCase() === "user-agent")) headers["user-agent"] = "livewire-runtime/1";

  const deadline = Date.now() + timeoutMs;
  let url = parseOutboundUrl(input.url);
  let curMethod = method;
  let curBody = input.body;
  let redirects = 0;

  for (;;) {
    await assertUrlAllowed(url); // explicit pre-check for every hop
    const remaining = Math.max(deadline - Date.now(), 1);
    const reqHeaders = { ...headers };
    if (curBody !== undefined) reqHeaders["content-length"] = String(Buffer.byteLength(curBody));
    const res = await once(url, curMethod, reqHeaders, curBody, remaining, input.signal);

    const location = res.headers["location"];
    if ([301, 302, 303, 307, 308].includes(res.status) && typeof location === "string") {
      if (redirects >= HTTP_LIMITS.maxRedirects) {
        throw new Error(`too many redirects (limit ${HTTP_LIMITS.maxRedirects})`);
      }
      redirects++;
      const next = parseOutboundUrl(new URL(location, url).toString());
      if (next.origin !== url.origin) {
        for (const k of Object.keys(headers)) {
          if (SENSITIVE_ON_CROSS_ORIGIN.includes(k.toLowerCase())) delete headers[k];
        }
      }
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && curMethod === "POST")) {
        curMethod = curMethod === "HEAD" ? "HEAD" : "GET";
        curBody = undefined;
      }
      url = next;
      continue;
    }

    const outHeaders: Record<string, string> = {};
    for (const [k, v] of Object.entries(res.headers)) {
      if (k === "set-cookie") continue;
      outHeaders[k] = Array.isArray(v) ? v.join(", ") : String(v ?? "");
    }
    let parsed: unknown = res.text;
    if ((outHeaders["content-type"] ?? "").includes("json")) {
      try {
        parsed = JSON.parse(res.text);
      } catch {
        parsed = res.text;
      }
    }
    return {
      status: res.status,
      ok: res.status >= 200 && res.status < 300,
      url: url.toString(),
      redirects,
      headers: outHeaders,
      body: parsed,
      bodyText: res.text,
    };
  }
}

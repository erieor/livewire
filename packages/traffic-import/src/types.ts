/** One observed or documented HTTP exchange, already redacted per ImportOptions. */
export interface TrafficItem {
  /** Stable selection id, e.g. "GET /users/{id}" or "#3 GET /users". */
  id: string;
  source: "har" | "openapi" | "capture";
  method: string;
  /** Full URL (redacted unless includeCredentials). */
  url: string;
  /** Concrete path used for matching at run time. */
  path: string;
  /** OpenAPI template path (e.g. "/users/{id}"), when the source is a document. */
  pathTemplate?: string;
  query: Record<string, string>;
  requestHeaders: Record<string, string>;
  requestBody?: unknown;
  status: number;
  responseHeaders: Record<string, string>;
  responseBody?: unknown;
  /** Short label for selection lists. */
  summary: string;
}

export interface ImportOptions {
  /** Default false: credential-looking values become "[REDACTED]". */
  includeCredentials?: boolean;
  /** Bodies larger than this many characters are replaced by a note. Default 100000. */
  maxBodyChars?: number;
}

export interface ResolvedOptions {
  includeCredentials: boolean;
  maxBodyChars: number;
}

export function resolveOptions(o?: ImportOptions): ResolvedOptions {
  return {
    includeCredentials: o?.includeCredentials === true,
    maxBodyChars: o?.maxBodyChars ?? 100_000,
  };
}

import { parse as parseYaml } from "yaml";
import { redactHeaders, redactQuery, redactUrl, redactValue } from "./redact.js";
import { resolveOptions, type ImportOptions, type TrafficItem } from "./types.js";

type Obj = Record<string, unknown>;
const METHODS = ["get", "put", "post", "delete", "options", "head", "patch"];

export function isOpenApi(doc: unknown): boolean {
  const v = (doc as Obj | null)?.["openapi"];
  return typeof v === "string" && v.startsWith("3.");
}

/** Parse JSON or YAML text into a value. */
export function parseJsonOrYaml(text: string): unknown {
  const t = text.trim();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      return JSON.parse(t);
    } catch {
      /* try YAML (a superset) */
    }
  }
  return parseYaml(text);
}

function isObj(v: unknown): v is Obj {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function deref(root: Obj, node: unknown, depth = 0): unknown {
  if (!isObj(node) || depth > 8) return node;
  const ref = node["$ref"];
  if (typeof ref === "string" && ref.startsWith("#/")) {
    let cur: unknown = root;
    for (const seg of ref.slice(2).split("/")) {
      cur = isObj(cur) ? cur[seg.replace(/~1/g, "/").replace(/~0/g, "~")] : undefined;
    }
    return deref(root, cur, depth + 1);
  }
  return node;
}

/** Build an example value from a (possibly $ref'd) schema. */
export function sampleFromSchema(root: Obj, schemaIn: unknown, depth = 0): unknown {
  const schema = deref(root, schemaIn);
  if (!isObj(schema) || depth > 6) return null;
  if ("example" in schema) return schema["example"];
  if ("default" in schema) return schema["default"];
  if (Array.isArray(schema["enum"]) && schema["enum"].length) return schema["enum"][0];
  if (Array.isArray(schema["allOf"])) {
    const merged: Obj = {};
    for (const part of schema["allOf"]) {
      const s = sampleFromSchema(root, part, depth + 1);
      if (isObj(s)) Object.assign(merged, s);
    }
    return merged;
  }
  for (const k of ["oneOf", "anyOf"]) {
    const arr = schema[k];
    if (Array.isArray(arr) && arr.length) return sampleFromSchema(root, arr[0], depth + 1);
  }
  const type = schema["type"] ?? (isObj(schema["properties"]) ? "object" : undefined);
  switch (type) {
    case "object": {
      const out: Obj = {};
      const props = schema["properties"];
      if (isObj(props)) for (const [k, v] of Object.entries(props)) out[k] = sampleFromSchema(root, v, depth + 1);
      return out;
    }
    case "array":
      return [sampleFromSchema(root, schema["items"], depth + 1)];
    case "integer":
    case "number":
      return 0;
    case "boolean":
      return true;
    case "string":
      return schema["format"] === "date-time" ? "2024-01-01T00:00:00Z" : "string";
    default:
      return null;
  }
}

function mediaExample(root: Obj, media: unknown): unknown {
  const m = deref(root, media);
  if (!isObj(m)) return undefined;
  if ("example" in m) return m["example"];
  if (isObj(m["examples"])) {
    const first = Object.values(m["examples"])[0];
    const ex = deref(root, first);
    if (isObj(ex) && "value" in ex) return ex["value"];
  }
  if (m["schema"] !== undefined) return sampleFromSchema(root, m["schema"]);
  return undefined;
}

function pickJson(root: Obj, content: unknown): { mime: string; value: unknown } | undefined {
  const c = deref(root, content);
  if (!isObj(c)) return undefined;
  const mime = Object.keys(c).find((k) => k.includes("json")) ?? Object.keys(c)[0];
  if (!mime) return undefined;
  return { mime, value: mediaExample(root, c[mime]) };
}

/** Convert an OpenAPI 3 document into one TrafficItem per operation. */
export function parseOpenApi(docOrText: unknown, options?: ImportOptions): TrafficItem[] {
  const doc = typeof docOrText === "string" ? parseJsonOrYaml(docOrText) : docOrText;
  if (!isOpenApi(doc)) throw new Error("Not an OpenAPI 3 document: missing openapi: 3.x");
  const root = doc as Obj;
  const o = resolveOptions(options);
  const opts = { includeCredentials: o.includeCredentials };

  const servers = root["servers"];
  const serverUrl =
    Array.isArray(servers) && isObj(servers[0]) && typeof servers[0]["url"] === "string"
      ? (servers[0]["url"] as string).replace(/\/$/, "")
      : "http://api.example.invalid";

  const items: TrafficItem[] = [];
  const paths = isObj(root["paths"]) ? root["paths"] : {};
  for (const [tpl, pathItemRaw] of Object.entries(paths)) {
    const pathItem = deref(root, pathItemRaw);
    if (!isObj(pathItem)) continue;
    for (const m of METHODS) {
      const opRaw = pathItem[m];
      if (!isObj(opRaw)) continue;
      const op = opRaw;
      const params = [
        ...(Array.isArray(pathItem["parameters"]) ? pathItem["parameters"] : []),
        ...(Array.isArray(op["parameters"]) ? op["parameters"] : []),
      ].map((p) => deref(root, p)).filter(isObj);

      const pathVals: Record<string, string> = {};
      const query: Record<string, string> = {};
      const headers: Record<string, string> = {};
      for (const p of params) {
        const name = String(p["name"] ?? "");
        const where = p["in"];
        const sample = "example" in p ? p["example"] : sampleFromSchema(root, p["schema"]);
        const str = String(sample ?? "example");
        if (where === "path") pathVals[name] = str === "string" ? "1" : str;
        else if (where === "query" && (p["required"] === true || "example" in p)) query[name] = str;
        else if (where === "header" && p["required"] === true) headers[name] = str;
      }
      const path = tpl.replace(/\{([^}]+)\}/g, (_x, n: string) => encodeURIComponent(pathVals[n] ?? "1"));

      let requestBody: unknown;
      const rb = deref(root, op["requestBody"]);
      if (isObj(rb)) {
        const picked = pickJson(root, rb["content"]);
        if (picked) {
          requestBody = redactValue(picked.value, opts);
          headers["content-type"] = picked.mime;
        }
      }

      const responses = isObj(op["responses"]) ? op["responses"] : {};
      const codes = Object.keys(responses);
      const code = codes.filter((c) => /^2\d\d$/.test(c)).sort()[0] ?? codes.find((c) => /^\d{3}$/.test(c)) ?? "200";
      const resp = deref(root, responses[code] ?? responses["default"]);
      let responseBody: unknown;
      const responseHeaders: Record<string, string> = {};
      if (isObj(resp)) {
        const picked = pickJson(root, resp["content"]);
        if (picked) {
          responseBody = redactValue(picked.value, opts);
          responseHeaders["content-type"] = picked.mime;
        }
      }

      const qs = new URLSearchParams(query).toString();
      const item: TrafficItem = {
        id: `${m.toUpperCase()} ${tpl}`,
        source: "openapi",
        method: m.toUpperCase(),
        url: redactUrl(`${serverUrl}${path}${qs ? `?${qs}` : ""}`, opts),
        path,
        pathTemplate: tpl,
        query: redactQuery(query, opts),
        requestHeaders: redactHeaders(headers, opts),
        status: /^\d{3}$/.test(code) ? Number(code) : 200,
        responseHeaders: redactHeaders(responseHeaders, opts),
        summary: `${m.toUpperCase()} ${tpl}${typeof op["summary"] === "string" ? ` — ${op["summary"]}` : ""}`,
      };
      if (requestBody !== undefined) item.requestBody = requestBody;
      if (responseBody !== undefined) item.responseBody = responseBody;
      items.push(item);
    }
  }
  return items;
}

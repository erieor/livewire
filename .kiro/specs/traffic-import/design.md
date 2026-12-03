# Traffic Import — Design

## Components

- `packages/traffic-import` (dependency: `yaml`): `parseHar`, `harEntriesToItems`, `parseOpenApi`, `detect`, `listItems`, `buildGraph`, `importTraffic`, and the redaction helpers.
- `extensions/traffic-capture`: MV3 extension. `devtools.html` registers a "Livewire" panel (`panel.html`). `src/panel.ts` is bundled by esbuild into `build/panel.js` (gitignored, built locally).
- `apps/studio`: toolbar **Import** button and `ImportModal`, using the same package in the browser.

## Data flow

```
HAR entries / OpenAPI doc ──redact──► TrafficItem[] ──select──► buildGraph ──► { graph, payload }
                                                                         │
            extension: download JSON  ──►  studio Import  ──► canvas ──► Play ──► runtime /runs
```

`TrafficItem` is redacted at parse time, so no code path holds unredacted values unless `includeCredentials` is true. The extension keeps raw DevTools entries in memory only and re-derives items whenever the checkbox changes.

## Graph shape

- One item: `ingress → handler → response`.
- Many items: `ingress → branch → (handler → response)× N`, plus `handler-404 → response-404` on an edge without `when` placed last.
- Route edge `when`: `payload.method === "GET" && payload.path === "/x"`. OpenAPI templates use `new RegExp("^/pets/[^/]+/?$").test(payload.path)`.
- Repeated method + path: the first is the default, later ones add `&& payload.status === N` and are listed first.
- Handler `transform` is a JSON literal of the recorded body. Response `statusCode` is the recorded status.
- Ingress `config` keeps method, url, redacted headers, body. The same data is the default payload.
- OpenAPI responses use the lowest 2xx; bodies come from `example`, `examples`, or a schema sample (local `$ref` only).

## Redaction

`isSensitiveName` matches the exact set (authorization, proxy-authorization, cookie, set-cookie, csrf headers) or the pattern `api-key|token|secret|password|bearer|credential|session|signature|private-key|auth`. It is applied to header names, query keys, form keys, and JSON keys at any depth. Free text and URLs also lose `Bearer/Basic <value>` and `user:pass@`. Over-redaction is accepted over leaks. Redaction is name-based, so secrets in unnamed positions of free text can still pass through.

## Security

- No `permissions`, no `host_permissions`. Only `chrome.devtools.network` is used while DevTools is open.
- CSP `script-src 'self'`; the bundle contains no `eval`.
- Fixture secrets are fake. The secret-scan hook is unchanged.

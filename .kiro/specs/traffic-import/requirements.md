# Traffic Import — Requirements

Turn selected HTTP traffic (DevTools capture, HAR, OpenAPI 3) into a runnable Graph IR. This imports observed or described protocol traffic. It is not design-to-code and not Remix-the-Web.

## User stories

- TI-R1: As a developer, I select captured requests in a Chrome DevTools panel and download a Livewire graph JSON.
- TI-R2: As a developer, I import a HAR file and choose which entries become routes.
- TI-R3: As a developer, I import an OpenAPI 3 document (JSON or YAML) and choose which operations become routes.
- TI-R4: As a developer, I press Play on the imported graph and see nodes light up with real server-side execution.

## Acceptance criteria

1. Output passes `compileGraph` and uses only `ingress`, `branch`, `handler`, `response`.
2. Ingress carries method, URL, redacted headers and the body. The first selected request is the default trigger payload.
3. Multiple selections produce a `branch` on method + path with a 404 fallback. A single selection skips the branch.
4. Imported graphs replay recorded or documented responses. They make no network calls, so they run under `--network none`.
5. Redaction is the default. Authorization, Proxy-Authorization, Cookie, Set-Cookie and values whose names match api-key, token, secret, password, bearer, credential, session, signature or auth become `[REDACTED]` in headers, query, URLs, form bodies and JSON bodies (request and response). Only an explicit "Include credentials" control disables it, and it is unchecked by default.
6. Conversion and redaction live in `packages/traffic-import` and are testable in Node without Chrome.
7. The MV3 extension has a valid `manifest.json`, requests no permissions, and never reads page HTML/CSS.
8. The studio has an **Import** control for HAR, OpenAPI and graph JSON so the flow works without the extension.
9. Fixtures contain fake secrets (`secret-example`, `cookie-example`) only.

## Non-goals

- Capturing page HTML/CSS, generating UI code, or any design-to-code path.
- Re-requesting third-party servers, a connector marketplace, auth/OAuth for the extension.
- Chrome Web Store publishing.

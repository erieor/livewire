# Traffic Import — Tasks

- [x] TI-1: `packages/traffic-import` types, redaction, HAR parser
- [x] TI-2: OpenAPI 3 parser (JSON + YAML, local `$ref`, schema samples)
- [x] TI-3: `buildGraph` (single route, branch + 404 fallback, status variants)
- [x] TI-4: Fixtures `sample.har`, `petstore.yaml` with fake secrets
- [x] TI-5: Node tests: default redaction, include flag, HAR/OpenAPI -> `compileGraph` (`pnpm --filter @livewire/traffic-import test`)
- [x] TI-6: MV3 extension: `manifest.json`, DevTools panel, selection, credentials checkbox (default off), download
- [x] TI-7: Studio Import button + modal (HAR, OpenAPI, graph JSON)
- [x] TI-8: Runtime proof `scripts/traffic-import-proof.mjs` (events through `run_finished`)
- [x] TI-9: Steering, README, `.gitignore` for `extensions/traffic-capture/build/`
- [x] TI-10: Typecheck traffic-import, traffic-capture, studio
- [ ] TI-11: Manual check of the unpacked extension in a real Chrome profile. Not done: no Chrome session was driven; the panel logic is covered only by typecheck, bundling, and the shared package tests.
- [ ] TI-12: Browser-driven check of the studio Import modal (rendering confirmed only by SSR of the toolbar button and typecheck)

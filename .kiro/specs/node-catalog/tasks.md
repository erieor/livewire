# Node Catalog — Tasks

- [x] SSRF guard + proxy (`ssrf.ts`), in-process redirect/rebinding checks
- [x] Templating, params resolution, doc state tables + migrations
- [x] Handlers: http_call, delay, join, state, table, param, tool_call, machine_state
- [x] Executor: DAG activation + dead-path elimination; state machine engine
- [x] `POST /runs` accepts `params`, `docId`; publish runs use param defaults, no docId
- [x] graph-ir: node type literals, param-name validation
- [x] Sandbox hardening flags (`--cap-drop ALL`, `no-new-privileges`, `--pids-limit`)
- [x] Studio: palette, typed config panel, ParamBar, mode selector, edge guard editor, canvas styling
- [x] Proofs: `scripts/v1-nodes-debug-proof.mjs`, `scripts/studio-nodes-debug-e2e.mjs`
- [ ] Encrypted secrets for header values (later slice)
- [ ] Resumable `delay`/`join` mid-run after a runtime restart (runs are in-memory while executing)

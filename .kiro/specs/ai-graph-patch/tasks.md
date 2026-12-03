# AI Graph Patch — Tasks

- [x] AP-1: Patch schema, `applyGraphPatch`, `extractPatchFromText` in `@livewire/graph-ir`
- [x] AP-2: `aiConfig`, `GET /api/ai/status`
- [x] AP-3: `POST /api/ai/chat` with validation, bounds, 503 when no key
- [x] AP-4: `AiChatPanel` with "AI is off" state, in-memory key field, model picker, image attach
- [x] AP-5: Apply (re-validated) and one-level Undo in `StudioShell`; Toolbar "AI" toggle
- [x] AP-6: `.env.example`, steering, README
- [x] AP-7: Typecheck graph-ir and studio
- [x] AP-8: Verify AI-off: status `enabled:false`, page 200, chat route 503, Play events stream
- [x] AP-9: Verify patch ops on the demo graph via the built package (valid applies, invalid rejected)
- [ ] AP-10: Verify key-on path end to end with a maintainer-owned OpenRouter key (text and image). Not done: no key was available.
- [ ] AP-11: Automated tests for `applyGraphPatch` (no test runner is set up in the repo)

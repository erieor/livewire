# AI Graph Patch — Requirements

## Feature
Optional chat (and image input) in the studio that proposes validated Graph IR patches. The user applies a patch to the canvas and presses Play; the runtime executes it as usual. The canvas stays the source of truth. No separate frontend is generated.

### REQ-AI1: Off by default
AI is on only when a user-supplied key exists: `OPENROUTER_API_KEY` in the studio environment, or a key typed into the chat panel. With no key, Demo, Play, save/open, publish, collab and auth-off behavior are unchanged, there is no login or key requirement, and no request errors because AI is unconfigured. The chat panel shows "AI is off".

### REQ-AI2: Observable state
`GET /api/ai/status` returns 200 `{ enabled: boolean, models: string[] }`, needs no credentials, and never returns a key.

### REQ-AI3: Keys are user-supplied
Keys come only from env or the panel's in-memory field. They are never committed, persisted to storage, stored in a graph or document, logged, or echoed in responses. `.env.example` lists names with blank values. The secret-scan hook is unchanged.

### REQ-AI4: Multi-model via OpenRouter
The panel lets the user pick any model id (list from `LIVEWIRE_AI_MODELS`, free text allowed). `LIVEWIRE_AI_BASE_URL` may point at another OpenAI-compatible endpoint (server env only).

### REQ-AI5: Explicit patch schema
The model's useful output is a JSON patch (`@livewire/graph-ir`: `graphPatchSchema`). Patches are validated and applied atomically with `applyGraphPatch`, which re-runs `compileGraph` on the result. Invalid patches are rejected with a message and the canvas is unchanged. Prose is shown in chat either way.

### REQ-AI6: User applies, user can undo
A patch is applied only when the user presses "Apply to canvas". It is re-validated against the current canvas at that moment. One level of undo restores the previous canvas.

### REQ-AI7: Vision (optional, key-gated)
The user may attach one png/jpeg/webp/gif (<= 4 MB) as context, e.g. a whiteboard protocol photo. It is sent only with that message, not stored. No HTML/CSS capture.

### REQ-AI8: Bounded input
The chat route caps body size, message count and length, validates the model id and image data URL, and times out upstream calls. Upstream error bodies are not forwarded.

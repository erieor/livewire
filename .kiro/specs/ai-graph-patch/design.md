# AI Graph Patch — Design

## Components
- `packages/graph-ir/src/patch.ts`: `graphPatchSchema`, `parseGraphPatch`, `applyGraphPatch(graph, patch)`, `extractPatchFromText(text)`. Pure, no I/O.
- `apps/studio/src/lib/aiConfig.ts`: reads `OPENROUTER_API_KEY`, `LIVEWIRE_AI_MODELS`, `LIVEWIRE_AI_BASE_URL`.
- `apps/studio/src/lib/aiPrompt.ts`: system prompt describing node types and the patch forms.
- `apps/studio/src/app/api/ai/status/route.ts`: `GET` -> `{enabled, models}`.
- `apps/studio/src/app/api/ai/chat/route.ts`: `POST` proxy to `{base}/chat/completions`. Key from `x-livewire-ai-key` header, else env. 503 `ai_off` if none. Returns `{message, patch, patchError}`; `patch` is non-null only if it applies cleanly to the posted graph.
- `apps/studio/src/components/AiChatPanel.tsx`: chat UI, in-memory key field, model picker, image attach, Apply/Undo.
- `apps/studio/src/lib/graphConvert.ts`: GraphIR -> canvas nodes/edges, keeping positions by id and laying out new nodes by BFS depth.
- `StudioShell` holds the undo snapshot and wires Toolbar "AI" toggle. The panel is closed by default, so AI-off code paths do nothing.

## Patch schema (version 1)
```
{ version:1, mode:"replace_graph", nodes:[IRNode], edges:[IREdge], entry?:string }
{ version:1, mode:"ops", ops:[ <=100 of:
  {op:"add_node",node} {op:"replace_node",node} {op:"remove_node",id}
  {op:"add_edge",edge} {op:"replace_edge",edge} {op:"remove_edge",id}
  {op:"set_entry",id} ] }
```
`remove_node` also drops incident edges. The result must pass `compileGraph` (unique ids, existing entry, edges reference existing nodes). Any failure returns `{ok:false,error}` and nothing is mutated.

## Flow
1. User opens AI panel; it calls `/api/ai/status`.
2. User sends text (+ optional image). Studio serializes the canvas to Graph IR and posts it with the history.
3. Route calls the model, extracts the first JSON block that has a `mode`, validates it against the graph.
4. Panel shows prose and, if valid, "Apply to canvas". Apply re-validates against the current canvas, snapshots for undo, swaps nodes/edges. Collab sync picks it up through the existing canvas effects.
5. User presses Play. Runtime path is unchanged.

## Security notes
Key never leaves the studio server except in the `Authorization` header to the configured model endpoint. The runtime never sees it. Model-supplied JS in `transform`/`when` runs through the existing runtime paths, so a patch is as trusted as hand-typed config; the user reviews before Apply.

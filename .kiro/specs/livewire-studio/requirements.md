# Livewire Studio — Requirements

## Feature
The studio is the browser-side canvas surface. It lets a developer compose a graph, trigger a run, and watch execution events animate on the canvas in real time.

## Requirements

### REQ-S1: Canvas surface
The studio MUST render an interactive canvas where nodes and directed edges can be placed, moved, connected, and deleted. The canvas library used MUST be `@xyflow/react` (ReactFlow v12+).

### REQ-S2: Node palette
The studio MUST provide a sidebar palette listing the available node types: `ingress`, `branch`, `handler`, `response`, `code`. Dragging a node type from the palette onto the canvas MUST create a new node of that type with a default config.

### REQ-S3: Demo graph preload
On first load, the studio MUST preload a demo graph containing: one `ingress` node → one `branch` node (condition: `payload.kind === "ok"`) → two `handler` nodes (one for each branch) → one `response` node. All nodes MUST be connected with edges. The developer MUST be able to clear and rebuild the graph.

### REQ-S4: Node config panel
Clicking a node MUST open a side panel showing the node's `config` object as editable JSON. Changes MUST be reflected in the in-memory graph immediately.

### REQ-S5: Payload editor
Below the canvas (or in a drawer), a JSON editor MUST let the developer edit the trigger payload before pressing Play. Default value: `{ "kind": "ok" }`.

### REQ-S6: Play button
A prominent **Play** button MUST be present. Pressing it MUST:
1. Serialize the current canvas graph to Graph IR using `@livewire/graph-ir`.
2. POST `{ graph, payload }` to `http://localhost:8787/runs`.
3. On response, open an SSE connection to `http://localhost:8787/runs/:runId/events`.
4. Disable Play and show a "Running…" state until `run_finished` or error.

### REQ-S7: Run visualization
While a run is in progress the studio MUST:
- Highlight the currently-active node (distinct border/glow color).
- Mark each edge as "fired" when an `edge_fired` event is received (distinct color).
- Display each node's last received `input` and `output` values in a small overlay or tooltip.
- Show a scrollable event log panel listing all raw events with timestamps.

### REQ-S8: Sandbox status
The studio MUST surface the sandbox status to the developer: a badge showing `sandbox_ready`, `sandbox_unavailable`, or pending, sourced from the SSE stream. If `sandbox_unavailable`, the badge MUST show the reason string.

### REQ-S9: No graph execution in browser
The browser MUST NOT evaluate any graph logic. Execution is exclusively the runtime's responsibility. The studio only serializes the graph document and renders streaming events.

### REQ-S10: Error handling
If the POST to `/runs` fails or the SSE stream errors, the studio MUST display a human-readable error message and re-enable the Play button.

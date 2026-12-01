# Livewire Studio — Design

## Component Tree

```
app/page.tsx  (Server Component shell)
└── StudioShell (Client Component, "use client")
    ├── Toolbar          — Play button, run status badge, sandbox badge
    ├── NodePalette      — Draggable node type chips (left sidebar)
    ├── Canvas           — @xyflow/react ReactFlow instance
    │   ├── CustomNode   — Renders per node type; shows active/idle/error state
    │   └── CustomEdge   — Renders fired/idle state
    ├── NodeConfigPanel  — Right drawer; JSON editor for selected node config
    ├── PayloadEditor    — Bottom drawer; JSON textarea for trigger payload
    └── EventLog         — Bottom panel; scrollable list of raw SSE events
```

## State Shape (React)

```ts
// Canvas graph (source of truth for serialization)
nodes: Node[]          // ReactFlow node list
edges: Edge[]          // ReactFlow edge list

// Run state
runId: string | null
runStatus: 'idle' | 'starting' | 'running' | 'finished' | 'error'
sandboxStatus: 'pending' | 'ready' | 'unavailable'
sandboxReason: string

// Per-node visualization overlays (keyed by nodeId)
nodeOverlays: Record<string, { input: unknown; output: unknown; active: boolean }>

// Per-edge fired state (keyed by edgeId)
firedEdges: Set<string>

// Event log
events: RunEvent[]

// Selected node id (for config panel)
selectedNodeId: string | null

// Trigger payload
payload: string   // raw JSON string
```

## Graph Serialization (`src/lib/serialize.ts`)

`serializeGraph(nodes, edges): GraphIR`

- Maps each ReactFlow node to a `GraphIR` node: `{ id, type, config, timeoutMs? }`.
- Maps each ReactFlow edge to a `GraphIR` edge: `{ id, from: source, to: target, when? }`.
- Derives `entry` as the id of the node with no incoming edges (or the node marked `type: "ingress"`).
- Derives `kind` as `"dag"` (default for milestone 1).
- Sets `version: 1`.

## Play Flow

```
PlayButton.onClick
  → serialize canvas → GraphIR
  → POST /runs { graph, payload }
  ← { runId }
  → open EventSource(GET /runs/:runId/events)
  → dispatch SSE events into React state
  → on run_finished / error: close EventSource, re-enable Play
```

## SSE Event Dispatch

| Event type | Studio action |
|---|---|
| `run_started` | set runStatus = 'running' |
| `sandbox_ready` | set sandboxStatus = 'ready' |
| `sandbox_unavailable` | set sandboxStatus = 'unavailable', store reason |
| `node_entered` | set nodeOverlays[nodeId].active = true, store input |
| `node_exited` | set nodeOverlays[nodeId].active = false, store output |
| `edge_fired` | add edgeId to firedEdges |
| `log` | append to events log |
| `run_finished` | set runStatus = 'finished', close SSE |
| `run_error` | set runStatus = 'error', close SSE |

## Visual Language

- **Idle node**: white fill, gray border
- **Active node**: amber/orange glow border (`ring-2 ring-orange-400`)
- **Completed node**: green left border
- **Error node**: red border
- **Idle edge**: gray stroke
- **Fired edge**: animated orange stroke (CSS dash animation)
- **Sandbox ready badge**: green pill "Sandbox: ready"
- **Sandbox unavailable badge**: yellow pill "Sandbox: unavailable — {reason}"

## Demo Graph Layout

```
[ingress]  x:100 y:200
    ↓
[branch]   x:300 y:200   config: { condition: "payload.kind === \"ok\"" }
    ↓ (when: true)              ↓ (when: false / else)
[handler-ok] x:500 y:100   [handler-err] x:500 y:300
    ↓                               ↓
         [response]  x:700 y:200
```

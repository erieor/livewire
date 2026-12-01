# Canvas Engine — Design

## Package: `@livewire/canvas-engine`

Location: `packages/canvas-engine/src/`

### Exports

```ts
// Main canvas component
export { LivewireCanvas } from './LivewireCanvas'

// Node and edge types (registered with XYFlow)
export { nodeTypes } from './nodes/nodeTypes'
export { edgeTypes } from './edges/edgeTypes'

// Hook for wiring SSE events into canvas overlay state
export { useRunOverlay } from './useRunOverlay'

// Types
export type { NodeOverlay, EdgeOverlay, RunOverlayState } from './types'
```

### Component tree

```
LivewireCanvas
  ├── ReactFlow (XYFlow substrate: pan/zoom, hit-testing, edge routing)
  │     ├── LivewireBackground   (custom grid, dark navy, no XYFlow Background)
  │     ├── LivewireNode         (registered as nodeTypes.livewireNode)
  │     │     ├── NodeGlyph      (icon for node type)
  │     │     ├── NodeBadge      (type label)
  │     │     ├── NodeLabel      (user-set name)
  │     │     ├── InspectStrip   (input/output values, shown when available)
  │     │     └── XYFlow handles (target left, source right)
  │     ├── LivewireEdge         (registered as edgeTypes.livewireEdge)
  │     │     ├── BaseEdge path  (XYFlow routing geometry)
  │     │     ├── TokenParticle  (animated svg circle on edge_fired)
  │     │     └── EdgeLabel      (when expression)
  │     ├── Controls             (XYFlow built-in, restyled via className)
  │     └── MiniMap              (XYFlow built-in, dark palette)
  └── InspectOverlay             (floating panel, shown when a node is clicked post-run)
```

### Visual language

**Node anatomy:**
- 160px minimum width, rounded-xl (12px), 2px border
- Top-left: 20×20px glyph circle with node type icon
- Top-right: tiny ALL-CAPS type badge
- Center: user label (14px medium)
- Bottom strip (shown when input/output exists): monospaced, sky-400 for input, green-400 for output

**Node type palette:**
| Type      | Background   | Border/glyph | Icon |
|-----------|-------------|--------------|------|
| ingress   | #0f1e3a     | #3b82f6 (blue-500) | → |
| branch    | #1a0f3a     | #8b5cf6 (violet-500) | ⑂ |
| handler   | #111827     | #6b7280 (gray-500) | ⚙ |
| response  | #0f2a1e     | #10b981 (emerald-500) | ← |
| code      | #1f1a0a     | #f59e0b (amber-500) | </> |

**Run state visual:**
- Idle: no extra decoration
- Active: `ring-2 ring-orange-400` + drop shadow `0 0 16px rgba(251,146,60,0.7)` + CSS pulse keyframe
- Completed: `ring-1 ring-emerald-500`
- Error: `ring-2 ring-red-500`

**Edge animation:**
- Idle/live (run active, not yet fired): `stroke-dasharray: 8 6`, `animation: dashScroll 1.5s linear infinite`
- Fired: solid bright stroke (#f97316 orange) + a `TokenParticle` SVG circle travels from source to target over 400ms using `strokeDashoffset` animation
- Post-run fired: solid orange stroke, no animation

**Background:**
- Dark navy fill (#0d1117)
- Custom SVG pattern: 24px grid, lines at #1e2433, 1px
- No XYFlow `<Background>` component

### `useRunOverlay` hook

```ts
function useRunOverlay(): {
  applyEvent(type: string, data: Record<string, unknown>): void
  nodeOverlays: Map<string, NodeOverlay>
  edgeOverlays: Map<string, EdgeOverlay>
  reset(): void
  runActive: boolean
}
```

The studio's `StudioShell` calls `applyEvent` for every SSE event. The hook maintains state and returns overlay maps that the canvas components read.

### Token animation mechanism

`LivewireEdge` reads `edgeOverlay.fired` and `edgeOverlay.tokenStart` (timestamp). When fired:
1. Compute the edge SVG path length via `useRef` + `getTotalLength()`.
2. Animate a `<circle>` along the path using `strokeDashoffset` from `pathLength` to `0` over 400ms.
3. After 400ms the circle fades out; the edge stroke stays orange.

### InspectOverlay

Shown when a node is clicked and has `input` or `output` data. Positioned absolutely inside the canvas container, offset from node position using XYFlow's `useStore(state => state.transform)`. Dismissed on pane click or Escape.

```
┌──────────────────────────────────┐
│ ▸ handler: Handle OK             │
│ ─────────────────────────────── │
│ INPUT                            │
│ { "kind": "ok", ... }            │
│ OUTPUT                           │
│ { "handled": true, "path": "ok" }│
└──────────────────────────────────┘
```

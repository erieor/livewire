# Canvas Engine — Requirements

## Overview

The canvas engine is a Livewire-owned visual layer that sits on top of the @xyflow/react substrate. It provides the distinct visual language, interaction semantics, and SSE-driven live overlay system that makes "the canvas IS the runtime" real and visible. The XYFlow library is used only as a low-level substrate for pan/zoom, hit-testing, and edge routing. All skins, animations, and inspect UI are Livewire's.

## Requirements

### REQ-CE-1: Custom node renderer
- Each node type (ingress, branch, handler, response, code) has its own distinct visual treatment: glyph, color palette, border treatment, and typographic hierarchy.
- Nodes must clearly communicate their type at a glance without requiring a tooltip.

### REQ-CE-2: Live run overlays
- When a run is active, nodes display their current state: idle, active (pulsing highlight), completed (green ring), or error (red ring).
- Active nodes show the live input value arriving at the node.
- Completed nodes show both input and output values in a compact inspect strip.

### REQ-CE-3: Edge token animation
- When an `edge_fired` event arrives, the corresponding edge plays a token-flow animation: a bright particle travels along the edge path.
- The animation is driven by SSE events from the runtime, not by a timer or mock.
- After the animation completes, the edge stays highlighted in its "fired" state.

### REQ-CE-4: Inspect overlay
- Clicking a completed node opens a full inspect panel showing input/output values with JSON formatting, node type, and config.
- The panel appears inline (not in the sidebar) so the graph context is preserved.

### REQ-CE-5: Distinct background and grid
- The canvas background is a dark grid with Livewire-specific styling: not the default XYFlow dot grid.
- Color palette: dark navy (#0d1117 or similar), grid lines (#1e2433 or similar).

### REQ-CE-6: Animated edge during active run
- Edges that have not yet fired use a subtle animated pattern (e.g. slow-moving dashes) to signal the graph is live.
- Fired edges switch to a bright token-flow animation.
- After run_finished, all edges settle to their final fired/unfired state with no animation.

### REQ-CE-7: Package boundary
- The canvas engine lives in `packages/canvas-engine` as `@livewire/canvas-engine`.
- It exports React components and hooks that apps/studio imports.
- It may depend on `@xyflow/react` and `@livewire/graph-ir`.
- It must not depend on `apps/runtime` internals.

### REQ-CE-8: Existing demo graph preserved
- The existing demo graph (5 nodes: ingress → branch → handler-ok/handler-err → response) loads on first open.
- Play → SSE visualization continues to work after the canvas engine refactor.

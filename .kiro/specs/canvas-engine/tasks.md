# Canvas Engine — Tasks

## Task 1: Scaffold packages/canvas-engine
- [ ] Create `packages/canvas-engine/package.json` as `@livewire/canvas-engine`
- [ ] Create `packages/canvas-engine/tsconfig.json` extending tsconfig.base.json
- [ ] Install `@xyflow/react` as dependency (share with studio or add directly)

## Task 2: Implement LivewireNode
- [ ] Node anatomy: glyph circle, type badge, label, inspect strip
- [ ] All 5 type palettes with correct colors
- [ ] Run state classes: active pulse, completed ring, error ring
- [ ] XYFlow handles (left target, right source)

## Task 3: Implement LivewireEdge
- [ ] Custom smooth-step path via XYFlow geometry
- [ ] Idle animation (dashScroll) when run is active
- [ ] TokenParticle animation on edge_fired
- [ ] Post-run settled state

## Task 4: Implement LivewireBackground
- [ ] SVG pattern grid: 24px, navy/dark-line palette
- [ ] Rendered as XYFlow Background replacement

## Task 5: Implement useRunOverlay hook
- [ ] State: nodeOverlays Map, edgeOverlays Map, runActive flag
- [ ] applyEvent() handles all SSE event types
- [ ] reset() clears all state

## Task 6: Implement LivewireCanvas component
- [ ] Assembles ReactFlow + nodeTypes + edgeTypes + background
- [ ] Accepts: nodes, edges, onNodesChange, onEdgesChange, onConnect, onNodeClick, onPaneClick, overlays
- [ ] Passes overlay data into node/edge data before rendering

## Task 7: Wire into apps/studio
- [ ] Replace direct @xyflow/react usage in StudioShell with LivewireCanvas
- [ ] Wire useRunOverlay to dispatchRunEvent
- [ ] Keep all existing demo graph + Play path working

## Task 8: Verify
- [ ] `pnpm --filter @livewire/canvas-engine build` passes
- [ ] Studio typechecks
- [ ] Play path lights up nodes and fires token animation

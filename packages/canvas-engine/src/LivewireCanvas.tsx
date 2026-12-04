"use client";

import {
  ReactFlow,
  Controls,
  MiniMap,
  type Node,
  type Edge,
  type OnNodesChange,
  type OnEdgesChange,
  type Connection,
  type Viewport,
  ConnectionMode,
  Background,
  BackgroundVariant,
} from "@xyflow/react";
import { nodeTypes } from "./nodes/nodeTypes.js";
import { edgeTypes } from "./edges/edgeTypes.js";
import type { NodeOverlay, EdgeOverlay } from "./types.js";

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

export interface LivewireCanvasProps {
  nodes: Node[];
  edges: Edge[];
  onNodesChange?: OnNodesChange;
  onEdgesChange?: OnEdgesChange;
  onConnect?: (connection: Connection) => void;
  onNodeClick?: (event: React.MouseEvent, node: Node) => void;
  onEdgeClick?: (event: React.MouseEvent, edge: Edge) => void;
  onPaneClick?: () => void;

  /** Overlay data from useRunOverlay */
  nodeOverlays?: Map<string, NodeOverlay>;
  edgeOverlays?: Map<string, EdgeOverlay>;

  /** Whether the graph is live (some nodes/edges may animate) */
  runActive?: boolean;

  /** When true: no dragging, no adding/removing nodes or edges */
  readOnly?: boolean;

  /** Initial viewport */
  defaultViewport?: Viewport;

  children?: React.ReactNode;
}

// ---------------------------------------------------------------------------
// Helpers: merge overlays into nodes/edges without mutating originals
// ---------------------------------------------------------------------------

function mergeNodeOverlays(
  nodes: Node[],
  overlays: Map<string, NodeOverlay>,
  readOnly?: boolean
): Node[] {
  if (overlays.size === 0 && !readOnly) return nodes;
  return nodes.map((n) => {
    const ov = overlays.get(n.id);
    if (!ov && !readOnly) return n;
    const merged: Node = {
      ...n,
      draggable: readOnly ? false : n.draggable,
      selectable: readOnly ? false : n.selectable,
      data: {
        ...(n.data as object),
        overlay: ov,
        readOnly: readOnly ?? false,
      } as Record<string, unknown>,
    };
    return merged;
  });
}

function mergeEdgeOverlays(
  edges: Edge[],
  overlays: Map<string, EdgeOverlay>,
  runActive?: boolean
): Edge[] {
  return edges.map((e) => {
    const ov = overlays.get(e.id);
    return {
      ...e,
      type: "livewireEdge",
      data: {
        ...(e.data as object | undefined),
        overlay: {
          fired: ov?.fired ?? false,
          firedAt: ov?.firedAt,
          runActive: runActive ?? false,
        } satisfies EdgeOverlay,
      },
    };
  });
}

// ---------------------------------------------------------------------------
// LivewireCanvas
// ---------------------------------------------------------------------------

export function LivewireCanvas({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onConnect,
  onNodeClick,
  onEdgeClick,
  onPaneClick,
  nodeOverlays = new Map(),
  edgeOverlays = new Map(),
  runActive = false,
  readOnly = false,
  defaultViewport,
  children,
}: LivewireCanvasProps) {
  const mergedNodes = mergeNodeOverlays(nodes, nodeOverlays, readOnly);
  const mergedEdges = mergeEdgeOverlays(edges, edgeOverlays, runActive);

  return (
    <ReactFlow
      nodes={mergedNodes}
      edges={mergedEdges}
      onNodesChange={readOnly ? undefined : onNodesChange}
      onEdgesChange={readOnly ? undefined : onEdgesChange}
      onConnect={readOnly ? undefined : onConnect}
      onNodeClick={onNodeClick}
      onEdgeClick={onEdgeClick}
      onPaneClick={onPaneClick}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      connectionMode={ConnectionMode.Loose}
      defaultEdgeOptions={{ type: "livewireEdge", data: {} }}
      fitView={!defaultViewport}
      fitViewOptions={{ padding: 0.3 }}
      defaultViewport={defaultViewport}
      data-testid="livewire-canvas"
      data-readonly={readOnly ? "true" : "false"}
      deleteKeyCode={readOnly ? null : "Backspace"}
      nodesDraggable={!readOnly}
      nodesConnectable={!readOnly}
      elementsSelectable={!readOnly}
      panOnDrag={true}
      zoomOnScroll={true}
      minZoom={0.1}
      maxZoom={2}
      style={{ background: "#080c14" }}
    >
      {/* Custom grid background */}
      <Background
        variant={BackgroundVariant.Lines}
        gap={24}
        lineWidth={0.5}
        color="#1a2235"
        style={{ background: "#080c14" }}
      />
      <Controls
        className="[&>button]:bg-zinc-900 [&>button]:border-zinc-700 [&>button]:text-zinc-300 [&>button:hover]:bg-zinc-800"
      />
      <MiniMap
        nodeColor={(n) => {
          const d = n.data as Record<string, unknown>;
          const t = d["nodeType"] as string;
          const palette: Record<string, string> = {
            ingress: "#1e40af",
            branch: "#5b21b6",
            handler: "#374151",
            response: "#065f46",
            code: "#78350f",
            http_call: "#0c4a6e",
            tool_call: "#78350f",
            delay: "#7c2d12",
            join: "#701a75",
            machine_state: "#365314",
            state: "#312e81",
            table: "#164e63",
            param: "#881337",
          };
          return palette[t] ?? "#27272a";
        }}
        maskColor="rgba(0,0,0,0.65)"
        style={{ background: "#0d1117", border: "1px solid #374151" }}
      />
      {children}
    </ReactFlow>
  );
}

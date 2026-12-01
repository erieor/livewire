import type { Node, Edge } from "@xyflow/react";

/** Returns the ReactFlow nodes/edges for the preloaded demo graph. */
export function makeDemoNodes(): Node[] {
  return [
    {
      id: "ingress-1",
      type: "livewireNode",
      position: { x: 80, y: 220 },
      data: {
        label: "HTTP Request",
        nodeType: "ingress",
        config: { label: "HTTP Request" },
      },
    },
    {
      id: "branch-1",
      type: "livewireNode",
      position: { x: 300, y: 220 },
      data: {
        label: "Branch: kind?",
        nodeType: "branch",
        config: { label: "Branch: kind?", condition: 'payload.kind === "ok"' },
      },
    },
    {
      id: "handler-ok",
      type: "livewireNode",
      position: { x: 530, y: 100 },
      data: {
        label: "Handle OK",
        nodeType: "handler",
        config: {
          label: "Handle OK",
          transform: "{ ...output, handled: true, path: 'ok' }",
        },
      },
    },
    {
      id: "handler-err",
      type: "livewireNode",
      position: { x: 530, y: 340 },
      data: {
        label: "Handle Error",
        nodeType: "handler",
        config: {
          label: "Handle Error",
          transform: "{ ...output, handled: true, path: 'error' }",
        },
      },
    },
    {
      id: "response-1",
      type: "livewireNode",
      position: { x: 760, y: 220 },
      data: {
        label: "Response",
        nodeType: "response",
        config: { label: "Response", statusCode: 200 },
      },
    },
  ];
}

export function makeDemoEdges(): Edge[] {
  return [
    { id: "e1", source: "ingress-1", target: "branch-1", label: "" },
    {
      id: "e2",
      source: "branch-1",
      target: "handler-ok",
      label: 'kind === "ok"',
      data: { when: `payload.kind === "ok"` },
    },
    {
      id: "e3",
      source: "branch-1",
      target: "handler-err",
      label: "else",
      data: { when: `payload.kind !== "ok"` },
    },
    { id: "e4", source: "handler-ok", target: "response-1", label: "" },
    { id: "e5", source: "handler-err", target: "response-1", label: "" },
  ];
}

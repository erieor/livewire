"use client";

import { useCallback, useRef, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  BackgroundVariant,
} from "@xyflow/react";
import type { Connection, Node, Edge } from "@xyflow/react";

import { makeDemoNodes, makeDemoEdges } from "@/lib/demoGraph";
import { serializeGraph } from "@/lib/serialize";
import CustomNode from "./CustomNode";
import CustomEdge from "./CustomEdge";
import NodePalette from "./NodePalette";
import NodeConfigPanel from "./NodeConfigPanel";
import PayloadEditor from "./PayloadEditor";
import EventLog, { type LogEntry } from "./EventLog";
import Toolbar from "./Toolbar";

const RUNTIME_URL = process.env["NEXT_PUBLIC_RUNTIME_URL"] ?? "http://localhost:8787";

const nodeTypes = { livewireNode: CustomNode };
const edgeTypes = { livewireEdge: CustomEdge };

type RunStatus = "idle" | "starting" | "running" | "finished" | "error";
type SandboxStatus = "pending" | "ready" | "unavailable";

interface NodeOverlay {
  active: boolean;
  completed: boolean;
  hasError: boolean;
  input?: unknown;
  output?: unknown;
}

function mergeOverlay(
  nodes: Node[],
  overlays: Map<string, NodeOverlay>
): Node[] {
  return nodes.map((n) => {
    const ov = overlays.get(n.id);
    if (!ov) return n;
    return {
      ...n,
      data: {
        ...n.data,
        active: ov.active,
        completed: ov.completed,
        hasError: ov.hasError,
        input: ov.input,
        output: ov.output,
      },
    };
  });
}

function mergeEdgeFired(edges: Edge[], firedEdges: Set<string>): Edge[] {
  return edges.map((e) => ({
    ...e,
    type: "livewireEdge",
    data: { ...(e.data as object | undefined), fired: firedEdges.has(e.id) },
  }));
}

export default function StudioShell() {
  const [nodes, setNodes, onNodesChange] = useNodesState(makeDemoNodes());
  const [edges, setEdges, onEdgesChange] = useEdgesState(makeDemoEdges());

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [payload, setPayload] = useState('{ "kind": "ok" }');

  const [runStatus, setRunStatus] = useState<RunStatus>("idle");
  const [sandboxStatus, setSandboxStatus] = useState<SandboxStatus>("pending");
  const [sandboxReason, setSandboxReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<LogEntry[]>([]);

  const overlaysRef = useRef(new Map<string, NodeOverlay>());
  const firedEdgesRef = useRef(new Set<string>());
  const eventSourceRef = useRef<EventSource | null>(null);
  const nodeCounter = useRef(10);

  // ---------------------------------------------------------------------------
  // ReactFlow callbacks
  // ---------------------------------------------------------------------------

  const onConnect = useCallback(
    (connection: Connection) =>
      setEdges((eds) =>
        addEdge({ ...connection, type: "livewireEdge", data: {} }, eds)
      ),
    [setEdges]
  );

  const onNodeClick = useCallback((_evt: React.MouseEvent, node: Node) => {
    setSelectedNodeId(node.id);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
  }, []);

  // ---------------------------------------------------------------------------
  // Add node from palette
  // ---------------------------------------------------------------------------

  const handleAddNode = useCallback(
    (nodeType: string) => {
      const id = `${nodeType}-${++nodeCounter.current}`;
      const labels: Record<string, string> = {
        ingress: "HTTP Request",
        branch: "Branch",
        handler: "Handler",
        response: "Response",
        code: "Code",
      };
      const newNode: Node = {
        id,
        type: "livewireNode",
        position: { x: 200 + Math.random() * 200, y: 100 + Math.random() * 200 },
        data: {
          label: labels[nodeType] ?? nodeType,
          nodeType,
          config: { label: labels[nodeType] ?? nodeType },
        },
      };
      setNodes((ns) => [...ns, newNode]);
    },
    [setNodes]
  );

  // ---------------------------------------------------------------------------
  // Update node config from panel
  // ---------------------------------------------------------------------------

  const handleUpdateConfig = useCallback(
    (nodeId: string, config: Record<string, unknown>) => {
      setNodes((ns) =>
        ns.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, config, label: (config["label"] as string | undefined) ?? n.data.label } }
            : n
        )
      );
    },
    [setNodes]
  );

  // ---------------------------------------------------------------------------
  // Reset run visualization
  // ---------------------------------------------------------------------------

  const resetVisualization = useCallback(() => {
    overlaysRef.current.clear();
    firedEdgesRef.current.clear();
    setNodes((ns) =>
      ns.map((n) => ({
        ...n,
        data: {
          ...n.data,
          active: false,
          completed: false,
          hasError: false,
          input: undefined,
          output: undefined,
        },
      }))
    );
    setEdges((es) =>
      es.map((e) => ({ ...e, type: "livewireEdge", data: { ...(e.data as object | undefined), fired: false } }))
    );
    setRunStatus("idle");
    setSandboxStatus("pending");
    setSandboxReason("");
    setError(null);
    setEvents([]);
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, [setNodes, setEdges]);

  // ---------------------------------------------------------------------------
  // SSE event dispatch
  // ---------------------------------------------------------------------------

  const dispatchRunEvent = useCallback(
    (type: string, data: Record<string, unknown>) => {
      const entry: LogEntry = {
        id: `${type}-${Date.now()}-${Math.random()}`,
        type,
        timestamp: new Date().toISOString(),
        data,
      };
      setEvents((prev) => [...prev, entry]);

      switch (type) {
        case "run_started":
          setRunStatus("running");
          break;

        case "sandbox_ready":
          setSandboxStatus("ready");
          break;

        case "sandbox_unavailable":
          setSandboxStatus("unavailable");
          setSandboxReason(String(data["reason"] ?? ""));
          break;

        case "node_entered": {
          const nodeId = String(data["nodeId"] ?? "");
          overlaysRef.current.set(nodeId, {
            active: true,
            completed: false,
            hasError: false,
            input: data["input"],
            output: undefined,
          });
          setNodes((ns) => mergeOverlay(ns, overlaysRef.current));
          break;
        }

        case "node_exited": {
          const nodeId = String(data["nodeId"] ?? "");
          const existing = overlaysRef.current.get(nodeId) ?? {
            active: false,
            completed: false,
            hasError: false,
          };
          overlaysRef.current.set(nodeId, {
            ...existing,
            active: false,
            completed: true,
            output: data["output"],
          });
          setNodes((ns) => mergeOverlay(ns, overlaysRef.current));
          break;
        }

        case "edge_fired": {
          const edgeId = String(data["edgeId"] ?? "");
          firedEdgesRef.current.add(edgeId);
          setEdges((es) => mergeEdgeFired(es, firedEdgesRef.current));
          break;
        }

        case "run_finished":
          setRunStatus("finished");
          break;

        case "run_error":
          setRunStatus("error");
          setError(String(data["error"] ?? "Run failed"));
          break;
      }
    },
    [setNodes, setEdges]
  );

  // ---------------------------------------------------------------------------
  // Play
  // ---------------------------------------------------------------------------

  const handlePlay = useCallback(async () => {
    // Reset first
    overlaysRef.current.clear();
    firedEdgesRef.current.clear();
    setEvents([]);
    setError(null);
    setSandboxStatus("pending");
    setSandboxReason("");
    setRunStatus("starting");

    // Clear node overlays
    setNodes((ns) =>
      ns.map((n) => ({
        ...n,
        data: {
          ...n.data,
          active: false,
          completed: false,
          hasError: false,
          input: undefined,
          output: undefined,
        },
      }))
    );
    setEdges((es) =>
      es.map((e) => ({ ...e, type: "livewireEdge", data: { ...(e.data as object | undefined), fired: false } }))
    );

    // Parse payload
    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(payload);
    } catch {
      setError("Payload is not valid JSON");
      setRunStatus("error");
      return;
    }

    // Serialize graph
    // We read the current nodes/edges from state via a snapshot — use the ref trick
    // by calling setNodes with identity and capturing the value
    let currentNodes: Node[] = [];
    let currentEdges: Edge[] = [];

    setNodes((ns) => {
      currentNodes = ns;
      return ns;
    });
    setEdges((es) => {
      currentEdges = es;
      return es;
    });

    // Allow the state batch to settle
    await new Promise<void>((r) => setTimeout(r, 0));

    const graph = serializeGraph(currentNodes, currentEdges);

    // POST to runtime
    let runId: string;
    try {
      const res = await fetch(`${RUNTIME_URL}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ graph, payload: parsedPayload }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }
      const json = (await res.json()) as { runId: string };
      runId = json.runId;
    } catch (err) {
      setError(`Failed to start run: ${String(err)}`);
      setRunStatus("error");
      return;
    }

    // Open SSE
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
    }

    const es = new EventSource(`${RUNTIME_URL}/runs/${runId}/events`);
    eventSourceRef.current = es;

    const SSE_EVENTS = [
      "run_started",
      "sandbox_ready",
      "sandbox_unavailable",
      "node_entered",
      "node_exited",
      "edge_fired",
      "log",
      "run_finished",
      "run_error",
    ];

    for (const evtType of SSE_EVENTS) {
      es.addEventListener(evtType, (e: MessageEvent) => {
        try {
          const data = JSON.parse(e.data) as Record<string, unknown>;
          dispatchRunEvent(evtType, data);
        } catch {
          // ignore parse errors
        }
        if (evtType === "run_finished" || evtType === "run_error") {
          es.close();
          eventSourceRef.current = null;
        }
      });
    }

    es.onerror = () => {
      setRunStatus((s) => (s === "running" || s === "starting" ? "error" : s));
      setError("SSE connection lost");
      es.close();
      eventSourceRef.current = null;
    };
  }, [payload, dispatchRunEvent, setNodes, setEdges]);

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden">
      {/* Toolbar */}
      <Toolbar
        runStatus={runStatus}
        sandboxStatus={sandboxStatus}
        sandboxReason={sandboxReason}
        onPlay={() => void handlePlay()}
        onReset={resetVisualization}
        error={error}
      />

      {/* Main area */}
      <div className="flex flex-1 min-h-0">
        {/* Left palette */}
        <NodePalette onAddNode={handleAddNode} />

        {/* Canvas + bottom panels */}
        <div className="flex flex-col flex-1 min-w-0">
          {/* ReactFlow canvas */}
          <div className="flex-1 min-h-0">
            <ReactFlow
              nodes={nodes}
              edges={edges}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeClick={onNodeClick}
              onPaneClick={onPaneClick}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              fitView
              fitViewOptions={{ padding: 0.3 }}
              defaultEdgeOptions={{ type: "livewireEdge" }}
            >
              <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#2a2d3a" />
              <Controls className="[&>button]:bg-zinc-800 [&>button]:border-zinc-700 [&>button]:text-zinc-300" />
              <MiniMap
                nodeColor={(n) => {
                  const d = n.data as Record<string, unknown>;
                  const t = d["nodeType"] as string;
                  return t === "ingress"
                    ? "#1e40af"
                    : t === "branch"
                    ? "#6b21a8"
                    : t === "response"
                    ? "#0f766e"
                    : t === "code"
                    ? "#713f12"
                    : "#27272a";
                }}
                maskColor="rgba(0,0,0,0.6)"
                className="bg-zinc-900 border-zinc-700"
              />
            </ReactFlow>
          </div>

          {/* Payload editor */}
          <PayloadEditor
            value={payload}
            onChange={setPayload}
            disabled={runStatus === "running" || runStatus === "starting"}
          />

          {/* Event log */}
          <EventLog entries={events} />
        </div>

        {/* Right config panel */}
        <NodeConfigPanel
          node={selectedNode}
          onClose={() => setSelectedNodeId(null)}
          onUpdateConfig={handleUpdateConfig}
        />
      </div>
    </div>
  );
}

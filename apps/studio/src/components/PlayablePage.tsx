"use client";

import { useCallback, useRef, useState } from "react";
import {
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { LivewireCanvas, useRunOverlay } from "@livewire/canvas-engine";
import type { GraphIR } from "@livewire/graph-ir";
import EventLog, { type LogEntry } from "./EventLog";
import { forkPublished, getRuntimeUrl } from "@/lib/api";

// ---------------------------------------------------------------------------
// Convert GraphIR → ReactFlow nodes/edges (read-only display)
// ---------------------------------------------------------------------------

function graphToReactFlow(graph: GraphIR): { nodes: Node[]; edges: Edge[] } {
  // Basic auto-layout: horizontal sequence based on edge order
  const positions = computePositions(graph);

  const nodes: Node[] = graph.nodes.map((n) => ({
    id: n.id,
    type: "livewireNode",
    position: positions.get(n.id) ?? { x: 100, y: 100 },
    data: {
      label: (n.config["label"] as string | undefined) ?? n.id,
      nodeType: n.type,
      config: n.config,
    },
  }));

  const edges: Edge[] = graph.edges.map((e) => ({
    id: e.id,
    source: e.from,
    target: e.to,
    type: "livewireEdge",
    label: e.when ?? "",
    data: { when: e.when },
  }));

  return { nodes, edges };
}

function computePositions(graph: GraphIR): Map<string, { x: number; y: number }> {
  const positions = new Map<string, { x: number; y: number }>();
  const visited = new Set<string>();
  const outEdges = new Map<string, string[]>();

  for (const e of graph.edges) {
    const list = outEdges.get(e.from) ?? [];
    list.push(e.to);
    outEdges.set(e.from, list);
  }

  // BFS from entry
  const queue: Array<{ id: string; x: number; y: number }> = [
    { id: graph.entry, x: 80, y: 200 },
  ];
  const levelCount = new Map<number, number>();

  while (queue.length > 0) {
    const item = queue.shift();
    if (!item) break;
    const { id, x, y } = item;
    if (visited.has(id)) continue;
    visited.add(id);
    positions.set(id, { x, y });

    const children = outEdges.get(id) ?? [];
    const childX = x + 220;
    const childCount = children.length;
    for (let i = 0; i < childCount; i++) {
      const childId = children[i] as string;
      const level = Math.round(childX / 220);
      const existing = levelCount.get(level) ?? 0;
      levelCount.set(level, existing + 1);
      const childY = y + (i - (childCount - 1) / 2) * 140;
      queue.push({ id: childId, x: childX, y: childY });
    }
  }

  // Fallback for disconnected nodes
  let fallbackY = 50;
  for (const node of graph.nodes) {
    if (!positions.has(node.id)) {
      positions.set(node.id, { x: 100, y: fallbackY });
      fallbackY += 80;
    }
  }

  return positions;
}

// ---------------------------------------------------------------------------
// Props
// ---------------------------------------------------------------------------

interface PlayablePageProps {
  slug: string;
  name: string;
  graphRaw: unknown;
  defaultPayload: string;
  allowedParams: string[];
}

type RunStatus = "idle" | "starting" | "running" | "finished" | "error";
type SandboxStatus = "pending" | "ready" | "unavailable";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function PlayablePage({
  slug,
  name,
  graphRaw,
  defaultPayload,
  allowedParams,
}: PlayablePageProps) {
  const graph = graphRaw as GraphIR;
  const { nodes: initialNodes, edges: initialEdges } = graphToReactFlow(graph);

  const [forking, setForking] = useState(false);
  const [forkError, setForkError] = useState<string | null>(null);
  const handleFork = useCallback(async () => {
    setForking(true);
    setForkError(null);
    try {
      const { docId } = await forkPublished(slug);
      window.location.assign(`/?doc=${encodeURIComponent(docId)}`);
    } catch (err) {
      setForkError(err instanceof Error ? err.message : String(err));
      setForking(false);
    }
  }, [slug]);

  const [nodes, , ] = useNodesState(initialNodes);
  const [edges, , ] = useEdgesState(initialEdges);

  const [payload, setPayload] = useState(
    typeof defaultPayload === "string" ? defaultPayload : JSON.stringify(defaultPayload)
  );

  const [runStatus, setRunStatus] = useState<RunStatus>("idle");
  const [sandboxStatus, setSandboxStatus] = useState<SandboxStatus>("pending");
  const [sandboxReason, setSandboxReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<LogEntry[]>([]);

  const { applyEvent, nodeOverlays, edgeOverlays, runActive, reset: resetOverlay } =
    useRunOverlay();

  const eventSourceRef = useRef<EventSource | null>(null);

  const RUNTIME_URL = getRuntimeUrl();

  const handleReset = useCallback(() => {
    resetOverlay();
    setRunStatus("idle");
    setSandboxStatus("pending");
    setSandboxReason("");
    setError(null);
    setEvents([]);
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, [resetOverlay]);

  const handlePlay = useCallback(async () => {
    handleReset();
    setRunStatus("starting");

    // Parse payload
    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(payload);
    } catch {
      setError("Payload is not valid JSON");
      setRunStatus("error");
      return;
    }

    // Start run via runtime POST /runs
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

    // SSE
    if (eventSourceRef.current) eventSourceRef.current.close();
    const es = new EventSource(`${RUNTIME_URL}/runs/${runId}/events`);
    eventSourceRef.current = es;

    const SSE_EVENTS = [
      "run_started", "sandbox_ready", "sandbox_unavailable",
      "node_entered", "node_exited", "node_failed", "edge_fired",
      "log", "run_finished", "run_error", "run_cancelled",
    ];

    for (const evtType of SSE_EVENTS) {
      es.addEventListener(evtType, (e: MessageEvent) => {
        try {
          const data = JSON.parse(e.data) as Record<string, unknown>;

          setEvents((prev) => [
            ...prev,
            { id: `${evtType}-${Date.now()}`, type: evtType, timestamp: new Date().toISOString(), data },
          ]);

          applyEvent(evtType, data);

          switch (evtType) {
            case "run_started": setRunStatus("running"); break;
            case "sandbox_ready": setSandboxStatus("ready"); break;
            case "sandbox_unavailable":
              setSandboxStatus("unavailable");
              setSandboxReason(String(data["reason"] ?? ""));
              break;
            case "run_finished": setRunStatus("finished"); break;
            case "run_error":
              setRunStatus("error");
              setError(String(data["error"] ?? "Run failed"));
              break;
          }
        } catch {
          // ignore
        }
        if (evtType === "run_finished" || evtType === "run_error" || evtType === "run_cancelled") {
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
  }, [payload, graph, applyEvent, handleReset, RUNTIME_URL]);

  const isRunning = runStatus === "starting" || runStatus === "running";

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#080c14]">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-2 border-b border-zinc-800 bg-[#0d1117] shrink-0">
        <a href="/" className="text-orange-400 font-bold tracking-tight text-lg">
          ⚡ Livewire
        </a>
        <span className="text-zinc-600 text-xs font-mono">playable</span>
        <span className="text-zinc-500 text-sm font-medium ml-2">{name}</span>
        <div className="flex-1" />
        <span className="text-zinc-600 text-xs font-mono">/p/{slug}</span>

        {/* Sandbox badge */}
        {sandboxStatus !== "pending" && (
          <span
            className={`text-[11px] px-2 py-0.5 rounded border font-mono ${
              sandboxStatus === "ready"
                ? "bg-green-900 border-green-700 text-green-300"
                : "bg-yellow-900 border-yellow-700 text-yellow-300"
            }`}
          >
            {sandboxStatus === "ready"
              ? "sandbox: ready"
              : `sandbox: unavailable — ${sandboxReason}`}
          </span>
        )}

        {forkError && <span className="text-red-400 text-xs">{forkError}</span>}
        <button
          onClick={() => void handleFork()}
          disabled={forking}
          title="Copy this graph into a new editable document"
          className="text-zinc-400 hover:text-zinc-200 text-xs px-2 py-1 rounded border border-zinc-700
                     hover:border-zinc-500 disabled:opacity-40 transition-colors"
        >
          {forking ? "Forking…" : "Fork"}
        </button>

        {/* Play / Reset */}
        <button
          onClick={handleReset}
          disabled={isRunning}
          className="text-zinc-500 hover:text-zinc-300 text-xs px-2 py-1 rounded border border-zinc-700
                     hover:border-zinc-500 disabled:opacity-40 transition-colors"
        >
          Reset
        </button>
        <button
          onClick={() => void handlePlay()}
          disabled={isRunning}
          className={`flex items-center gap-1.5 px-4 py-1.5 rounded font-semibold text-sm transition-colors
            disabled:opacity-50 disabled:cursor-not-allowed
            ${isRunning
              ? "bg-orange-900 text-orange-300 border border-orange-700"
              : "bg-orange-500 hover:bg-orange-400 text-white"
            }`}
        >
          {isRunning ? (
            <>
              <span className="inline-block w-3 h-3 border-2 border-orange-300 border-t-transparent rounded-full animate-spin" />
              Running…
            </>
          ) : (
            <>▶ Play</>
          )}
        </button>

        <span
          className={`text-xs font-mono px-2 py-0.5 rounded border ${
            runStatus === "finished" ? "bg-green-900 border-green-700 text-green-300"
            : runStatus === "error" ? "bg-red-900 border-red-700 text-red-300"
            : runStatus === "running" || runStatus === "starting"
            ? "bg-orange-900 border-orange-700 text-orange-300"
            : "bg-zinc-800 border-zinc-700 text-zinc-500"
          }`}
        >
          {runStatus}
        </span>
      </div>

      {/* Main */}
      <div className="flex flex-1 min-h-0">
        {/* Canvas — read-only */}
        <div className="flex-1 min-h-0">
          <LivewireCanvas
            nodes={nodes}
            edges={edges}
            nodeOverlays={nodeOverlays}
            edgeOverlays={edgeOverlays}
            runActive={runActive}
            readOnly
          />
        </div>

        {/* Right panel: payload + event log */}
        <div className="w-80 flex flex-col border-l border-zinc-800 bg-[#0d1117]">
          {/* Payload editor */}
          <div className="p-3 border-b border-zinc-800">
            <div className="text-zinc-500 text-xs uppercase tracking-wider mb-1">
              Trigger payload
              {allowedParams.length > 0 && (
                <span className="text-zinc-600 ml-2 normal-case">
                  (editable: {allowedParams.join(", ")})
                </span>
              )}
            </div>
            <textarea
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
              disabled={isRunning}
              rows={5}
              className="w-full bg-zinc-900 border border-zinc-700 rounded px-2 py-1.5 text-zinc-200
                         font-mono text-xs resize-none focus:outline-none focus:border-orange-500
                         disabled:opacity-50"
            />
          </div>

          {/* Error */}
          {error && (
            <div className="px-3 py-2 text-red-400 text-xs border-b border-zinc-800">
              ⚠ {error}
            </div>
          )}

          {/* Event log */}
          <div className="flex-1 min-h-0 overflow-hidden">
            <EventLog entries={events} />
          </div>
        </div>
      </div>
    </div>
  );
}

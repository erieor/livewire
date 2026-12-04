"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  addEdge,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
  type Connection,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import {
  LivewireCanvas,
  useRunOverlay,
} from "@livewire/canvas-engine";

import { makeDemoNodes, makeDemoEdges } from "@/lib/demoGraph";
import { serializeGraph } from "@/lib/serialize";
import { CATALOG_BY_TYPE, collectParams } from "@/lib/nodeCatalog";
import {
  createDocument,
  authHeaders,
  updateDocument,
  getDocument,
  publishGraph,
  getRuntimeUrl,
  getDocAccess,
  type DocAccess,
} from "@/lib/api";
import { editLockFromAccess } from "@/lib/editLock";
import { useCollabProvider } from "@/lib/useCollabProvider";
import { useCollabCanvas } from "@/lib/useCollabCanvas";

import NodePalette from "./NodePalette";
import NodeConfigPanel from "./NodeConfigPanel";
import PayloadEditor from "./PayloadEditor";
import ParamBar from "./ParamBar";
import EdgePanel from "./EdgePanel";
import EventLog, { type LogEntry } from "./EventLog";
import Toolbar from "./Toolbar";
import SaveDocumentModal from "./SaveDocumentModal";
import OpenDocumentModal from "./OpenDocumentModal";
import DocumentPanelModal from "./DocumentPanelModal";
import PublishModal from "./PublishModal";
import CollabCursors from "./CollabCursors";
import AiChatPanel from "./AiChatPanel";
import ImportModal from "./ImportModal";
import { graphToCanvas } from "@/lib/graphConvert";
import type { GraphIR } from "@livewire/graph-ir";

type RunStatus = "idle" | "starting" | "running" | "paused" | "finished" | "error" | "cancelled";
type SandboxStatus = "pending" | "ready" | "unavailable";

export default function StudioShell() {
  const [nodes, setNodes, onNodesChange] = useNodesState(makeDemoNodes());
  const [edges, setEdges, onEdgesChange] = useEdgesState(makeDemoEdges());

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [payload, setPayload] = useState('{ "kind": "ok" }');

  const [runStatus, setRunStatus] = useState<RunStatus>("idle");
  const [sandboxStatus, setSandboxStatus] = useState<SandboxStatus>("pending");
  const [sandboxReason, setSandboxReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [events, setEvents] = useState<LogEntry[]>([]);
  const [runId, setRunId] = useState<string | null>(null);
  const [failedNodeId, setFailedNodeId] = useState<string | null>(null);
  const [graphKind, setGraphKind] = useState<GraphIR["kind"]>("dag");

  // Document / publish state
  const [docId, setDocId] = useState<string | null>(null);
  const [docName, setDocName] = useState<string | null>(null);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [showOpenModal, setShowOpenModal] = useState(false);
  const [showDocPanel, setShowDocPanel] = useState(false);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [publishedSlug, setPublishedSlug] = useState<string | null>(null);

  // Viewer lock. The role comes only from GET /documents/:id/access (the runtime).
  // Refetched when a document is opened and when the tab regains focus, so an
  // upgrade or downgrade of the signed-in role takes effect without a reload.
  const [access, setAccess] = useState<DocAccess | null>(null);
  const { locked, reason: lockReason } = editLockFromAccess(docId !== null, access);
  const lockedRef = useRef(false);
  lockedRef.current = locked;
  useEffect(() => {
    if (!docId) {
      setAccess(null);
      return;
    }
    let alive = true;
    const refresh = () => {
      getDocAccess(docId)
        .then((a) => { if (alive) setAccess(a); })
        .catch(() => { /* unknown: server still enforces */ });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      alive = false;
      window.removeEventListener("focus", refresh);
    };
  }, [docId]);

  // AI chat (optional, key-gated). Off by default; nothing here runs unless opened.
  const [showAi, setShowAi] = useState(false);
  const [aiUndo, setAiUndo] = useState<{ nodes: Node[]; edges: Edge[] } | null>(null);
  const latest = useRef<{ nodes: Node[]; edges: Edge[] }>({ nodes: [], edges: [] });

  // Run overlay from canvas engine
  const { applyEvent, nodeOverlays, edgeOverlays, runActive, reset: resetOverlay } =
    useRunOverlay();

  // ---------------------------------------------------------------------------
  // Realtime collab
  // ---------------------------------------------------------------------------

  const collab = useCollabProvider(docId);
  const ydoc = collab?.ydoc ?? null;
  const awareness = collab?.provider.awareness ?? null;
  const collabConnected = collab?.connected ?? false;

  const { onNodesChangeSynced, onEdgesChangeSynced } = useCollabCanvas(
    ydoc,
    nodes,
    setNodes,
    edges,
    setEdges
  );

  // Push local cursor position and display name via Awareness
  const canvasRef = useRef<HTMLDivElement>(null);
  const guestName = useRef(`Guest ${Math.floor(Math.random() * 9000) + 1000}`);

  useEffect(() => {
    if (!awareness) return;
    awareness.setLocalStateField("name", docName ?? guestName.current);
  }, [awareness, docName]);

  const handleCanvasMouseMove = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!awareness || !canvasRef.current) return;
      const rect = canvasRef.current.getBoundingClientRect();
      awareness.setLocalStateField("x", e.clientX - rect.left);
      awareness.setLocalStateField("y", e.clientY - rect.top);
    },
    [awareness]
  );

  // ---------------------------------------------------------------------------
  // Sync nodes/edges to Yjs after every local change
  // ---------------------------------------------------------------------------

  // After nodes change, push to Yjs
  const handleNodesChange = useCallback(
    (changes: Parameters<typeof onNodesChange>[0]) => {
      if (lockedRef.current) return;
      onNodesChange(changes);
    },
    [onNodesChange]
  );

  // After edges change, push to Yjs
  const handleEdgesChange = useCallback(
    (changes: Parameters<typeof onEdgesChange>[0]) => {
      if (lockedRef.current) return;
      onEdgesChange(changes);
    },
    [onEdgesChange]
  );

  // Sync to Yjs whenever nodes/edges change (local changes)
  useEffect(() => {
    if (lockedRef.current) return; // viewers never push local state into the room
    onNodesChangeSynced(nodes);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodes, onNodesChangeSynced]);

  useEffect(() => {
    if (lockedRef.current) return;
    onEdgesChangeSynced(edges);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edges, onEdgesChangeSynced]);

  // ---------------------------------------------------------------------------

  latest.current = { nodes, edges };

  const getAiGraph = useCallback(
    (): GraphIR => serializeGraph(latest.current.nodes, latest.current.edges, graphKind),
    [graphKind]
  );

  const applyAiGraph = useCallback(
    (graph: GraphIR) => {
      if (lockedRef.current) return;
      const prev = latest.current;
      setAiUndo({ nodes: prev.nodes, edges: prev.edges });
      const next = graphToCanvas(graph, prev.nodes);
      setNodes(next.nodes);
      setEdges(next.edges);
      setGraphKind(graph.kind);
      setSelectedNodeId(null);
    },
    [setNodes, setEdges]
  );

  const handleImportGraph = useCallback(
    (graph: GraphIR, importedPayload?: unknown) => {
      if (lockedRef.current) return;
      const prev = latest.current;
      setAiUndo({ nodes: prev.nodes, edges: prev.edges });
      const next = graphToCanvas(graph, []);
      setNodes(next.nodes);
      setEdges(next.edges);
      setGraphKind(graph.kind);
      setSelectedNodeId(null);
      if (importedPayload !== undefined) setPayload(JSON.stringify(importedPayload, null, 2));
    },
    [setNodes, setEdges]
  );

  const undoAiGraph = useCallback(() => {
    if (!aiUndo || lockedRef.current) return;
    setNodes(aiUndo.nodes);
    setEdges(aiUndo.edges);
    setAiUndo(null);
  }, [aiUndo, setNodes, setEdges]);

  const eventSourceRef = useRef<EventSource | null>(null);
  const nodeCounter = useRef(10);

  const RUNTIME_URL = getRuntimeUrl();

  // ---------------------------------------------------------------------------
  // ReactFlow callbacks
  // ---------------------------------------------------------------------------

  const onConnect = useCallback(
    (connection: Connection) =>
      !lockedRef.current &&
      setEdges((eds) =>
        addEdge({ ...connection, type: "livewireEdge", data: {} }, eds)
      ),
    [setEdges]
  );

  const onNodeClick = useCallback((_evt: React.MouseEvent, node: Node) => {
    setSelectedNodeId(node.id);
    setSelectedEdgeId(null);
  }, []);

  const onEdgeClick = useCallback((_evt: React.MouseEvent, edge: Edge) => {
    setSelectedEdgeId(edge.id);
    setSelectedNodeId(null);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNodeId(null);
    setSelectedEdgeId(null);
  }, []);

  const handleEdgeWhen = useCallback(
    (edgeId: string, when: string) => {
      if (lockedRef.current) return;
      setEdges((es) =>
        es.map((e) =>
          e.id === edgeId
            ? { ...e, label: when, data: { ...(e.data as Record<string, unknown> | undefined), when: when || undefined } }
            : e
        )
      );
    },
    [setEdges]
  );

  // ---------------------------------------------------------------------------
  // Add node from palette
  // ---------------------------------------------------------------------------

  const handleAddNode = useCallback(
    (nodeType: string) => {
      if (lockedRef.current) return;
      const id = `${nodeType}-${++nodeCounter.current}`;
      const entry = CATALOG_BY_TYPE[nodeType];
      const config = JSON.parse(JSON.stringify(entry?.defaults ?? { label: nodeType })) as Record<string, unknown>;
      const label = String(config["label"] ?? entry?.label ?? nodeType);
      const newNode: Node = {
        id,
        type: "livewireNode",
        position: { x: 200 + Math.random() * 200, y: 100 + Math.random() * 200 },
        data: { label, nodeType, config },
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
      if (lockedRef.current) return;
      setNodes((ns) =>
        ns.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                data: {
                  ...n.data,
                  config,
                  label:
                    (config["label"] as string | undefined) ?? (n.data as Record<string,unknown>)["label"],
                },
              }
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
    resetOverlay();
    setRunStatus("idle");
    setSandboxStatus("pending");
    setSandboxReason("");
    setError(null);
    setEvents([]);
    setRunId(null);
    setFailedNodeId(null);
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, [resetOverlay]);

  // ---------------------------------------------------------------------------
  // SSE event dispatch — routes to canvas engine overlay + event log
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

      // Hand off to canvas engine overlay
      applyEvent(type, data);

      // Also handle run-level status changes in shell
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
        case "run_paused":
          setRunStatus("paused");
          break;
        case "run_resumed":
          setRunStatus("running");
          break;
        case "node_failed":
          setFailedNodeId(String(data["nodeId"] ?? ""));
          break;
        case "run_cancelled":
          setRunStatus("cancelled");
          break;
        case "run_finished":
          setRunStatus("finished");
          break;
        case "run_error":
          setRunStatus("error");
          setError(String(data["error"] ?? "Run failed"));
          break;
      }
    },
    [applyEvent]
  );

  const openEvents = useCallback(
    (id: string) => {
      if (eventSourceRef.current) {
        eventSourceRef.current.close();
      }
      const es = new EventSource(`${RUNTIME_URL}/runs/${id}/events`);
      eventSourceRef.current = es;

      const SSE_EVENTS = [
        "run_started", "sandbox_ready", "sandbox_unavailable",
        "node_entered", "node_exited", "node_failed", "edge_fired",
        "log", "run_paused", "run_resumed", "run_step",
        "run_finished", "run_error", "run_cancelled",
      ];
      const TERMINAL = new Set(["run_finished", "run_error", "run_cancelled"]);

      for (const evtType of SSE_EVENTS) {
        es.addEventListener(evtType, (e: MessageEvent) => {
          try {
            const data = JSON.parse(e.data) as Record<string, unknown>;
            dispatchRunEvent(evtType, data);
          } catch {
            // ignore parse errors
          }
          if (TERMINAL.has(evtType)) {
            es.close();
            eventSourceRef.current = null;
          }
        });
      }

      es.onerror = () => {
        setRunStatus((s) => (s === "running" || s === "starting" || s === "paused" ? "error" : s));
        setError("SSE connection lost");
        es.close();
        eventSourceRef.current = null;
      };
    },
    [RUNTIME_URL, dispatchRunEvent]
  );

  // ---------------------------------------------------------------------------
  // Play
  // ---------------------------------------------------------------------------

  const handlePlay = useCallback(async () => {
    // Viewers cannot run (the runtime requires write). Fail closed.
    if (lockedRef.current) {
      setError("Read-only: viewers cannot run this document.");
      return;
    }
    // Reset first
    resetOverlay();
    setEvents([]);
    setError(null);
    setSandboxStatus("pending");
    setSandboxReason("");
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

    // Capture current nodes/edges
    let currentNodes: Node[] = [];
    let currentEdges: Edge[] = [];
    setNodes((ns) => { currentNodes = ns; return ns; });
    setEdges((es) => { currentEdges = es; return es; });
    await new Promise<void>((r) => setTimeout(r, 0));

    const graph = serializeGraph(currentNodes, currentEdges, graphKind);

    // POST to runtime. Param controls are sent explicitly as `params`; docId lets
    // state/table nodes persist across runs when a document is open.
    let newRunId: string;
    try {
      const res = await fetch(`${RUNTIME_URL}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({
          graph,
          payload: parsedPayload,
          params: collectParams(currentNodes),
          ...(docId ? { docId } : {}),
        }),
      });
      if (!res.ok) {
        const err = (await res.json()) as { error?: string };
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }
      const json = (await res.json()) as { runId: string };
      newRunId = json.runId;
    } catch (err) {
      setError(`Failed to start run: ${String(err)}`);
      setRunStatus("error");
      return;
    }
    setRunId(newRunId);
    setFailedNodeId(null);
    openEvents(newRunId);
  }, [payload, docId, graphKind, openEvents, setNodes, setEdges, RUNTIME_URL, resetOverlay]);

  // ---------------------------------------------------------------------------
  // Live debug controls + rerun from failure
  // ---------------------------------------------------------------------------

  const control = useCallback(
    async (action: "pause" | "resume" | "step" | "cancel") => {
      if (!runId) return;
      try {
        const res = await fetch(`${RUNTIME_URL}/runs/${runId}/${action}`, { method: "POST" });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { error?: string };
          setError(err.error ?? `${action} failed (HTTP ${res.status})`);
        }
      } catch (err) {
        setError(`${action} failed: ${String(err)}`);
      }
    },
    [runId, RUNTIME_URL]
  );

  const handleRerun = useCallback(async () => {
    if (!runId) return;
    if (lockedRef.current) {
      setError("Read-only: viewers cannot run this document.");
      return;
    }
    setError(null);
    try {
      const res = await fetch(`${RUNTIME_URL}/runs/${runId}/rerun`, { method: "POST" });
      const json = (await res.json()) as { runId?: string; error?: string };
      if (!res.ok || !json.runId) throw new Error(json.error ?? `HTTP ${res.status}`);
      // Keep earlier overlays/events: the rerun only re-executes from the failed node.
      setRunStatus("starting");
      setFailedNodeId(null);
      setRunId(json.runId);
      openEvents(json.runId);
    } catch (err) {
      setError(`Rerun failed: ${String(err)}`);
    }
  }, [runId, RUNTIME_URL, openEvents]);

  // ---------------------------------------------------------------------------
  // Save
  // ---------------------------------------------------------------------------

  const handleSave = useCallback(
    async (name: string) => {
      if (lockedRef.current) throw new Error("Read-only: viewers cannot save this document.");
      let currentNodes: Node[] = [];
      let currentEdges: Edge[] = [];
      setNodes((ns) => { currentNodes = ns; return ns; });
      setEdges((es) => { currentEdges = es; return es; });
      await new Promise<void>((r) => setTimeout(r, 0));

      const graph = serializeGraph(currentNodes, currentEdges, graphKind);

      if (docId) {
        await updateDocument(docId, { name, graph, params: payload });
        setDocName(name);
      } else {
        const { docId: newId } = await createDocument({ name, graph, params: payload });
        setDocId(newId);
        setDocName(name);
      }
    },
    [docId, payload, graphKind, setNodes, setEdges]
  );

  // ---------------------------------------------------------------------------
  // Open
  // ---------------------------------------------------------------------------

  const handleOpen = useCallback(
    async (id: string) => {
      const doc = await getDocument(id);
      // Convert GraphIR nodes/edges to ReactFlow format
      const rfNodes: Node[] = doc.graph.nodes.map((n) => ({
        id: n.id,
        type: "livewireNode",
        position: { x: 100, y: 100 }, // positions not stored in IR, default
        data: {
          label: (n.config["label"] as string | undefined) ?? n.id,
          nodeType: n.type,
          config: n.config,
        },
      }));
      const rfEdges: Edge[] = doc.graph.edges.map((e) => ({
        id: e.id,
        source: e.from,
        target: e.to,
        type: "livewireEdge",
        label: e.when ?? "",
        data: { when: e.when },
      }));
      setNodes(rfNodes);
      setEdges(rfEdges);
      setGraphKind(doc.graph.kind ?? "dag");
      setDocId(id);
      setDocName(doc.name);
      try {
        setPayload(typeof doc.params === "string" ? doc.params : JSON.stringify(doc.params));
      } catch {
        setPayload("{}");
      }
      resetVisualization();
    },
    [setNodes, setEdges, resetVisualization]
  );

  // Open a document from /?doc=<id> (used by "Fork" on a published page).
  const openedFromUrl = useRef(false);
  useEffect(() => {
    if (openedFromUrl.current) return;
    const id = new URLSearchParams(window.location.search).get("doc");
    if (!id) return;
    openedFromUrl.current = true;
    handleOpen(id).catch(() => {});
  }, [handleOpen]);

  // ---------------------------------------------------------------------------
  // Publish
  // ---------------------------------------------------------------------------

  const handlePublish = useCallback(
    async (name: string): Promise<{ slug: string; url: string }> => {
      if (lockedRef.current) throw new Error("Read-only: viewers cannot publish this document.");
      let currentNodes: Node[] = [];
      let currentEdges: Edge[] = [];
      setNodes((ns) => { currentNodes = ns; return ns; });
      setEdges((es) => { currentEdges = es; return es; });
      await new Promise<void>((r) => setTimeout(r, 0));

      const graph = serializeGraph(currentNodes, currentEdges, graphKind);
      const result = await publishGraph({
        name,
        graph,
        payload,
        docId: docId ?? undefined,
      });
      setPublishedSlug(result.slug);
      return result;
    },
    [payload, docId, graphKind, setNodes, setEdges]
  );

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedEdge = edges.find((e) => e.id === selectedEdgeId) ?? null;

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden">
      {/* Toolbar */}
      <Toolbar
        runStatus={runStatus}
        sandboxStatus={sandboxStatus}
        sandboxReason={sandboxReason}
        onPlay={() => void handlePlay()}
        onReset={resetVisualization}
        onSave={() => setShowSaveModal(true)}
        onOpen={() => setShowOpenModal(true)}
        onDocPanel={docId ? () => setShowDocPanel(true) : undefined}
        onPublish={() => setShowPublishModal(true)}
        onImport={() => setShowImportModal(true)}
        docName={docName}
        error={error}
        collabConnected={collabConnected}
        collabActive={docId !== null}
        onToggleAi={() => setShowAi((v) => !v)}
        aiOpen={showAi}
        onPause={() => void control("pause")}
        onResume={() => void control("resume")}
        onStep={() => void control("step")}
        onCancel={() => void control("cancel")}
        failedNodeId={failedNodeId}
        onRerun={() => void handleRerun()}
        graphKind={graphKind}
        onGraphKindChange={(k) => { if (!lockedRef.current) setGraphKind(k); }}
        readOnly={locked}
        readOnlyReason={lockReason}
      />
      {locked && (
        <div data-testid="viewer-lock-banner" className="px-4 py-1 text-xs bg-amber-950 text-amber-300 border-b border-amber-800 shrink-0">
          {lockReason} You can inspect nodes and pan or zoom, but edits, Play, Save, Publish and Import are disabled.
        </div>
      )}

      {/* Main area */}
      <div className="flex flex-1 min-h-0">
        {/* Left palette */}
        <NodePalette onAddNode={handleAddNode} readOnly={locked} />

        {/* Canvas + bottom panels */}
        <div className="flex flex-col flex-1 min-w-0">
          {/* Canvas */}
          <div
            className="flex-1 min-h-0 relative"
            data-testid="canvas-wrapper"
            data-readonly={locked ? "true" : "false"}
            ref={canvasRef}
            onMouseMove={handleCanvasMouseMove}
          >
            <LivewireCanvas
              nodes={nodes}
              edges={edges}
              onNodesChange={handleNodesChange}
              onEdgesChange={handleEdgesChange}
              onConnect={onConnect}
              onNodeClick={onNodeClick}
              onEdgeClick={onEdgeClick}
              onPaneClick={onPaneClick}
              nodeOverlays={nodeOverlays}
              edgeOverlays={edgeOverlays}
              runActive={runActive}
              readOnly={locked}
            />
            {/* Collab peer cursors */}
            <CollabCursors
              awareness={awareness}
              localClientId={ydoc?.clientID ?? null}
            />
          </div>

          {/* Param controls (slider / switch / text nodes) */}
          <ParamBar nodes={nodes} onChange={handleUpdateConfig} readOnly={locked} />

          {/* Payload editor */}
          <PayloadEditor
            value={payload}
            onChange={setPayload}
            disabled={runStatus === "running" || runStatus === "starting" || runStatus === "paused"}
          />

          {/* Event log */}
          <EventLog entries={events} />
        </div>

        {/* Right config panel */}
        <NodeConfigPanel
          node={selectedNode}
          onClose={() => setSelectedNodeId(null)}
          onUpdateConfig={handleUpdateConfig}
          readOnly={locked}
        />

        {selectedEdge && (
          <EdgePanel edge={selectedEdge} onChange={handleEdgeWhen} onClose={() => setSelectedEdgeId(null)} readOnly={locked} />
        )}

        {showAi && (
          <AiChatPanel
            getGraph={getAiGraph}
            onApplyGraph={applyAiGraph}
            onUndo={undoAiGraph}
            canUndo={aiUndo !== null && !locked}
            readOnly={locked}
            onClose={() => setShowAi(false)}
          />
        )}
      </div>

      {/* Modals */}
      {showSaveModal && (
        <SaveDocumentModal
          initialName={docName ?? ""}
          onSave={handleSave}
          onClose={() => setShowSaveModal(false)}
        />
      )}
      {showOpenModal && (
        <OpenDocumentModal
          onOpen={handleOpen}
          onClose={() => setShowOpenModal(false)}
        />
      )}
      {showDocPanel && docId && (
        <DocumentPanelModal
          docId={docId}
          onRestored={() => handleOpen(docId)}
          onClose={() => setShowDocPanel(false)}
        />
      )}
      {showImportModal && (
        <ImportModal
          onImport={handleImportGraph}
          onClose={() => setShowImportModal(false)}
        />
      )}
      {showPublishModal && (
        <PublishModal
          slug={publishedSlug}
          initialName={docName ?? ""}
          onPublish={handlePublish}
          onClose={() => { setShowPublishModal(false); setPublishedSlug(null); }}
        />
      )}
    </div>
  );
}

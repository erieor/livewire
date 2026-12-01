"use client";

/**
 * Bidirectional binding between ReactFlow nodes/edges and a shared Y.Doc.
 *
 * When a Y.Doc is provided (collab active):
 *   - Local node/edge changes are written to Y.Map entries.
 *   - Remote changes from the Y.Map trigger a ReactFlow state update.
 *   - On first sync, the Y.Doc state is hydrated into ReactFlow.
 *
 * When ydoc is null (no collab), the hook is a no-op — callers manage state themselves.
 */

import { useEffect, useRef, useCallback } from "react";
import type { Node, Edge } from "@xyflow/react";
import * as Y from "yjs";

type SetNodes = React.Dispatch<React.SetStateAction<Node[]>>;
type SetEdges = React.Dispatch<React.SetStateAction<Edge[]>>;

export function useCollabCanvas(
  ydoc: Y.Doc | null,
  nodes: Node[],
  setNodes: SetNodes,
  edges: Edge[],
  setEdges: SetEdges
): {
  onNodesChangeSynced: (nodes: Node[]) => void;
  onEdgesChangeSynced: (edges: Edge[]) => void;
} {
  const isSyncingRef = useRef(false);

  // Write local changes to Yjs (called after ReactFlow state update)
  const onNodesChangeSynced = useCallback(
    (updatedNodes: Node[]) => {
      if (!ydoc || isSyncingRef.current) return;
      const yNodes = ydoc.getMap<string>("nodes");
      ydoc.transact(() => {
        // Add/update
        for (const node of updatedNodes) {
          yNodes.set(node.id, JSON.stringify(node));
        }
        // Remove deleted
        const currentIds = new Set(updatedNodes.map((n) => n.id));
        for (const key of yNodes.keys()) {
          if (!currentIds.has(key)) {
            yNodes.delete(key);
          }
        }
      }, "local");
    },
    [ydoc]
  );

  const onEdgesChangeSynced = useCallback(
    (updatedEdges: Edge[]) => {
      if (!ydoc || isSyncingRef.current) return;
      const yEdges = ydoc.getMap<string>("edges");
      ydoc.transact(() => {
        for (const edge of updatedEdges) {
          yEdges.set(edge.id, JSON.stringify(edge));
        }
        const currentIds = new Set(updatedEdges.map((e) => e.id));
        for (const key of yEdges.keys()) {
          if (!currentIds.has(key)) {
            yEdges.delete(key);
          }
        }
      }, "local");
    },
    [ydoc]
  );

  // Observe remote changes and apply to ReactFlow state
  useEffect(() => {
    if (!ydoc) return;

    const yNodes = ydoc.getMap<string>("nodes");
    const yEdges = ydoc.getMap<string>("edges");

    const nodesObserver = (_: Y.YMapEvent<string>, transaction: Y.Transaction) => {
      if (transaction.origin === "local") return;
      isSyncingRef.current = true;
      const remoteNodes = [...yNodes.values()].map((v) => JSON.parse(v) as Node);
      setNodes(remoteNodes);
      isSyncingRef.current = false;
    };

    const edgesObserver = (_: Y.YMapEvent<string>, transaction: Y.Transaction) => {
      if (transaction.origin === "local") return;
      isSyncingRef.current = true;
      const remoteEdges = [...yEdges.values()].map((v) => JSON.parse(v) as Edge);
      setEdges(remoteEdges);
      isSyncingRef.current = false;
    };

    yNodes.observe(nodesObserver);
    yEdges.observe(edgesObserver);

    return () => {
      yNodes.unobserve(nodesObserver);
      yEdges.unobserve(edgesObserver);
    };
  }, [ydoc, setNodes, setEdges]);

  // Sync initial local state into Yjs when doc becomes available
  const prevYdocRef = useRef<Y.Doc | null>(null);
  useEffect(() => {
    if (!ydoc || prevYdocRef.current === ydoc) return;
    prevYdocRef.current = ydoc;

    // If the Y.Doc has no nodes yet, push our current local state
    const yNodes = ydoc.getMap<string>("nodes");
    const yEdges = ydoc.getMap<string>("edges");
    if (yNodes.size === 0 && nodes.length > 0) {
      ydoc.transact(() => {
        for (const node of nodes) {
          yNodes.set(node.id, JSON.stringify(node));
        }
      }, "local");
    }
    if (yEdges.size === 0 && edges.length > 0) {
      ydoc.transact(() => {
        for (const edge of edges) {
          yEdges.set(edge.id, JSON.stringify(edge));
        }
      }, "local");
    }
  }, [ydoc, nodes, edges]);

  return { onNodesChangeSynced, onEdgesChangeSynced };
}

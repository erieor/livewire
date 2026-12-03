import { useCallback, useRef, useState } from "react";
import type { NodeOverlay, EdgeOverlay, RunOverlayState } from "./types.js";

/**
 * useRunOverlay — drives the visual overlay state from SSE events.
 *
 * Usage:
 *   const { applyEvent, nodeOverlays, edgeOverlays, runActive, reset } = useRunOverlay()
 *   // On each SSE event:
 *   applyEvent(type, data)
 *   // Pass nodeOverlays / edgeOverlays into LivewireCanvas
 */
export function useRunOverlay(): RunOverlayState & {
  applyEvent: (type: string, data: Record<string, unknown>) => void;
  reset: () => void;
} {
  const nodeOverlaysRef = useRef(new Map<string, NodeOverlay>());
  const edgeOverlaysRef = useRef(new Map<string, EdgeOverlay>());
  // Incrementing counter forces re-render without replacing the maps
  const [, setTick] = useState(0);
  const [runActive, setRunActive] = useState(false);

  const bump = useCallback(() => setTick((t) => t + 1), []);

  const reset = useCallback(() => {
    nodeOverlaysRef.current.clear();
    edgeOverlaysRef.current.clear();
    setRunActive(false);
    bump();
  }, [bump]);

  const applyEvent = useCallback(
    (type: string, data: Record<string, unknown>) => {
      switch (type) {
        case "run_started": {
          // Mark all existing edges as "run active" for the idle animation
          for (const [id, ov] of edgeOverlaysRef.current) {
            edgeOverlaysRef.current.set(id, { ...ov, runActive: true });
          }
          setRunActive(true);
          bump();
          break;
        }

        case "node_entered": {
          const nodeId = String(data["nodeId"] ?? "");
          if (!nodeId) break;
          nodeOverlaysRef.current.set(nodeId, {
            active: true,
            completed: false,
            hasError: false,
            input: data["input"],
            output: undefined,
            activatedAt: Date.now(),
          });
          bump();
          break;
        }

        case "node_exited": {
          const nodeId = String(data["nodeId"] ?? "");
          if (!nodeId) break;
          const existing = nodeOverlaysRef.current.get(nodeId);
          nodeOverlaysRef.current.set(nodeId, {
            active: false,
            completed: true,
            hasError: false,
            input: existing?.input,
            output: data["output"],
            activatedAt: existing?.activatedAt,
          });
          bump();
          break;
        }

        case "node_failed":
        case "node_error": {
          const nodeId = String(data["nodeId"] ?? "");
          if (!nodeId) break;
          const existing = nodeOverlaysRef.current.get(nodeId);
          nodeOverlaysRef.current.set(nodeId, {
            active: false,
            completed: false,
            hasError: true,
            error: data["error"] === undefined ? undefined : String(data["error"]),
            input: data["input"] !== undefined ? data["input"] : existing?.input,
            output: undefined,
            activatedAt: existing?.activatedAt,
          });
          bump();
          break;
        }

        case "edge_fired": {
          const edgeId = String(data["edgeId"] ?? "");
          if (!edgeId) break;
          edgeOverlaysRef.current.set(edgeId, {
            fired: true,
            firedAt: Date.now(),
            runActive: true,
          });
          bump();
          break;
        }

        case "run_finished":
        case "run_cancelled":
        case "run_error": {
          // Deactivate all active nodes; settle edges
          for (const [id, ov] of nodeOverlaysRef.current) {
            if (ov.active) {
              nodeOverlaysRef.current.set(id, { ...ov, active: false });
            }
          }
          // Turn off runActive on edges so idle animation stops
          for (const [id, ov] of edgeOverlaysRef.current) {
            edgeOverlaysRef.current.set(id, { ...ov, runActive: false });
          }
          setRunActive(false);
          bump();
          break;
        }
      }
    },
    [bump]
  );

  return {
    applyEvent,
    nodeOverlays: nodeOverlaysRef.current,
    edgeOverlays: edgeOverlaysRef.current,
    runActive,
    reset,
  };
}

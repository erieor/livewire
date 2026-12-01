"use client";

/**
 * Renders coloured peer cursors and name tags over the canvas.
 *
 * Each connected peer broadcasts { x, y, name } via Yjs Awareness.
 * This component reads those states and positions absolutely-positioned
 * labels over the canvas container.
 */

import { useEffect, useState } from "react";

// Use a structural interface to avoid importing from y-protocols/awareness directly
// (it is a transitive dep of y-websocket, not a direct dep of studio).
interface AwarenessLike {
  getStates(): Map<number, Record<string, unknown>>;
  on(event: string, fn: (...args: unknown[]) => void): void;
  off(event: string, fn: (...args: unknown[]) => void): void;
}

interface PeerState {
  clientId: number;
  name: string;
  x: number;
  y: number;
  color: string;
}

interface CollabCursorsProps {
  awareness: AwarenessLike | null;
  localClientId: number | null;
}

/** Deterministic colour from a clientId */
function clientColor(clientId: number): string {
  const hue = (clientId * 137.508) % 360;
  return `hsl(${Math.round(hue)}, 70%, 65%)`;
}

export default function CollabCursors({ awareness, localClientId }: CollabCursorsProps) {
  const [peers, setPeers] = useState<PeerState[]>([]);

  useEffect(() => {
    if (!awareness) return;

    const update = () => {
      const states = awareness.getStates();
      const list: PeerState[] = [];
      states.forEach((state: Record<string, unknown>, clientId: number) => {
        if (clientId === localClientId) return;
        if (typeof state["x"] !== "number" || typeof state["y"] !== "number") return;
        list.push({
          clientId,
          name: typeof state["name"] === "string" ? state["name"] : `Guest ${clientId % 1000}`,
          x: state["x"] as number,
          y: state["y"] as number,
          color: clientColor(clientId),
        });
      });
      setPeers(list);
    };

    awareness.on("change", update);
    update();

    return () => {
      awareness.off("change", update);
    };
  }, [awareness, localClientId]);

  if (peers.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden z-50">
      {peers.map((peer) => (
        <div
          key={peer.clientId}
          className="absolute flex items-center gap-1 transition-transform duration-75"
          style={{
            left: peer.x,
            top: peer.y,
            transform: "translate(-2px, -2px)",
          }}
        >
          {/* Cursor dot */}
          <svg
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            className="shrink-0"
          >
            <path
              d="M2 2 L14 7 L8 9 L6 15 Z"
              fill={peer.color}
              stroke="#0d1117"
              strokeWidth="1"
            />
          </svg>
          {/* Name tag */}
          <span
            className="text-[11px] font-medium px-1.5 py-0.5 rounded whitespace-nowrap shadow"
            style={{ background: peer.color, color: "#0d1117" }}
          >
            {peer.name}
          </span>
        </div>
      ))}
    </div>
  );
}

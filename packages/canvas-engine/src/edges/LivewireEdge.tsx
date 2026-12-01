"use client";

import { memo, useRef, useEffect, useState } from "react";
import {
  BaseEdge,
  getSmoothStepPath,
  EdgeLabelRenderer,
} from "@xyflow/react";
import type { EdgeProps } from "@xyflow/react";
import type { EdgeOverlay } from "../types.js";

// Token animation duration in ms
const TOKEN_DURATION = 500;

interface LivewireEdgeData {
  overlay?: EdgeOverlay;
  when?: string;
}

function LivewireEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  label,
  data,
}: EdgeProps) {
  const d = data as LivewireEdgeData | undefined;
  const ov = d?.overlay;
  const fired = ov?.fired ?? false;
  const firedAt = ov?.firedAt;
  const runActive = ov?.runActive ?? false;

  // Ref to the SVG path element so we can get path length for animation
  const pathRef = useRef<SVGPathElement | null>(null);

  // Token animation state: 0..1 progress, null when not animating
  const [tokenProgress, setTokenProgress] = useState<number | null>(null);
  const animFrameRef = useRef<number>(0);
  const firedAtRef = useRef<number | undefined>(undefined);

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 10,
  });

  // Trigger token animation when firedAt changes
  useEffect(() => {
    if (!firedAt || firedAt === firedAtRef.current) return;
    firedAtRef.current = firedAt;

    const start = performance.now();
    const animate = (now: number) => {
      const elapsed = now - start;
      const p = Math.min(elapsed / TOKEN_DURATION, 1);
      setTokenProgress(p);
      if (p < 1) {
        animFrameRef.current = requestAnimationFrame(animate);
      } else {
        // Keep the token at the end briefly then hide
        setTimeout(() => setTokenProgress(null), 200);
      }
    };
    animFrameRef.current = requestAnimationFrame(animate);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [firedAt]);

  // Compute token position along path
  let tokenX = sourceX;
  let tokenY = sourceY;
  if (tokenProgress !== null && pathRef.current) {
    try {
      const pathEl = pathRef.current;
      const totalLen = pathEl.getTotalLength();
      const pt = pathEl.getPointAtLength(totalLen * tokenProgress);
      tokenX = pt.x;
      tokenY = pt.y;
    } catch {
      // SVG not ready
    }
  }

  // Edge stroke style
  const strokeColor = fired ? "#f97316" : runActive ? "#4b5563" : "#374151";
  const strokeWidth = fired ? 2.5 : 1.5;
  const strokeDasharray = runActive && !fired ? "8 6" : undefined;
  const animation =
    runActive && !fired
      ? "lwDashScroll 1.5s linear infinite"
      : undefined;

  return (
    <>
      {/* Invisible wider path for hit-testing */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={12}
        style={{ cursor: "pointer" }}
      />
      {/* Visible path */}
      <path
        ref={pathRef}
        d={edgePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth={strokeWidth}
        strokeDasharray={strokeDasharray}
        style={{ animation, transition: "stroke 300ms" }}
      />
      {/* Arrowhead marker — simple triangle */}
      <defs>
        <marker
          id={`lw-arrow-${id}`}
          markerWidth="8"
          markerHeight="8"
          refX="4"
          refY="4"
          orient="auto"
        >
          <path
            d="M0,0 L8,4 L0,8 Z"
            fill={strokeColor}
            style={{ transition: "fill 300ms" }}
          />
        </marker>
      </defs>
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={0}
        markerEnd={`url(#lw-arrow-${id})`}
      />
      {/* Token particle */}
      {tokenProgress !== null && (
        <circle
          cx={tokenX}
          cy={tokenY}
          r={5}
          fill="#fb923c"
          opacity={1 - tokenProgress * 0.3}
          style={{
            filter: "drop-shadow(0 0 4px rgba(251,146,60,0.9))",
            pointerEvents: "none",
          }}
        />
      )}
      {/* Label */}
      {label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "all",
            }}
            className="bg-[#0d1117] border border-zinc-700 text-zinc-300 text-[10px] px-1.5 py-0.5 rounded font-mono"
          >
            {String(label)}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export default memo(LivewireEdge);

"use client";

import { memo } from "react";
import { BaseEdge, getSmoothStepPath, EdgeLabelRenderer } from "@xyflow/react";
import type { EdgeProps } from "@xyflow/react";

interface LivewireEdgeData {
  fired?: boolean;
  when?: string;
}

function CustomEdge({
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
  const fired = d?.fired ?? false;

  const [edgePath, labelX, labelY] = getSmoothStepPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    borderRadius: 8,
  });

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke: fired ? "#f97316" : "#4b5563",
          strokeWidth: fired ? 2.5 : 1.5,
          strokeDasharray: fired ? "6 4" : undefined,
          animation: fired ? "dash-flow 0.4s linear infinite" : undefined,
        }}
      />
      {label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: "all",
            }}
            className="bg-zinc-900 border border-zinc-700 text-zinc-300 text-[10px] px-1.5 py-0.5 rounded font-mono"
          >
            {String(label)}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export default memo(CustomEdge);

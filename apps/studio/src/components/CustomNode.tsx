"use client";

import { memo } from "react";
import { Handle, Position } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";

const NODE_TYPE_COLORS: Record<string, string> = {
  ingress: "bg-blue-900 border-blue-500",
  branch: "bg-purple-900 border-purple-500",
  handler: "bg-zinc-800 border-zinc-500",
  transform: "bg-zinc-800 border-zinc-500",
  response: "bg-teal-900 border-teal-500",
  code: "bg-yellow-900 border-yellow-500",
};

const NODE_TYPE_ICONS: Record<string, string> = {
  ingress: "→",
  branch: "⑂",
  handler: "⚙",
  transform: "⚙",
  response: "←",
  code: "</>",
};

interface LivewireNodeData {
  label: string;
  nodeType: string;
  config: Record<string, unknown>;
  active?: boolean;
  completed?: boolean;
  hasError?: boolean;
  input?: unknown;
  output?: unknown;
}

function CustomNode({ data, selected }: NodeProps) {
  const d = data as unknown as LivewireNodeData;
  const baseColor = NODE_TYPE_COLORS[d.nodeType] ?? "bg-zinc-800 border-zinc-500";
  const icon = NODE_TYPE_ICONS[d.nodeType] ?? "•";

  let ringClass = "";
  if (d.active) ringClass = "ring-2 ring-orange-400 shadow-[0_0_12px_rgba(251,146,60,0.6)]";
  else if (d.hasError) ringClass = "ring-2 ring-red-500";
  else if (d.completed) ringClass = "ring-1 ring-green-500";
  else if (selected) ringClass = "ring-2 ring-sky-400";

  return (
    <div
      className={`
        relative min-w-[140px] rounded-lg border px-3 py-2 cursor-pointer
        transition-all duration-150 select-none
        ${baseColor} ${ringClass}
      `}
    >
      <Handle type="target" position={Position.Left} className="!bg-zinc-400 !w-2 !h-2" />

      <div className="flex items-center gap-1.5 mb-0.5">
        <span className="text-xs opacity-60 font-mono">{icon}</span>
        <span className="text-[10px] uppercase tracking-widest opacity-50 font-semibold">
          {d.nodeType}
        </span>
      </div>
      <div className="text-sm font-medium text-white leading-snug">{d.label}</div>

      {/* Input/output overlay shown after a run */}
      {(d.input !== undefined || d.output !== undefined) && (
        <div className="mt-1.5 text-[10px] font-mono space-y-0.5">
          {d.input !== undefined && (
            <div className="text-sky-400 truncate max-w-[180px]">
              in: {JSON.stringify(d.input)}
            </div>
          )}
          {d.output !== undefined && (
            <div className="text-green-400 truncate max-w-[180px]">
              out: {JSON.stringify(d.output)}
            </div>
          )}
        </div>
      )}

      <Handle type="source" position={Position.Right} className="!bg-zinc-400 !w-2 !h-2" />
    </div>
  );
}

export default memo(CustomNode);

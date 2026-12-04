"use client";

import { CATALOG } from "@/lib/nodeCatalog";

interface NodePaletteProps {
  onAddNode: (nodeType: string) => void;
  /** Viewer lock: adding nodes is disabled. */
  readOnly?: boolean;
}

const GROUPS = ["Core", "I/O", "Flow", "Data", "Controls"] as const;

export default function NodePalette({ onAddNode, readOnly = false }: NodePaletteProps) {
  return (
    <div data-testid="node-palette" data-readonly={readOnly ? "true" : "false"} className="w-44 bg-[#1a1d27] border-r border-[#2a2d3a] flex flex-col p-3 gap-1 shrink-0 overflow-y-auto">
      <div className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold mb-1 px-1">
        Nodes
      </div>
      {GROUPS.map((group) => (
        <div key={group} className="flex flex-col gap-1">
          <div className="text-[9px] uppercase tracking-widest text-zinc-600 px-1 mt-2">{group}</div>
          {CATALOG.filter((n) => n.group === group).map((n) => (
            <button
              key={n.type}
              data-testid={`palette-${n.type}`}
              onClick={() => { if (!readOnly) onAddNode(n.type); }}
              disabled={readOnly}
              className={`
                flex items-center gap-2 px-2 py-1.5 rounded border text-left
                hover:bg-zinc-800 transition-colors text-xs disabled:opacity-40 disabled:cursor-not-allowed
                ${n.color}
              `}
              title={`Add ${n.label} node`}
            >
              <span className="font-mono text-sm w-5 text-center">{n.icon}</span>
              <span>{n.label}</span>
            </button>
          ))}
        </div>
      ))}
      <div className="mt-auto text-[9px] text-zinc-600 px-1 pt-2 leading-relaxed">
        {readOnly ? "Read-only: viewers cannot add nodes." : "Click to add a node to the canvas."}
      </div>
    </div>
  );
}

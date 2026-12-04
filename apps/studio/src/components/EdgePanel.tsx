"use client";

import type { Edge } from "@xyflow/react";

interface EdgePanelProps {
  edge: Edge;
  onChange: (edgeId: string, when: string) => void;
  onClose: () => void;
  readOnly?: boolean;
}

/** Edits an edge's guard (`when`). Branch: first truthy wins. State machine: guarded transition. */
export default function EdgePanel({ edge, onChange, onClose, readOnly = false }: EdgePanelProps) {
  const when = String((edge.data as Record<string, unknown> | undefined)?.["when"] ?? "");
  return (
    <div className="w-72 bg-[#1a1d27] border-l border-[#2a2d3a] flex flex-col shrink-0" data-testid="edge-panel">
      <div className="flex items-center justify-between px-3 py-2 border-b border-[#2a2d3a]">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold">edge</div>
          <div className="text-sm text-white font-medium font-mono">
            {edge.source} → {edge.target}
          </div>
        </div>
        <button onClick={onClose} className="text-zinc-500 hover:text-white text-lg leading-none ml-2" aria-label="Close edge panel">
          ×
        </button>
      </div>
      <div className="p-3 flex flex-col gap-2">
        <label className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">Guard (when)</label>
        <textarea
          data-testid="edge-when"
          className="bg-[#0f1117] border border-[#2a2d3a] rounded px-2 py-1 text-xs font-mono text-zinc-200 min-h-[4rem]"
          placeholder={'payload.kind === "ok"'}
          value={when}
          spellCheck={false}
          readOnly={readOnly}
          disabled={readOnly}
          onChange={(e) => { if (!readOnly) onChange(edge.id, e.target.value); }}
        />
        <div className="text-[10px] text-zinc-600 leading-snug">
          JS expression. Variables: payload, output, params, hops, state. Empty = always taken (fallback).
          Branch nodes take the first truthy edge; other nodes fire every truthy edge; in a state machine the
          first truthy transition wins.
        </div>
      </div>
    </div>
  );
}

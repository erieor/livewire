"use client";

import type { Node } from "@xyflow/react";

interface ParamBarProps {
  nodes: Node[];
  onChange: (nodeId: string, config: Record<string, unknown>) => void;
  /** Viewer lock: controls would rewrite node config, so they are disabled. */
  readOnly?: boolean;
}

/** Live controls for every `param` node on the canvas. Values are sent as `params` on Play. */
export default function ParamBar({ nodes, onChange, readOnly = false }: ParamBarProps) {
  const params = nodes.filter((n) => (n.data as Record<string, unknown>)["nodeType"] === "param");
  if (params.length === 0) return null;
  return (
    <div className="border-t border-[#2a2d3a] bg-[#12141c] px-3 py-1.5 flex flex-wrap items-center gap-x-5 gap-y-1" data-testid="param-bar" data-readonly={readOnly ? "true" : "false"}>
      <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold">Params</span>
      {params.map((n) => {
        const cfg = ((n.data as Record<string, unknown>)["config"] ?? {}) as Record<string, unknown>;
        const set = (value: unknown) => { if (!readOnly) onChange(n.id, { ...cfg, value }); };
        const kind = String(cfg["kind"] ?? "slider");
        return (
          <label key={n.id} className="flex items-center gap-2 text-xs text-zinc-300">
            <span className="font-mono text-rose-300">{String(cfg["name"] ?? n.id)}</span>
            {kind === "slider" && (
              <>
                <input
                  type="range"
                  disabled={readOnly}
                  min={Number(cfg["min"] ?? 0)}
                  max={Number(cfg["max"] ?? 100)}
                  step={Number(cfg["step"] ?? 1)}
                  value={Number(cfg["value"] ?? cfg["min"] ?? 0)}
                  onChange={(e) => set(Number(e.target.value))}
                />
                <span className="font-mono w-8 text-right">{String(cfg["value"] ?? cfg["min"] ?? 0)}</span>
              </>
            )}
            {kind === "switch" && (
              <input type="checkbox" disabled={readOnly} checked={cfg["value"] === true} onChange={(e) => set(e.target.checked)} />
            )}
            {kind === "text" && (
              <input
                className="bg-[#0f1117] border border-[#2a2d3a] rounded px-2 py-0.5 text-xs font-mono w-32"
                value={String(cfg["value"] ?? "")}
                disabled={readOnly}
                onChange={(e) => set(e.target.value)}
              />
            )}
          </label>
        );
      })}
    </div>
  );
}

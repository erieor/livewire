"use client";

import { useState, useEffect } from "react";
import type { Node } from "@xyflow/react";

interface NodeConfigPanelProps {
  node: Node | null;
  onClose: () => void;
  onUpdateConfig: (nodeId: string, config: Record<string, unknown>) => void;
}

export default function NodeConfigPanel({
  node,
  onClose,
  onUpdateConfig,
}: NodeConfigPanelProps) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!node) return;
    const config = (node.data as Record<string, unknown>)["config"] ?? {};
    setText(JSON.stringify(config, null, 2));
    setError(null);
  }, [node]);

  if (!node) return null;

  const handleSave = () => {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      onUpdateConfig(node.id, parsed);
      setError(null);
    } catch {
      setError("Invalid JSON");
    }
  };

  const data = node.data as Record<string, unknown>;

  return (
    <div className="w-64 bg-[#1a1d27] border-l border-[#2a2d3a] flex flex-col shrink-0">
      <div className="flex items-center justify-between px-3 py-2 border-b border-[#2a2d3a]">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold">
            {String(data["nodeType"] ?? "")}
          </div>
          <div className="text-sm text-white font-medium">{String(data["label"] ?? node.id)}</div>
        </div>
        <button
          onClick={onClose}
          className="text-zinc-500 hover:text-white text-lg leading-none ml-2"
          aria-label="Close config panel"
        >
          ×
        </button>
      </div>
      <div className="flex flex-col flex-1 p-3 gap-2 overflow-hidden">
        <div className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold">
          Config (JSON)
        </div>
        <textarea
          className="flex-1 bg-[#0f1117] border border-[#2a2d3a] rounded p-2 text-xs font-mono
                     text-zinc-200 resize-none focus:outline-none focus:border-zinc-500 min-h-0"
          value={text}
          onChange={(e) => setText(e.target.value)}
          spellCheck={false}
        />
        {error && <div className="text-red-400 text-xs">{error}</div>}
        <button
          onClick={handleSave}
          className="bg-zinc-700 hover:bg-zinc-600 text-white text-xs px-3 py-1.5 rounded
                     transition-colors font-medium"
        >
          Apply
        </button>
      </div>
    </div>
  );
}

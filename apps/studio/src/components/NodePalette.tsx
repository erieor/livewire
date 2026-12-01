"use client";

const NODE_TYPES = [
  { type: "ingress", label: "HTTP Ingress", icon: "→", color: "border-blue-500 text-blue-400" },
  { type: "branch", label: "Branch", icon: "⑂", color: "border-purple-500 text-purple-400" },
  { type: "handler", label: "Handler", icon: "⚙", color: "border-zinc-400 text-zinc-300" },
  { type: "response", label: "Response", icon: "←", color: "border-teal-500 text-teal-400" },
  { type: "code", label: "Code", icon: "</>", color: "border-yellow-500 text-yellow-400" },
];

interface NodePaletteProps {
  onAddNode: (nodeType: string) => void;
}

export default function NodePalette({ onAddNode }: NodePaletteProps) {
  return (
    <div className="w-44 bg-[#1a1d27] border-r border-[#2a2d3a] flex flex-col p-3 gap-1 shrink-0">
      <div className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold mb-2 px-1">
        Nodes
      </div>
      {NODE_TYPES.map((n) => (
        <button
          key={n.type}
          onClick={() => onAddNode(n.type)}
          className={`
            flex items-center gap-2 px-2 py-1.5 rounded border text-left
            hover:bg-zinc-800 transition-colors text-xs
            ${n.color}
          `}
          title={`Add ${n.label} node`}
        >
          <span className="font-mono text-sm w-5 text-center">{n.icon}</span>
          <span>{n.label}</span>
        </button>
      ))}
      <div className="mt-auto text-[9px] text-zinc-600 px-1 pt-2 leading-relaxed">
        Click to add a node to the canvas.
      </div>
    </div>
  );
}

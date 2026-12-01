"use client";

interface PayloadEditorProps {
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
}

export default function PayloadEditor({ value, onChange, disabled }: PayloadEditorProps) {
  return (
    <div className="border-t border-[#2a2d3a] bg-[#1a1d27] flex flex-col" style={{ height: 120 }}>
      <div className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold px-3 py-1.5">
        Trigger Payload
      </div>
      <textarea
        className="flex-1 bg-transparent px-3 pb-2 text-xs font-mono text-zinc-200 resize-none
                   focus:outline-none disabled:opacity-50"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        spellCheck={false}
        placeholder='{ "kind": "ok" }'
      />
    </div>
  );
}

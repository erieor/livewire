"use client";

import { useState, useEffect } from "react";
import type { Node } from "@xyflow/react";
import { CATALOG_BY_TYPE, getPath, setPath, type FieldSpec } from "@/lib/nodeCatalog";

interface NodeConfigPanelProps {
  node: Node | null;
  onClose: () => void;
  onUpdateConfig: (nodeId: string, config: Record<string, unknown>) => void;
  /** Viewer lock: inspect only. */
  readOnly?: boolean;
}

const INPUT =
  "w-full bg-[#0f1117] border border-[#2a2d3a] rounded px-2 py-1 text-xs font-mono text-zinc-200 focus:outline-none focus:border-zinc-500";

/** Textarea that commits parsed JSON (or the raw string, e.g. a {{template}}) on blur. */
function JsonField({ value, placeholder, onCommit }: { value: unknown; placeholder?: string; onCommit: (v: unknown) => void }) {
  const toText = (v: unknown) => (v === undefined ? "" : typeof v === "string" ? v : JSON.stringify(v, null, 2));
  const [text, setText] = useState(toText(value));
  useEffect(() => setText(toText(value)), [value]);
  return (
    <textarea
      className={`${INPUT} resize-y min-h-[3rem]`}
      value={text}
      placeholder={placeholder}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const t = text.trim();
        if (t === "") return onCommit(undefined);
        try {
          onCommit(JSON.parse(t));
        } catch {
          onCommit(text);
        }
      }}
    />
  );
}

function Field({ spec, config, onChange }: { spec: FieldSpec; config: Record<string, unknown>; onChange: (path: string, v: unknown) => void }) {
  if (spec.when) {
    const cur = String(getPath(config, spec.when.path) ?? "");
    if (!spec.when.in.includes(cur)) return null;
  }
  const v = getPath(config, spec.path);
  let control: React.ReactNode;
  switch (spec.kind) {
    case "select":
      control = (
        <select className={INPUT} value={String(v ?? spec.options?.[0] ?? "")} onChange={(e) => onChange(spec.path, e.target.value)}>
          {spec.options?.map((o) => (
            <option key={o} value={o}>{o}</option>
          ))}
        </select>
      );
      break;
    case "number":
      control = (
        <input
          type="number"
          className={INPUT}
          value={v === undefined || v === null ? "" : String(v)}
          onChange={(e) => onChange(spec.path, e.target.value === "" ? undefined : Number(e.target.value))}
        />
      );
      break;
    case "checkbox":
      control = (
        <input
          type="checkbox"
          checked={spec.path === "failOnStatus" ? v !== false : v === true}
          onChange={(e) => onChange(spec.path, e.target.checked)}
        />
      );
      break;
    case "textarea":
      control = (
        <textarea
          className={`${INPUT} resize-y min-h-[3.5rem]`}
          value={typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v)}
          placeholder={spec.placeholder}
          spellCheck={false}
          onChange={(e) => onChange(spec.path, e.target.value)}
        />
      );
      break;
    case "json":
      control = <JsonField value={v} placeholder={spec.placeholder} onCommit={(nv) => onChange(spec.path, nv)} />;
      break;
    default:
      control = (
        <input
          className={INPUT}
          value={typeof v === "string" ? v : v === undefined ? "" : String(v)}
          placeholder={spec.placeholder}
          onChange={(e) => onChange(spec.path, e.target.value)}
        />
      );
  }
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">{spec.label}</span>
      {control}
      {spec.help && <span className="text-[10px] text-zinc-600 leading-snug">{spec.help}</span>}
    </label>
  );
}

export default function NodeConfigPanel({ node, onClose, onUpdateConfig: updateConfig, readOnly = false }: NodeConfigPanelProps) {
  const onUpdateConfig: typeof updateConfig = (id, cfg) => { if (!readOnly) updateConfig(id, cfg); };
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!node) return;
    const config = (node.data as Record<string, unknown>)["config"] ?? {};
    setText(JSON.stringify(config, null, 2));
    setError(null);
  }, [node]);

  if (!node) return null;

  const data = node.data as Record<string, unknown>;
  const nodeType = String(data["nodeType"] ?? "");
  const config = (data["config"] ?? {}) as Record<string, unknown>;
  const entry = CATALOG_BY_TYPE[nodeType];

  const change = (path: string, v: unknown) => onUpdateConfig(node.id, setPath(config, path, v));

  const handleSave = () => {
    try {
      const parsed = JSON.parse(text) as Record<string, unknown>;
      onUpdateConfig(node.id, parsed);
      setError(null);
    } catch {
      setError("Invalid JSON");
    }
  };

  // Live value control for param nodes
  const isParam = nodeType === "param";
  const kind = String(config["kind"] ?? "slider");

  return (
    <div className="w-72 bg-[#1a1d27] border-l border-[#2a2d3a] flex flex-col shrink-0 min-h-0" data-testid="node-config-panel" data-readonly={readOnly ? "true" : "false"}>
      <div className="flex items-center justify-between px-3 py-2 border-b border-[#2a2d3a]">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold">{nodeType}</div>
          <div className="text-sm text-white font-medium">{String(data["label"] ?? node.id)}</div>
        </div>
        <button onClick={onClose} className="text-zinc-500 hover:text-white text-lg leading-none ml-2" aria-label="Close config panel">
          ×
        </button>
      </div>
      <fieldset disabled={readOnly} className="flex flex-col flex-1 p-3 gap-3 overflow-y-auto min-h-0 min-w-0 border-0 m-0">
        <Field spec={{ path: "label", label: "Label", kind: "text" }} config={config} onChange={change} />
        {entry?.fields.map((f) => (
          <Field key={f.path} spec={f} config={config} onChange={change} />
        ))}
        {isParam && (
          <div className="flex flex-col gap-1">
            <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">Value</span>
            {kind === "slider" && (
              <input
                type="range"
                min={Number(config["min"] ?? 0)}
                max={Number(config["max"] ?? 100)}
                step={Number(config["step"] ?? 1)}
                value={Number(config["value"] ?? config["min"] ?? 0)}
                onChange={(e) => change("value", Number(e.target.value))}
              />
            )}
            {kind === "switch" && (
              <input type="checkbox" checked={config["value"] === true} onChange={(e) => change("value", e.target.checked)} />
            )}
            {kind === "text" && (
              <input className={INPUT} value={String(config["value"] ?? "")} onChange={(e) => change("value", e.target.value)} />
            )}
          </div>
        )}

        <details className="mt-1">
          <summary className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold cursor-pointer">
            Raw config (JSON)
          </summary>
          <textarea
            className="w-full mt-2 h-40 bg-[#0f1117] border border-[#2a2d3a] rounded p-2 text-xs font-mono text-zinc-200 resize-y focus:outline-none focus:border-zinc-500"
            value={text}
            onChange={(e) => setText(e.target.value)}
            spellCheck={false}
          />
          {error && <div className="text-red-400 text-xs">{error}</div>}
          <button onClick={handleSave} className="mt-1 bg-zinc-700 hover:bg-zinc-600 text-white text-xs px-3 py-1.5 rounded transition-colors font-medium">
            Apply
          </button>
        </details>
      </fieldset>
    </div>
  );
}

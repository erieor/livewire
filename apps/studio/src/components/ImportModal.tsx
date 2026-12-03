"use client";

import { useMemo, useState } from "react";
import { compileGraph, type GraphIR } from "@livewire/graph-ir";
import {
  buildGraph,
  detect,
  listItems,
  unwrapGraphFile,
  type Detected,
} from "@livewire/traffic-import";

interface ImportModalProps {
  onImport: (graph: GraphIR, payload?: unknown) => void;
  onClose: () => void;
}

/**
 * Imports observed or described HTTP traffic (HAR, OpenAPI 3 JSON/YAML) or a graph JSON
 * file onto the canvas. Conversion and redaction run in the browser, via the shared
 * @livewire/traffic-import package. Credentials are redacted unless the box is ticked.
 */
export default function ImportModal({ onImport, onClose }: ImportModalProps) {
  const [detected, setDetected] = useState<Detected | null>(null);
  const [fileName, setFileName] = useState("");
  const [include, setInclude] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const items = useMemo(() => {
    if (!detected || detected.kind === "graph") return [];
    try {
      return listItems(detected, { includeCredentials: include });
    } catch (err) {
      setTimeout(() => setError(String(err)), 0);
      return [];
    }
  }, [detected, include]);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    try {
      const d = detect(await file.text());
      setDetected(d);
      setFileName(file.name);
      if (d.kind === "graph") {
        setPicked(new Set());
      } else {
        setPicked(new Set(listItems(d).map((i) => i.id)));
      }
    } catch (err) {
      setDetected(null);
      setError(String(err instanceof Error ? err.message : err));
    }
  };

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const submit = () => {
    if (!detected) return;
    try {
      if (detected.kind === "graph") {
        const { graph, payload } = unwrapGraphFile(detected.doc);
        onImport(compileGraph(graph), payload);
      } else {
        const chosen = items.filter((i) => picked.has(i.id));
        const built = buildGraph(chosen, fileName);
        onImport(compileGraph(built.graph), built.payload);
      }
      onClose();
    } catch (err) {
      setError(String(err instanceof Error ? err.message : err));
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-[#0d1117] border border-zinc-700 rounded-xl shadow-2xl p-6 w-[620px] max-h-[80vh] flex flex-col">
        <h2 className="text-zinc-200 font-semibold text-base mb-1">Import traffic</h2>
        <p className="text-zinc-500 text-xs mb-3">
          HAR, OpenAPI 3 (JSON or YAML) or Livewire graph JSON. Builds a graph that replays the
          selected requests locally. It does not call the original servers and does not capture
          page HTML or CSS.
        </p>

        <input
          type="file"
          accept=".har,.json,.yaml,.yml"
          onChange={(e) => void onFile(e.target.files?.[0])}
          className="text-xs text-zinc-300 mb-3"
        />

        {detected && detected.kind !== "graph" && (
          <>
            <div className="flex items-center gap-3 mb-2 text-xs text-zinc-300">
              <span className="uppercase font-mono text-orange-400">{detected.kind}</span>
              <button className="underline" onClick={() => setPicked(new Set(items.map((i) => i.id)))}>
                all
              </button>
              <button className="underline" onClick={() => setPicked(new Set())}>
                none
              </button>
              <label className="ml-auto flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={include}
                  onChange={(e) => setInclude(e.target.checked)}
                />
                Include credentials
              </label>
            </div>
            {include && (
              <p className="text-yellow-400 text-xs mb-2">
                Credentials will be copied into the graph and payload as-is.
              </p>
            )}
            <div className="flex-1 overflow-y-auto min-h-0 border border-zinc-800 rounded p-2 space-y-1">
              {items.map((i) => (
                <label key={i.id} className="flex gap-2 text-xs font-mono text-zinc-300 cursor-pointer">
                  <input type="checkbox" checked={picked.has(i.id)} onChange={() => toggle(i.id)} />
                  <span className="text-orange-400 w-14 shrink-0">{i.method}</span>
                  <span className="text-green-400 w-8 shrink-0">{i.status}</span>
                  <span className="truncate" title={i.url}>{i.url}</span>
                </label>
              ))}
            </div>
          </>
        )}
        {detected?.kind === "graph" && (
          <p className="text-zinc-300 text-xs">Graph JSON detected. It will replace the canvas.</p>
        )}

        {error && <p className="text-red-400 text-xs mt-2">{error}</p>}

        <div className="flex justify-end gap-2 mt-4">
          <button
            onClick={onClose}
            className="text-zinc-400 text-xs px-3 py-1.5 rounded border border-zinc-700"
          >
            Cancel
          </button>
          <button
            onClick={submit}
            disabled={!detected || (detected.kind !== "graph" && picked.size === 0)}
            className="bg-orange-500 hover:bg-orange-400 text-white text-xs px-3 py-1.5 rounded disabled:opacity-40"
          >
            Import to canvas
          </button>
        </div>
      </div>
    </div>
  );
}

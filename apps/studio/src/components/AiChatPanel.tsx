"use client";

import { useEffect, useRef, useState } from "react";
import { applyGraphPatch, type GraphIR } from "@livewire/graph-ir";

interface ChatItem {
  role: "user" | "assistant";
  content: string;
  patch?: unknown;
  patchError?: string | null;
  applied?: boolean;
  hadImage?: boolean;
}

interface Props {
  getGraph: () => GraphIR;
  onApplyGraph: (graph: GraphIR) => void;
  onUndo: () => void;
  canUndo: boolean;
  /** Viewer lock: patches are never applied. */
  readOnly?: boolean;
  onClose: () => void;
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

function patchSummary(patch: unknown): string {
  const p = patch as { mode?: string; ops?: unknown[]; nodes?: unknown[]; edges?: unknown[] };
  if (p.mode === "replace_graph")
    return `replace graph (${p.nodes?.length ?? 0} nodes, ${p.edges?.length ?? 0} edges)`;
  return `${p.ops?.length ?? 0} edit${p.ops?.length === 1 ? "" : "s"}`;
}

export default function AiChatPanel({ getGraph, onApplyGraph, onUndo, canUndo, onClose, readOnly = false }: Props) {
  const [serverEnabled, setServerEnabled] = useState<boolean | null>(null);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  // Held in memory only. Never written to storage, URL, or the graph.
  const [localKey, setLocalKey] = useState("");
  const [items, setItems] = useState<ChatItem[]>([]);
  const [input, setInput] = useState("");
  const [image, setImage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/ai/status")
      .then((r) => r.json() as Promise<{ enabled: boolean; models: string[] }>)
      .then((s) => {
        setServerEnabled(s.enabled);
        setModels(s.models);
        setModel((m) => m || s.models[0] || "");
      })
      .catch(() => setServerEnabled(false));
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [items, busy]);

  const aiOn = serverEnabled === true || localKey.trim() !== "";

  function pickImage(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type) || file.size > MAX_IMAGE_BYTES) {
      setErr("Image must be png, jpeg, webp, or gif under 4 MB");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setImage(String(reader.result));
    reader.readAsDataURL(file);
  }

  async function send() {
    const text = input.trim();
    if (!text || busy || !aiOn) return;
    setErr(null);
    const next: ChatItem[] = [...items, { role: "user", content: text, hadImage: image !== null }];
    setItems(next);
    setInput("");
    const sentImage = image;
    setImage(null);
    setBusy(true);
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (localKey.trim()) headers["x-livewire-ai-key"] = localKey.trim();
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers,
        body: JSON.stringify({
          model,
          graph: getGraph(),
          image: sentImage ?? undefined,
          messages: next.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const json = (await res.json()) as {
        error?: string;
        message?: string;
        patch?: unknown;
        patchError?: string | null;
      };
      if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
      setItems((cur) => [
        ...cur,
        {
          role: "assistant",
          content: json.message ?? "",
          patch: json.patch ?? undefined,
          patchError: json.patchError ?? null,
        },
      ]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function apply(index: number) {
    const item = items[index];
    if (!item?.patch) return;
    // Validate against the canvas as it is now, not as it was when asked.
    const result = applyGraphPatch(getGraph(), item.patch);
    if (!result.ok) {
      setItems((cur) =>
        cur.map((it, i) => (i === index ? { ...it, patchError: result.error, patch: undefined } : it))
      );
      return;
    }
    if (readOnly) return;
    onApplyGraph(result.graph);
    setItems((cur) => cur.map((it, i) => (i === index ? { ...it, applied: true } : it)));
  }

  return (
    <div className="w-80 shrink-0 border-l border-[#2a2d3a] bg-[#0d1117] flex flex-col min-h-0">
      <div className="flex items-center gap-2 px-3 py-2 border-b border-[#2a2d3a]">
        <span className="text-sm font-semibold text-zinc-200">AI chat</span>
        <span
          className={`text-[11px] font-mono px-1.5 py-0.5 rounded border ${
            aiOn
              ? "bg-green-900 border-green-700 text-green-300"
              : "bg-zinc-800 border-zinc-700 text-zinc-500"
          }`}
          data-testid="ai-state"
        >
          {serverEnabled === null ? "…" : aiOn ? "AI on" : "AI is off"}
        </span>
        <div className="flex-1" />
        {canUndo && (
          <button onClick={onUndo} className="text-xs text-zinc-400 hover:text-zinc-200">
            Undo patch
          </button>
        )}
        <button onClick={onClose} className="text-zinc-500 hover:text-zinc-300 text-sm" aria-label="Close">
          ✕
        </button>
      </div>

      {serverEnabled !== true && (
        <div className="px-3 py-2 border-b border-[#2a2d3a] text-xs text-zinc-400 space-y-1.5">
          {!aiOn && (
            <p>
              AI is off. Everything else works without it. To turn it on, set{" "}
              <code className="text-zinc-300">OPENROUTER_API_KEY</code> for the studio, or paste your
              own key here (kept in memory for this tab only).
            </p>
          )}
          <input
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={localKey}
            onChange={(e) => setLocalKey(e.target.value)}
            placeholder="OpenRouter key (optional)"
            className="w-full bg-[#161b22] border border-zinc-700 rounded px-2 py-1 text-zinc-200 text-xs"
          />
        </div>
      )}

      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-3 text-xs">
        {items.length === 0 && aiOn && (
          <p className="text-zinc-500">
            Describe a pipeline or protocol, or attach a whiteboard photo. The reply can include a
            patch you apply to the canvas, then press Play.
          </p>
        )}
        {items.map((it, i) => (
          <div key={i} className={it.role === "user" ? "text-zinc-200" : "text-zinc-300"}>
            <div className="text-[10px] uppercase tracking-wide text-zinc-600 mb-0.5">
              {it.role === "user" ? "You" : "Model"}
              {it.hadImage ? " · image" : ""}
            </div>
            <div className="whitespace-pre-wrap break-words">{it.content}</div>
            {it.patch !== undefined && (
              <div className="mt-1.5 flex items-center gap-2">
                <span className="text-violet-300 font-mono">patch: {patchSummary(it.patch)}</span>
                <button
                  disabled={it.applied}
                  onClick={() => apply(i)}
                  className="px-2 py-0.5 rounded border border-violet-700 text-violet-300 hover:border-violet-500 disabled:opacity-50"
                >
                  {it.applied ? "Applied" : "Apply to canvas"}
                </button>
              </div>
            )}
            {it.patchError && (
              <div className="mt-1.5 text-red-400">Patch rejected, canvas unchanged: {it.patchError}</div>
            )}
          </div>
        ))}
        {busy && <div className="text-zinc-500">Thinking…</div>}
        <div ref={endRef} />
      </div>

      {err && <div className="px-3 py-1 text-xs text-red-400 border-t border-[#2a2d3a]">{err}</div>}

      <div className="p-2 border-t border-[#2a2d3a] space-y-1.5">
        <div className="flex gap-1.5">
          <input
            list="ai-models"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            disabled={!aiOn}
            className="flex-1 min-w-0 bg-[#161b22] border border-zinc-700 rounded px-2 py-1 text-zinc-200 text-xs disabled:opacity-40"
            aria-label="Model"
          />
          <datalist id="ai-models">
            {models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          <label
            className={`text-xs px-2 py-1 rounded border border-zinc-700 text-zinc-400 ${
              aiOn ? "cursor-pointer hover:border-zinc-500" : "opacity-40"
            }`}
            title="Attach an image as context (needs a vision-capable model)"
          >
            {image ? "Image ✓" : "Image"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              disabled={!aiOn}
              onChange={(e) => {
                pickImage(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </div>
        <textarea
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send();
            }
          }}
          disabled={!aiOn}
          rows={3}
          placeholder={aiOn ? "Describe the graph…" : "AI is off"}
          className="w-full bg-[#161b22] border border-zinc-700 rounded px-2 py-1 text-zinc-200 text-xs disabled:opacity-40"
        />
        <button
          onClick={() => void send()}
          disabled={!aiOn || busy || input.trim() === ""}
          className="w-full text-xs py-1 rounded bg-violet-600 hover:bg-violet-500 text-white disabled:opacity-40"
        >
          Send
        </button>
      </div>
    </div>
  );
}

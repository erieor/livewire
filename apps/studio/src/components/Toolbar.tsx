"use client";

import AuthButton from "./AuthButton";

type RunStatus = "idle" | "starting" | "running" | "finished" | "error";
type SandboxStatus = "pending" | "ready" | "unavailable";

interface ToolbarProps {
  runStatus: RunStatus;
  sandboxStatus: SandboxStatus;
  sandboxReason: string;
  onPlay: () => void;
  onReset: () => void;
  onSave?: () => void;
  onOpen?: () => void;
  onPublish?: () => void;
  onImport?: () => void;
  docName?: string | null;
  error: string | null;
  collabConnected?: boolean;
  collabActive?: boolean;
  onToggleAi?: () => void;
  aiOpen?: boolean;
}

export default function Toolbar({
  runStatus,
  sandboxStatus,
  sandboxReason,
  onPlay,
  onReset,
  onSave,
  onOpen,
  onPublish,
  onImport,
  docName,
  error,
  collabConnected,
  collabActive,
  onToggleAi,
  aiOpen,
}: ToolbarProps) {
  const isRunning = runStatus === "starting" || runStatus === "running";

  const sandboxBadge =
    sandboxStatus === "ready"
      ? "bg-green-900 border-green-600 text-green-300"
      : sandboxStatus === "unavailable"
      ? "bg-yellow-900 border-yellow-600 text-yellow-300"
      : "bg-zinc-800 border-zinc-600 text-zinc-400";

  const sandboxLabel =
    sandboxStatus === "ready"
      ? "Sandbox: ready"
      : sandboxStatus === "unavailable"
      ? `Sandbox: unavailable — ${sandboxReason || "unknown"}`
      : "Sandbox: —";

  return (
    <div className="flex items-center gap-2 px-4 py-2 border-b border-[#2a2d3a] bg-[#0d1117] shrink-0">
      {/* Logo */}
      <div className="flex items-center gap-2 mr-2">
        <span className="text-orange-400 font-bold text-lg tracking-tight">⚡ Livewire</span>
        <span className="text-zinc-600 text-xs font-mono">studio</span>
      </div>

      {/* Document name */}
      {docName && (
        <span className="text-zinc-400 text-sm font-mono truncate max-w-[180px]" title={docName}>
          {docName}
        </span>
      )}

      <div className="flex-1" />

      <AuthButton />

      {/* Open */}
      {onOpen && (
        <button
          onClick={onOpen}
          className="text-zinc-400 hover:text-zinc-200 text-xs px-3 py-1.5 rounded
                     border border-zinc-700 hover:border-zinc-500 transition-colors"
        >
          Open
        </button>
      )}

      {/* Import HAR / OpenAPI / graph JSON */}
      {onImport && (
        <button
          onClick={onImport}
          title="Import a HAR, OpenAPI 3 file, or Livewire graph JSON"
          className="text-zinc-400 hover:text-zinc-200 text-xs px-3 py-1.5 rounded
                     border border-zinc-700 hover:border-zinc-500 transition-colors"
        >
          Import
        </button>
      )}

      {/* Save */}
      {onSave && (
        <button
          onClick={onSave}
          className="text-zinc-400 hover:text-zinc-200 text-xs px-3 py-1.5 rounded
                     border border-zinc-700 hover:border-zinc-500 transition-colors"
        >
          Save
        </button>
      )}

      {/* AI chat (optional; panel shows "AI is off" without a key) */}
      {onToggleAi && (
        <button
          onClick={onToggleAi}
          className={`text-xs px-3 py-1.5 rounded border transition-colors ${
            aiOpen
              ? "text-violet-200 border-violet-600"
              : "text-zinc-400 hover:text-zinc-200 border-zinc-700 hover:border-zinc-500"
          }`}
        >
          AI
        </button>
      )}

      {/* Publish */}
      {onPublish && (
        <button
          onClick={onPublish}
          className="text-violet-400 hover:text-violet-200 text-xs px-3 py-1.5 rounded
                     border border-violet-800 hover:border-violet-600 transition-colors"
        >
          Publish
        </button>
      )}

      <div className="w-px h-5 bg-zinc-700" />

      {/* Play button */}
      <button
        onClick={onPlay}
        disabled={isRunning}
        className={`
          flex items-center gap-1.5 px-4 py-1.5 rounded font-semibold text-sm
          transition-colors disabled:opacity-50 disabled:cursor-not-allowed
          ${
            isRunning
              ? "bg-orange-900 text-orange-300 border border-orange-700"
              : "bg-orange-500 hover:bg-orange-400 text-white"
          }
        `}
      >
        {isRunning ? (
          <>
            <span className="inline-block w-3 h-3 border-2 border-orange-300 border-t-transparent rounded-full animate-spin" />
            Running…
          </>
        ) : (
          <>▶ Play</>
        )}
      </button>

      {/* Reset */}
      <button
        onClick={onReset}
        disabled={isRunning}
        className="text-zinc-500 hover:text-zinc-300 text-xs px-2 py-1 rounded
                   border border-zinc-700 hover:border-zinc-500 transition-colors
                   disabled:opacity-40 disabled:cursor-not-allowed"
      >
        Reset
      </button>

      {/* Run status */}
      <span
        className={`text-xs font-mono px-2 py-0.5 rounded border ${
          runStatus === "finished"
            ? "bg-green-900 border-green-700 text-green-300"
            : runStatus === "error"
            ? "bg-red-900 border-red-700 text-red-300"
            : runStatus === "running" || runStatus === "starting"
            ? "bg-orange-900 border-orange-700 text-orange-300"
            : "bg-zinc-800 border-zinc-700 text-zinc-500"
        }`}
      >
        {runStatus}
      </span>

      {/* Sandbox badge */}
      <div
        className={`text-[11px] px-2 py-0.5 rounded border font-mono max-w-[220px] truncate ${sandboxBadge}`}
        title={sandboxLabel}
      >
        {sandboxLabel}
      </div>

      {/* Error message */}
      {error && (
        <div className="text-red-400 text-xs truncate max-w-xs" title={error}>
          ⚠ {error}
        </div>
      )}

      {/* Collab badge — only show when a document is open */}
      {collabActive && (
        <div
          className={`text-[11px] px-2 py-0.5 rounded border font-mono ${
            collabConnected
              ? "bg-blue-900 border-blue-600 text-blue-300"
              : "bg-zinc-800 border-zinc-600 text-zinc-500"
          }`}
          title={collabConnected ? "Realtime collab: connected" : "Realtime collab: offline (sync service unreachable)"}
        >
          {collabConnected ? "● collab" : "○ collab: offline"}
        </div>
      )}
    </div>
  );
}

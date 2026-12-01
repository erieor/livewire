"use client";

type RunStatus = "idle" | "starting" | "running" | "finished" | "error";
type SandboxStatus = "pending" | "ready" | "unavailable";

interface ToolbarProps {
  runStatus: RunStatus;
  sandboxStatus: SandboxStatus;
  sandboxReason: string;
  onPlay: () => void;
  onReset: () => void;
  error: string | null;
}

export default function Toolbar({
  runStatus,
  sandboxStatus,
  sandboxReason,
  onPlay,
  onReset,
  error,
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
    <div className="flex items-center gap-3 px-4 py-2 border-b border-[#2a2d3a] bg-[#1a1d27] shrink-0">
      {/* Logo */}
      <div className="flex items-center gap-2 mr-2">
        <span className="text-orange-400 font-bold text-lg tracking-tight">⚡ Livewire</span>
        <span className="text-zinc-600 text-xs font-mono">studio</span>
      </div>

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
      <div className="flex items-center gap-1.5 ml-1">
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
      </div>

      {/* Sandbox badge */}
      <div
        className={`text-[11px] px-2 py-0.5 rounded border font-mono max-w-xs truncate ${sandboxBadge}`}
        title={sandboxLabel}
      >
        {sandboxLabel}
      </div>

      {/* Error message */}
      {error && (
        <div className="text-red-400 text-xs ml-2 truncate max-w-sm" title={error}>
          ⚠ {error}
        </div>
      )}
    </div>
  );
}

"use client";

import { memo, useState, useCallback } from "react";
import { Handle, Position } from "@xyflow/react";
import type { NodeProps } from "@xyflow/react";
import type { NodeOverlay } from "../types.js";

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

interface NodePalette {
  bg: string;
  border: string;
  glyph: string;
  glyphBg: string;
  icon: string;
}

const PALETTES: Record<string, NodePalette> = {
  ingress: {
    bg: "#0a1628",
    border: "#3b82f6",
    glyph: "#3b82f6",
    glyphBg: "#1e3a5f",
    icon: "→",
  },
  branch: {
    bg: "#130d2e",
    border: "#8b5cf6",
    glyph: "#8b5cf6",
    glyphBg: "#2e1f5a",
    icon: "⑂",
  },
  handler: {
    bg: "#0f1117",
    border: "#6b7280",
    glyph: "#6b7280",
    glyphBg: "#1f2937",
    icon: "⚙",
  },
  transform: {
    bg: "#0f1117",
    border: "#6b7280",
    glyph: "#6b7280",
    glyphBg: "#1f2937",
    icon: "⟳",
  },
  response: {
    bg: "#041a12",
    border: "#10b981",
    glyph: "#10b981",
    glyphBg: "#0d3324",
    icon: "←",
  },
  code: {
    bg: "#18120a",
    border: "#f59e0b",
    glyph: "#f59e0b",
    glyphBg: "#3b280a",
    icon: "</>",
  },
  http_call: {
    bg: "#06141f",
    border: "#0ea5e9",
    glyph: "#0ea5e9",
    glyphBg: "#0c3550",
    icon: "⇄",
  },
  tool_call: {
    bg: "#18120a",
    border: "#f59e0b",
    glyph: "#f59e0b",
    glyphBg: "#3b280a",
    icon: "🛠",
  },
  delay: {
    bg: "#1a0f06",
    border: "#f97316",
    glyph: "#f97316",
    glyphBg: "#40210c",
    icon: "⏱",
  },
  join: {
    bg: "#1a0a1f",
    border: "#d946ef",
    glyph: "#d946ef",
    glyphBg: "#40144d",
    icon: "⋈",
  },
  machine_state: {
    bg: "#101a06",
    border: "#84cc16",
    glyph: "#84cc16",
    glyphBg: "#26400c",
    icon: "◉",
  },
  state: {
    bg: "#0c0d24",
    border: "#6366f1",
    glyph: "#6366f1",
    glyphBg: "#1f2150",
    icon: "🗄",
  },
  table: {
    bg: "#06191d",
    border: "#06b6d4",
    glyph: "#06b6d4",
    glyphBg: "#0c3a44",
    icon: "▤",
  },
  param: {
    bg: "#1f0a10",
    border: "#f43f5e",
    glyph: "#f43f5e",
    glyphBg: "#4d1422",
    icon: "🎚",
  },
};

const DEFAULT_PALETTE: NodePalette = {
  bg: "#0f1117",
  border: "#52525b",
  glyph: "#52525b",
  glyphBg: "#1f2937",
  icon: "•",
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function truncateJson(val: unknown, maxLen = 60): string {
  const s = JSON.stringify(val);
  if (s.length <= maxLen) return s;
  return s.slice(0, maxLen) + "…";
}

// ---------------------------------------------------------------------------
// Node data shape
// ---------------------------------------------------------------------------

export interface LivewireNodeData extends Record<string, unknown> {
  label: string;
  nodeType: string;
  config: Record<string, unknown>;
  overlay?: NodeOverlay;
  readOnly?: boolean;
}

// ---------------------------------------------------------------------------
// InspectPanel — appears on click when input/output is available
// ---------------------------------------------------------------------------

interface InspectPanelProps {
  nodeType: string;
  label: string;
  overlay: NodeOverlay;
  onClose: () => void;
}

function InspectPanel({ nodeType, label, overlay, onClose }: InspectPanelProps) {
  return (
    <div
      className="
        absolute left-1/2 -translate-x-1/2 top-[calc(100%+8px)] z-50
        bg-[#0d1117] border border-zinc-700 rounded-xl shadow-2xl
        min-w-[240px] max-w-[320px] text-xs font-mono
        select-text
      "
      style={{ pointerEvents: "all" }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-800">
        <span className="text-zinc-400 uppercase tracking-wider text-[10px]">
          {nodeType}
        </span>
        <span className="text-zinc-200 font-sans font-medium text-[11px]">{label}</span>
        <button
          onClick={onClose}
          className="text-zinc-500 hover:text-zinc-200 ml-2 leading-none"
        >
          ✕
        </button>
      </div>
      {overlay.input !== undefined && (
        <div className="px-3 py-2 border-b border-zinc-800">
          <div className="text-sky-400 uppercase text-[9px] tracking-widest mb-1">
            INPUT
          </div>
          <pre className="text-sky-300 whitespace-pre-wrap break-all text-[11px] leading-relaxed max-h-32 overflow-auto">
            {JSON.stringify(overlay.input, null, 2)}
          </pre>
        </div>
      )}
      {overlay.output !== undefined && (
        <div className="px-3 py-2">
          <div className="text-emerald-400 uppercase text-[9px] tracking-widest mb-1">
            OUTPUT
          </div>
          <pre className="text-emerald-300 whitespace-pre-wrap break-all text-[11px] leading-relaxed max-h-32 overflow-auto">
            {JSON.stringify(overlay.output, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// LivewireNode
// ---------------------------------------------------------------------------

function LivewireNode({ data, selected }: NodeProps) {
  const d = data as unknown as LivewireNodeData;
  const ov = d.overlay;
  const palette = PALETTES[d.nodeType] ?? DEFAULT_PALETTE;
  const [inspecting, setInspecting] = useState(false);

  const hasData = ov && (ov.input !== undefined || ov.output !== undefined);

  const handleClick = useCallback(() => {
    if (hasData) setInspecting((v) => !v);
  }, [hasData]);

  const closeInspect = useCallback(() => setInspecting(false), []);

  // Ring styling
  let ringStyle: React.CSSProperties = {};
  let boxShadow = "";
  if (ov?.active) {
    ringStyle = { outline: "2px solid #fb923c", outlineOffset: "2px" };
    boxShadow = "0 0 18px rgba(251,146,60,0.65)";
  } else if (ov?.hasError) {
    ringStyle = { outline: "2px solid #ef4444", outlineOffset: "2px" };
    boxShadow = "0 0 16px rgba(239,68,68,0.55)";
  } else if (ov?.completed) {
    ringStyle = { outline: "1.5px solid #10b981", outlineOffset: "2px" };
  } else if (selected) {
    ringStyle = { outline: "2px solid #38bdf8", outlineOffset: "2px" };
  }

  return (
    <div className="relative" style={{ position: "relative" }}>
      <div
        onClick={handleClick}
        style={{
          minWidth: 160,
          background: palette.bg,
          border: `2px solid ${palette.border}`,
          borderRadius: 12,
          padding: "10px 14px",
          cursor: d.readOnly ? "default" : hasData ? "pointer" : "grab",
          userSelect: "none",
          boxShadow,
          ...ringStyle,
          transition: "box-shadow 150ms, outline 150ms",
        }}
      >
        {/* Target handle */}
        <Handle
          type="target"
          position={Position.Left}
          style={{
            background: palette.border,
            width: 8,
            height: 8,
            border: "1.5px solid #0d1117",
          }}
        />

        {/* Header row: glyph + type badge */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            marginBottom: 4,
          }}
        >
          {/* Glyph circle */}
          <div
            style={{
              width: 20,
              height: 20,
              borderRadius: "50%",
              background: palette.glyphBg,
              border: `1px solid ${palette.glyph}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 10,
              color: palette.glyph,
              flexShrink: 0,
              fontFamily: "monospace",
            }}
          >
            {palette.icon}
          </div>

          {/* Type badge */}
          <span
            style={{
              fontSize: 9,
              textTransform: "uppercase",
              letterSpacing: "0.1em",
              color: palette.glyph,
              opacity: 0.8,
              fontWeight: 600,
              fontFamily: "ui-monospace, monospace",
            }}
          >
            {d.nodeType}
          </span>

          {/* Active pulse dot */}
          {ov?.active && (
            <span
              style={{
                marginLeft: "auto",
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: "#fb923c",
                animation: "lwPulse 0.8s ease-in-out infinite alternate",
              }}
            />
          )}
        </div>

        {/* Label */}
        <div
          style={{
            fontSize: 13,
            fontWeight: 500,
            color: "#f1f5f9",
            lineHeight: 1.3,
          }}
        >
          {d.label}
        </div>

        {/* Param control value */}
        {d.nodeType === "param" && (
          <div style={{ fontSize: 10, fontFamily: "monospace", color: "#fda4af", marginTop: 3 }}>
            {String(d.config?.["name"] ?? "?")} = {JSON.stringify(d.config?.["value"])}
          </div>
        )}

        {/* Failure message */}
        {ov?.hasError && (
          <div
            data-testid="node-error"
            style={{
              marginTop: 6,
              fontSize: 10,
              fontFamily: "monospace",
              color: "#fca5a5",
              background: "rgba(127,29,29,0.35)",
              border: "1px solid #7f1d1d",
              borderRadius: 6,
              padding: "3px 6px",
              maxWidth: 220,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={ov.error}
          >
            ✕ {ov.error ?? "failed"}
          </div>
        )}

        {/* Inspect strip */}
        {hasData && (
          <div
            style={{
              marginTop: 7,
              borderTop: "1px solid rgba(255,255,255,0.07)",
              paddingTop: 5,
              display: "flex",
              flexDirection: "column",
              gap: 2,
            }}
          >
            {ov?.input !== undefined && (
              <div
                style={{
                  fontSize: 10,
                  fontFamily: "monospace",
                  color: "#7dd3fc",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                in: {truncateJson(ov.input)}
              </div>
            )}
            {ov?.output !== undefined && (
              <div
                style={{
                  fontSize: 10,
                  fontFamily: "monospace",
                  color: "#6ee7b7",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                out: {truncateJson(ov.output)}
              </div>
            )}
            {hasData && (
              <div
                style={{
                  fontSize: 9,
                  color: "#6b7280",
                  marginTop: 1,
                }}
              >
                {inspecting ? "▲ collapse" : "▼ inspect"}
              </div>
            )}
          </div>
        )}

        {/* Source handle */}
        <Handle
          type="source"
          position={Position.Right}
          style={{
            background: palette.border,
            width: 8,
            height: 8,
            border: "1.5px solid #0d1117",
          }}
        />
      </div>

      {/* Inspect overlay */}
      {inspecting && ov && (
        <InspectPanel
          nodeType={d.nodeType}
          label={d.label}
          overlay={ov}
          onClose={closeInspect}
        />
      )}
    </div>
  );
}

export default memo(LivewireNode);

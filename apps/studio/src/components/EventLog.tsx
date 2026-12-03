"use client";

import { useEffect, useRef } from "react";

export interface LogEntry {
  id: string;
  type: string;
  timestamp: string;
  data: Record<string, unknown>;
}

const EVENT_COLORS: Record<string, string> = {
  run_started: "text-sky-400",
  sandbox_ready: "text-green-400",
  sandbox_unavailable: "text-yellow-400",
  node_entered: "text-zinc-300",
  node_exited: "text-zinc-400",
  edge_fired: "text-orange-400",
  log: "text-zinc-500",
  run_finished: "text-green-300",
  run_error: "text-red-400",
  node_failed: "text-red-400",
  run_paused: "text-yellow-300",
  run_resumed: "text-sky-300",
  run_step: "text-yellow-200",
  run_cancelled: "text-zinc-300",
};

interface EventLogProps {
  entries: LogEntry[];
}

export default function EventLog({ entries }: EventLogProps) {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [entries]);

  return (
    <div className="border-t border-[#2a2d3a] bg-[#0f1117] flex flex-col" style={{ height: 160 }}>
      <div className="text-[10px] uppercase tracking-widest text-zinc-500 font-semibold px-3 py-1.5 border-b border-[#2a2d3a]">
        Event Log
      </div>
      <div className="flex-1 overflow-y-auto px-3 py-1 font-mono text-[11px] space-y-0.5">
        {entries.length === 0 && (
          <div className="text-zinc-600 py-2">No events yet. Press Play to start a run.</div>
        )}
        {entries.map((entry) => (
          <div key={entry.id} className="flex gap-2 items-start leading-relaxed">
            <span className="text-zinc-600 shrink-0">
              {entry.timestamp.slice(11, 23)}
            </span>
            <span
              className={`shrink-0 font-semibold w-28 ${
                EVENT_COLORS[entry.type] ?? "text-zinc-400"
              }`}
            >
              {entry.type}
            </span>
            <span className="text-zinc-500 truncate">
              {JSON.stringify(entry.data)}
            </span>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}

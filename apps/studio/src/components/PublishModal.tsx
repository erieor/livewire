"use client";

import { useState } from "react";

interface PublishModalProps {
  slug: string | null;
  onPublish: (name: string) => Promise<{ slug: string; url: string }>;
  onClose: () => void;
  initialName?: string;
}

export default function PublishModal({ slug: initialSlug, onPublish, onClose, initialName = "" }: PublishModalProps) {
  const [name, setName] = useState(initialName || "Untitled graph");
  const [slug, setSlug] = useState<string | null>(initialSlug);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const shareUrl = slug ? `${window.location.origin}/p/${slug}` : null;
  const webhookUrl = slug ? `http://localhost:8787/h/${slug}` : null;

  const handlePublish = async () => {
    setPublishing(true);
    setError(null);
    try {
      const result = await onPublish(name.trim() || "Untitled graph");
      setSlug(result.slug);
    } catch (err) {
      setError(String(err));
    } finally {
      setPublishing(false);
    }
  };

  const copyToClipboard = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // fallback: select the text
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-[#0d1117] border border-zinc-700 rounded-xl shadow-2xl p-6 w-[480px]">
        <h2 className="text-zinc-200 font-semibold text-base mb-4">
          {slug ? "Published ✓" : "Publish graph"}
        </h2>

        {!slug && (
          <>
            <label className="text-zinc-400 text-xs block mb-1">Page name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") void handlePublish(); }}
              autoFocus
              className="w-full bg-zinc-900 border border-zinc-700 rounded px-3 py-2 text-zinc-200
                         text-sm font-mono focus:outline-none focus:border-violet-500"
            />
          </>
        )}

        {slug && shareUrl && (
          <div className="space-y-3">
            <div>
              <div className="text-zinc-500 text-xs mb-1 uppercase tracking-wider">Share URL</div>
              <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-700 rounded px-3 py-2">
                <code className="text-violet-300 text-sm flex-1 font-mono truncate">{shareUrl}</code>
                <button
                  onClick={() => void copyToClipboard(shareUrl)}
                  className="text-zinc-500 hover:text-zinc-200 text-xs shrink-0 transition-colors"
                >
                  {copied ? "✓ Copied" : "Copy"}
                </button>
              </div>
            </div>

            <div>
              <div className="text-zinc-500 text-xs mb-1 uppercase tracking-wider">Webhook URL</div>
              <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-700 rounded px-3 py-2">
                <code className="text-orange-300 text-sm flex-1 font-mono truncate">{webhookUrl}</code>
                <button
                  onClick={() => void copyToClipboard(webhookUrl ?? "")}
                  className="text-zinc-500 hover:text-zinc-200 text-xs shrink-0 transition-colors"
                >
                  Copy
                </button>
              </div>
              <p className="text-zinc-600 text-[11px] mt-1">
                POST a JSON body to trigger a run. Returns {"{ runId }"}.
              </p>
            </div>
          </div>
        )}

        {error && <p className="text-red-400 text-xs mt-3">{error}</p>}

        <div className="flex justify-end gap-2 mt-5">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            {slug ? "Done" : "Cancel"}
          </button>
          {!slug && (
            <button
              onClick={() => void handlePublish()}
              disabled={publishing}
              className="px-4 py-1.5 text-sm bg-violet-600 hover:bg-violet-500 text-white rounded
                         disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {publishing ? "Publishing…" : "Publish"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

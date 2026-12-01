"use client";

import { useState } from "react";

interface SaveDocumentModalProps {
  initialName?: string;
  onSave: (name: string) => Promise<void>;
  onClose: () => void;
}

export default function SaveDocumentModal({
  initialName = "",
  onSave,
  onClose,
}: SaveDocumentModalProps) {
  const [name, setName] = useState(initialName || "Untitled graph");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    if (!name.trim()) return;
    setSaving(true);
    setError(null);
    try {
      await onSave(name.trim());
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-[#0d1117] border border-zinc-700 rounded-xl shadow-2xl p-6 w-[380px]">
        <h2 className="text-zinc-200 font-semibold text-base mb-4">Save document</h2>
        <label className="text-zinc-400 text-xs block mb-1">Document name</label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void handleSave(); }}
          autoFocus
          className="w-full bg-zinc-900 border border-zinc-700 rounded px-3 py-2 text-zinc-200
                     text-sm font-mono focus:outline-none focus:border-orange-500"
        />
        {error && <p className="text-red-400 text-xs mt-2">{error}</p>}
        <div className="flex justify-end gap-2 mt-5">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => void handleSave()}
            disabled={saving || !name.trim()}
            className="px-4 py-1.5 text-sm bg-orange-500 hover:bg-orange-400 text-white rounded
                       disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {saving ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </div>
  );
}

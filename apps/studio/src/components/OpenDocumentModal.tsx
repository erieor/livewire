"use client";

import { useEffect, useState } from "react";
import { listDocuments, type DocumentListItem } from "@/lib/api";

interface OpenDocumentModalProps {
  onOpen: (docId: string) => Promise<void>;
  onClose: () => void;
}

export default function OpenDocumentModal({ onOpen, onClose }: OpenDocumentModalProps) {
  const [docs, setDocs] = useState<DocumentListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  useEffect(() => {
    listDocuments()
      .then(setDocs)
      .catch((err) => setError(String(err)))
      .finally(() => setLoading(false));
  }, []);

  const handleOpen = async (id: string) => {
    setOpeningId(id);
    try {
      await onOpen(id);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setOpeningId(null);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-[#0d1117] border border-zinc-700 rounded-xl shadow-2xl p-6 w-[480px] max-h-[70vh] flex flex-col">
        <h2 className="text-zinc-200 font-semibold text-base mb-4">Open document</h2>

        {loading && <p className="text-zinc-500 text-sm">Loading…</p>}
        {error && <p className="text-red-400 text-sm">{error}</p>}

        {!loading && docs.length === 0 && (
          <p className="text-zinc-500 text-sm">No saved documents yet. Use "Save" to save your current graph.</p>
        )}

        <div className="flex-1 overflow-y-auto space-y-1 min-h-0">
          {docs.map((doc) => (
            <button
              key={doc.id}
              onClick={() => void handleOpen(doc.id)}
              disabled={openingId === doc.id}
              className="w-full text-left px-3 py-2 rounded hover:bg-zinc-800 transition-colors
                         border border-transparent hover:border-zinc-700 group"
            >
              <div className="text-zinc-200 text-sm font-medium">{doc.name}</div>
              <div className="text-zinc-500 text-xs font-mono mt-0.5">
                {new Date(doc.updated_at).toLocaleString()}
              </div>
            </button>
          ))}
        </div>

        <div className="flex justify-end mt-4 pt-4 border-t border-zinc-800">
          <button
            onClick={onClose}
            className="px-4 py-1.5 text-sm text-zinc-400 hover:text-zinc-200 transition-colors"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

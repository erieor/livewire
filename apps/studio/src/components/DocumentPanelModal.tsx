"use client";

import { editLockFromAccess } from "@/lib/editLock";
import { useCallback, useEffect, useState } from "react";
import {
  getSecretsStatus,
  inviteCollaborator,
  isAuthOn,
  listCollaborators,
  getDocAccess,
  claimDocument,
  type DocAccess,
  listRevisions,
  listSecretNames,
  putSecret,
  removeCollaborator,
  removeSecret,
  restoreRevision,
  type CollaboratorItem,
  type RevisionItem,
} from "@/lib/api";

interface Props {
  docId: string;
  /** Called after a restore so the shell can reload the document. */
  onRestored: () => Promise<void>;
  onClose: () => void;
}

const btn = "text-xs px-2 py-1 rounded border border-zinc-700 text-zinc-300 hover:border-zinc-500 disabled:opacity-40";
const input = "bg-[#161b22] border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200";

export default function DocumentPanelModal({ docId, onRestored, onClose }: Props) {
  const [error, setError] = useState<string | null>(null);

  // History
  const [revs, setRevs] = useState<RevisionItem[]>([]);
  // Secrets
  const [secretsOn, setSecretsOn] = useState<{ enabled: boolean; reason?: string } | null>(null);
  const [names, setNames] = useState<Array<{ name: string; updatedAt: number }>>([]);
  const [sName, setSName] = useState("");
  const [sValue, setSValue] = useState("");
  // Collaborators
  const [authOn, setAuthOn] = useState<boolean | null>(null);
  const [collabs, setCollabs] = useState<CollaboratorItem[]>([]);
  const [access, setAccess] = useState<DocAccess | null>(null);
  const [who, setWho] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");

  const run = useCallback(async (fn: () => Promise<void>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const loadAll = useCallback(async () => {
    await run(async () => setRevs(await listRevisions(docId)));
    const st = await getSecretsStatus();
    setSecretsOn(st);
    if (st.enabled) await run(async () => setNames(await listSecretNames(docId)));
    const a = await isAuthOn();
    setAuthOn(a);
    if (a) {
      await run(async () => setAccess(await getDocAccess(docId)));
      await run(async () => setCollabs(await listCollaborators(docId)));
    }
  }, [docId, run]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const lock = editLockFromAccess(true, authOn ? access : null);
  const readOnly = lock.locked;

  const invite = () =>
    run(async () => {
      if (readOnly) return;
      const v = who.trim().replace(/^@/, "");
      if (!v) return;
      await inviteCollaborator(docId, /^\d+$/.test(v) ? { githubId: v } : { login: v }, role);
      setWho("");
      setCollabs(await listCollaborators(docId));
    });

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
      <div className="bg-[#0d1117] border border-zinc-700 rounded-xl shadow-2xl p-6 w-[560px] max-h-[80vh] overflow-y-auto space-y-5">
        <div className="flex justify-between items-center">
          <h2 className="text-zinc-200 font-semibold text-base">Document history, secrets, sharing</h2>
          <button onClick={onClose} className={btn}>Close</button>
        </div>
        {error && <p className="text-red-400 text-xs">{error}</p>}

        <section>
          <h3 className="text-zinc-300 text-sm font-medium mb-2">History</h3>
          {revs.length === 0 && <p className="text-zinc-500 text-xs">No revisions yet.</p>}
          <ul className="space-y-1">
            {revs.map((r, i) => (
              <li key={r.id} className="flex items-center justify-between text-xs text-zinc-400">
                <span>
                  #{r.id} · {r.reason} · {new Date(r.createdAt).toLocaleString()}
                  {r.author ? ` · ${r.author}` : ""}
                  {i === 0 ? " (latest)" : ""}
                </span>
                {i > 0 && (
                  <button
                    className={btn}
                    disabled={readOnly}
                    data-testid="btn-restore"
                    onClick={() =>
                      run(async () => {
                        await restoreRevision(docId, r.id);
                        await onRestored();
                        await loadAll();
                      })
                    }
                  >
                    Restore
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>

        {authOn && access?.claimable && (
          <section>
            <h3 className="text-zinc-300 text-sm font-medium mb-2">Ownership</h3>
            <p className="text-zinc-500 text-xs mb-2">
              This document has no owner (it was saved while sign-in was off). Claim it to become the owner and invite collaborators.
            </p>
            <button
              className={btn}
              onClick={() => run(async () => { await claimDocument(docId); await loadAll(); })}
            >
              Claim this document
            </button>
          </section>
        )}

        <section>
          <h3 className="text-zinc-300 text-sm font-medium mb-2">Secrets</h3>
          {readOnly && <p className="text-amber-400 text-xs mb-2" data-testid="doc-readonly-note">{lock.reason} Secrets and invites are disabled.</p>}
          {secretsOn === null ? (
            <p className="text-zinc-500 text-xs">Checking…</p>
          ) : !secretsOn.enabled ? (
            <p className="text-zinc-500 text-xs">
              Off: {secretsOn.reason}. Set LIVEWIRE_MASTER_KEY on the runtime to enable encrypted secrets.
            </p>
          ) : (
            <>
              <p className="text-zinc-500 text-xs mb-2">
                Write-only. Use <code>{"{{secrets.NAME}}"}</code> in an http_call header. Values never come back from the API.
              </p>
              <ul className="space-y-1 mb-2">
                {names.map((n) => (
                  <li key={n.name} className="flex justify-between text-xs text-zinc-400">
                    <span>{n.name}</span>
                    <button className={btn} disabled={readOnly} onClick={() => run(async () => { await removeSecret(docId, n.name); setNames(await listSecretNames(docId)); })}>
                      Delete
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <input className={input} disabled={readOnly} data-testid="secret-name" placeholder="NAME" value={sName} onChange={(e) => setSName(e.target.value)} />
                <input className={`${input} flex-1`} disabled={readOnly} type="password" autoComplete="off" placeholder="value" value={sValue} onChange={(e) => setSValue(e.target.value)} />
                <button
                  className={btn}
                  disabled={readOnly || !sName || !sValue}
                  onClick={() => run(async () => { await putSecret(docId, sName, sValue); setSName(""); setSValue(""); setNames(await listSecretNames(docId)); })}
                >
                  Save
                </button>
              </div>
            </>
          )}
        </section>

        <section>
          <h3 className="text-zinc-300 text-sm font-medium mb-2">Collaborators</h3>
          {authOn === null ? (
            <p className="text-zinc-500 text-xs">Checking…</p>
          ) : !authOn ? (
            <p className="text-zinc-500 text-xs">
              Invites are unavailable: sign-in is not configured on this studio, so documents are open and no login is required.
            </p>
          ) : (
            <>
              <ul className="space-y-1 mb-2">
                {collabs.map((c) => (
                  <li key={c.principal} className="flex justify-between text-xs text-zinc-400">
                    <span>{c.principal.replace(/^login:/, "@").replace(/^id:/, "GitHub id ")} · {c.role}</span>
                    <button className={btn} disabled={readOnly} onClick={() => run(async () => { await removeCollaborator(docId, c.principal); setCollabs(await listCollaborators(docId)); })}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                <input className={`${input} flex-1`} disabled={readOnly} placeholder="GitHub login or id" value={who} onChange={(e) => setWho(e.target.value)} />
                <select className={input} disabled={readOnly} value={role} onChange={(e) => setRole(e.target.value as "editor" | "viewer")}>
                  <option value="editor">editor</option>
                  <option value="viewer">viewer</option>
                </select>
                <button className={btn} disabled={readOnly || !who.trim()} onClick={() => void invite()}>Invite</button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}

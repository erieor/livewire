/**
 * Typed API client for the Livewire runtime.
 */

import type { GraphIR } from "@livewire/graph-ir";

const RUNTIME_URL =
  typeof process !== "undefined"
    ? (process.env["NEXT_PUBLIC_RUNTIME_URL"] ?? "http://localhost:8787")
    : "http://localhost:8787";

export function getRuntimeUrl(): string {
  return RUNTIME_URL;
}

/**
 * Auth headers for runtime calls. Empty (no request, no login) while auth is off.
 * When auth is on and the user is signed in, a short-lived signed actor token is attached.
 */
let authEnabledCache: boolean | null = null;
let tokenCache: { token: string; exp: number } | null = null;

export async function isAuthOn(): Promise<boolean> {
  if (authEnabledCache !== null) return authEnabledCache;
  try {
    const r = await fetch("/api/auth/status");
    authEnabledCache = ((await r.json()) as { enabled?: boolean }).enabled === true;
  } catch {
    authEnabledCache = false;
  }
  return authEnabledCache;
}

export async function authHeaders(): Promise<Record<string, string>> {
  if (!(await isAuthOn())) return {};
  if (tokenCache && tokenCache.exp > Date.now() + 30_000) return { Authorization: `Bearer ${tokenCache.token}` };
  try {
    const r = await fetch("/api/auth/runtime-token");
    if (!r.ok) return {};
    const t = (await r.json()) as { token: string; expiresAt: number };
    tokenCache = { token: t.token, exp: t.expiresAt };
    return { Authorization: `Bearer ${t.token}` };
  } catch {
    return {};
  }
}

async function rt(path: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${RUNTIME_URL}${path}`, {
    ...init,
    headers: { ...(init.headers as Record<string, string> | undefined), ...(await authHeaders()) },
  });
}

async function fail(res: Response, what: string): Promise<never> {
  let msg = `${what}: HTTP ${res.status}`;
  try {
    const j = (await res.json()) as { error?: string };
    if (j.error) msg = j.error;
  } catch {
    /* keep default */
  }
  throw new Error(msg);
}

// ---------------------------------------------------------------------------
// Documents
// ---------------------------------------------------------------------------

export interface DocumentListItem {
  id: string;
  name: string;
  updated_at: number;
}

export interface DocumentDetail {
  id: string;
  name: string;
  graph: GraphIR;
  viewport: Record<string, unknown>;
  params: string;
  createdAt: number;
  updatedAt: number;
}

export async function listDocuments(): Promise<DocumentListItem[]> {
  const res = await rt("/documents");
  if (!res.ok) throw new Error(`Failed to list documents: HTTP ${res.status}`);
  return res.json() as Promise<DocumentListItem[]>;
}

export async function getDocument(id: string): Promise<DocumentDetail> {
  const res = await rt(`/documents/${id}`);
  if (!res.ok) throw new Error(`Failed to get document: HTTP ${res.status}`);
  return res.json() as Promise<DocumentDetail>;
}

export async function createDocument(data: {
  name: string;
  graph: GraphIR;
  viewport?: Record<string, unknown>;
  params?: string;
}): Promise<{ docId: string }> {
  const res = await rt("/documents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = (await res.json()) as { error?: string };
    throw new Error(err.error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<{ docId: string }>;
}

export async function updateDocument(
  id: string,
  data: Partial<{
    name: string;
    graph: GraphIR;
    viewport: Record<string, unknown>;
    params: string;
  }>
): Promise<void> {
  const res = await rt(`/documents/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = (await res.json()) as { error?: string };
    throw new Error(err.error ?? `HTTP ${res.status}`);
  }
}

// ---------------------------------------------------------------------------
// Publish
// ---------------------------------------------------------------------------

export interface PublishedPage {
  slug: string;
  name: string;
  docId: string | null;
  graph: GraphIR;
  payload: string;
  allowedParams: string[];
  createdAt: number;
}

export async function publishGraph(data: {
  name: string;
  graph: GraphIR;
  payload: string;
  allowedParams?: string[];
  docId?: string;
}): Promise<{ slug: string; url: string }> {
  const res = await rt("/publish", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    const err = (await res.json()) as { error?: string };
    throw new Error(err.error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<{ slug: string; url: string }>;
}

export async function getPublished(slug: string): Promise<PublishedPage> {
  const res = await fetch(`${RUNTIME_URL}/published/${slug}`);
  if (!res.ok) throw new Error(`Published page "${slug}" not found`);
  return res.json() as Promise<PublishedPage>;
}

// ---------------------------------------------------------------------------
// Fork
// ---------------------------------------------------------------------------

export async function forkPublished(slug: string): Promise<{ docId: string; name: string }> {
  const res = await rt(`/published/${encodeURIComponent(slug)}/fork`, { method: "POST" });
  if (!res.ok) return fail(res, "Fork failed");
  return res.json() as Promise<{ docId: string; name: string }>;
}

// ---------------------------------------------------------------------------
// Revisions
// ---------------------------------------------------------------------------

export interface RevisionItem {
  id: number;
  reason: string;
  name: string;
  author: string | null;
  createdAt: number;
}

export async function listRevisions(docId: string): Promise<RevisionItem[]> {
  const res = await rt(`/documents/${docId}/revisions`);
  if (!res.ok) return fail(res, "Could not load history");
  return res.json() as Promise<RevisionItem[]>;
}

export async function restoreRevision(docId: string, revId: number): Promise<void> {
  const res = await rt(`/documents/${docId}/revisions/${revId}/restore`, { method: "POST" });
  if (!res.ok) return fail(res, "Restore failed");
}

// ---------------------------------------------------------------------------
// Secrets (names only; values are write-only)
// ---------------------------------------------------------------------------

export async function getSecretsStatus(): Promise<{ enabled: boolean; reason?: string }> {
  const res = await rt("/secrets/status");
  if (!res.ok) return { enabled: false, reason: `runtime returned HTTP ${res.status}` };
  return res.json() as Promise<{ enabled: boolean; reason?: string }>;
}

export async function listSecretNames(docId: string): Promise<Array<{ name: string; updatedAt: number }>> {
  const res = await rt(`/documents/${docId}/secrets`);
  if (!res.ok) return fail(res, "Could not list secrets");
  return ((await res.json()) as { secrets: Array<{ name: string; updatedAt: number }> }).secrets;
}

export async function putSecret(docId: string, name: string, value: string): Promise<void> {
  const res = await rt(`/documents/${docId}/secrets/${encodeURIComponent(name)}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ value }),
  });
  if (!res.ok) return fail(res, "Could not store secret");
}

export async function removeSecret(docId: string, name: string): Promise<void> {
  const res = await rt(`/documents/${docId}/secrets/${encodeURIComponent(name)}`, { method: "DELETE" });
  if (!res.ok) return fail(res, "Could not delete secret");
}

// ---------------------------------------------------------------------------
// Access + claim (auth on only)
export interface DocAccess {
  enabled: boolean;
  role: "owner" | "editor" | "viewer" | null;
  canWrite?: boolean;
  owned?: boolean;
  ownerLogin?: string | null;
  claimable?: boolean;
}

export async function getDocAccess(docId: string): Promise<DocAccess> {
  const res = await rt(`/documents/${docId}/access`);
  if (!res.ok && res.status !== 401 && res.status !== 403) return fail(res, "Could not read access");
  return (await res.json()) as DocAccess;
}

export async function claimDocument(docId: string): Promise<void> {
  const res = await rt(`/documents/${docId}/claim`, { method: "POST" });
  if (!res.ok) return fail(res, "Could not claim this document");
}

// Collaborators (auth on only)
// ---------------------------------------------------------------------------

export interface CollaboratorItem {
  principal: string;
  role: "editor" | "viewer";
  createdAt: number;
}

export async function listCollaborators(docId: string): Promise<CollaboratorItem[]> {
  const res = await rt(`/documents/${docId}/collaborators`);
  if (!res.ok) return fail(res, "Could not list collaborators");
  return ((await res.json()) as { collaborators: CollaboratorItem[] }).collaborators;
}

export async function inviteCollaborator(docId: string, who: { login?: string; githubId?: string }, role: "editor" | "viewer"): Promise<void> {
  const res = await rt(`/documents/${docId}/collaborators`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...who, role }),
  });
  if (!res.ok) return fail(res, "Invite failed");
}

export async function removeCollaborator(docId: string, principal: string): Promise<void> {
  const res = await rt(`/documents/${docId}/collaborators/${encodeURIComponent(principal)}`, { method: "DELETE" });
  if (!res.ok) return fail(res, "Could not remove collaborator");
}

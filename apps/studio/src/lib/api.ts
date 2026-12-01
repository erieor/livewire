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
  const res = await fetch(`${RUNTIME_URL}/documents`);
  if (!res.ok) throw new Error(`Failed to list documents: HTTP ${res.status}`);
  return res.json() as Promise<DocumentListItem[]>;
}

export async function getDocument(id: string): Promise<DocumentDetail> {
  const res = await fetch(`${RUNTIME_URL}/documents/${id}`);
  if (!res.ok) throw new Error(`Failed to get document: HTTP ${res.status}`);
  return res.json() as Promise<DocumentDetail>;
}

export async function createDocument(data: {
  name: string;
  graph: GraphIR;
  viewport?: Record<string, unknown>;
  params?: string;
}): Promise<{ docId: string }> {
  const res = await fetch(`${RUNTIME_URL}/documents`, {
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
  const res = await fetch(`${RUNTIME_URL}/documents/${id}`, {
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
  const res = await fetch(`${RUNTIME_URL}/publish`, {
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

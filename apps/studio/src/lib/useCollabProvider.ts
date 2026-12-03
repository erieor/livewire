"use client";

/**
 * Manages a y-websocket WebsocketProvider for a Livewire document room.
 *
 * Returns null values when docId is null (unsaved canvas — no room to join).
 * When docId changes, the previous provider is destroyed and a new one is created.
 *
 * Room name: "doc:{docId}"
 * Sync URL:  NEXT_PUBLIC_SYNC_URL (default "ws://localhost:8788")
 */

import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import type { WebsocketProvider } from "y-websocket";
import { authHeaders, isAuthOn } from "./api";

/** Short-lived actor token for the sync service. Empty (nothing sent) while auth is off. */
async function syncToken(): Promise<string | null> {
  if (!(await isAuthOn())) return null;
  const h = (await authHeaders())["Authorization"];
  return h ? h.replace(/^Bearer\s+/i, "") : null;
}

export interface CollabProvider {
  ydoc: Y.Doc;
  provider: WebsocketProvider;
  connected: boolean;
}

const SYNC_URL =
  typeof process !== "undefined"
    ? (process.env["NEXT_PUBLIC_SYNC_URL"] ?? "ws://localhost:8788")
    : "ws://localhost:8788";

export function useCollabProvider(docId: string | null): CollabProvider | null {
  const [connected, setConnected] = useState(false);
  const ref = useRef<{ docId: string; ydoc: Y.Doc; provider: WebsocketProvider } | null>(null);
  const [, forceUpdate] = useState(0);

  useEffect(() => {
    if (!docId) {
      // Clean up previous provider
      if (ref.current) {
        ref.current.provider.destroy();
        ref.current = null;
        setConnected(false);
        forceUpdate((n) => n + 1);
      }
      return;
    }

    // If the docId hasn't changed, do nothing
    if (ref.current && ref.current.docId === docId) return;

    // Destroy previous provider
    if (ref.current) {
      ref.current.provider.destroy();
      ref.current = null;
    }

    // Dynamically import to avoid SSR issues
    let cancelled = false;

    Promise.all([import("y-websocket"), syncToken()]).then(([{ WebsocketProvider: WsProvider }, token]) => {
      if (cancelled) return;

      const ydoc = new Y.Doc();
      const roomname = `doc:${docId}`;

      const provider = new WsProvider(SYNC_URL, roomname, ydoc, {
        connect: true,
        disableBc: false,
        // Auth on: send the actor token; auth off: no params at all.
        params: token ? { token } : {},
      });

      // Reconnects pick up a fresh token (params are re-read on each connect).
      provider.on("connection-close", () => {
        void syncToken().then((t) => {
          if (t) provider.params = { token: t };
        });
      });

      provider.on("status", ({ status }: { status: string }) => {
        setConnected(status === "connected");
      });

      ref.current = { docId, ydoc, provider };
      forceUpdate((n) => n + 1);
    }).catch((err: unknown) => {
      console.warn("[collab] failed to load y-websocket:", err);
    });

    return () => {
      cancelled = true;
    };
  }, [docId]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (ref.current) {
        ref.current.provider.destroy();
        ref.current = null;
      }
    };
  }, []);

  if (!ref.current) return null;

  return {
    ydoc: ref.current.ydoc,
    provider: ref.current.provider,
    connected,
  };
}

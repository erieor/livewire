/**
 * Livewire Sync Service
 *
 * WebSocket server implementing the Yjs y-websocket protocol.
 * Each room corresponds to a document: room name = "doc:{docId}".
 *
 * Port: process.env.PORT ?? 8788
 * DB:   process.env.SYNC_DB_URL ?? "file:data/sync.sqlite"
 */

import http from "http";
import { WebSocketServer, type WebSocket } from "ws";
import * as Y from "yjs";
import * as syncProtocol from "y-protocols/sync";
import * as awarenessProtocol from "y-protocols/awareness";
import * as encoding from "lib0/encoding";
import * as decoding from "lib0/decoding";
import { loadRoom, saveRoom } from "./db.js";
import { decideAccess, isAuthEnabled, isWriteMessage, runtimeRoleFetcher, type Decision } from "./access.js";

const RUNTIME_URL = process.env["RUNTIME_URL"] ?? "http://localhost:8787";
const fetchRole = runtimeRoleFetcher(RUNTIME_URL);
/** While auth is on, joined sockets re-check their role this often (revocations, downgrades). */
const RECHECK_MS = Number(process.env["SYNC_ROLE_RECHECK_MS"] ?? 30_000);

// ---------------------------------------------------------------------------
// Message type constants (y-websocket protocol)
// ---------------------------------------------------------------------------

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;

// ---------------------------------------------------------------------------
// Room management
// ---------------------------------------------------------------------------

interface Room {
  name: string;
  doc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  clients: Set<WebSocket>;
}

const rooms = new Map<string, Room>();
/** In-flight room loads, so concurrent first joins share one Room instead of each creating one. */
const loadingRooms = new Map<string, Promise<Room>>();

function getOrCreateRoom(name: string): Promise<Room> {
  const existing = rooms.get(name);
  if (existing) return Promise.resolve(existing);
  let p = loadingRooms.get(name);
  if (!p) {
    p = createRoom(name).finally(() => loadingRooms.delete(name));
    loadingRooms.set(name, p);
  }
  return p;
}

async function createRoom(name: string): Promise<Room> {
  const doc = new Y.Doc();
  const awareness = new awarenessProtocol.Awareness(doc);
  awareness.setLocalState(null); // server has no cursor state

  // Load persisted state
  const stored = await loadRoom(name);
  if (stored && stored.byteLength > 0) {
    Y.applyUpdate(doc, stored, "server-load");
  }

  // Persist on every update (debounced by 500 ms)
  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const update = Y.encodeStateAsUpdate(doc);
      saveRoom(name, update).catch((err: unknown) =>
        console.error("[sync] save error", name, err)
      );
    }, 500);
  };

  doc.on("update", (_update: Uint8Array, origin: unknown) => {
    if (origin === "server-load") return;
    scheduleSave();
    // Broadcast the raw update to all connected clients as a sync update message
    broadcastUpdate(room, _update);
  });

  // On awareness change, broadcast to all clients in room
  awareness.on(
    "update",
    ({
      added,
      updated,
      removed,
    }: {
      added: number[];
      updated: number[];
      removed: number[];
    }) => {
      const changedClients = [...added, ...updated, ...removed];
      if (changedClients.length === 0) return;
      const encoder = encoding.createEncoder();
      encoding.writeVarUint(encoder, MSG_AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients)
      );
      const msg = encoding.toUint8Array(encoder);
      room.clients.forEach((client) => {
        if (client.readyState === 1 /* OPEN */) {
          client.send(msg);
        }
      });
    }
  );

  const room: Room = {
    name,
    doc,
    awareness,
    clients: new Set(),
  };

  rooms.set(name, room);
  return room;
}

/**
 * Broadcast a Y.Doc update to all clients in the room as a sync update message.
 * This is called from the doc "update" event which fires when any peer sends a change.
 */
function broadcastUpdate(room: Room, update: Uint8Array): void {
  if (room.clients.size === 0) return;
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, MSG_SYNC);
  syncProtocol.writeUpdate(encoder, update);
  const msg = encoding.toUint8Array(encoder);
  room.clients.forEach((client) => {
    if (client.readyState === 1 /* OPEN */) {
      client.send(msg);
    }
  });
}

// ---------------------------------------------------------------------------
// Handle a single WebSocket connection
// ---------------------------------------------------------------------------

async function handleConnection(
  ws: WebSocket,
  room: Room,
  access: { canWrite: boolean },
  queued: Buffer[],
  attach: (handler: (data: Buffer | ArrayBuffer | Buffer[]) => void) => void
): Promise<void> {
  room.clients.add(ws);

  const send = (encoder: encoding.Encoder) => {
    if (ws.readyState === 1 /* OPEN */) {
      ws.send(encoding.toUint8Array(encoder));
    }
  };

  // 1. Send sync step 1 (our state vector) → client will reply with step2
  {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_SYNC);
    syncProtocol.writeSyncStep1(encoder, room.doc);
    send(encoder);
  }

  // 2. Send current awareness states to the new client
  const awarenessStates = room.awareness.getStates();
  if (awarenessStates.size > 0) {
    const encoder = encoding.createEncoder();
    encoding.writeVarUint(encoder, MSG_AWARENESS);
    encoding.writeVarUint8Array(
      encoder,
      awarenessProtocol.encodeAwarenessUpdate(
        room.awareness,
        [...awarenessStates.keys()]
      )
    );
    send(encoder);
  }

  const onMessage = (data: Buffer | ArrayBuffer | Buffer[]) => {
    let buf: Uint8Array;
    if (Buffer.isBuffer(data)) {
      buf = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    } else if (data instanceof ArrayBuffer) {
      buf = new Uint8Array(data);
    } else {
      buf = new Uint8Array(Buffer.concat(data as Buffer[]));
    }

    try {
      const decoder = decoding.createDecoder(buf);
      const msgType = decoding.readVarUint(decoder);

      if (msgType === MSG_SYNC) {
        // Read-only clients (viewers) may ask for state but never change it.
        if (!access.canWrite && isWriteMessage(buf)) return;
        const replyEncoder = encoding.createEncoder();
        encoding.writeVarUint(replyEncoder, MSG_SYNC);
        // readSyncMessage will apply the update to room.doc and write a reply if needed.
        // The doc "update" event will fire and broadcast to all clients (including this one).
        syncProtocol.readSyncMessage(decoder, replyEncoder, room.doc, ws);
        // Send a reply if one was encoded (e.g. sync step 2 in response to step 1)
        if (encoding.length(replyEncoder) > 1) {
          send(replyEncoder);
        }
      } else if (msgType === MSG_AWARENESS) {
        const update = decoding.readVarUint8Array(decoder);
        awarenessProtocol.applyAwarenessUpdate(room.awareness, update, ws);
      }
    } catch (err) {
      console.error("[sync] message parse error:", err);
    }
  };
  attach(onMessage);
  for (const m of queued.splice(0)) onMessage(m);

  ws.on("close", () => {
    room.clients.delete(ws);
    // Remove awareness state for disconnected client
    // (We stored the client's clientID when they set awareness; remove all states from this socket)
    // y-protocols tracks this by origin; we can remove all states that came from this ws
    const stateIds: number[] = [];
    room.awareness.getStates().forEach((_: unknown, clientId: number) => {
      // We can't directly map ws → clientId here without tracking it,
      // so rely on the client's own awareness cleanup + the outdated timeout.
      // For a clean disconnect, do nothing — the client sends a null state before closing.
    });
    if (stateIds.length > 0) {
      awarenessProtocol.removeAwarenessStates(room.awareness, stateIds, "disconnect");
    }
  });
}

// ---------------------------------------------------------------------------
// HTTP + WebSocket server
// ---------------------------------------------------------------------------

const PORT = parseInt(process.env["PORT"] ?? "8788", 10);

const server = http.createServer((_req, res) => {
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ service: "livewire-sync", status: "ok", port: PORT }));
});

const wss = new WebSocketServer({ server });

wss.on("connection", (ws, req) => {
  // Extract room and optional token from the URL: /doc:DOCID?token=...
  const url = new URL(req.url ?? "/", "http://sync.local");
  const roomName = decodeURIComponent(url.pathname.replace(/^\//, "")) || "default";
  const token = url.searchParams.get("token");

  // Messages that arrive while the access check / room load is pending are queued, not lost.
  const queued: Buffer[] = [];
  let handler: ((d: Buffer | ArrayBuffer | Buffer[]) => void) | null = null;
  ws.on("message", (d: Buffer | ArrayBuffer | Buffer[]) => {
    if (handler) handler(d);
    else queued.push(Buffer.isBuffer(d) ? d : Buffer.from(d as ArrayBuffer));
  });

  void (async () => {
    const decision: Decision = await decideAccess(roomName, token, fetchRole);
    if (!decision.ok) {
      ws.close(decision.code, decision.reason);
      return;
    }
    const access = { canWrite: decision.canWrite };
    const room = await getOrCreateRoom(roomName);
    if (ws.readyState !== 1) return;
    await handleConnection(ws, room, access, queued, (h) => {
      handler = h;
    });
    if (isAuthEnabled() && RECHECK_MS > 0) {
      const timer = setInterval(() => {
        void decideAccess(roomName, token, fetchRole, process.env, 0).then((d) => {
          if (!d.ok && d.code !== 4503) ws.close(d.code, d.reason);
          else if (d.ok) access.canWrite = d.canWrite;
        });
      }, RECHECK_MS);
      ws.on("close", () => clearInterval(timer));
    }
  })().catch((err: unknown) => {
    console.error("[sync] connection setup error", err);
    ws.close();
  });
});

server.listen(PORT, () => {
  console.log(`[sync] Livewire Sync Service listening on ws://localhost:${PORT}`);
  console.log(`[sync] DB: ${process.env["SYNC_DB_URL"] ?? "file:data/sync.sqlite"}`);
});

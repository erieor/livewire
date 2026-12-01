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

async function getOrCreateRoom(name: string): Promise<Room> {
  const existing = rooms.get(name);
  if (existing) return existing;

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

async function handleConnection(ws: WebSocket, room: Room): Promise<void> {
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

  ws.on("message", (data: Buffer | ArrayBuffer | Buffer[]) => {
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
  });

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
  // Extract room from URL path: /doc:DOCID → "doc:DOCID"
  const rawPath = req.url ?? "/";
  const room = rawPath.replace(/^\//, "") || "default";

  getOrCreateRoom(room)
    .then((r) => handleConnection(ws, r))
    .catch((err: unknown) => {
      console.error("[sync] connection setup error", err);
      ws.close();
    });
});

server.listen(PORT, () => {
  console.log(`[sync] Livewire Sync Service listening on ws://localhost:${PORT}`);
  console.log(`[sync] DB: ${process.env["SYNC_DB_URL"] ?? "file:data/sync.sqlite"}`);
});

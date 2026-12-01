/**
 * Livewire Collab Proof Test
 *
 * Connects two Yjs clients to the same room on the sync service (ws://localhost:8788).
 * 1. Client A writes a node to the shared Y.Map.
 * 2. Test waits up to 2 s for client B to observe the same change.
 * 3. Client A sets awareness state; test verifies client B receives it.
 * 4. Prints PASS or FAIL with details.
 *
 * Usage:  node apps/sync/collab-proof.mjs
 *   (run from workspace root, or:  cd apps/sync && node collab-proof.mjs)
 */

import * as Y from "yjs";
import { WebsocketProvider } from "y-websocket";
import WebSocket from "ws";

const SYNC_URL = process.env.SYNC_URL ?? "ws://localhost:8788";
const ROOM = `doc:proof-test-${Date.now()}`;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitFor(fn, timeoutMs = 2000, intervalMs = 50) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const check = () => {
      if (fn()) {
        resolve();
        return;
      }
      if (Date.now() - start > timeoutMs) {
        reject(new Error(`Condition not met within ${timeoutMs}ms`));
        return;
      }
      setTimeout(check, intervalMs);
    };
    check();
  });
}

async function main() {
  console.log(`\n[proof] Connecting two clients to room "${ROOM}" at ${SYNC_URL}\n`);

  // --- Create client A ---
  const docA = new Y.Doc();
  const providerA = new WebsocketProvider(SYNC_URL, ROOM, docA, {
    WebSocketPolyfill: WebSocket,
    disableBc: true,
  });

  // --- Create client B ---
  const docB = new Y.Doc();
  const providerB = new WebsocketProvider(SYNC_URL, ROOM, docB, {
    WebSocketPolyfill: WebSocket,
    disableBc: true,
  });

  // Wait for both to connect AND sync
  await waitFor(() => providerA.synced && providerB.synced, 5000);
  // Extra stabilization: ensure both are still synced
  await wait(300);
  await waitFor(() => providerA.wsconnected && providerB.wsconnected, 2000);
  console.log("[proof] Both clients connected and synced.");

  // -------------------------------------------------------------------------
  // Test 1: Y.Map change propagates from A to B
  // -------------------------------------------------------------------------

  const yNodesA = docA.getMap("nodes");
  const yNodesB = docB.getMap("nodes");

  const testNodeId = "node-proof-1";
  const testNodeValue = JSON.stringify({ id: testNodeId, type: "handler", position: { x: 42, y: 99 } });

  console.log("[proof] Test 1: Writing node from client A...");
  docA.transact(() => {
    yNodesA.set(testNodeId, testNodeValue);
  });

  try {
    await waitFor(() => yNodesB.get(testNodeId) !== undefined, 2000);
    const received = yNodesB.get(testNodeId);
    if (received !== testNodeValue) {
      throw new Error(`Value mismatch: expected "${testNodeValue}" got "${String(received)}"`);
    }
    console.log("[proof] ✅ Test 1 PASS — node change propagated from A to B");
    console.log(`         value: ${received}`);
  } catch (err) {
    console.error(`[proof] ❌ Test 1 FAIL — ${err.message}`);
    process.exitCode = 1;
  }

  // -------------------------------------------------------------------------
  // Test 2: Awareness (cursor/presence) exchange
  // -------------------------------------------------------------------------

  console.log("\n[proof] Test 2: Setting awareness state on client A...");

  const awarenessA = providerA.awareness;
  const awarenessB = providerB.awareness;

  awarenessA.setLocalState({ name: "Alice", x: 123, y: 456 });

  try {
    await waitFor(() => {
      let found = false;
      awarenessB.getStates().forEach((state, clientId) => {
        if (clientId !== docB.clientID && state.name === "Alice" && state.x === 123) {
          found = true;
        }
      });
      return found;
    }, 2000);
    console.log("[proof] ✅ Test 2 PASS — awareness state received by client B");
    console.log(`         Alice at (123, 456)`);
  } catch (err) {
    console.error(`[proof] ❌ Test 2 FAIL — ${err.message}`);
    process.exitCode = 1;
  }

  // -------------------------------------------------------------------------
  // Test 3: Reverse direction — B to A
  // -------------------------------------------------------------------------

  console.log("\n[proof] Test 3: Writing node from client B to client A...");

  const testNodeId2 = "node-proof-2";
  const testNodeValue2 = JSON.stringify({ id: testNodeId2, type: "ingress", position: { x: 10, y: 20 } });

  docB.transact(() => {
    yNodesB.set(testNodeId2, testNodeValue2);
  });

  try {
    await waitFor(() => yNodesA.get(testNodeId2) !== undefined, 2000);
    console.log("[proof] ✅ Test 3 PASS — node change propagated from B to A");
    console.log(`         value: ${yNodesA.get(testNodeId2)}`);
  } catch (err) {
    console.error(`[proof] ❌ Test 3 FAIL — ${err.message}`);
    process.exitCode = 1;
  }

  // -------------------------------------------------------------------------
  // Test 4: Persistence — restart the connection and verify state is recovered
  // -------------------------------------------------------------------------

  console.log("\n[proof] Test 4: Restarting client A, checking state persists in room...");

  providerA.destroy();
  await wait(800); // Let sync service persist to SQLite

  const docA2 = new Y.Doc();
  const providerA2 = new WebsocketProvider(SYNC_URL, ROOM, docA2, {
    WebSocketPolyfill: WebSocket,
    disableBc: true,
  });

  try {
    await waitFor(() => providerA2.synced, 3000);
    const yNodesA2 = docA2.getMap("nodes");
    const val1 = yNodesA2.get(testNodeId);
    const val2 = yNodesA2.get(testNodeId2);
    if (val1 !== testNodeValue || val2 !== testNodeValue2) {
      throw new Error(`State not recovered: node1="${String(val1)}" node2="${String(val2)}"`);
    }
    console.log("[proof] ✅ Test 4 PASS — room state recovered after client reconnect");
    console.log(`         Both nodes present in docA2.`);
  } catch (err) {
    console.error(`[proof] ❌ Test 4 FAIL — ${err.message}`);
    process.exitCode = 1;
  }

  // -------------------------------------------------------------------------
  // Cleanup
  // -------------------------------------------------------------------------

  providerA2.destroy();
  providerB.destroy();
  await wait(100);

  console.log("\n[proof] Done.\n");

  if (process.exitCode === 1) {
    console.error("[proof] ❌ Some tests FAILED");
  } else {
    console.log("[proof] ✅ All tests PASSED");
  }

  process.exit(process.exitCode ?? 0);
}

main().catch((err) => {
  console.error("[proof] Fatal:", err);
  process.exit(1);
});

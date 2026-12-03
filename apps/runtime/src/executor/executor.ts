import type { GraphIR, IREdge, IRNode } from "@livewire/graph-ir";
import { DockerDriver } from "@livewire/sandbox";
import type { SandboxHandle } from "@livewire/sandbox";
import {
  appendEvent,
  TERMINAL_STATUSES,
  type RunRecord,
  type RunEvent,
} from "../store/runStore.js";
import { loadDecryptedSecrets } from "../secrets/secretsStore.js";
import { evalWhen } from "./evalWhen.js";
import { getNodeHandler } from "./nodeHandlers.js";
import { dropControl, ensureControl, type RunControl } from "./control.js";

const sandboxDriver = new DockerDriver();

/** State machines: default and hard maximum number of node executions (hops). */
export const DEFAULT_MAX_HOPS = 100;
export const HARD_MAX_HOPS = 1000;

// ---------------------------------------------------------------------------
// Resume (rerun from failure)
// ---------------------------------------------------------------------------

export interface EdgeSeed {
  state: "fired" | "dead";
  value?: unknown;
}

export interface ResumeSpec {
  nodeId: string;
  input: unknown;
  /** States for edges whose source lies outside the resumed region. */
  seed: Map<string, EdgeSeed>;
  /** Nodes reachable from nodeId (inclusive). Everything else is treated as done. */
  region: Set<string>;
}

export interface ExecuteOptions {
  resume?: ResumeSpec;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const TERMINAL_STATUS_FOR: Partial<Record<RunEvent["type"], RunRecord["status"]>> = {
  run_finished: "finished",
  run_error: "error",
  run_cancelled: "cancelled",
};

function emit(record: RunRecord, type: RunEvent["type"], data: Record<string, unknown>): void {
  // Once a run is terminal (e.g. cancelled), stragglers from in-flight nodes are dropped.
  if (TERMINAL_STATUSES.has(record.status)) return;
  // Terminal events set the final status BEFORE the event is persisted.
  const terminal = TERMINAL_STATUS_FOR[type];
  if (terminal) record.status = terminal;
  appendEvent(record, {
    type,
    runId: record.runId,
    timestamp: new Date().toISOString(),
    data,
  });
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function clampHops(graph: GraphIR): number {
  const entry = graph.nodes.find((n) => n.id === graph.entry);
  const n = Number(entry?.config["maxHops"] ?? DEFAULT_MAX_HOPS);
  if (!Number.isFinite(n)) return DEFAULT_MAX_HOPS;
  return Math.min(Math.max(Math.floor(n), 1), HARD_MAX_HOPS);
}

// ---------------------------------------------------------------------------
// Control API used by routes
// ---------------------------------------------------------------------------

export function pauseRun(record: RunRecord): boolean {
  if (record.status !== "running") return false;
  ensureControl(record.runId).pause();
  record.status = "paused";
  emit(record, "run_paused", {});
  return true;
}

export function resumeRun(record: RunRecord): boolean {
  if (record.status !== "paused") return false;
  record.status = "running";
  emit(record, "run_resumed", {});
  ensureControl(record.runId).resume();
  return true;
}

/** Single-step: only valid while paused; lets exactly one more node start. */
export function stepRun(record: RunRecord): boolean {
  if (record.status !== "paused") return false;
  emit(record, "run_step", {});
  return ensureControl(record.runId).step();
}

export function cancelRun(record: RunRecord): boolean {
  if (TERMINAL_STATUSES.has(record.status)) return false;
  ensureControl(record.runId).cancel();
  emit(record, "run_cancelled", {});
  return true;
}

// ---------------------------------------------------------------------------
// Main executor
// ---------------------------------------------------------------------------

type EdgeState = { state: "pending" | "fired" | "dead"; value?: unknown };

export async function executeGraph(
  record: RunRecord,
  opts: ExecuteOptions = {}
): Promise<void> {
  const { runId, graph, payload, params } = record;
  const control: RunControl = ensureControl(runId);

  if (control.cancelled) {
    dropControl(runId);
    return;
  }
  // Secrets are injected server-side only, for runs attached to a document, and only
  // when LIVEWIRE_MASTER_KEY is configured. Values are registered for event redaction
  // BEFORE the first event is emitted.
  const secrets: ReadonlyMap<string, string> = record.docId
    ? await loadDecryptedSecrets(record.docId).catch(() => new Map<string, string>())
    : new Map<string, string>();
  record.secretValues = [...secrets.values()];

  record.status = "running";
  emit(record, "run_started", {
    graph,
    payload,
    ...(record.rerunOf ? { rerunOf: record.rerunOf } : {}),
  });

  // --- Sandbox ---
  let sandbox: SandboxHandle;
  try {
    sandbox = await sandboxDriver.start(runId);
  } catch (err) {
    sandbox = { available: false, reason: String(err) };
  }

  if (sandbox.available) {
    emit(record, "sandbox_ready", {});
  } else {
    emit(record, "sandbox_unavailable", {
      reason: sandbox.reason ?? "unknown reason",
    });
  }

  const nodeIndex = new Map<string, IRNode>(graph.nodes.map((n) => [n.id, n]));
  const outEdges = new Map<string, IREdge[]>();
  const inEdges = new Map<string, IREdge[]>();
  for (const n of graph.nodes) {
    outEdges.set(n.id, []);
    inEdges.set(n.id, []);
  }
  for (const e of graph.edges) {
    outEdges.get(e.from)?.push(e);
    inEdges.get(e.to)?.push(e);
  }

  const logFn = (message: string, level: "info" | "warn" | "error" = "info") => {
    emit(record, "log", { level, message });
  };

  // First failure wins; it stops new work from being scheduled.
  let failure: { nodeId: string | null; error: string; input?: unknown } | null = null;
  const leaves = new Map<string, unknown>();
  let lastLeaf: unknown = undefined;

  const halted = () => control.cancelled || failure !== null;

  /** Run one node: gate -> node_entered -> handler -> node_exited / node_failed. */
  async function execNode(
    node: IRNode,
    input: unknown,
    extra: { hops?: number } = {}
  ): Promise<{ ok: true; output: unknown } | { ok: false }> {
    if (!(await control.gate()) || halted()) return { ok: false };
    emit(record, "node_entered", { nodeId: node.id, input });
    const handler = getNodeHandler(node.type);
    try {
      const run = handler(node, input, {
        runId,
        docId: record.docId,
        payload,
        params,
        sandbox,
        control,
        log: logFn,
        secrets,
      });
      let output: unknown;
      if (node.timeoutMs) {
        let timer: NodeJS.Timeout | undefined;
        const timeout = new Promise<never>((_, rej) => {
          timer = setTimeout(
            () => rej(new Error(`node timed out after ${node.timeoutMs}ms`)),
            node.timeoutMs
          );
        });
        try {
          output = await Promise.race([run, timeout]);
        } finally {
          if (timer) clearTimeout(timer);
        }
      } else {
        output = await run;
      }
      if (control.cancelled) return { ok: false };
      emit(record, "node_exited", { nodeId: node.id, output, ...(extra.hops ? { hop: extra.hops } : {}) });
      return { ok: true, output };
    } catch (err) {
      if (control.cancelled) return { ok: false };
      const message = errMessage(err);
      if (!failure) failure = { nodeId: node.id, error: message, input };
      emit(record, "node_failed", {
        nodeId: node.id,
        nodeType: node.type,
        error: message,
        input,
      });
      logFn(`Node "${node.id}" failed: ${message}`, "error");
      return { ok: false };
    }
  }

  try {
    if (control.cancelled) return;
    if (graph.kind === "state_machine") {
      await runStateMachine();
    } else {
      await runDag();
    }

    // --- Terminal event ---
    if (control.cancelled) {
      // run_cancelled already emitted by cancelRun
    } else if (failure) {
      const f = failure as { nodeId: string | null; error: string; input?: unknown };
      emit(record, "run_error", { error: f.error, nodeId: f.nodeId });
    } else {
      const data: Record<string, unknown> = { output: lastLeaf };
      if (leaves.size > 1) data["leaves"] = Object.fromEntries(leaves);
      emit(record, "run_finished", data);
    }
  } catch (err) {
    if (!TERMINAL_STATUSES.has(record.status)) {
      emit(record, "run_error", { error: errMessage(err) });
    }
  } finally {
    try {
      await sandboxDriver.stop(runId);
    } catch {
      // stop errors are non-fatal
    }
    dropControl(runId);
  }

  // -------------------------------------------------------------------------
  // State machine: one token, states = nodes, transitions = edges with guards.
  // First transition whose `when` is truthy wins. Loops are allowed up to maxHops.
  // -------------------------------------------------------------------------
  async function runStateMachine(): Promise<void> {
    const maxHops = clampHops(graph);
    let cur: string = opts.resume?.nodeId ?? graph.entry;
    let input: unknown = opts.resume ? opts.resume.input : payload;
    let hops = 0;

    for (;;) {
      const node = nodeIndex.get(cur);
      if (!node) {
        logFn(`State "${cur}" not found in graph, stopping.`, "error");
        failure = failure ?? { nodeId: null, error: `state "${cur}" not found` };
        return;
      }
      if (hops >= maxHops) {
        const error = `state machine exceeded maxHops (${maxHops}) before entering "${cur}"`;
        logFn(error, "error");
        failure = failure ?? { nodeId: null, error };
        return;
      }
      hops++;
      const res = await execNode(node, input, { hops });
      if (!res.ok) return;

      lastLeaf = res.output;
      if (node.config["final"] === true) {
        leaves.set(node.id, res.output);
        logFn(`State machine reached final state "${node.id}" after ${hops} hop(s).`);
        return;
      }

      let next: IREdge | null = null;
      for (const edge of outEdges.get(node.id) ?? []) {
        if (evalWhen(edge.when, payload, res.output, { params, hops, state: node.id })) {
          next = edge;
          break;
        }
      }
      if (!next) {
        leaves.set(node.id, res.output);
        logFn(`State machine halted in "${node.id}": no transition guard matched (${hops} hop(s)).`);
        return;
      }
      emit(record, "edge_fired", { edgeId: next.id, from: next.from, to: next.to });
      cur = next.to;
      input = res.output;
    }
  }

  // -------------------------------------------------------------------------
  // DAG: token/activation model with dead-path elimination.
  //   - Every edge is pending | fired | dead.
  //   - A non-join node runs once, on its first fired incoming edge.
  //   - A join runs when ALL incoming edges are resolved and (mode "all") all fired,
  //     or (mode "settled") at least one fired. Otherwise it is skipped, and its
  //     outgoing edges become dead, which can unblock/skip nodes further down.
  //   - After a node runs, `branch` fires the first truthy edge; other types fire
  //     every outgoing edge whose `when` is truthy (config.fanout overrides).
  // -------------------------------------------------------------------------
  async function runDag(): Promise<void> {
    const edgeState = new Map<string, EdgeState>();
    for (const e of graph.edges) edgeState.set(e.id, { state: "pending" });
    const started = new Set<string>();
    const tasks = new Set<Promise<void>>();

    const spawn = (p: Promise<void>) => {
      tasks.add(p);
      void p.finally(() => tasks.delete(p));
    };

    if (opts.resume) {
      const { region, seed, nodeId } = opts.resume;
      for (const n of graph.nodes) if (!region.has(n.id)) started.add(n.id);
      for (const e of graph.edges) {
        if (region.has(e.from)) continue;
        const s = seed.get(e.id);
        edgeState.set(e.id, s ? { state: s.state, value: s.value } : { state: "dead" });
      }
      started.add(nodeId);
      const node = nodeIndex.get(nodeId)!;
      spawn(runNode(node, opts.resume.input));
    } else {
      const entry = nodeIndex.get(graph.entry);
      if (entry) {
        started.add(entry.id);
        spawn(runNode(entry, payload));
      }
    }

    // Drain: tasks may spawn more tasks.
    while (tasks.size > 0) await Promise.all([...tasks]);

    const stuck = graph.nodes.filter((n) => !started.has(n.id) && n.type === "join");
    if (!halted() && stuck.length > 0) {
      logFn(
        `Join node(s) never became ready: ${stuck.map((n) => n.id).join(", ")} (an incoming edge never resolved, e.g. through a cycle).`,
        "warn"
      );
    }

    function resolveNode(id: string): void {
      if (started.has(id) || halted()) return;
      const node = nodeIndex.get(id);
      if (!node) return;
      const ins = inEdges.get(id) ?? [];
      const states = ins.map((e) => edgeState.get(e.id)!);
      if (states.some((s) => s.state === "pending")) return;
      const fired = ins.filter((e) => edgeState.get(e.id)!.state === "fired");

      if (node.type === "join") {
        const mode = node.config["mode"] === "settled" ? "settled" : "all";
        const ready = mode === "all" ? fired.length === ins.length && ins.length > 0 : fired.length > 0;
        if (ready) {
          started.add(id);
          const joined: Record<string, unknown> = {};
          for (const e of fired) joined[e.from] = edgeState.get(e.id)!.value;
          spawn(runNode(node, joined));
          return;
        }
      } else if (fired.length > 0) {
        // Non-join nodes are started directly when an edge fires; defensive only.
        return;
      }
      skipNode(node);
    }

    function skipNode(node: IRNode): void {
      started.add(node.id);
      logFn(
        node.type === "join"
          ? `Join "${node.id}" skipped: not all required incoming edges fired.`
          : `Node "${node.id}" skipped: no live incoming path.`
      );
      for (const e of outEdges.get(node.id) ?? []) {
        edgeState.set(e.id, { state: "dead" });
        resolveNode(e.to);
      }
    }

    function fireEdge(e: IREdge, value: unknown): void {
      edgeState.set(e.id, { state: "fired", value });
      emit(record, "edge_fired", { edgeId: e.id, from: e.from, to: e.to });
      const target = nodeIndex.get(e.to);
      if (!target) {
        logFn(`Edge "${e.id}" targets unknown node "${e.to}".`, "error");
        return;
      }
      if (target.type === "join") {
        resolveNode(target.id);
      } else if (started.has(target.id)) {
        logFn(`Node "${target.id}" already ran in this run; ignoring extra activation from "${e.from}".`, "warn");
      } else {
        started.add(target.id);
        spawn(runNode(target, value));
      }
    }

    async function runNode(node: IRNode, input: unknown): Promise<void> {
      const res = await execNode(node, input);
      if (!res.ok) return;
      const out = outEdges.get(node.id) ?? [];
      const mode =
        node.config["fanout"] === "first" || node.config["fanout"] === "all"
          ? (node.config["fanout"] as "first" | "all")
          : node.type === "branch"
            ? "first"
            : "all";

      const chosen: IREdge[] = [];
      for (const e of out) {
        if (mode === "first" && chosen.length > 0) break;
        if (evalWhen(e.when, payload, res.output, { params, state: node.id })) chosen.push(e);
      }
      const chosenIds = new Set(chosen.map((e) => e.id));

      if (chosen.length === 0) {
        leaves.set(node.id, res.output);
        lastLeaf = res.output;
      }
      // Mark untaken edges dead first so downstream joins see a consistent picture.
      const dead = out.filter((e) => !chosenIds.has(e.id));
      for (const e of dead) edgeState.set(e.id, { state: "dead" });
      for (const e of chosen) fireEdge(e, res.output);
      for (const e of dead) resolveNode(e.to);
    }
  }
}

# Live Debug — Requirements

Pause, step, cancel, failure highlight and rerun-from-failure on the existing SSE timeline.

## Acceptance criteria

1. `POST /runs/:id/pause|resume|step|cancel` and `GET /runs/:id` (status + events). Invalid transitions return 409.
2. `RunStatus` adds `paused` and `cancelled`. `RunEvent` adds `node_failed`, `run_paused`, `run_resumed`, `run_step`, `run_cancelled`. Existing events are unchanged.
3. Pause is cooperative: no new node starts while paused, and a running `delay` freezes its timer. In-flight `docker exec` or HTTP requests finish. Step lets exactly one more node start (or ends the current delay) and stays paused.
4. Cancel stops scheduling, aborts in-flight HTTP, emits `run_cancelled`, and never emits `run_finished`. Late events from in-flight nodes are dropped. The sandbox container is stopped.
5. A node that throws, or an `http_call`/tool failure, emits `node_failed {nodeId, nodeType, error, input}` followed by `run_error {error, nodeId}`. The studio highlights the node red with the message.
6. `POST /runs/:id/rerun {nodeId?}` starts a new run at the failed node (or any node entered in that run) with the input it received. Edges from nodes outside the resumed region replay the old run's fired/dead state and values so downstream joins still work.
7. Studio toolbar: Pause / Resume / Step / Cancel while a run is active; "Rerun from failure" after a failed run. Play is never blocked.

## Honest limits

- Side effects are not undone. Nodes at or after the resume point run again; nodes before it do not. `http_call`, `tool_call`, `state`, `table` re-execute their effects.
- The sandbox is a new container; in-sandbox state does not carry over.
- Rerunning from the failed node replays its recorded input, so a deterministic failure fails again. Pass `nodeId` of an upstream node to re-execute earlier steps.
- State-machine hop-cap failures have no failed node, so they cannot be rerun from failure.
- Runs are executed in memory by the runtime process. A runtime restart loses an in-flight run (persisted events remain).

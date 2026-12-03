# Live Debug — Design

- `executor/control.ts`: `RunControl { paused, cancelled, gate(), sleep(ms), step(), signal }`, one per run in a map. `gate()` is awaited before each node starts. `sleep()` ticks in 25 ms and freezes while paused (`step` ends it early).
- `executor.ts` exports `pauseRun/resumeRun/stepRun/cancelRun`. Statuses and events are changed together. `emit()` sets the terminal status before persisting a terminal event (`run_finished`, `run_error`, `run_cancelled`) and drops events once a run is terminal.
- Failure: first failure is recorded, nothing new is scheduled, in-flight siblings finish, then `run_error`.
- Rerun: `executor/resume.ts` builds a `ResumeSpec` from the old run's events: resume node + input, region reachable from it, and seeds for edges entering the region. The new run records `rerunOf {runId, nodeId}` and `run_started` carries it.
- SSE (`GET /runs/:id/events`) closes on any terminal event; late subscribers get catch-up.
- Studio: `StudioShell` tracks `runId`, `failedNodeId`, status `paused|cancelled`. `useRunOverlay` maps `node_failed` to a red node with the error text. A rerun keeps earlier overlays and appends to the log.

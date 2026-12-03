# In-flight Run Recovery — Design

| File | Role |
|---|---|
| `apps/runtime/src/store/runStore.ts` | `RunStatus` gains `interrupted`, `RunEventType` gains `run_interrupted`; both are in the terminal sets. `recoverInterruptedRuns()` updates rows with `UPDATE ... WHERE status IN ('pending','running','paused')` |
| `apps/runtime/src/index.ts` | Top-level `await recoverInterruptedRuns()` then `loadRecentRunsFromDb()` before `serve()` |
| `apps/studio/src/components/EventLog.tsx`, `packages/canvas-engine` | Unknown event types render as plain log rows; no change needed |

## Why not resume
Node handlers can have side effects (`http_call`, `state`/`table` writes, tool calls). Re-executing from the last event could repeat them. Marking the run interrupted is honest and testable; the user can Play again.

## Limits
Events are written through to SQLite asynchronously on each append. An event emitted in the last few milliseconds before a hard kill may be missing from the persisted log.

# In-flight Run Recovery — Requirements

## Feature
Runs execute inside the runtime process. When that process restarts, runs that were in flight must end in a clear state instead of staying "running" forever.

### REQ-RR1: Chosen behavior
On startup, before the server accepts requests, every persisted run with status `pending`, `running` or `paused` is marked **`interrupted`**. The run is not resumed. `interrupted` is a terminal status used only for this case.

### REQ-RR2: Event
A `run_interrupted` event is appended with `data: { reason: "runtime_restart", previousStatus, message }`. `run_interrupted` is a terminal event.

### REQ-RR3: History stays readable
All events recorded before the crash stay in the run, in order. `GET /runs/:id`, `GET /runs/:id/events` (SSE replays the history and closes) and `GET /runs` show the run as `interrupted`.

### REQ-RR4: Controls
Pause/resume/step/cancel on an interrupted run return `409`. Rerun from failure is allowed only for runs that recorded a failed node (unchanged rule).

### REQ-RR5: Idempotent
A second restart does not touch an already interrupted run. Finished/error/cancelled runs are never modified.

### REQ-RR6: Proof
Start a 10 s `delay` run on a throwaway runtime started with `sg docker`, kill that PID, start it again with `sg docker`, check the run is `interrupted` with its prior events, then check a new Play finishes with `sandbox_ready` (or an honest `sandbox_unavailable`).

# Sandbox Container — Requirements

## Feature
Every run MUST attempt to start an isolated container for executing untrusted node code. The sandbox system exposes a `SandboxDriver` interface so the runtime is decoupled from the container backend.

## Requirements

### REQ-SB1: SandboxDriver interface
`@livewire/sandbox` MUST export a `SandboxDriver` interface with:
- `start(runId: string): Promise<SandboxHandle>` — provision and start the sandbox
- `stop(runId: string): Promise<void>` — terminate and clean up the sandbox

`SandboxHandle` MUST carry:
- `available: boolean` — false if the sandbox could not be started
- `reason?: string` — human-readable explanation when `available` is false
- `exec?(code: string, input: unknown): Promise<unknown>` — optional code execution (present when available)

### REQ-SB2: DockerDriver implementation
`@livewire/sandbox` MUST export a `DockerDriver` class implementing `SandboxDriver`:
- Checks for Docker availability by running `docker info` (or `which docker`) before attempting to start a container.
- If Docker is unavailable, returns `SandboxHandle { available: false, reason: "<OS error>" }` immediately without throwing.
- If Docker is available, runs a container with:
  - Image: `node:20-alpine` (small, standard)
  - `--rm` (auto-remove on stop)
  - `--network none` (no network access from sandbox)
  - `--memory 128m` (memory limit)
  - `--cpus 0.5` (CPU limit)
  - No `-v /var/run/docker.sock` mount (host socket MUST NOT be mounted into sandbox)
  - Container is started detached; `exec` calls run code snippets via `docker exec`
- On any `docker run` failure, returns `SandboxHandle { available: false, reason: "<stderr>" }`.

### REQ-SB3: Graceful degradation
If the sandbox is unavailable (Docker absent or start failed), the runtime MUST:
- Emit `sandbox_unavailable` with the reason string.
- Continue graph execution on the host Node.js process.
- NOT throw or abort the run.

### REQ-SB4: Resource limits
When Docker is available, the container MUST run with memory and CPU limits (see REQ-SB2). These limits exist to prevent a runaway `code` node from consuming host resources.

### REQ-SB5: No host socket in sandbox
The Docker socket (`/var/run/docker.sock`) MUST NOT be mounted into the sandbox container. This prevents container escape via the Docker API.

### REQ-SB6: Cleanup
`stop(runId)` MUST terminate and remove the container for that run. Failed stops MUST be logged but MUST NOT throw.

### REQ-SB7: Docker socket permission
If the runtime process cannot reach the Docker socket (for example it was started without the `docker` group), `docker info` fails with a permission error. The driver MUST return `SandboxHandle { available: false, reason }` carrying that error text, and the runtime MUST emit `sandbox_unavailable` and continue on the host process. The runtime MUST NOT report `sandbox_ready` unless `docker run` succeeded.

### REQ-SB8: Documented start procedure
README MUST document `sg docker -c 'node apps/runtime/dist/index.js'` and state that `pnpm dev` does not add the docker group.

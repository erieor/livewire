# Sandbox Container — Design

## Interface

```ts
// packages/sandbox/src/index.ts

export interface SandboxHandle {
  available: boolean;
  reason?: string;
  exec?: (code: string, input: unknown) => Promise<unknown>;
}

export interface SandboxDriver {
  start(runId: string): Promise<SandboxHandle>;
  stop(runId: string): Promise<void>;
}
```

## DockerDriver

```ts
export class DockerDriver implements SandboxDriver {
  private containers = new Map<string, string>(); // runId → containerId

  async start(runId: string): Promise<SandboxHandle> {
    // 1. Check docker availability
    const available = await checkDockerAvailable();
    if (!available.ok) {
      return { available: false, reason: available.reason };
    }

    // 2. docker run --rm --detach --network none --memory 128m --cpus 0.5
    //      --name livewire-sandbox-<runId> node:20-alpine sleep 300  (30s timeout)
    const result = await spawnDockerRun(runId);
    if (!result.ok) {
      return { available: false, reason: result.reason };
    }

    this.containers.set(runId, result.containerId);
    return {
      available: true,
      exec: (code, input) => execInContainer(result.containerId, code, input),
    };
  }

  async stop(runId: string): Promise<void> {
    const cid = this.containers.get(runId);
    if (!cid) return;
    try {
      await spawnDockerStop(cid);
    } catch (e) {
      console.warn(`[sandbox] stop failed for run ${runId}:`, e);
    } finally {
      this.containers.delete(runId);
    }
  }
}
```

## checkDockerAvailable

Runs `docker info` with a 5s timeout. On failure the reason is, in order: a timeout message, `Docker daemon is not running` (stderr mentions "Cannot connect" / "Is the docker daemon"), otherwise the trimmed stderr (for example `permission denied while trying to connect to the Docker daemon socket ...`) or `docker info exited <code>`. A spawn error (docker binary missing) yields the OS error message.

## spawnDockerRun

```ts
// docker run --rm --detach --network none --memory 128m --cpus 0.5 --name livewire-sandbox-<runId> node:20-alpine sleep 300
// Returns containerId (stdout trimmed) or error reason
```

## execInContainer

```ts
// docker exec <containerId> node -e "<code>" 
// Passes input via environment variable LIVEWIRE_INPUT as JSON
// Returns parsed stdout as the result
```

## NullDriver (testing / fallback)

```ts
export class NullDriver implements SandboxDriver {
  async start(_runId: string): Promise<SandboxHandle> {
    return { available: false, reason: "NullDriver: no container backend configured" };
  }
  async stop(_runId: string): Promise<void> {}
}
```

## Sequence

```
executor.ts
  ├── sandboxDriver.start(runId)
  │   ├── [Docker available]  → docker run → SandboxHandle { available: true }
  │   └── [Docker absent]     → SandboxHandle { available: false, reason }
  ├── emit sandbox_ready | sandbox_unavailable
  ├── ... walk graph ...
  │   └── [code node] → handle.exec(code, input)   // only if available
  └── sandboxDriver.stop(runId)
```

## Security Notes

- `--network none` prevents the sandbox from making outbound calls.
- No `-v /var/run/docker.sock:/var/run/docker.sock` ever.
- `--rm` ensures the container is removed after stop, leaving no orphaned containers.
- Memory and CPU limits prevent resource exhaustion on the host.

## Process permissions

The driver shells out to the `docker` CLI as the runtime's own user. That user must reach `/var/run/docker.sock`, which requires the `docker` group on the runtime process itself. Start it with `sg docker -c 'node apps/runtime/dist/index.js'`. `pnpm dev` does not add the group, so a runtime started that way may report `sandbox_unavailable` with a permission-denied reason. The graph still runs on the host process; the event is the honest signal. There is no other backend (no gVisor, no hosted sandbox).

## Hardening in use and gVisor status

Flags: `--rm --detach --network none --memory 128m --cpus 0.5 --cap-drop ALL --security-opt no-new-privileges --pids-limit 128`, no `docker.sock`, no host mounts. Runtime is the default `runc` (`docker info` lists only `runc` and `io.containerd.runc.v2`).

**gVisor (`runsc`) is not installed and was not installed.** Using it would require downloading a binary, registering it in `/etc/docker/daemon.json`, and restarting the Docker daemon, which stops every running container on a shared host. That is a system-wide, hard-to-reverse change, so it was not done. If an operator installs `runsc` and registers it, adding a `--runtime runsc` option to `DockerDriver` is the intended path (not implemented). E2B or any hosted sandbox is not required and there is no E2B driver; if Docker is unavailable the run continues on the host with an honest `sandbox_unavailable` event.

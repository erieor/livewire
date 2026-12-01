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

    // 2. docker run --rm -d --network none --memory 128m --cpus 0.5 node:20-alpine sleep 300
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

```ts
async function checkDockerAvailable(): Promise<{ ok: boolean; reason: string }> {
  return new Promise((resolve) => {
    const child = spawn("docker", ["info"], { stdio: "ignore" });
    child.on("error", (e) => resolve({ ok: false, reason: e.message }));
    child.on("close", (code) =>
      code === 0
        ? resolve({ ok: true, reason: "" })
        : resolve({ ok: false, reason: `docker info exited ${code}` })
    );
  });
}
```

## spawnDockerRun

```ts
// docker run --rm -d --network none --memory 128m --cpus 0.5 node:20-alpine sleep 300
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

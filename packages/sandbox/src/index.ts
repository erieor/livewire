import { spawn } from "node:child_process";

// ---------------------------------------------------------------------------
// Interfaces
// ---------------------------------------------------------------------------

export interface SandboxHandle {
  available: boolean;
  reason?: string;
  /** Execute a JS code snippet inside the sandbox and return the result.
   *  Only present when available === true. */
  exec?: (code: string, input: unknown) => Promise<unknown>;
}

export interface SandboxDriver {
  start(runId: string): Promise<SandboxHandle>;
  stop(runId: string): Promise<void>;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function run(
  cmd: string,
  args: string[],
  opts: { timeout?: number } = {}
): Promise<{ ok: boolean; stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString()));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));

    const timer =
      opts.timeout != null
        ? setTimeout(() => {
            child.kill("SIGKILL");
            resolve({ ok: false, stdout, stderr: "timeout", code: null });
          }, opts.timeout)
        : null;

    child.on("error", (err) => {
      if (timer) clearTimeout(timer);
      resolve({ ok: false, stdout, stderr: err.message, code: null });
    });
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      resolve({ ok: code === 0, stdout, stderr, code });
    });
  });
}

async function checkDockerAvailable(): Promise<{ ok: boolean; reason: string }> {
  const result = await run("docker", ["info"], { timeout: 5000 });
  if (result.ok) return { ok: true, reason: "" };
  // Distinguish "not installed" from "daemon not running"
  if (result.code === null && result.stderr === "timeout") {
    return { ok: false, reason: "docker info timed out — daemon may be unresponsive" };
  }
  if (result.stderr.includes("Cannot connect") || result.stderr.includes("Is the docker daemon")) {
    return { ok: false, reason: "Docker daemon is not running" };
  }
  return {
    ok: false,
    reason: result.stderr.trim() || `docker info exited ${result.code}`,
  };
}

async function execInContainer(
  containerId: string,
  code: string,
  input: unknown
): Promise<unknown> {
  // Pass input as JSON via env var, run a one-shot node snippet
  const snippet = `
    const input = JSON.parse(process.env.LIVEWIRE_INPUT || 'null');
    const output = (function() { ${code} })();
    process.stdout.write(JSON.stringify(output ?? null));
  `;
  const result = await run(
    "docker",
    [
      "exec",
      "-e",
      `LIVEWIRE_INPUT=${JSON.stringify(input)}`,
      containerId,
      "node",
      "-e",
      snippet,
    ],
    { timeout: 10000 }
  );
  if (!result.ok) {
    throw new Error(`exec failed: ${result.stderr}`);
  }
  try {
    return JSON.parse(result.stdout);
  } catch {
    return result.stdout;
  }
}

// ---------------------------------------------------------------------------
// DockerDriver
// ---------------------------------------------------------------------------

export class DockerDriver implements SandboxDriver {
  private containers = new Map<string, string>(); // runId → containerId

  async start(runId: string): Promise<SandboxHandle> {
    const availability = await checkDockerAvailable();
    if (!availability.ok) {
      return { available: false, reason: availability.reason };
    }

    // Start a long-lived container that just sleeps; code is exec'd into it
    const result = await run(
      "docker",
      [
        "run",
        "--rm",
        "--detach",
        "--network", "none",
        "--memory", "128m",
        "--cpus", "0.5",
        "--cap-drop", "ALL",
        "--security-opt", "no-new-privileges",
        "--pids-limit", "128",
        "--name", `livewire-sandbox-${runId}`,
        "node:20-alpine",
        "sleep", "300",
      ],
      { timeout: 30000 }
    );

    if (!result.ok) {
      return {
        available: false,
        reason: result.stderr.trim() || `docker run exited ${result.code}`,
      };
    }

    const containerId = result.stdout.trim();
    this.containers.set(runId, containerId);

    return {
      available: true,
      exec: (code: string, input: unknown) =>
        execInContainer(containerId, code, input),
    };
  }

  async stop(runId: string): Promise<void> {
    const containerId = this.containers.get(runId);
    if (!containerId) return;
    this.containers.delete(runId);
    try {
      await run("docker", ["stop", containerId], { timeout: 10000 });
    } catch (err) {
      console.warn(`[sandbox] failed to stop container ${containerId}:`, err);
    }
  }
}

// ---------------------------------------------------------------------------
// NullDriver  (for testing / environments without Docker)
// ---------------------------------------------------------------------------

export class NullDriver implements SandboxDriver {
  async start(_runId: string): Promise<SandboxHandle> {
    return {
      available: false,
      reason: "NullDriver: no container backend configured",
    };
  }
  async stop(_runId: string): Promise<void> {}
}

# Sandbox Container — Tasks

## Task List

- [x] SB-1: Scaffold `packages/sandbox` with `package.json`, `tsconfig.json`
- [x] SB-2: Define `SandboxDriver` interface and `SandboxHandle` type
- [x] SB-3: Implement `checkDockerAvailable()` using `child_process.spawn`
- [x] SB-4: Implement `DockerDriver.start()` with `docker run --rm -d --network none --memory 128m --cpus 0.5`
- [x] SB-5: Implement `DockerDriver.exec()` for running code snippets in container
- [x] SB-6: Implement `DockerDriver.stop()` with error swallowing + logging
- [x] SB-7: Implement `NullDriver` for testing
- [x] SB-8: Export all types and classes from package root
- [x] SB-9: Integrate `DockerDriver` into runtime executor (injected, not hardcoded)
- [x] SB-10: Verify graceful `sandbox_unavailable` path when Docker is absent
- [x] SB-11: Document docker-group start (`sg docker`), `pnpm dev` caveat, and honest `sandbox_unavailable` in README and steering
- [x] SB-gvisor-check: Checked `runsc`: absent, installing needs a Docker daemon restart on a shared host. Not installed; documented in design and README
- [ ] SB-gvisor-opt-in: `--runtime runsc` option in `DockerDriver` for operators who install gVisor

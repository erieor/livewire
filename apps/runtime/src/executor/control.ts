/**
 * Cooperative run control: pause / resume / single-step / cancel.
 *
 * Checked by the executor before each node starts (`gate`) and inside delay
 * nodes (`sleep`). In-flight non-cooperative work (a running `docker exec`,
 * an HTTP request already on the wire) is not interrupted by pause; cancel
 * aborts HTTP requests via `signal` and stops scheduling anything further.
 */
export class RunControl {
  paused = false;
  cancelled = false;
  private steps = 0;
  private waiters: Array<() => void> = [];
  private readonly ac = new AbortController();

  get signal(): AbortSignal {
    return this.ac.signal;
  }

  private wake(): void {
    const w = this.waiters;
    this.waiters = [];
    for (const f of w) f();
  }

  pause(): void {
    if (!this.cancelled) this.paused = true;
  }
  resume(): void {
    this.paused = false;
    this.steps = 0;
    this.wake();
  }
  /** While paused, allow exactly one more node (or finish the current delay). */
  step(): boolean {
    if (!this.paused || this.cancelled) return false;
    this.steps++;
    this.wake();
    return true;
  }
  cancel(): void {
    this.cancelled = true;
    this.ac.abort();
    this.wake();
  }

  /** Resolves true when a node may start; false when the run was cancelled. */
  async gate(): Promise<boolean> {
    for (;;) {
      if (this.cancelled) return false;
      if (!this.paused) return true;
      if (this.steps > 0) {
        this.steps--;
        return true;
      }
      await new Promise<void>((r) => this.waiters.push(r));
    }
  }

  /**
   * Sleep `ms` in 25ms ticks. Time does not elapse while paused; `step` while
   * paused ends the wait early. Returns false if cancelled.
   */
  async sleep(ms: number): Promise<boolean> {
    let left = ms;
    while (left > 0) {
      if (this.cancelled) return false;
      if (this.paused) {
        if (this.steps > 0) {
          this.steps--;
          return true;
        }
        await new Promise<void>((r) => this.waiters.push(r));
        continue;
      }
      const tick = Math.min(25, left);
      const t0 = Date.now();
      await new Promise<void>((r) => setTimeout(r, tick));
      left -= Math.max(Date.now() - t0, 1);
    }
    return !this.cancelled;
  }
}

const controls = new Map<string, RunControl>();

export function ensureControl(runId: string): RunControl {
  let c = controls.get(runId);
  if (!c) {
    c = new RunControl();
    controls.set(runId, c);
  }
  return c;
}
export function getControl(runId: string): RunControl | undefined {
  return controls.get(runId);
}
export function dropControl(runId: string): void {
  controls.delete(runId);
}

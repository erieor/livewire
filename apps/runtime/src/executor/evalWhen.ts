/**
 * Safely evaluate a branch edge `when` expression.
 *
 * Variables:
 *   - `payload` — the trigger payload for this run (includes `payload.params`)
 *   - `output`  — the current node's output value
 *   - `params`  — effective param-control values
 *   - `hops`    — number of nodes executed so far (state machines)
 *   - `state`   — id of the node (state) the edge leaves
 *
 * Any error during compilation or evaluation returns false (edge not taken).
 */
export interface WhenExtras {
  params?: Record<string, unknown>;
  hops?: number;
  state?: string;
}

export function evalWhen(
  expr: string | undefined,
  payload: unknown,
  output: unknown,
  extras: WhenExtras = {}
): boolean {
  if (!expr || expr.trim() === "") return true; // no condition → always taken

  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function(
      "payload",
      "output",
      "params",
      "hops",
      "state",
      `return Boolean(${expr});`
    );
    return Boolean(fn(payload, output, extras.params ?? {}, extras.hops ?? 0, extras.state ?? ""));
  } catch {
    return false;
  }
}

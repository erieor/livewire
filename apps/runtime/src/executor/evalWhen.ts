/**
 * Safely evaluate a branch edge `when` expression.
 *
 * The expression receives two variables:
 *   - `payload`  — the original trigger payload for this run
 *   - `output`   — the current node's output value
 *
 * Any error during compilation or evaluation returns false (edge not taken).
 */
export function evalWhen(
  expr: string | undefined,
  payload: unknown,
  output: unknown
): boolean {
  if (!expr || expr.trim() === "") return true; // no condition → always taken

  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function("payload", "output", `return Boolean(${expr});`);
    return Boolean(fn(payload, output));
  } catch {
    return false;
  }
}

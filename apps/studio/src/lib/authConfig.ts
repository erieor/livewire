/**
 * Auth is optional. It is enabled only when all three variables are set and
 * non-empty. Otherwise the studio runs with no login at all.
 */
export function isAuthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return ["AUTH_SECRET", "AUTH_GITHUB_ID", "AUTH_GITHUB_SECRET"].every(
    (k) => (env[k] ?? "").trim() !== ""
  );
}

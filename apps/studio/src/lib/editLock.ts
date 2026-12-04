/**
 * Maps the runtime's `GET /documents/:id/access` answer to the studio's edit lock.
 *
 * The runtime stays the only role source. This only decides what the UI shows.
 * The server still rejects every viewer write, run, publish and secret change.
 *
 *   no document open        -> editable
 *   auth off (enabled:false)-> editable (the runtime reports canWrite:true)
 *   owner / editor          -> editable
 *   viewer, or canWrite:false while auth is on -> locked
 *   access unknown (not loaded yet / request failed) -> editable here; the
 *     server enforces anyway, and Play re-checks via the server guard.
 */
export interface AccessLike {
  enabled?: boolean;
  role?: "owner" | "editor" | "viewer" | null;
  canWrite?: boolean;
}

export interface EditLock {
  locked: boolean;
  /** Short human text for a banner / tooltip. Empty when not locked. */
  reason: string;
}

export const VIEWER_LOCK_REASON = "Read-only: you are a viewer of this document.";

export function editLockFromAccess(docOpen: boolean, access: AccessLike | null | undefined): EditLock {
  if (!docOpen || !access) return { locked: false, reason: "" };
  if (access.enabled !== true) return { locked: false, reason: "" };
  if (access.role === "viewer" || access.canWrite === false) return { locked: true, reason: VIEWER_LOCK_REASON };
  return { locked: false, reason: "" };
}

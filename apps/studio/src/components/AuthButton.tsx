"use client";

import { useEffect, useState } from "react";

interface SessionUser {
  name?: string | null;
  email?: string | null;
}

/** Renders nothing when auth is off. Never blocks the rest of the UI. */
export default function AuthButton() {
  const [enabled, setEnabled] = useState(false);
  const [user, setUser] = useState<SessionUser | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/status")
      .then((r) => r.json())
      .then(async (s: { enabled?: boolean }) => {
        if (cancelled || !s.enabled) return;
        setEnabled(true);
        const sess = await fetch("/api/auth/session").then((r) => r.json());
        if (!cancelled) setUser(sess?.user ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!enabled) return null;
  const cls =
    "text-zinc-400 hover:text-zinc-200 text-xs px-3 py-1.5 rounded border border-zinc-700 hover:border-zinc-500 transition-colors";
  return user ? (
    <a href="/api/auth/signout" className={cls} title="Sign out">
      {user.name ?? user.email ?? "Signed in"} · Sign out
    </a>
  ) : (
    <a href="/api/auth/signin" className={cls}>
      Sign in with GitHub
    </a>
  );
}

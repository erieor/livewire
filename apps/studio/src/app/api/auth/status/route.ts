import { isAuthEnabled } from "@/lib/authConfig";

export const dynamic = "force-dynamic";

/** GET /api/auth/status -> { enabled: boolean }. Never needs credentials. */
export function GET() {
  return Response.json({ enabled: isAuthEnabled() });
}

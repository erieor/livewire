import { getAiModels, isServerAiEnabled } from "@/lib/aiConfig";

export const dynamic = "force-dynamic";

/** GET /api/ai/status -> { enabled, models }. enabled=false means AI is off
 *  unless the user types a key into the chat panel. Never returns the key. */
export function GET() {
  return Response.json({ enabled: isServerAiEnabled(), models: getAiModels() });
}

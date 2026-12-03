import { extractPatchFromText, applyGraphPatch, graphIRSchema, type GraphIR } from "@livewire/graph-ir";
import { getAiBaseUrl, getServerAiKey } from "@/lib/aiConfig";
import { SYSTEM_PROMPT } from "@/lib/aiPrompt";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_CHARS = 6 * 1024 * 1024;
const MAX_MESSAGES = 20;
const MAX_MESSAGE_CHARS = 8000;
const MODEL_RE = /^[A-Za-z0-9._:\/-]{1,100}$/;
const IMAGE_RE = /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/;

interface ChatMsg {
  role: "user" | "assistant";
  content: string;
}

function bad(status: number, error: string) {
  return Response.json({ error }, { status });
}

/**
 * POST /api/ai/chat
 * body: { model, messages: [{role, content}], graph: GraphIR, image?: dataUrl }
 * header (optional): x-livewire-ai-key  (user-typed key, used for this request only)
 * Returns { message, patch, patchError }. The patch is validated against the
 * posted graph here; the studio validates again before applying.
 */
export async function POST(req: Request) {
  const key = (req.headers.get("x-livewire-ai-key") ?? "").trim() || getServerAiKey();
  if (!key) return bad(503, "ai_off: no model key configured");

  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > MAX_BODY_BYTES) return bad(413, "Request too large");

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return bad(400, "Invalid JSON body");
  }

  const model = String(body["model"] ?? "");
  if (!MODEL_RE.test(model)) return bad(400, "Invalid model id");

  const rawMessages = Array.isArray(body["messages"]) ? (body["messages"] as unknown[]) : [];
  const messages: ChatMsg[] = rawMessages
    .slice(-MAX_MESSAGES)
    .filter(
      (m): m is ChatMsg =>
        !!m &&
        typeof m === "object" &&
        ((m as ChatMsg).role === "user" || (m as ChatMsg).role === "assistant") &&
        typeof (m as ChatMsg).content === "string"
    )
    .map((m) => ({ role: m.role, content: m.content.slice(0, MAX_MESSAGE_CHARS) }));
  if (messages.length === 0 || messages[messages.length - 1]!.role !== "user")
    return bad(400, "messages must end with a user message");

  const graphParsed = graphIRSchema.safeParse(body["graph"]);
  if (!graphParsed.success) return bad(400, "graph is not valid Graph IR");
  const graph = graphParsed.data as GraphIR;

  const image = body["image"];
  if (image !== undefined && image !== null) {
    if (typeof image !== "string" || image.length > MAX_IMAGE_CHARS || !IMAGE_RE.test(image))
      return bad(400, "image must be a png/jpeg/webp/gif data URL under ~4 MB");
  }

  const last = messages[messages.length - 1]!;
  const upstreamMessages: unknown[] = [
    {
      role: "system",
      content: `${SYSTEM_PROMPT}\n\nCurrent graph:\n${JSON.stringify(graph)}`,
    },
    ...messages.slice(0, -1),
    typeof image === "string"
      ? {
          role: "user",
          content: [
            { type: "text", text: last.content },
            { type: "image_url", image_url: { url: image } },
          ],
        }
      : last,
  ];

  let text: string;
  try {
    const res = await fetch(`${getAiBaseUrl()}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({ model, messages: upstreamMessages, temperature: 0.2 }),
      signal: AbortSignal.timeout(90_000),
    });
    if (!res.ok) {
      // Do not echo upstream bodies verbatim; they can contain request details.
      return bad(502, `Model provider returned HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const content = json.choices?.[0]?.message?.content;
    if (typeof content !== "string" || content === "") return bad(502, "Model returned no text");
    text = content;
  } catch (err) {
    return bad(502, `Model request failed: ${err instanceof Error ? err.name : "error"}`);
  }

  const { prose, patch } = extractPatchFromText(text);
  if (patch === null) return Response.json({ message: prose, patch: null, patchError: null });

  const applied = applyGraphPatch(graph, patch);
  return Response.json({
    message: prose || "Proposed a graph patch.",
    patch: applied.ok ? patch : null,
    patchError: applied.ok ? null : applied.error,
  });
}

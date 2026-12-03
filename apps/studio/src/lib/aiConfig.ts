/**
 * AI is optional and key-gated. It is available only when the user supplies a
 * key: OPENROUTER_API_KEY in the studio environment, or a key typed into the
 * chat panel (held in memory, sent per request, never stored).
 */
export const DEFAULT_MODELS = [
  "openai/gpt-4o-mini",
  "anthropic/claude-3.5-sonnet",
  "google/gemini-2.0-flash-001",
];

export function getServerAiKey(env: NodeJS.ProcessEnv = process.env): string {
  return (env["OPENROUTER_API_KEY"] ?? "").trim();
}

export function isServerAiEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return getServerAiKey(env) !== "";
}

export function getAiModels(env: NodeJS.ProcessEnv = process.env): string[] {
  const list = (env["LIVEWIRE_AI_MODELS"] ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list : DEFAULT_MODELS;
}

export function getAiBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env["LIVEWIRE_AI_BASE_URL"] ?? "").trim() || "https://openrouter.ai/api/v1";
}

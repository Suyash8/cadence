// src/infrastructure/ai/provider.ts
// Open-standard, switchable AI provider interface (OpenAI-compatible / Z.ai / Gemini).

export interface AiCompletionRequest {
  systemPrompt: string;
  userPrompt: string;
  jsonMode?: boolean;
  temperature?: number;
  timeoutMs?: number;
}

export interface AiCompletionResponse {
  ok: boolean;
  text?: string;
  model: string;
  provider: string;
  status?: number;
  error?: string;
}

export interface AiProvider {
  readonly name: string;
  readonly model: string;
  generate(req: AiCompletionRequest): Promise<AiCompletionResponse>;
}

export function stripMarkdownCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  return match?.[1] ? match[1].trim() : trimmed;
}

export interface OpenAiCompatibleOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  providerName?: string;
  reasoningEffort?: "off" | "low" | "medium" | "high";
  fetchFn?: typeof fetch;
}

export class OpenAiCompatibleProvider implements AiProvider {
  readonly name: string;
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly reasoningEffort: "off" | "low" | "medium" | "high" | undefined;
  private readonly fetchFn: typeof fetch;

  constructor(opts: OpenAiCompatibleOptions) {
    this.name = opts.providerName ?? "openai_compatible";
    this.model = opts.model;
    this.apiKey = opts.apiKey;
    this.baseUrl = opts.baseUrl.replace(/\/+$/, "");
    this.reasoningEffort = opts.reasoningEffort;
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  async generate(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    const body: Record<string, unknown> = {
      model: this.model,
      messages: [
        { role: "system", content: req.systemPrompt },
        { role: "user", content: req.userPrompt },
      ],
      temperature: req.temperature ?? 0.35,
    };

    if (req.jsonMode) {
      body.response_format = { type: "json_object" };
    }

    if (this.reasoningEffort === "off") {
      body.thinking = { type: "disabled" };
    } else if (this.reasoningEffort) {
      body.reasoning_effort = this.reasoningEffort;
      if (this.baseUrl.includes("z.ai")) {
        body.thinking = { type: "enabled" };
      }
    }

    try {
      const res = await this.fetchFn(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(req.timeoutMs ?? 25_000),
      });

      if (!res.ok) {
        return {
          ok: false,
          model: this.model,
          provider: this.name,
          status: res.status,
          error: `The model provider returned an error (${res.status}).`,
        };
      }

      const json = (await res.json()) as {
        choices?: Array<{ message?: { content?: string | null } }>;
      };
      const rawText = json.choices?.[0]?.message?.content ?? "";
      if (!rawText.trim()) {
        return {
          ok: false,
          model: this.model,
          provider: this.name,
          error: "The model returned nothing. Try again.",
        };
      }

      return {
        ok: true,
        text: stripMarkdownCodeFence(rawText),
        model: this.model,
        provider: this.name,
      };
    } catch (err) {
      return {
        ok: false,
        model: this.model,
        provider: this.name,
        error: err instanceof Error ? err.message : "AI provider request failed",
      };
    }
  }
}

export class GeminiProvider implements AiProvider {
  readonly name = "gemini";
  readonly model: string;
  private readonly apiKey: string;
  private readonly fetchFn: typeof fetch;

  constructor(opts: { apiKey: string; model?: string; fetchFn?: typeof fetch }) {
    this.apiKey = opts.apiKey;
    this.model = opts.model ?? "gemini-2.5-flash";
    this.fetchFn = opts.fetchFn ?? fetch;
  }

  async generate(req: AiCompletionRequest): Promise<AiCompletionResponse> {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    try {
      const res = await this.fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": this.apiKey,
        },
        signal: AbortSignal.timeout(req.timeoutMs ?? 25_000),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: req.systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: req.userPrompt }] }],
          generationConfig: {
            ...(req.jsonMode ? { responseMimeType: "application/json" } : {}),
            temperature: req.temperature ?? 0.35,
          },
        }),
      });

      if (!res.ok) {
        return {
          ok: false,
          model: this.model,
          provider: this.name,
          status: res.status,
          error: `Gemini returned an error (${res.status}).`,
        };
      }

      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      if (!rawText.trim()) {
        return {
          ok: false,
          model: this.model,
          provider: this.name,
          error: "Gemini returned nothing. Try again.",
        };
      }

      return {
        ok: true,
        text: stripMarkdownCodeFence(rawText),
        model: this.model,
        provider: this.name,
      };
    } catch (err) {
      return {
        ok: false,
        model: this.model,
        provider: this.name,
        error: err instanceof Error ? err.message : "Gemini request failed",
      };
    }
  }
}

export function isAiConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean((env.AI_API_KEY ?? env.GEMINI_API_KEY ?? "").trim());
}

export function isTranscriptConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return Boolean((env.TRANSCRIPT_SIGNING_SECRET ?? env.SESSION_SECRET ?? "").trim());
}

export function createAiProvider(
  env: Record<string, string | undefined> = process.env,
  fetchFn?: typeof fetch,
): AiProvider | null {
  const aiKey = (env.AI_API_KEY ?? "").trim();
  const geminiKey = (env.GEMINI_API_KEY ?? "").trim();
  const apiKey = aiKey || geminiKey;
  if (!apiKey) return null;

  const rawProvider = (env.AI_PROVIDER ?? "").trim().toLowerCase();
  const provider = rawProvider || (aiKey ? "openai_compatible" : "gemini");

  if (provider === "gemini") {
    return new GeminiProvider({
      apiKey,
      model: (env.AI_MODEL ?? "gemini-2.5-flash").trim(),
      ...(fetchFn ? { fetchFn } : {}),
    });
  }

  const defaultBaseUrl =
    provider === "openai"
      ? "https://api.openai.com/v1"
      : "https://api.z.ai/api/paas/v4";
  const baseUrl = (env.AI_BASE_URL ?? defaultBaseUrl).trim();
  const model = (
    env.AI_MODEL ?? (provider === "openai" ? "gpt-4o-mini" : "glm-5.3-flash")
  ).trim();
  const rawEffort = (env.AI_REASONING_EFFORT ?? "low").trim().toLowerCase();
  const reasoningEffort =
    rawEffort === "off" || rawEffort === "low" || rawEffort === "medium" || rawEffort === "high"
      ? rawEffort
      : undefined;

  return new OpenAiCompatibleProvider({
    apiKey,
    baseUrl,
    model,
    providerName: provider,
    ...(reasoningEffort ? { reasoningEffort } : {}),
    ...(fetchFn ? { fetchFn } : {}),
  });
}

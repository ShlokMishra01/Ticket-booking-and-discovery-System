import { env } from "../config/env.js";

export type LLMTaskType = "chat" | "tool_call" | "itinerary" | "summarize" | "extract";

export type LLMMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type LLMResponse = {
  provider: string;
  model: string;
  content: string;
};

export interface LLMProviderAdapter {
  name: string;
  isConfigured(): boolean;
  complete(messages: LLMMessage[], opts?: { model?: string; temperature?: number; maxTokens?: number }): Promise<LLMResponse>;
}

type ProviderStats = {
  requests: number;
  successes: number;
  failures: number;
  lastError: string | null;
  rateLimitedUntil: number;
};

const CIRCUIT_COOLDOWN_MS = 60_000;

class OpenAICompatibleAdapter implements LLMProviderAdapter {
  constructor(
    public readonly name: string,
    private readonly endpoint: string,
    private readonly defaultModel: string,
    private readonly getKey: () => string | undefined,
    private readonly extraHeaders: Record<string, string> = {},
  ) {}

  isConfigured(): boolean {
    return Boolean(this.getKey()?.trim());
  }

  async complete(messages: LLMMessage[], opts?: { model?: string; temperature?: number; maxTokens?: number }): Promise<LLMResponse> {
    const apiKey = this.getKey()?.trim();
    if (!apiKey) throw new Error(`${this.name} key missing`);
    const model = opts?.model ?? this.defaultModel;

    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
        ...this.extraHeaders,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: opts?.temperature ?? 0.2,
        max_tokens: this.name === "openrouter" ? Math.max(opts?.maxTokens ?? 700, 2048) : (opts?.maxTokens ?? 700),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    if (!res.ok) {
      const err = new Error(`${this.name} HTTP ${res.status}`);
      (err as Error & { status?: number }).status = res.status;
      throw err;
    }

    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = json.choices?.[0]?.message?.content?.trim();
    if (!content) throw new Error(`${this.name} returned empty content`);
    return { provider: this.name, model, content };
  }
}

class GeminiAdapter implements LLMProviderAdapter {
  public readonly name = "gemini";

  isConfigured(): boolean {
    return Boolean(env.GEMINI_API_KEY?.trim());
  }

  async complete(messages: LLMMessage[], opts?: { model?: string; temperature?: number; maxTokens?: number }): Promise<LLMResponse> {
    const key = env.GEMINI_API_KEY?.trim();
    if (!key) throw new Error("gemini key missing");
    const model = opts?.model ?? "gemini-3.5-flash-lite";
    const systemInstruction = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n\n");
    const contents = messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
          contents,
          generationConfig: {
            temperature: opts?.temperature ?? 0.2,
            maxOutputTokens: Math.max(opts?.maxTokens ?? 800, 2048),
          },
        }),
        signal: AbortSignal.timeout(25_000),
      },
    );

    if (!res.ok) {
      const err = new Error(`gemini HTTP ${res.status}`);
      (err as Error & { status?: number }).status = res.status;
      throw err;
    }

    const json = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }> };
    const content = json.candidates?.[0]?.content?.parts
      ?.filter((p) => !p.thought && typeof p.text === "string")
      .map((p) => p.text)
      .join("")
      .trim();
    if (!content) throw new Error("gemini returned empty content");
    return { provider: "gemini", model, content };
  }
}

class OllamaAdapter implements LLMProviderAdapter {
  public readonly name = "ollama";

  isConfigured(): boolean {
    return Boolean(env.OLLAMA_BASE_URL);
  }

  async complete(messages: LLMMessage[], opts?: { model?: string; temperature?: number }): Promise<LLMResponse> {
    const model = opts?.model ?? env.OLLAMA_MODEL;
    const res = await fetch(`${env.OLLAMA_BASE_URL}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        options: { temperature: opts?.temperature ?? 0.2 },
      }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      const err = new Error(`ollama HTTP ${res.status}`);
      (err as Error & { status?: number }).status = res.status;
      throw err;
    }
    const json = (await res.json()) as { message?: { content?: string } };
    const content = json.message?.content?.trim();
    if (!content) throw new Error("ollama returned empty content");
    return { provider: "ollama", model, content };
  }
}

export class LLMRouter {
  private readonly adapters: Map<string, LLMProviderAdapter>;
  private readonly stats = new Map<string, ProviderStats>();

  constructor(customAdapters?: LLMProviderAdapter[]) {
    const list: LLMProviderAdapter[] = customAdapters ?? [
      new OpenAICompatibleAdapter(
        "groq",
        "https://api.groq.com/openai/v1/chat/completions",
        "openai/gpt-oss-20b",
        () => env.GROQ_API_KEY,
      ),
      new GeminiAdapter(),
      new OpenAICompatibleAdapter(
        "openrouter",
        "https://openrouter.ai/api/v1/chat/completions",
        "meta/muse-ember-1.1:free",
        () => env.OPENROUTER_API_KEY,
        { "HTTP-Referer": env.CLIENT_ORIGIN, "X-Title": "TICKORA" },
      ),
      new OpenAICompatibleAdapter(
        "nvidia",
        "https://integrate.api.nvidia.com/v1/chat/completions",
        "meta/llama-3.1-8b-instruct",
        () => env.NVIDIA_API_KEY,
      ),
      new OllamaAdapter(),
    ];

    this.adapters = new Map(list.map((a) => [a.name, a]));
    for (const a of list) {
      this.stats.set(a.name, { requests: 0, successes: 0, failures: 0, lastError: null, rateLimitedUntil: 0 });
    }
  }

  private routeOrder(task: LLMTaskType, preferredProvider?: string): string[] {
    if (preferredProvider && preferredProvider !== "auto" && this.adapters.has(preferredProvider)) {
      return [preferredProvider, ...Array.from(this.adapters.keys()).filter((k) => k !== preferredProvider)];
    }
    if (env.LLM_PROVIDER && this.adapters.has(env.LLM_PROVIDER)) {
      return [env.LLM_PROVIDER, ...Array.from(this.adapters.keys()).filter((k) => k !== env.LLM_PROVIDER)];
    }
    if (task === "itinerary" || task === "summarize") {
      return ["gemini", "groq", "openrouter", "nvidia", "ollama"];
    }
    return ["groq", "openrouter", "gemini", "nvidia", "ollama"];
  }

  async complete(
    task: LLMTaskType,
    messages: LLMMessage[],
    opts?: { temperature?: number; maxTokens?: number; preferredProvider?: string },
  ): Promise<LLMResponse | null> {
    const now = Date.now();
    const order = this.routeOrder(task, opts?.preferredProvider);

    for (const name of order) {
      const adapter = this.adapters.get(name);
      const stat = this.stats.get(name);
      if (!adapter || !stat || !adapter.isConfigured()) continue;
      if (stat.rateLimitedUntil > now) continue;

      stat.requests += 1;
      try {
        const res = await adapter.complete(messages, opts);
        stat.successes += 1;
        stat.lastError = null;
        return res;
      } catch (error) {
        stat.failures += 1;
        const msg = error instanceof Error ? error.message : "LLM error";
        stat.lastError = msg;
        const status = (error as Error & { status?: number }).status;
        if (status === 429 || (status && status >= 500) || msg.includes("timeout") || msg.includes("fetch failed")) {
          stat.rateLimitedUntil = Date.now() + CIRCUIT_COOLDOWN_MS;
        }
      }
    }
    return null;
  }

  getStatus() {
    const now = Date.now();
    return Array.from(this.adapters.entries()).map(([name, adapter]) => {
      const s = this.stats.get(name)!;
      return {
        provider: name,
        configured: adapter.isConfigured(),
        rateLimited: s.rateLimitedUntil > now,
        rateLimitedUntil: s.rateLimitedUntil > now ? new Date(s.rateLimitedUntil).toISOString() : null,
        requests: s.requests,
        successes: s.successes,
        failures: s.failures,
        lastError: s.lastError,
      };
    });
  }
}

export const llmRouter = new LLMRouter();

import { describe, expect, it } from "vitest";
import { LLMRouter, type LLMProviderAdapter } from "./llm-router.js";

describe("LLMRouter failover & circuit breaker", () => {
  it("fails over on 429 and opens circuit breaker for 60s", async () => {
    let groqCalls = 0;
    const groq: LLMProviderAdapter = {
      name: "groq",
      isConfigured: () => true,
      async complete() {
        groqCalls += 1;
        const err = new Error("groq HTTP 429") as Error & { status?: number };
        err.status = 429;
        throw err;
      },
    };
    const openrouter: LLMProviderAdapter = {
      name: "openrouter",
      isConfigured: () => true,
      async complete() {
        return { provider: "openrouter", model: "llama-3.2:free", content: "Grounded answer" };
      },
    };

    const router = new LLMRouter([groq, openrouter]);
    const res1 = await router.complete("chat", [{ role: "user", content: "hi" }]);
    expect(res1?.provider).toBe("openrouter");
    expect(groqCalls).toBe(1);

    // Second call skips groq due to 60s circuit breaker
    const res2 = await router.complete("chat", [{ role: "user", content: "hi again" }]);
    expect(res2?.provider).toBe("openrouter");
    expect(groqCalls).toBe(1);

    const status = router.getStatus();
    expect(status.find((s) => s.provider === "groq")?.rateLimited).toBe(true);
  });
});

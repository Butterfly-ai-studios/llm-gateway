// The upstream model call. Two modes:
//  - real: POST to any OpenAI-compatible /chat/completions endpoint
//  - mock: no upstream configured - returns a deterministic reply so the
//    gateway's auth, quota and accounting can be demoed and tested free.

export interface ChatRequest {
  model?: string;
  messages: { role: string; content: string }[];
}

export interface ChatResult {
  reply: string;
  promptTokens: number;
  completionTokens: number;
  model: string;
}

export async function callUpstream(
  req: ChatRequest,
  cfg: { upstreamBase: string; upstreamKey: string; upstreamModel: string },
  estimateTokens: (t: string) => number,
): Promise<ChatResult> {
  const model = req.model ?? cfg.upstreamModel;
  if (!cfg.upstreamBase) {
    const lastUser = [...req.messages].reverse().find((m) => m.role === "user")?.content ?? "";
    const reply = `Mock upstream reply: I received "${lastUser.slice(0, 80)}". Configure UPSTREAM_BASE_URL for a real model.`;
    return {
      reply,
      promptTokens: estimateTokens(req.messages.map((m) => m.content).join(" ")),
      completionTokens: estimateTokens(reply),
      model: "mock-upstream",
    };
  }
  const res = await fetch(`${cfg.upstreamBase}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${cfg.upstreamKey}` },
    body: JSON.stringify({ model, messages: req.messages }),
  });
  if (!res.ok) throw new Error(`upstream ${res.status}: ${await res.text()}`);
  const data: any = await res.json();
  return {
    reply: data.choices[0].message.content ?? "",
    promptTokens: data.usage?.prompt_tokens ?? estimateTokens(req.messages.map((m) => m.content).join(" ")),
    completionTokens: data.usage?.completion_tokens ?? estimateTokens(data.choices[0].message.content ?? ""),
    model: data.model ?? model,
  };
}

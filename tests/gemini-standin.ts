import http from "node:http";
import type { AddressInfo } from "node:net";

/** What a request asked for: its shape (by the names in its answer) and its text. */
export interface Asked {
  fields: string[];
  text: string;
}

/**
 * A stand-in for the Gemini API inside a test's own process (GEMINI_API_BASE): answers with whatever
 * `answer` makes of the request, or refuses the way Google does.
 */
export class GeminiStandIn {
  asked: Asked[] = [];
  refuse: "no" | "day" | "minute" | "down" = "no";
  answer: (q: Asked) => unknown = () => ({});
  port = 0;
  private server: http.Server | null = null;

  async start(): Promise<void> {
    this.server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const send = (status: number, body: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(body));
        };
        if (/\/models(\?|$)/.test(req.url ?? "")) return send(200, { models: ["gemini-4-hydrogen", "gemini-3.5-flash-lite"].map((n) => ({ name: `models/${n}`, displayName: n, supportedGenerationMethods: ["generateContent"] })) });
        const body = JSON.parse(raw || "{}") as { contents?: { parts?: { text?: string }[] }[]; systemInstruction?: { parts?: { text?: string }[] }; generationConfig?: { responseJsonSchema?: { properties?: object } } };
        const q: Asked = {
          fields: Object.keys(body.generationConfig?.responseJsonSchema?.properties ?? {}),
          text: [body.systemInstruction, ...(body.contents ?? [])].flatMap((c) => c?.parts ?? []).map((p) => p.text ?? "").join("\n"),
        };
        this.asked.push(q);
        if (this.refuse === "day") return send(429, { error: { code: 429, message: "Quota exceeded for metric: generate_content_free_tier_requests, limit: GenerateRequestsPerDayPerProjectPerModel", status: "RESOURCE_EXHAUSTED" } });
        if (this.refuse === "minute") return send(429, { error: { code: 429, message: "Resource has been exhausted (e.g. check quota).", status: "RESOURCE_EXHAUSTED" } });
        if (this.refuse === "down") return send(500, { error: { code: 500, message: "Internal error", status: "INTERNAL" } });
        send(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(this.answer(q)) }], role: "model" }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10 } });
      });
    });
    await new Promise<void>((done) => this.server!.listen(0, "127.0.0.1", done));
    this.port = (this.server.address() as AddressInfo).port;
    process.env.GEMINI_API_BASE = `http://127.0.0.1:${this.port}`;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }
}

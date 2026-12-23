import http from "node:http";
import type { AddressInfo } from "node:net";

/** A made-up key in the shape Anthropic's have. */
export const CLAUDE_KEY = "sk-ant-test-0123456789abcdefghijklmnopqrstuvwxyz";

/**
 * A stand-in for the Claude API inside a test's own process (COLDDOOR_ANTHROPIC_BASE_URL): it lists
 * models for the made-up key, and answers a message with whatever `answer` makes of it.
 */
export class ClaudeStandIn {
  /** the text of each message it was asked to answer */
  asked: string[] = [];
  answer: () => unknown = () => "OK";
  models = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];
  /** what each answer is billed as */
  usage = { input_tokens: 1000, output_tokens: 400, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 };
  private server: http.Server | null = null;

  async start(): Promise<void> {
    this.server = http.createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const send = (status: number, body: unknown) => {
          res.writeHead(status, { "content-type": "application/json", "request-id": "req_test" });
          res.end(JSON.stringify(body));
        };
        const key = String(req.headers["x-api-key"] ?? (req.headers.authorization ?? "").replace(/^Bearer /, ""));
        if (key !== CLAUDE_KEY && key !== `${CLAUDE_KEY}2`) return send(401, { type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } });
        if (/\/v1\/models/.test(req.url ?? "")) return send(200, { data: this.models.map((id) => ({ type: "model", id, display_name: id, created_at: "2026-11-01T00:00:00Z" })), has_more: false, first_id: this.models[0], last_id: this.models.at(-1) });
        const body = JSON.parse(raw || "{}") as { model: string; messages: { content: string | { text?: string }[] }[] };
        this.asked.push(body.messages.map((m) => (typeof m.content === "string" ? m.content : m.content.map((b) => b.text ?? "").join("\n"))).join("\n"));
        const a = this.answer();
        send(200, { id: "msg_test", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: typeof a === "string" ? a : JSON.stringify(a) }], stop_reason: "end_turn", stop_sequence: null, usage: this.usage });
      });
    });
    await new Promise<void>((done) => this.server!.listen(0, "127.0.0.1", done));
    process.env.COLDDOOR_ANTHROPIC_BASE_URL = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }
}

/**
 * Minimal, dependency-free client for the hosted OpenGrid MCP server
 * (Streamable HTTP, JSON-RPC 2.0) plus the small REST helpers the examples use.
 *
 * - Endpoint defaults to https://mcp.opengrid.us/mcp (override with OPENGRID_MCP_URL).
 * - Sends Accept: application/json, text/event-stream and parses both JSON and SSE bodies.
 * - Echoes the Mcp-Session-Id header when the server returns one.
 * - Reads the API key only from OPENGRID_API_KEY and sends it as X-API-Key.
 */

export const DEFAULT_MCP_URL = "https://mcp.opengrid.us/mcp";
export const DEFAULT_API_BASE = "https://opengrid.us";
export const PROTOCOL_VERSION = "2025-03-26";
export const USER_AGENT = "OpenGridAgent/1.0 (solana-volume-bot-mcp/0.1.0)";

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id?: number | string | null;
  result?: any;
  error?: { code: number; message: string; data?: unknown };
}

export interface ToolResult {
  isError: boolean;
  /** Parsed JSON when the tool returned JSON text, otherwise the raw text. */
  data: any;
  text: string;
}

export function parseMcpBody(body: string, contentType = ""): JsonRpcResponse[] {
  const trimmed = body.trim();
  if (!trimmed) return [];
  if (contentType.includes("text/event-stream") || /^(event|data):/m.test(trimmed)) {
    const out: JsonRpcResponse[] = [];
    for (const line of trimmed.split(/\r?\n/)) {
      if (line.startsWith("data:")) {
        const payload = line.slice(5).trim();
        if (payload && payload !== "[DONE]") out.push(JSON.parse(payload));
      }
    }
    return out;
  }
  const parsed = JSON.parse(trimmed);
  return Array.isArray(parsed) ? parsed : [parsed];
}

export class OpenGridMcpClient {
  readonly url: string;
  readonly apiBase: string;
  private readonly apiKey: string;
  private sessionId: string | null = null;
  private nextId = 1;
  private readonly timeoutMs: number;

  constructor(options: { url?: string; apiBase?: string; apiKey?: string; timeoutMs?: number } = {}) {
    this.timeoutMs = options.timeoutMs ?? 180_000;
    this.url = options.url || process.env.OPENGRID_MCP_URL || DEFAULT_MCP_URL;
    this.apiBase = (options.apiBase || process.env.OPENGRID_BASE_URL || DEFAULT_API_BASE).replace(/\/$/, "");
    this.apiKey = options.apiKey ?? process.env.OPENGRID_API_KEY ?? "";
  }

  get hasApiKey(): boolean {
    return this.apiKey.trim().length > 0;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      "User-Agent": USER_AGENT,
    };
    if (this.hasApiKey) h["X-API-Key"] = this.apiKey.trim();
    if (this.sessionId) h["Mcp-Session-Id"] = this.sessionId;
    return h;
  }

  /** Raw JSON-RPC request. */
  async request(method: string, params: Record<string, unknown> = {}): Promise<JsonRpcResponse> {
    const id = this.nextId++;
    const res = await fetch(this.url, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const sid = res.headers.get("mcp-session-id");
    if (sid) this.sessionId = sid;
    const text = await res.text();
    let frames: JsonRpcResponse[] = [];
    try {
      frames = parseMcpBody(text, res.headers.get("content-type") || "");
    } catch {
      throw new Error("OpenGrid MCP HTTP " + res.status + ": non-JSON response: " + text.slice(0, 200));
    }
    if (!frames.length) throw new Error("OpenGrid MCP HTTP " + res.status + ": empty response for " + method);
    const frame = frames.find((f) => f.id === id) ?? frames[0];
    if (frame.error) throw new Error("OpenGrid MCP error " + frame.error.code + ": " + frame.error.message);
    return frame;
  }

  async initialize(name = "solana-volume-bot-mcp") {
    const r = await this.request("initialize", {
      protocolVersion: PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name, version: "0.1.0" },
    });
    return r.result as { protocolVersion: string; serverInfo: { name: string; version: string }; instructions?: string };
  }

  async listTools(): Promise<Array<{ name: string; description?: string; inputSchema?: unknown }>> {
    const r = await this.request("tools/list", {});
    return r.result?.tools ?? [];
  }

  /**
   * Call a tool and normalize its text content. Does not throw on tool-level errors; check isError.
   * If the server reports a transient upstream "busy ... retry" condition (for example the public
   * Solana devnet RPC being busy), the same call is retried a few times after a short wait.
   */
  async callTool(name: string, args: Record<string, unknown> = {}, retries = 4): Promise<ToolResult> {
    for (let attempt = 0; ; attempt++) {
      const r = await this.callToolOnce(name, args);
      const transient = r.isError && /busy/i.test(r.text) && /retry/i.test(r.text);
      if (!transient || attempt >= retries) return r;
      console.error("(" + name + ": upstream busy, retrying in 10s, attempt " + (attempt + 1) + "/" + retries + ")");
      await new Promise((res) => setTimeout(res, 10_000));
    }
  }

  private async callToolOnce(name: string, args: Record<string, unknown> = {}): Promise<ToolResult> {
    const r = await this.request("tools/call", { name, arguments: args });
    const content: Array<{ type: string; text?: string }> = r.result?.content ?? [];
    const text = content.map((c) => c.text ?? "").join("\n");
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {
      /* keep text */
    }
    return { isError: Boolean(r.result?.isError), data, text };
  }

  /** REST call against https://opengrid.us (Agent API). */
  async rest(method: "GET" | "POST", path: string, body?: unknown): Promise<{ status: number; data: any }> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    };
    if (this.hasApiKey) headers["X-API-Key"] = this.apiKey.trim();
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const res = await fetch(this.apiBase + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await res.text();
    let data: any = text;
    try {
      data = JSON.parse(text);
    } catch {
      /* keep text */
    }
    return { status: res.status, data };
  }
}

/** Solve sha256(prefix + ":" + nonce) so the hex digest starts with the given number of zeros. */
export async function solvePow(prefix: string, difficulty: number, maxIterations = 20_000_000): Promise<string> {
  const { createHash } = await import("node:crypto");
  const target = "0".repeat(difficulty);
  for (let n = 0; n < maxIterations; n++) {
    const nonce = String(n);
    const digest = createHash("sha256").update(prefix + ":" + nonce).digest("hex");
    if (digest.startsWith(target)) return nonce;
  }
  throw new Error("Could not solve proof-of-work challenge");
}

/** Exit early with a clear message when a keyed example is run without OPENGRID_API_KEY. */
export function requireApiKey(client: OpenGridMcpClient): void {
  if (!client.hasApiKey) {
    console.error(
      "OPENGRID_API_KEY is not set. Run the signup example (npm run signup) or create a key in OpenGrid Settings -> Agent API keys, then:\n" +
        "  export OPENGRID_API_KEY=ogk_live_...",
    );
    process.exit(2);
  }
}

export function printJson(label: string, value: unknown): void {
  console.log("\n=== " + label + " ===");
  console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
}

/** Print a tool result and exit non-zero if the tool reported an error. */
export function expectOk(label: string, r: ToolResult): any {
  printJson(label, r.data);
  if (r.isError) {
    console.error(label + " failed.");
    process.exit(1);
  }
  return r.data;
}

#!/usr/bin/env node
/**
 * Secret-free live smoke test against https://mcp.opengrid.us/mcp.
 * Read-only. Never calls volume_bot_control with action "start" or "stop".
 *
 * Passes when:
 *  - initialize returns serverInfo.name "OpenGrid-MCP"
 *  - tools/list works without a key and includes the three keyless tools and volume_bot_control
 *  - opengrid_start_here, agent_search and agent_signup_challenge succeed without a key
 *  - volume_bot_control action "status" without a key returns the key-required error
 * Prints the live tool count; does not assert a fixed number.
 */
const URL_ = process.env.OPENGRID_MCP_URL || "https://mcp.opengrid.us/mcp";
let id = 1;
let session = null;

function parse(body, ct) {
  const t = body.trim();
  if (!t) return [];
  if (ct.includes("text/event-stream") || t.startsWith("event:") || t.startsWith("data:")) {
    return t.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).filter((d) => d && d !== "[DONE]").map((d) => JSON.parse(d));
  }
  const p = JSON.parse(t);
  return Array.isArray(p) ? p : [p];
}

async function rpc(method, params = {}) {
  const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", "User-Agent": "OpenGridAgent/1.0 (solana-volume-bot-mcp smoke)" };
  if (session) headers["mcp-session-id"] = session;
  const res = await fetch(URL_, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params }) });
  const sid = res.headers.get("mcp-session-id");
  if (sid) session = sid;
  const frames = parse(await res.text(), res.headers.get("content-type") || "");
  if (!frames.length) throw new Error("empty response for " + method + " (HTTP " + res.status + ")");
  return frames[0];
}

const textOf = (r) => (r.result?.content || []).map((c) => c.text || "").join("\n");
const failures = [];
const check = (cond, msg) => { console.log((cond ? "PASS " : "FAIL ") + msg); if (!cond) failures.push(msg); };

const init = await rpc("initialize", { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "smoke", version: "0.1.0" } });
check(init.result?.serverInfo?.name === "OpenGrid-MCP", "initialize -> " + JSON.stringify(init.result?.serverInfo));

const list = await rpc("tools/list");
const names = (list.result?.tools || []).map((t) => t.name);
console.log("INFO live tools/list count: " + names.length);
for (const n of ["opengrid_start_here", "agent_search", "agent_signup_challenge", "volume_bot_control"]) {
  check(names.includes(n), "tools/list includes " + n);
}

for (const [n, args] of [["opengrid_start_here", {}], ["agent_search", { q: "solana volume bot" }], ["agent_signup_challenge", {}]]) {
  const r = await rpc("tools/call", { name: n, arguments: args });
  check(!r.error && r.result && !r.result.isError && textOf(r).length > 0, "keyless " + n + " succeeds");
}

{
  const r = await rpc("tools/call", { name: "volume_bot_control", arguments: { action: "status" } });
  const t = r.error ? r.error.message : textOf(r);
  check(Boolean(r.result?.isError || r.error) && /X-API-Key/i.test(t), "volume_bot_control status without key -> key required (" + t.slice(0, 80) + ")");
}

if (failures.length) {
  console.error("\n" + failures.length + " smoke check(s) failed");
  process.exit(1);
}
console.log("\nAll smoke checks passed");

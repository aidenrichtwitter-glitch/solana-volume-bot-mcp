/**
 * 01 - Keyless MCP discovery.
 * Calls initialize, tools/list, opengrid_start_here and agent_search.
 * No API key is required for these calls.
 *
 *   npm run discover
 */
import { OpenGridMcpClient, printJson } from "../../src/ts/opengrid-mcp-client.js";

const KEYLESS = ["opengrid_start_here", "agent_search", "agent_signup_challenge"];

async function main() {
  const client = new OpenGridMcpClient({ apiKey: "" });
  const init = await client.initialize("solana-volume-bot-mcp/01-keyless-discovery");
  console.log("MCP endpoint:", client.url);
  console.log("Server:", JSON.stringify(init.serverInfo));

  const tools = await client.listTools();
  console.log("tools/list (no key): " + tools.length + " tools");
  console.log("Keyless tools: " + KEYLESS.filter((n) => tools.some((t) => t.name === n)).join(", "));
  const volume = tools.find((t) => t.name === "volume_bot_control");
  console.log("volume_bot_control listed: " + (volume ? "yes (requires X-API-Key)" : "no"));

  const start = await client.callTool("opengrid_start_here");
  printJson("opengrid_start_here (keyless)", typeof start.data === "string" ? start.text.slice(0, 1200) : start.data);
  if (start.isError) process.exit(1);

  const search = await client.callTool("agent_search", { q: "solana volume bot" });
  const text = typeof search.data === "string" ? search.text : JSON.stringify(search.data, null, 2);
  printJson("agent_search q=\"solana volume bot\" (keyless)", text.slice(0, 1200));
  if (search.isError) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

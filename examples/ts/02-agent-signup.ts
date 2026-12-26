/**
 * 02 - Agent self-signup (optional).
 * Gets a proof-of-work challenge from the keyless agent_signup_challenge tool,
 * solves it, and exchanges it for an Agent API key. The key is printed once and never saved.
 * Use --challenge-only to fetch and solve the challenge without creating an account.
 *
 *   npm run signup
 *   npm run signup -- --challenge-only
 */
import { OpenGridMcpClient, solvePow } from "../../src/ts/opengrid-mcp-client.js";

declare const process: { argv: string[]; env: Record<string, string | undefined>; exit(code?: number): never };

async function main() {
  const challengeOnly = process.argv.includes("--challenge-only");
  const client = new OpenGridMcpClient({ apiKey: "" });
  await client.initialize("solana-volume-bot-mcp/02-agent-signup");

  const res = await client.callTool("agent_signup_challenge");
  if (res.isError || !res.data || typeof res.data !== "object") {
    console.error("agent_signup_challenge failed:", res.text);
    process.exit(1);
  }
  const { challengeId, prefix, difficulty, expiresInSec } = res.data;
  console.log("Challenge:", JSON.stringify({ challengeId, prefix, difficulty, expiresInSec }));

  const t0 = Date.now();
  const nonce = await solvePow(String(prefix), Number(difficulty));
  console.log("Solved proof of work: nonce =", nonce, "(" + (Date.now() - t0) + " ms)");

  if (challengeOnly) {
    console.log("--challenge-only set: not creating an account.");
    return;
  }

  const name = process.env.OPENGRID_AGENT_NAME || "solana-volume-bot-mcp-example";
  const signupRes = await client.rest("POST", "/api/agent/signup", { challengeId, nonce, name });
  if (signupRes.status >= 300 || !signupRes.data || typeof signupRes.data !== "object") {
    console.error("Signup failed: HTTP", signupRes.status, JSON.stringify(signupRes.data).slice(0, 500));
    process.exit(1);
  }
  const key: string | undefined = signupRes.data.apiKey || signupRes.data.api_key || signupRes.data.key;
  const { apiKey, api_key, key: _k, ...rest } = signupRes.data;
  console.log("Signup HTTP", signupRes.status, JSON.stringify(rest, null, 2));
  if (!key) {
    console.error("Signup succeeded but no apiKey field was found in the response.");
    process.exit(1);
  }
  console.log("\nYour API key (shown once, not saved anywhere):\n");
  console.log("  " + key + "\n");
  console.log("Store it in your environment, never in git:\n  export OPENGRID_API_KEY=" + key);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

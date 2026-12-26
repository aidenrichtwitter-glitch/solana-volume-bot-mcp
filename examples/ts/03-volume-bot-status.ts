/**
 * 03 - Solana Volume Bot status (read-only).
 * Requires OPENGRID_API_KEY. Calls volume_bot_control with action "status" only.
 * It never starts or stops the Volume Bot. Any other action on the command line is rejected.
 *
 *   npm run volume-status
 */
import { OpenGridMcpClient, expectOk, requireApiKey } from "../../src/ts/opengrid-mcp-client.js";

declare const process: { argv: string[]; exit(code?: number): never };

const STATUS_ACTION = "status" as const;

async function main() {
  const requested = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  if (requested.some((a) => a.toLowerCase() !== "status")) {
    console.error("This example is read-only. It only calls volume_bot_control with action \"status\".");
    process.exit(2);
  }

  const client = new OpenGridMcpClient();
  requireApiKey(client);
  await client.initialize("solana-volume-bot-mcp/03-volume-bot-status");

  const status = await client.callTool("volume_bot_control", { action: STATUS_ACTION });
  expectOk("volume_bot_control action=status (read-only)", status);
  console.log("\nVolume Bot status check OK. Nothing was started or stopped.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

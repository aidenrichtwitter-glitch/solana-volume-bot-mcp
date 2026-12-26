/** Offline atomic-cycle simulator CLI. Run: npm run simulate -- --buys 3 --size 50 --cycles 10 */
import { simulateCycles, formatResult, parseArgs, HELP } from "../../src/ts/cycle-simulator.js";

declare const process: { argv: string[]; exitCode?: number; stdout: { write(s: string): void } };

try {
  const { inputs, json, help } = parseArgs(process.argv.slice(2));
  if (help) {
    process.stdout.write(HELP);
  } else {
    const res = simulateCycles(inputs);
    console.log(json ? JSON.stringify(res, null, 2) : formatResult(res));
  }
} catch (e: any) {
  console.error("Error:", e?.message ?? e);
  process.exitCode = 1;
}

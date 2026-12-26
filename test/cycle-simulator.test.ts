import test from "node:test";
import assert from "node:assert/strict";
import { MAX_BUYS_PER_CYCLE, parseArgs, simulateCycles } from "../src/ts/cycle-simulator.js";
import { parseMcpBody } from "../src/ts/opengrid-mcp-client.js";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, a + " != " + b);

test("defaults match the docs estimator: 3 buys x $50, 10 cycles, $3,000 gross, $7.50 at 25 bps", () => {
  const r = simulateCycles({});
  assert.equal(r.inputs.buysPerCycle, 3);
  near(r.buyNotionalPerCycleUsd, 150);
  near(r.grossVolumePerCycleUsd, 300);
  near(r.grossVolumeTotalUsd, 3000);
  near(r.dexFeePerCycleUsd * r.inputs.cycles, 7.5);
  assert.equal(r.swapsPerCycle, 4);
  assert.equal(r.transactionsPerCycle, 1);
  assert.equal(r.legs.length, 4);
  assert.equal(r.legs[3].side, "sell");
  near(r.legs[3].notionalUsd, 150);
});

test("network fee is one atomic transaction per cycle: base + priority", () => {
  const r = simulateCycles({});
  near(r.networkFeePerTxSol, 0.000105, 1e-12);
  near(r.networkFeePerCycleUsd, 0.01575, 1e-9);
  near(r.totalCostUsd, 7.6575, 1e-6);
});

test("price impact adds to cost on every leg", () => {
  const r = simulateCycles({ impactBps: 10 });
  near(r.impactPerCycleUsd, 0.3);
  near(r.costPerCycleUsd, 0.75 + 0.3 + 0.01575, 1e-6);
});

test("nine buys is allowed and ten is rejected", () => {
  assert.equal(MAX_BUYS_PER_CYCLE, 9);
  const r = simulateCycles({ buysPerCycle: 9, sizePerBuyUsd: 10, cycles: 1 });
  near(r.grossVolumePerCycleUsd, 180);
  assert.equal(r.legs.length, 10);
  assert.throws(() => simulateCycles({ buysPerCycle: 10 }));
  assert.throws(() => simulateCycles({ buysPerCycle: 0 }));
  assert.throws(() => simulateCycles({ quote: "ETH" }));
  assert.throws(() => simulateCycles({ sizePerBuyUsd: -1 }));
});

test("budget math: net budget is budget minus estimated costs", () => {
  const r = simulateCycles({ budgetUsd: 200, impactBps: 10 });
  near(r.totalCostUsd, 10.6575, 1e-6);
  near(r.netBudgetAfterCostsUsd as number, 189.3425, 1e-6);
  assert.equal(r.cyclesAffordable, 46);
  assert.equal(r.budgetCoversPlan, true);

  const small = simulateCycles({ budgetUsd: 100, cycles: 10 });
  assert.equal(small.budgetCoversPlan, false);
});

test("target volume rounds up to whole cycles", () => {
  const r = simulateCycles({ targetVolumeUsd: 5000 });
  assert.equal(r.cyclesForTargetVolume, 17);
  const exact = simulateCycles({ targetVolumeUsd: 3000 });
  assert.equal(exact.cyclesForTargetVolume, 10);
});

test("scheduled delay counts the gaps between cycles", () => {
  const r = simulateCycles({ cycles: 10, delayMs: 1000 });
  assert.equal(r.scheduledDelayMs, 9000);
  assert.equal(simulateCycles({ cycles: 1, delayMs: 500 }).scheduledDelayMs, 0);
});

test("CLI parser accepts flags and rejects unknown ones", () => {
  const p = parseArgs(["--buys", "4", "--quote=SOL", "--budget", "250", "--json"]);
  assert.equal(p.inputs.buysPerCycle, 4);
  assert.equal(p.inputs.quote, "SOL");
  assert.equal(p.inputs.budgetUsd, 250);
  assert.equal(p.json, true);
  assert.throws(() => parseArgs(["--nope", "1"]));
});

test("MCP body parser handles JSON and SSE", () => {
  const json = parseMcpBody('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}', "application/json");
  assert.equal(json[0].result.ok, true);
  const sse = parseMcpBody('event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"ok":true}}\n\n', "text/event-stream");
  assert.equal(sse[0].id, 2);
});

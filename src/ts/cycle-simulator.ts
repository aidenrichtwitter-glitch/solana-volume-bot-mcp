/**
 * Offline atomic-cycle cost, DEX fee, priority fee and net budget simulator
 * for a non-custodial Solana Volume Bot ([N] buys + 1 sell per atomic transaction).
 *
 * Gross turnover follows the estimator on
 * https://docs.opengrid.us/articles/93-solana-volume-bot-non-custodial-atomic-cycles.html
 *   buy notional per cycle = N * size per buy
 *   gross volume per cycle = 2 * buy notional per cycle   (the N buys plus the 1 sell)
 *   gross volume total     = gross volume per cycle * cycles
 *
 * This simulator adds the costs the docs estimator leaves out:
 *   DEX / swap fee and price impact, applied per swap leg
 *   Solana base fee + priority fee, one atomic transaction per cycle
 *
 * Pure math on your inputs. No wallet, no API key, no network. Not a quote, backtest or forecast.
 */

export const MAX_BUYS_PER_CYCLE = 9; // OpenGrid Volume Bot: up to 9 buys per cycle

export interface CycleInputs {
  buysPerCycle?: number;
  sizePerBuyUsd?: number;
  cycles?: number;
  quote?: string;
  dexFeeBps?: number;
  impactBps?: number;
  baseFeeSol?: number;
  priorityFeeSol?: number;
  solPriceUsd?: number;
  delayMs?: number;
  budgetUsd?: number;
  targetVolumeUsd?: number;
}

export interface ResolvedInputs {
  buysPerCycle: number;
  sizePerBuyUsd: number;
  cycles: number;
  quote: "SOL" | "USDC";
  dexFeeBps: number;
  impactBps: number;
  baseFeeSol: number;
  priorityFeeSol: number;
  solPriceUsd: number;
  delayMs: number;
  budgetUsd: number | null;
  targetVolumeUsd: number | null;
}

export interface CycleResult {
  inputs: ResolvedInputs;
  swapsPerCycle: number;
  transactionsPerCycle: number;
  buyNotionalPerCycleUsd: number;
  sellNotionalPerCycleUsd: number;
  grossVolumePerCycleUsd: number;
  grossVolumeTotalUsd: number;
  dexFeePerCycleUsd: number;
  impactPerCycleUsd: number;
  networkFeePerTxSol: number;
  networkFeePerTxUsd: number;
  networkFeePerCycleUsd: number;
  costPerCycleUsd: number;
  totalCostUsd: number;
  costBpsOfGross: number;
  costPctOfGross: number;
  quoteCapitalPerCycleUsd: number;
  netBudgetAfterCostsUsd: number | null;
  cyclesAffordable: number | null;
  cyclesAffordableUnlimited: boolean;
  budgetCoversPlan: boolean | null;
  cyclesForTargetVolume: number | null;
  scheduledDelayMs: number;
  legs: Array<{ leg: number; side: "buy" | "sell"; notionalUsd: number; dexFeeUsd: number; impactUsd: number }>;
}

export const DEFAULTS: ResolvedInputs = {
  buysPerCycle: 3,
  sizePerBuyUsd: 50,
  cycles: 10,
  quote: "USDC",
  dexFeeBps: 25,
  impactBps: 0,
  baseFeeSol: 0.000005,
  priorityFeeSol: 0.0001,
  solPriceUsd: 150,
  delayMs: 1000,
  budgetUsd: null,
  targetVolumeUsd: null,
};

function num(name: string, v: unknown, fallback: number): number {
  if (v === undefined || v === null || v === "") return fallback;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) throw new Error(name + " must be a number");
  return n;
}

function intIn(name: string, v: unknown, fallback: number, min: number, max: number): number {
  const n = num(name, v, fallback);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new Error(name + " must be an integer from " + min + " to " + max);
  }
  return n;
}

function nonNeg(name: string, v: unknown, fallback: number): number {
  const n = num(name, v, fallback);
  if (n < 0) throw new Error(name + " must be >= 0");
  return n;
}

function positive(name: string, v: unknown, fallback: number): number {
  const n = num(name, v, fallback);
  if (!(n > 0)) throw new Error(name + " must be > 0");
  return n;
}

export function resolveInputs(raw: CycleInputs = {}): ResolvedInputs {
  const quoteRaw = (raw.quote ?? DEFAULTS.quote).toString().toUpperCase();
  if (quoteRaw !== "SOL" && quoteRaw !== "USDC") throw new Error("quote must be SOL or USDC");
  const budget = raw.budgetUsd === undefined || raw.budgetUsd === null ? null : positive("budget", raw.budgetUsd, 0);
  const target = raw.targetVolumeUsd === undefined || raw.targetVolumeUsd === null ? null : positive("target-volume", raw.targetVolumeUsd, 0);
  return {
    buysPerCycle: intIn("buys", raw.buysPerCycle, DEFAULTS.buysPerCycle, 1, MAX_BUYS_PER_CYCLE),
    sizePerBuyUsd: positive("size", raw.sizePerBuyUsd, DEFAULTS.sizePerBuyUsd),
    cycles: intIn("cycles", raw.cycles, DEFAULTS.cycles, 1, 1_000_000),
    quote: quoteRaw,
    dexFeeBps: nonNeg("dex-fee-bps", raw.dexFeeBps, DEFAULTS.dexFeeBps),
    impactBps: nonNeg("impact-bps", raw.impactBps, DEFAULTS.impactBps),
    baseFeeSol: nonNeg("base-fee-sol", raw.baseFeeSol, DEFAULTS.baseFeeSol),
    priorityFeeSol: nonNeg("priority-fee-sol", raw.priorityFeeSol, DEFAULTS.priorityFeeSol),
    solPriceUsd: positive("sol-price", raw.solPriceUsd, DEFAULTS.solPriceUsd),
    delayMs: nonNeg("delay-ms", raw.delayMs, DEFAULTS.delayMs),
    budgetUsd: budget,
    targetVolumeUsd: target,
  };
}

const round = (n: number, d = 6) => Math.round(n * 10 ** d) / 10 ** d;

export function simulateCycles(raw: CycleInputs = {}): CycleResult {
  const i = resolveInputs(raw);
  const n = i.buysPerCycle;
  const buyNotional = n * i.sizePerBuyUsd;
  const sellNotional = buyNotional;
  const grossPerCycle = buyNotional + sellNotional;
  const grossTotal = grossPerCycle * i.cycles;

  const dexFeePerCycle = grossPerCycle * (i.dexFeeBps / 10_000);
  const impactPerCycle = grossPerCycle * (i.impactBps / 10_000);
  const networkSol = i.baseFeeSol + i.priorityFeeSol;
  const networkUsd = networkSol * i.solPriceUsd;
  const costPerCycle = dexFeePerCycle + impactPerCycle + networkUsd;
  const totalCost = costPerCycle * i.cycles;

  const legs: CycleResult["legs"] = [];
  for (let k = 1; k <= n; k++) {
    legs.push({
      leg: k,
      side: "buy",
      notionalUsd: i.sizePerBuyUsd,
      dexFeeUsd: i.sizePerBuyUsd * (i.dexFeeBps / 10_000),
      impactUsd: i.sizePerBuyUsd * (i.impactBps / 10_000),
    });
  }
  legs.push({
    leg: n + 1,
    side: "sell",
    notionalUsd: sellNotional,
    dexFeeUsd: sellNotional * (i.dexFeeBps / 10_000),
    impactUsd: sellNotional * (i.impactBps / 10_000),
  });

  let netBudget: number | null = null;
  let affordable: number | null = null;
  let covers: boolean | null = null;
  if (i.budgetUsd !== null) {
    netBudget = i.budgetUsd - totalCost;
    // A cycle needs the quote capital for its N buys plus that cycle's costs.
    const perCycleNeed = buyNotional + costPerCycle;
    affordable = Math.max(0, Math.floor((i.budgetUsd - buyNotional) / costPerCycle + 1e-12));
    covers = i.budgetUsd + 1e-9 >= perCycleNeed && netBudget >= 0 && affordable >= i.cycles;
    // If costs are zero, affordable cycles are unlimited once capital for one cycle is present,
    // because the sell returns the buy notional (ignoring price movement).
    if (costPerCycle === 0) {
      affordable = i.budgetUsd >= buyNotional ? Number.POSITIVE_INFINITY : 0;
      covers = i.budgetUsd >= buyNotional;
    }
  }

  const cyclesForTarget = i.targetVolumeUsd === null ? null : Math.ceil(i.targetVolumeUsd / grossPerCycle - 1e-12);

  return {
    inputs: i,
    swapsPerCycle: n + 1,
    transactionsPerCycle: 1,
    buyNotionalPerCycleUsd: round(buyNotional),
    sellNotionalPerCycleUsd: round(sellNotional),
    grossVolumePerCycleUsd: round(grossPerCycle),
    grossVolumeTotalUsd: round(grossTotal),
    dexFeePerCycleUsd: round(dexFeePerCycle),
    impactPerCycleUsd: round(impactPerCycle),
    networkFeePerTxSol: round(networkSol, 9),
    networkFeePerTxUsd: round(networkUsd),
    networkFeePerCycleUsd: round(networkUsd),
    costPerCycleUsd: round(costPerCycle),
    totalCostUsd: round(totalCost),
    costBpsOfGross: round(grossTotal === 0 ? 0 : (totalCost / grossTotal) * 10_000, 4),
    costPctOfGross: round(grossTotal === 0 ? 0 : (totalCost / grossTotal) * 100, 6),
    quoteCapitalPerCycleUsd: round(buyNotional),
    netBudgetAfterCostsUsd: netBudget === null ? null : round(netBudget),
    cyclesAffordable: affordable === null || affordable === Number.POSITIVE_INFINITY ? null : affordable,
    cyclesAffordableUnlimited: affordable === Number.POSITIVE_INFINITY,
    budgetCoversPlan: covers,
    cyclesForTargetVolume: cyclesForTarget,
    scheduledDelayMs: Math.max(0, i.cycles - 1) * i.delayMs,
    legs,
  };
}

export const HELP = `Offline atomic-cycle simulator for a Solana Volume Bot ([N] buys + 1 sell).

Usage:
  node dist/examples/ts/cycle-simulator.js [options]
  python3 src/py/cycle_simulator.py [options]

Options (defaults match the docs estimator where they overlap):
  --buys N              Buys per cycle, 1..9                         (default 3)
  --size USD            Size per buy, USD                            (default 50)
  --cycles N            Number of cycles                             (default 10)
  --quote SOL|USDC      Quote asset                                  (default USDC)
  --dex-fee-bps N       DEX / swap fee per swap leg, bps             (default 25)
  --impact-bps N        Estimated price impact per swap leg, bps     (default 0)
  --base-fee-sol N      Solana base fee per transaction, SOL         (default 0.000005)
  --priority-fee-sol N  Priority fee per transaction, SOL            (default 0.0001)
  --sol-price USD       SOL price used to value network fees         (default 150)
  --delay-ms N          Delay between cycles, milliseconds           (default 1000)
  --budget USD          Optional quote budget, to compute net budget
  --target-volume USD   Optional target gross volume
  --json                Print JSON
  --help                Show this help

No wallet, API key or network connection is used. Outputs are math on the inputs.
`;

const FLAG_MAP: Record<string, keyof CycleInputs> = {
  buys: "buysPerCycle",
  size: "sizePerBuyUsd",
  cycles: "cycles",
  quote: "quote",
  "dex-fee-bps": "dexFeeBps",
  "impact-bps": "impactBps",
  "base-fee-sol": "baseFeeSol",
  "priority-fee-sol": "priorityFeeSol",
  "sol-price": "solPriceUsd",
  "delay-ms": "delayMs",
  budget: "budgetUsd",
  "target-volume": "targetVolumeUsd",
};

export function parseArgs(argv: string[]): { inputs: CycleInputs; json: boolean; help: boolean } {
  const inputs: CycleInputs = {};
  let json = false;
  let help = false;
  for (let a = 0; a < argv.length; a++) {
    const arg = argv[a];
    if (arg === "--json") { json = true; continue; }
    if (arg === "--help" || arg === "-h") { help = true; continue; }
    if (!arg.startsWith("--")) throw new Error("Unexpected argument: " + arg);
    const eq = arg.indexOf("=");
    const key = (eq >= 0 ? arg.slice(2, eq) : arg.slice(2));
    const field = FLAG_MAP[key];
    if (!field) throw new Error("Unknown option: --" + key);
    const value = eq >= 0 ? arg.slice(eq + 1) : argv[++a];
    if (value === undefined) throw new Error("Missing value for --" + key);
    if (field === "quote") (inputs as any)[field] = value;
    else (inputs as any)[field] = Number(value);
  }
  return { inputs, json, help };
}

function usd(n: number): string {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

export function formatResult(r: CycleResult): string {
  const i = r.inputs;
  const lines: string[] = [];
  lines.push("Solana Volume Bot atomic-cycle simulator (offline math, not a quote or forecast)");
  lines.push(
    `Quote ${i.quote} | ${i.buysPerCycle} buys + 1 sell per cycle | ${i.cycles} cycles | size per buy $${usd(i.sizePerBuyUsd)} | delay ${i.delayMs} ms`,
  );
  lines.push(
    `Costs: DEX fee ${i.dexFeeBps} bps/leg, price impact ${i.impactBps} bps/leg, network ${r.networkFeePerTxSol} SOL/tx (base ${i.baseFeeSol} + priority ${i.priorityFeeSol}) at $${i.solPriceUsd}/SOL`,
  );
  lines.push("");
  lines.push(`Buy notional per cycle:   $${usd(r.buyNotionalPerCycleUsd)}  (${i.buysPerCycle} x $${usd(i.sizePerBuyUsd)})`);
  lines.push(`Sell notional per cycle:  $${usd(r.sellNotionalPerCycleUsd)}`);
  lines.push(`Gross volume per cycle:   $${usd(r.grossVolumePerCycleUsd)}  (buys + sell)`);
  lines.push(`Gross volume total:       $${usd(r.grossVolumeTotalUsd)}  (${i.cycles} cycles)`);
  lines.push(`Swaps per cycle:          ${r.swapsPerCycle} in ${r.transactionsPerCycle} atomic transaction`);
  lines.push("");
  lines.push(`DEX fee per cycle:        $${usd(r.dexFeePerCycleUsd)}`);
  lines.push(`Price impact per cycle:   $${usd(r.impactPerCycleUsd)}`);
  lines.push(`Network fee per cycle:    $${usd(r.networkFeePerCycleUsd)}`);
  lines.push(`Estimated cost per cycle: $${usd(r.costPerCycleUsd)}`);
  lines.push(`Estimated total cost:     $${usd(r.totalCostUsd)}  (${r.costBpsOfGross} bps of gross volume)`);
  lines.push(`Quote capital per cycle:  $${usd(r.quoteCapitalPerCycleUsd)}  (the N buys; the sell returns it minus costs and price movement)`);
  lines.push(`Scheduled delay total:    ${r.scheduledDelayMs} ms  ((cycles - 1) x delay; excludes confirmation time)`);
  if (r.cyclesForTargetVolume !== null) {
    lines.push(`Cycles for target volume: ${r.cyclesForTargetVolume}  (target $${usd(i.targetVolumeUsd as number)} gross)`);
  }
  if (i.budgetUsd !== null) {
    lines.push("");
    lines.push(`Budget:                   $${usd(i.budgetUsd)}`);
    lines.push(`Net budget after costs:   $${usd(r.netBudgetAfterCostsUsd as number)}  (budget - estimated total cost; ignores price movement)`);
    const aff = r.cyclesAffordableUnlimited ? "unlimited while costs stay 0" : String(r.cyclesAffordable);
    lines.push(`Cycles the budget covers: ${aff}`);
    lines.push(`Budget covers this plan:  ${r.budgetCoversPlan ? "yes" : "no"}`);
  }
  lines.push("");
  lines.push("Legs in one cycle transaction:");
  lines.push("leg  side  notional($)  dex fee($)  impact($)");
  for (const leg of r.legs) {
    lines.push(
      `${String(leg.leg).padEnd(4)} ${leg.side.padEnd(5)} ${usd(leg.notionalUsd).padStart(11)}  ${usd(leg.dexFeeUsd).padStart(10)}  ${usd(leg.impactUsd).padStart(9)}`,
    );
  }
  return lines.join("\n");
}

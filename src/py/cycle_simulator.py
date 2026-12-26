#!/usr/bin/env python3
"""Offline atomic-cycle cost, DEX fee, priority fee and net budget simulator.

For a non-custodial Solana Volume Bot cycle of [N] buys + 1 sell in one atomic transaction.

Gross turnover follows the estimator on
https://docs.opengrid.us/articles/93-solana-volume-bot-non-custodial-atomic-cycles.html

  buy notional per cycle = N * size per buy
  gross volume per cycle = 2 * buy notional per cycle   (the N buys plus the 1 sell)
  gross volume total     = gross volume per cycle * cycles

This simulator adds DEX / swap fees, price impact, and Solana base + priority fees
(one atomic transaction per cycle).

Pure math on your inputs. No wallet, no API key, no network. Not a quote, backtest or forecast.

    python3 src/py/cycle_simulator.py --buys 3 --size 50 --cycles 10
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from typing import Any, Dict, List, Optional

MAX_BUYS_PER_CYCLE = 9  # OpenGrid Volume Bot: up to 9 buys per cycle

DEFAULTS: Dict[str, Any] = {
    "buys_per_cycle": 3,
    "size_per_buy_usd": 50.0,
    "cycles": 10,
    "quote": "USDC",
    "dex_fee_bps": 25.0,
    "impact_bps": 0.0,
    "base_fee_sol": 0.000005,
    "priority_fee_sol": 0.0001,
    "sol_price_usd": 150.0,
    "delay_ms": 1000.0,
    "budget_usd": None,
    "target_volume_usd": None,
}


def _num(name: str, value: Any, fallback: float) -> float:
    if value is None or value == "":
        return float(fallback)
    try:
        n = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError("{} must be a number".format(name)) from exc
    if not math.isfinite(n):
        raise ValueError("{} must be a number".format(name))
    return n


def _int_in(name: str, value: Any, fallback: int, lo: int, hi: int) -> int:
    n = _num(name, value, fallback)
    if n != int(n) or n < lo or n > hi:
        raise ValueError("{} must be an integer from {} to {}".format(name, lo, hi))
    return int(n)


def _non_neg(name: str, value: Any, fallback: float) -> float:
    n = _num(name, value, fallback)
    if n < 0:
        raise ValueError("{} must be >= 0".format(name))
    return n


def _positive(name: str, value: Any, fallback: float) -> float:
    n = _num(name, value, fallback)
    if not n > 0:
        raise ValueError("{} must be > 0".format(name))
    return n


def resolve_inputs(raw: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    raw = raw or {}
    quote = str(raw.get("quote") or DEFAULTS["quote"]).upper()
    if quote not in ("SOL", "USDC"):
        raise ValueError("quote must be SOL or USDC")
    budget = None if raw.get("budget_usd") is None else _positive("budget", raw.get("budget_usd"), 0)
    target = None if raw.get("target_volume_usd") is None else _positive("target-volume", raw.get("target_volume_usd"), 0)
    return {
        "buys_per_cycle": _int_in("buys", raw.get("buys_per_cycle"), DEFAULTS["buys_per_cycle"], 1, MAX_BUYS_PER_CYCLE),
        "size_per_buy_usd": _positive("size", raw.get("size_per_buy_usd"), DEFAULTS["size_per_buy_usd"]),
        "cycles": _int_in("cycles", raw.get("cycles"), DEFAULTS["cycles"], 1, 1_000_000),
        "quote": quote,
        "dex_fee_bps": _non_neg("dex-fee-bps", raw.get("dex_fee_bps"), DEFAULTS["dex_fee_bps"]),
        "impact_bps": _non_neg("impact-bps", raw.get("impact_bps"), DEFAULTS["impact_bps"]),
        "base_fee_sol": _non_neg("base-fee-sol", raw.get("base_fee_sol"), DEFAULTS["base_fee_sol"]),
        "priority_fee_sol": _non_neg("priority-fee-sol", raw.get("priority_fee_sol"), DEFAULTS["priority_fee_sol"]),
        "sol_price_usd": _positive("sol-price", raw.get("sol_price_usd"), DEFAULTS["sol_price_usd"]),
        "delay_ms": _non_neg("delay-ms", raw.get("delay_ms"), DEFAULTS["delay_ms"]),
        "budget_usd": budget,
        "target_volume_usd": target,
    }


def _round(n: float, d: int = 6) -> float:
    return round(n, d)


def simulate_cycles(raw: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    i = resolve_inputs(raw)
    n = i["buys_per_cycle"]
    buy_notional = n * i["size_per_buy_usd"]
    sell_notional = buy_notional
    gross_per_cycle = buy_notional + sell_notional
    gross_total = gross_per_cycle * i["cycles"]

    dex_fee = gross_per_cycle * (i["dex_fee_bps"] / 10_000)
    impact = gross_per_cycle * (i["impact_bps"] / 10_000)
    network_sol = i["base_fee_sol"] + i["priority_fee_sol"]
    network_usd = network_sol * i["sol_price_usd"]
    cost_per_cycle = dex_fee + impact + network_usd
    total_cost = cost_per_cycle * i["cycles"]

    legs: List[Dict[str, Any]] = []
    for k in range(1, n + 1):
        legs.append({
            "leg": k,
            "side": "buy",
            "notional_usd": i["size_per_buy_usd"],
            "dex_fee_usd": i["size_per_buy_usd"] * (i["dex_fee_bps"] / 10_000),
            "impact_usd": i["size_per_buy_usd"] * (i["impact_bps"] / 10_000),
        })
    legs.append({
        "leg": n + 1,
        "side": "sell",
        "notional_usd": sell_notional,
        "dex_fee_usd": sell_notional * (i["dex_fee_bps"] / 10_000),
        "impact_usd": sell_notional * (i["impact_bps"] / 10_000),
    })

    net_budget: Optional[float] = None
    affordable: Optional[float] = None
    covers: Optional[bool] = None
    if i["budget_usd"] is not None:
        budget = i["budget_usd"]
        net_budget = budget - total_cost
        if cost_per_cycle == 0:
            affordable = math.inf if budget >= buy_notional else 0.0
            covers = budget >= buy_notional
        else:
            affordable = float(max(0, math.floor((budget - buy_notional) / cost_per_cycle + 1e-12)))
            covers = (budget + 1e-9 >= buy_notional + cost_per_cycle) and net_budget >= 0 and affordable >= i["cycles"]

    cycles_for_target = None
    if i["target_volume_usd"] is not None:
        cycles_for_target = math.ceil(i["target_volume_usd"] / gross_per_cycle - 1e-12)

    return {
        "inputs": i,
        "swaps_per_cycle": n + 1,
        "transactions_per_cycle": 1,
        "buy_notional_per_cycle_usd": _round(buy_notional),
        "sell_notional_per_cycle_usd": _round(sell_notional),
        "gross_volume_per_cycle_usd": _round(gross_per_cycle),
        "gross_volume_total_usd": _round(gross_total),
        "dex_fee_per_cycle_usd": _round(dex_fee),
        "impact_per_cycle_usd": _round(impact),
        "network_fee_per_tx_sol": _round(network_sol, 9),
        "network_fee_per_tx_usd": _round(network_usd),
        "network_fee_per_cycle_usd": _round(network_usd),
        "cost_per_cycle_usd": _round(cost_per_cycle),
        "total_cost_usd": _round(total_cost),
        "cost_bps_of_gross": _round(0.0 if gross_total == 0 else (total_cost / gross_total) * 10_000, 4),
        "cost_pct_of_gross": _round(0.0 if gross_total == 0 else (total_cost / gross_total) * 100, 6),
        "quote_capital_per_cycle_usd": _round(buy_notional),
        "net_budget_after_costs_usd": None if net_budget is None else _round(net_budget),
        "cycles_affordable": None if affordable is None else (None if affordable == math.inf else int(affordable)),
        "cycles_affordable_unlimited": bool(affordable == math.inf) if affordable is not None else False,
        "budget_covers_plan": covers,
        "cycles_for_target_volume": cycles_for_target,
        "scheduled_delay_ms": max(0, i["cycles"] - 1) * i["delay_ms"],
        "legs": legs,
    }


def _money(n: float) -> str:
    s = "{:,.6f}".format(n)
    whole, frac = s.split(".")
    frac = frac.rstrip("0")
    if len(frac) < 2:
        frac = frac.ljust(2, "0")
    return whole + "." + frac


def format_result(r: Dict[str, Any]) -> str:
    i = r["inputs"]
    d = "$"
    lines = [
        "Solana Volume Bot atomic-cycle simulator (offline math, not a quote or forecast)",
        "Quote {} | {} buys + 1 sell per cycle | {} cycles | size per buy {}{} | delay {:g} ms".format(
            i["quote"], i["buys_per_cycle"], i["cycles"], d, _money(i["size_per_buy_usd"]), i["delay_ms"]
        ),
        "Costs: DEX fee {:g} bps/leg, price impact {:g} bps/leg, network {} SOL/tx (base {:g} + priority {:g}) at {}{:g}/SOL".format(
            i["dex_fee_bps"], i["impact_bps"], r["network_fee_per_tx_sol"], i["base_fee_sol"], i["priority_fee_sol"], d, i["sol_price_usd"]
        ),
        "",
        "Buy notional per cycle:   {}{}  ({} x {}{})".format(
            d, _money(r["buy_notional_per_cycle_usd"]), i["buys_per_cycle"], d, _money(i["size_per_buy_usd"])
        ),
        "Sell notional per cycle:  {}{}".format(d, _money(r["sell_notional_per_cycle_usd"])),
        "Gross volume per cycle:   {}{}  (buys + sell)".format(d, _money(r["gross_volume_per_cycle_usd"])),
        "Gross volume total:       {}{}  ({} cycles)".format(d, _money(r["gross_volume_total_usd"]), i["cycles"]),
        "Swaps per cycle:          {} in {} atomic transaction".format(r["swaps_per_cycle"], r["transactions_per_cycle"]),
        "",
        "DEX fee per cycle:        {}{}".format(d, _money(r["dex_fee_per_cycle_usd"])),
        "Price impact per cycle:   {}{}".format(d, _money(r["impact_per_cycle_usd"])),
        "Network fee per cycle:    {}{}".format(d, _money(r["network_fee_per_cycle_usd"])),
        "Estimated cost per cycle: {}{}".format(d, _money(r["cost_per_cycle_usd"])),
        "Estimated total cost:     {}{}  ({:g} bps of gross volume)".format(d, _money(r["total_cost_usd"]), r["cost_bps_of_gross"]),
        "Quote capital per cycle:  {}{}  (the N buys; the sell returns it minus costs and price movement)".format(
            d, _money(r["quote_capital_per_cycle_usd"])
        ),
        "Scheduled delay total:    {:g} ms  ((cycles - 1) x delay; excludes confirmation time)".format(r["scheduled_delay_ms"]),
    ]
    if r["cycles_for_target_volume"] is not None:
        lines.append(
            "Cycles for target volume: {}  (target {}{} gross)".format(
                r["cycles_for_target_volume"], d, _money(i["target_volume_usd"])
            )
        )
    if i["budget_usd"] is not None:
        aff_s = "unlimited while costs stay 0" if r["cycles_affordable_unlimited"] else str(r["cycles_affordable"])
        lines += [
            "",
            "Budget:                   {}{}".format(d, _money(i["budget_usd"])),
            "Net budget after costs:   {}{}  (budget - estimated total cost; ignores price movement)".format(
                d, _money(r["net_budget_after_costs_usd"])
            ),
            "Cycles the budget covers: {}".format(aff_s),
            "Budget covers this plan:  {}".format("yes" if r["budget_covers_plan"] else "no"),
        ]
    lines += ["", "Legs in one cycle transaction:", "leg  side  notional($)  dex fee($)  impact($)"]
    for leg in r["legs"]:
        lines.append(
            "{:<4} {:<5} {:>11}  {:>10}  {:>9}".format(
                leg["leg"],
                leg["side"],
                _money(leg["notional_usd"]),
                _money(leg["dex_fee_usd"]),
                _money(leg["impact_usd"]),
            )
        )
    return "\n".join(lines)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description="Offline atomic-cycle simulator for a Solana Volume Bot ([N] buys + 1 sell).")
    p.add_argument("--buys", type=float, default=None, help="buys per cycle, 1..9 (default 3)")
    p.add_argument("--size", type=float, default=None, help="size per buy in USD (default 50)")
    p.add_argument("--cycles", type=float, default=None, help="number of cycles (default 10)")
    p.add_argument("--quote", default=None, help="SOL or USDC (default USDC)")
    p.add_argument("--dex-fee-bps", type=float, default=None, help="DEX / swap fee per leg, bps (default 25)")
    p.add_argument("--impact-bps", type=float, default=None, help="estimated price impact per leg, bps (default 0)")
    p.add_argument("--base-fee-sol", type=float, default=None, help="Solana base fee per transaction (default 0.000005)")
    p.add_argument("--priority-fee-sol", type=float, default=None, help="priority fee per transaction (default 0.0001)")
    p.add_argument("--sol-price", type=float, default=None, help="SOL price in USD (default 150)")
    p.add_argument("--delay-ms", type=float, default=None, help="delay between cycles in ms (default 1000)")
    p.add_argument("--budget", type=float, default=None, help="optional quote budget in USD")
    p.add_argument("--target-volume", type=float, default=None, help="optional target gross volume in USD")
    p.add_argument("--json", action="store_true", help="print JSON")
    return p


def main(argv: Optional[List[str]] = None) -> int:
    args = build_parser().parse_args(argv)
    raw = {
        "buys_per_cycle": args.buys,
        "size_per_buy_usd": args.size,
        "cycles": args.cycles,
        "quote": args.quote,
        "dex_fee_bps": args.dex_fee_bps,
        "impact_bps": args.impact_bps,
        "base_fee_sol": args.base_fee_sol,
        "priority_fee_sol": args.priority_fee_sol,
        "sol_price_usd": args.sol_price,
        "delay_ms": args.delay_ms,
        "budget_usd": args.budget,
        "target_volume_usd": args.target_volume,
    }
    try:
        result = simulate_cycles(raw)
    except ValueError as exc:
        sys.stderr.write("Error: {}\n".format(exc))
        return 1
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        print(format_result(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())

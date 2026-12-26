"""Unit tests for the offline atomic-cycle simulator. Run: python3 -m unittest discover -s test -p 'test_*.py'"""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "src", "py"))
from cycle_simulator import MAX_BUYS_PER_CYCLE, simulate_cycles  # noqa: E402
from opengrid_client import parse_mcp_body  # noqa: E402


class CycleSimulatorTests(unittest.TestCase):
    def test_defaults_match_docs_estimator(self):
        r = simulate_cycles({})
        self.assertEqual(r["inputs"]["buys_per_cycle"], 3)
        self.assertAlmostEqual(r["buy_notional_per_cycle_usd"], 150)
        self.assertAlmostEqual(r["gross_volume_per_cycle_usd"], 300)
        self.assertAlmostEqual(r["gross_volume_total_usd"], 3000)
        self.assertAlmostEqual(r["dex_fee_per_cycle_usd"] * r["inputs"]["cycles"], 7.5)
        self.assertEqual(r["swaps_per_cycle"], 4)
        self.assertEqual(r["transactions_per_cycle"], 1)
        self.assertEqual(len(r["legs"]), 4)
        self.assertEqual(r["legs"][3]["side"], "sell")

    def test_network_fee_one_tx_per_cycle(self):
        r = simulate_cycles({})
        self.assertAlmostEqual(r["network_fee_per_tx_sol"], 0.000105, places=12)
        self.assertAlmostEqual(r["network_fee_per_cycle_usd"], 0.01575, places=9)
        self.assertAlmostEqual(r["total_cost_usd"], 7.6575, places=6)

    def test_impact(self):
        r = simulate_cycles({"impact_bps": 10})
        self.assertAlmostEqual(r["impact_per_cycle_usd"], 0.3)
        self.assertAlmostEqual(r["cost_per_cycle_usd"], 1.06575, places=6)

    def test_buy_limits(self):
        self.assertEqual(MAX_BUYS_PER_CYCLE, 9)
        r = simulate_cycles({"buys_per_cycle": 9, "size_per_buy_usd": 10, "cycles": 1})
        self.assertAlmostEqual(r["gross_volume_per_cycle_usd"], 180)
        self.assertEqual(len(r["legs"]), 10)
        with self.assertRaises(ValueError):
            simulate_cycles({"buys_per_cycle": 10})
        with self.assertRaises(ValueError):
            simulate_cycles({"buys_per_cycle": 0})
        with self.assertRaises(ValueError):
            simulate_cycles({"quote": "ETH"})
        with self.assertRaises(ValueError):
            simulate_cycles({"size_per_buy_usd": -1})

    def test_budget(self):
        r = simulate_cycles({"budget_usd": 200, "impact_bps": 10})
        self.assertAlmostEqual(r["total_cost_usd"], 10.6575, places=6)
        self.assertAlmostEqual(r["net_budget_after_costs_usd"], 189.3425, places=6)
        self.assertEqual(r["cycles_affordable"], 46)
        self.assertTrue(r["budget_covers_plan"])
        small = simulate_cycles({"budget_usd": 100, "cycles": 10})
        self.assertFalse(small["budget_covers_plan"])

    def test_target_volume(self):
        self.assertEqual(simulate_cycles({"target_volume_usd": 5000})["cycles_for_target_volume"], 17)
        self.assertEqual(simulate_cycles({"target_volume_usd": 3000})["cycles_for_target_volume"], 10)

    def test_delay(self):
        self.assertEqual(simulate_cycles({"cycles": 10, "delay_ms": 1000})["scheduled_delay_ms"], 9000)
        self.assertEqual(simulate_cycles({"cycles": 1, "delay_ms": 500})["scheduled_delay_ms"], 0)

    def test_mcp_parser(self):
        frames = parse_mcp_body('{"jsonrpc":"2.0","id":1,"result":{"ok":true}}', "application/json")
        self.assertTrue(frames[0]["result"]["ok"])
        sse = parse_mcp_body('event: message\ndata: {"jsonrpc":"2.0","id":2,"result":{"ok":true}}\n\n', "text/event-stream")
        self.assertEqual(sse[0]["id"], 2)


if __name__ == "__main__":
    unittest.main()

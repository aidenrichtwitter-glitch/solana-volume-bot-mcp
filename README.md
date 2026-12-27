# Solana Volume Bot MCP: Non-Custodial Atomic Buy/Sell Cycles & Offline Cost Simulator

[![Simulator tests + keyless MCP smoke](https://github.com/aidenrichtwitter-glitch/solana-volume-bot-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/aidenrichtwitter-glitch/solana-volume-bot-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D18-brightgreen)](package.json)
[![Python](https://img.shields.io/badge/python-%3E%3D3.9-blue)](src/py/)
[![npm opengrid-mcp](https://img.shields.io/npm/v/opengrid-mcp?label=npm%20opengrid-mcp&color=cb3837)](https://www.npmjs.com/package/opengrid-mcp)
[![PyPI opengrid-sdk](https://img.shields.io/pypi/v/opengrid-sdk?label=PyPI%20opengrid-sdk&color=3775a9)](https://pypi.org/project/opengrid-sdk/)

A **Solana volume bot** starter for the **non-custodial Solana Volume Bot** on [OpenGrid](https://opengrid.us/volume-bot). It explains how **atomic volume bot** cycles work on Solana, ships an offline **atomic-cycle cost, DEX fee, priority fee and net budget simulator** in TypeScript and Python, and includes keyless MCP discovery plus a **read-only** Volume Bot status check through the hosted OpenGrid MCP server.

**No private key is needed to use this repo.** The simulator runs fully offline. MCP discovery is keyless. The status example only reads `volume_bot_control` with `action: "status"`. It never starts or stops the Volume Bot. Live cycles, when you choose to run them in OpenGrid, are signed in your own **AWS Policy Signer**.

- Non-custodial Solana Volume Bot: https://opengrid.us/volume-bot
- Guide: https://docs.opengrid.us/articles/93-solana-volume-bot-non-custodial-atomic-cycles.html
- Free Solana paper trading: https://opengrid.us/paper-trading
- Hosted MCP endpoint: `https://mcp.opengrid.us/mcp`

## Install via npm or PyPI

To talk to the hosted OpenGrid MCP server (`https://mcp.opengrid.us/mcp`, 52 MCP tools: 3 keyless, 49 require `X-API-Key`) from a client or script without cloning this repo:

- npm: [opengrid-mcp](https://www.npmjs.com/package/opengrid-mcp), run `npx -y opengrid-mcp` (stdio bridge for Claude Desktop and Windsurf, plus a JavaScript client). Check connectivity with `npx -y opengrid-mcp --check`.
- PyPI: [opengrid-sdk](https://pypi.org/project/opengrid-sdk/), install with `pip install opengrid-sdk` (zero-dependency Python client).

Setup details: [MCP quickstart](https://docs.opengrid.us/mcp-quickstart.html#packages).

## Contents

- [What a Solana volume bot is](#what-a-solana-volume-bot-is)
- [How non-custodial atomic cycles work](#how-non-custodial-atomic-cycles-work)
- [Quickstart](#quickstart)
- [Offline atomic-cycle simulator](#offline-atomic-cycle-cost-dex-fee-priority-fee-and-net-budget-simulator)
- [Keyless MCP discovery](#keyless-mcp-discovery)
- [Read-only Volume Bot status](#read-only-volume-bot-status)
- [Connect Cursor, Claude Desktop or VS Code](#connect-cursor-claude-desktop-or-vs-code)
- [Volume Bot vs volume-aware grid](#volume-bot-vs-volume-aware-grid)
- [FAQ](#faq)
- [Related OpenGrid open-source tools](#related-opengrid-open-source-tools)
- [For AI agents](#for-ai-agents)

## What a Solana volume bot is

A Solana volume bot automates repeated buy and sell cycles on a Solana token. OpenGrid's non-custodial Solana Volume Bot lives in the Volume tab of the Grid Command Center and trades **live** Solana markets quoted in **SOL or USDC**, directly from the user's own secure wallet. OpenGrid never holds private keys.

Each cycle is a chained atomic transaction of **[N] buys + 1 sell** in a single Solana transaction, with **up to 9 buys per cycle**. A session stops at a target volume or a cycle count, and a delay in milliseconds separates cycles.

This is live trading, not paper trading. To practice without live funds, use the free [Solana paper trading](https://opengrid.us/paper-trading) grid bots instead.

## How non-custodial atomic cycles work

1. Open the Volume tab and select your wallet and token.
2. Pick the quote asset: SOL or USDC.
3. Set buys per cycle: N buys plus 1 sell, up to 9 buys per cycle.
4. Choose a stop condition: a target volume or a cycle count.
5. Set the delay between cycles in milliseconds.
6. Start the session from the Volume tab, and stop it from the Volume tab or the Agent API.

Example cycle with 3 buys:

```text
buy #1  ->  buy #2  ->  buy #3  ->  sell
all chained in ONE atomic Solana transaction
then wait [delay ms] before the next cycle
```

Because the legs are atomic, a cycle either completes as a whole or does not land, rather than leaving partial legs from that cycle. Swaps route through Jupiter. Signing happens in the user's own AWS Policy Signer, so the private key stays in the user's own cloud account.

| Setting | What it controls |
| --- | --- |
| Quote asset | SOL or USDC |
| Wallet | The user's own non-custodial secure wallet; OpenGrid never holds private keys |
| Token | The Solana token the cycles trade |
| Buys per cycle | N buys chained with 1 sell in one atomic transaction, up to 9 buys per cycle |
| Target volume | Stop condition based on a target volume |
| Cycle count | Alternative stop condition based on a maximum number of cycles |
| Delay (ms) | Pause between cycles, in milliseconds |

Network fees and DEX venue fees still apply. Thin liquidity increases price impact on each buy and sell. Automated cycles do not remove market risk, and this repo makes no profit or performance claims.

## Quickstart

```bash
git clone https://github.com/aidenrichtwitter-glitch/solana-volume-bot-mcp.git
cd solana-volume-bot-mcp

# 1. Offline simulator (Python, standard library only)
python3 src/py/cycle_simulator.py --buys 3 --size 50 --cycles 10

# 2. Same simulator in TypeScript (needs Node 18+)
npm install
npm run build
npm run simulate

# 3. Keyless MCP discovery (no API key)
npm run discover
python3 examples/py/keyless_discovery.py
bash scripts/quickstart.sh
```

## Offline atomic-cycle cost, DEX fee, priority fee and net budget simulator

The simulator is pure math. It needs no wallet and no API key.

Gross turnover follows the estimator on the [Solana Volume Bot guide](https://docs.opengrid.us/articles/93-solana-volume-bot-non-custodial-atomic-cycles.html):

```text
buy notional per cycle = N * size per buy
gross volume per cycle = 2 * buy notional per cycle     (the N buys plus the 1 sell)
gross volume total     = gross volume per cycle * cycles
```

It then adds the costs that estimator leaves as "plus Solana network fees":

```text
DEX fee per cycle      = gross volume per cycle * dex fee bps / 10,000
price impact per cycle = gross volume per cycle * impact bps / 10,000
network fee per cycle  = (base fee SOL + priority fee SOL) * SOL price
                         (one atomic transaction per cycle)
cost per cycle         = DEX fee + price impact + network fee
net budget             = budget - total cost across the planned cycles
```

Default output (recorded from `python3 src/py/cycle_simulator.py`):

```text
Solana Volume Bot atomic-cycle simulator (offline math, not a quote or forecast)
Quote USDC | 3 buys + 1 sell per cycle | 10 cycles | size per buy $50.00 | delay 1000 ms
Costs: DEX fee 25 bps/leg, price impact 0 bps/leg, network 0.000105 SOL/tx (base 0.000005 + priority 0.0001) at $150/SOL

Buy notional per cycle:   $150.00  (3 x $50.00)
Sell notional per cycle:  $150.00
Gross volume per cycle:   $300.00  (buys + sell)
Gross volume total:       $3,000.00  (10 cycles)
Swaps per cycle:          4 in 1 atomic transaction

DEX fee per cycle:        $0.75
Price impact per cycle:   $0.00
Network fee per cycle:    $0.01575
Estimated cost per cycle: $0.76575
Estimated total cost:     $7.6575  (25.525 bps of gross volume)
Quote capital per cycle:  $150.00  (the N buys; the sell returns it minus costs and price movement)
Scheduled delay total:    9000 ms  ((cycles - 1) x delay; excludes confirmation time)
```

The $3,000 gross volume and $7.50 DEX fee match the docs estimator defaults (3 buys, $50 per buy, 10 cycles, 25 bps). The extra $0.1575 is the modeled Solana base fee plus priority fee across 10 atomic transactions.

| Option | Meaning | Default |
| --- | --- | --- |
| `--buys` | Buys per cycle, 1..9 | 3 |
| `--size` | Size per buy, USD | 50 |
| `--cycles` | Number of cycles | 10 |
| `--quote` | `SOL` or `USDC` | `USDC` |
| `--dex-fee-bps` | DEX / swap fee per swap leg, bps | 25 |
| `--impact-bps` | Estimated price impact per swap leg, bps | 0 |
| `--base-fee-sol` | Solana base fee per transaction, SOL | 0.000005 |
| `--priority-fee-sol` | Priority fee per transaction, SOL | 0.0001 |
| `--sol-price` | SOL price in USD, used to value network fees | 150 |
| `--delay-ms` | Delay between cycles, milliseconds | 1000 |
| `--budget` | Optional quote budget, USD | off |
| `--target-volume` | Optional target gross volume, USD | off |
| `--json` | JSON output | off |

Fee defaults are example inputs, not a quote from Jupiter. Replace them with the fee, impact and priority fee you actually see. The sell is modeled at the same notional as the N buys, before price movement.

```bash
python3 src/py/cycle_simulator.py --buys 5 --size 25 --cycles 20 --quote SOL --impact-bps 10 --priority-fee-sol 0.0002 --budget 300 --target-volume 8000
npm run simulate -- --budget 200 --json
```

Use it as a library:

```ts
import { simulateCycles } from "./dist/src/ts/cycle-simulator.js";
const result = simulateCycles({ buysPerCycle: 4, sizePerBuyUsd: 40, cycles: 12, priorityFeeSol: 0.0002 });
console.log(result.grossVolumeTotalUsd, result.totalCostUsd);
```

```python
import sys
sys.path.insert(0, "src/py")
from cycle_simulator import simulate_cycles
result = simulate_cycles({"buys_per_cycle": 4, "size_per_buy_usd": 40, "cycles": 12})
print(result["gross_volume_total_usd"], result["total_cost_usd"])
```

## Keyless MCP discovery

`tools/list` on the hosted MCP server works without a key. Three tools run without a key: `opengrid_start_here`, `agent_search` and `agent_signup_challenge`. Every other tool, including `volume_bot_control`, needs an `X-API-Key`.

```bash
curl -sS -X POST https://mcp.opengrid.us/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"opengrid_start_here","arguments":{}}}'
```

```bash
npm run discover
python3 examples/py/keyless_discovery.py
bash scripts/quickstart.sh
```

## Read-only Volume Bot status

`volume_bot_control` accepts `start`, `stop` and `status`, and requires an `X-API-Key` with the `write:swap` scope. **The examples in this repo call `status` only.** They reject any other action passed on the command line, and they never start or stop a session.

1. Get a key: `npm run signup` solves the proof-of-work signup challenge and prints a key once, or create one at https://opengrid.us under Settings -> Agent API keys.
2. `export OPENGRID_API_KEY=ogk_live_...`
3. Read status:

```bash
npm run volume-status
python3 examples/py/volume_bot_status.py
```

TypeScript ([examples/ts/03-volume-bot-status.ts](examples/ts/03-volume-bot-status.ts)):

```ts
const status = await client.callTool("volume_bot_control", { action: "status" });
```

Python ([examples/py/volume_bot_status.py](examples/py/volume_bot_status.py)):

```python
err, data, _ = client.call_tool("volume_bot_control", {"action": "status"})
```

Sample status from a self-signup test key (read-only; nothing was started):

```json
{
  "success": true,
  "running": false,
  "sessions": [],
  "activeLoops": []
}
```

The same read is available over REST:

```bash
curl -sS https://opengrid.us/api/agent/v1/volume-bot/status \
  -H "X-API-Key: $OPENGRID_API_KEY"
```

| Call | Method | Scope | Used by this repo |
| --- | --- | --- | --- |
| MCP `volume_bot_control` `action: "status"` | MCP tool | `write:swap` key | Yes, read-only |
| `GET /api/agent/v1/volume-bot/status` | GET | `write:swap` key | Documented, read-only |
| MCP `volume_bot_control` `action: "start"` / `"stop"` | MCP tool | `write:swap` key | No |
| `POST /api/agent/v1/volume-bot/start` / `stop` | POST | `write:swap` key | No |

## Connect Cursor, Claude Desktop or VS Code

Cursor (`.cursor/mcp.json`), from [`configs/cursor.mcp.json`](configs/cursor.mcp.json):

```json
{
  "mcpServers": {
    "opengrid": {
      "url": "https://mcp.opengrid.us/mcp"
    }
  }
}
```

Cursor with a key, from [`configs/cursor.mcp.with-key.json`](configs/cursor.mcp.with-key.json):

```json
{
  "mcpServers": {
    "opengrid": {
      "url": "https://mcp.opengrid.us/mcp",
      "headers": { "X-API-Key": "${env:OPENGRID_API_KEY}" }
    }
  }
}
```

Claude Desktop (`claude_desktop_config.json`), from [`configs/claude-desktop.json`](configs/claude-desktop.json):

```json
{
  "mcpServers": {
    "opengrid": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://mcp.opengrid.us/mcp"]
    }
  }
}
```

VS Code (`.vscode/mcp.json`), from [`configs/vscode.mcp.json`](configs/vscode.mcp.json):

```json
{
  "servers": {
    "opengrid": {
      "type": "http",
      "url": "https://mcp.opengrid.us/mcp"
    }
  }
}
```

Send the key as a bare `X-API-Key` header. Never put the key in a URL. MCP setup guide: [docs.opengrid.us/mcp-quickstart.html](https://docs.opengrid.us/mcp-quickstart.html).

## Volume Bot vs volume-aware grid

The names are similar, but these are different features.

| | Volume Bot | Volume-aware grid strategy |
| --- | --- | --- |
| What it is | A separate trading tool that runs buy/sell cycles on a token | One of OpenGrid's live grid variants |
| Execution pattern | Chained atomic transaction: [N] buys + 1 sell, up to 9 buys per cycle | Grid levels placed across a price band |
| Quote | SOL or USDC | Any Solana pair |
| Key settings | Buys per cycle, target volume or cycle count, delay in ms | Grid range, levels and spacing |

## FAQ

### Is the OpenGrid Solana volume bot non-custodial?
Yes. It trades from the user's own secure wallet. OpenGrid never holds private keys. Live signing happens in the user's own AWS Policy Signer.

### Is a Jupiter volume bot the same thing?
OpenGrid routes Solana swaps through Jupiter, and each Volume Bot cycle is one atomic Solana transaction of N buys plus 1 sell. This repo does not ship a separate Jupiter script and does not ask for a wallet keypair.

### Does this repo start the Volume Bot?
No. The MCP examples are read-only: `tools/list`, `opengrid_start_here`, `agent_search`, and `volume_bot_control` with `action: "status"`.

### Can the cycles be quoted in SOL or USDC?
Yes.

### Is the Volume Bot paper trading?
No. It is live Solana trading. Free paper trading grid bots are at https://opengrid.us/paper-trading.

### Does the simulator predict results?
No. It is deterministic math on your inputs: gross turnover, DEX fees, price impact, network fees and a net budget. It is not a backtest or a forecast.

## Related OpenGrid open-source tools

- [solana-paper-trading-mcp](https://github.com/aidenrichtwitter-glitch/solana-paper-trading-mcp): free Solana paper trading for AI agents over MCP (paper grid bot + Jupiter Perps devnet paper leverage)
- [solana-jupiter-grid-bot](https://github.com/aidenrichtwitter-glitch/solana-jupiter-grid-bot): paper-by-default Solana Jupiter grid trading bot starter and offline grid calculator
- [jupiter-perps-paper-trading](https://github.com/aidenrichtwitter-glitch/jupiter-perps-paper-trading): Jupiter Perps devnet paper leverage toolkit and liquidation/PnL calculator
- [solgridbot](https://github.com/aidenrichtwitter-glitch/solgridbot): early 2025 Solana grid bot prototype
- [lattice](https://github.com/aidenrichtwitter-glitch/lattice): local SOL hourly leverage-grid simulator
- [jup-perps-pnl](https://github.com/aidenrichtwitter-glitch/jup-perps-pnl): unofficial read-only Jupiter Perps PnL checker

## Links

- https://opengrid.us/volume-bot
- https://docs.opengrid.us/articles/93-solana-volume-bot-non-custodial-atomic-cycles.html
- https://opengrid.us/paper-trading
- https://opengrid.us
- https://docs.opengrid.us/
OpenGrid is a non-custodial automated trading platform across virtually every chain and asset (multi-chain crypto and stocks), where users and AI agents can automate any trading strategy they can imagine, including custom automated rules, grids, DCA, momentum, mean reversion, scalping, TWAP, volume, and AI-driven workflows. Private keys stay in the user's own wallet or the user's own AWS Policy Signer / Policy Vault.

- [OpenGrid iOS app (Apple App Store)](https://apps.apple.com/us/app/open-grid-app/id6757411193)
- [OpenGrid Android app (Google Play)](https://play.google.com/store/apps/details?id=com.opengrid.myapp)
- [Mobile crypto grid trading bot guide (iOS and Android)](https://docs.opengrid.us/articles/139-mobile-crypto-grid-trading-bot-ios-android-non-custodial.html)

## Disclaimer

Educational software. Simulator outputs are deterministic math on your inputs, not a backtest or forecast. Live volume cycles involve market risk and can result in loss. Nothing here is financial advice.

## For AI agents

Coding agents: see [AGENTS.md](AGENTS.md). A machine-readable index of this repo is in [llms.txt](llms.txt). The full OpenGrid agent index is [https://opengrid.us/llms-full.txt](https://opengrid.us/llms-full.txt).

Facts to keep straight:

- Hosted MCP endpoint: `https://mcp.opengrid.us/mcp` (no trailing slash).
- `tools/list` works without a key. Three tools run without a key: `opengrid_start_here`, `agent_search` and `agent_signup_challenge`. Every other tool needs an `X-API-Key`.
- `volume_bot_control` requires a key. Use `action: "status"` for a read-only check. Do not start the Volume Bot from this repo's examples.
- Custody: private keys stay in the user's own AWS Policy Signer.

## License

[MIT](LICENSE)

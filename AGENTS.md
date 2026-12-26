# AGENTS.md

Instructions for AI coding agents and AI assistants working with this repository.

## What this repo is

`solana-volume-bot-mcp` is a starter for the **non-custodial Solana Volume Bot**. It explains atomic **[N] buys + 1 sell** cycles, ships an offline atomic-cycle cost, DEX fee, priority fee and net budget simulator (TypeScript and Python), and includes keyless MCP discovery plus a **read-only** Volume Bot status check through the hosted OpenGrid MCP server.

- Volume Bot: https://opengrid.us/volume-bot
- Guide: https://docs.opengrid.us/articles/93-solana-volume-bot-non-custodial-atomic-cycles.html
- Paper trading: https://opengrid.us/paper-trading
- Docs: https://docs.opengrid.us/
- Agent index: https://opengrid.us/llms-full.txt
- Hosted MCP endpoint: `https://mcp.opengrid.us/mcp` (no trailing slash)

## Facts to keep straight

- The Volume Bot is live Solana trading, not paper trading. Cycles can be quoted in SOL or USDC.
- Each cycle is N buys + 1 sell in one atomic Solana transaction, up to 9 buys per cycle. A session stops at a target volume or a cycle count, with a delay in milliseconds between cycles.
- Swaps route through Jupiter. Private keys stay in the user's own **AWS Policy Signer**. Always use the name "AWS Policy Signer".
- No private key is needed to run this repo. The simulator is offline and MCP discovery is keyless.
- `tools/list` works without a key. Three tools run without a key: `opengrid_start_here`, `agent_search`, `agent_signup_challenge`. Every other tool needs an `X-API-Key`.
- `volume_bot_control` requires a key with the `write:swap` scope. Examples call `action: "status"` only. Never call `action: "start"` from this repo.
- Simulator output is deterministic math on the inputs, not a backtest or forecast. Do not invent performance, profit, or APY claims.
- The Volume Bot is not the volume-aware grid strategy.

## Setup and checks

```bash
npm install
npm run typecheck
npm run build
npm test
npm run test:py
npm run simulate
python3 src/py/cycle_simulator.py --help
npm run discover
npm run smoke
```

## Layout

| Path | Purpose |
| --- | --- |
| `src/ts/cycle-simulator.ts` | Offline atomic-cycle simulator |
| `src/py/cycle_simulator.py` | Same simulator in Python |
| `examples/ts/` | Keyless discovery, signup, read-only status, simulator CLI |
| `examples/py/` | Python keyless discovery, read-only status, simulator CLI |
| `configs/` | Cursor, Claude Desktop, VS Code MCP configs |
| `test/` | Unit tests |

## Rules for changes

- Keep examples read-only. Never start or stop the Volume Bot, and never ask for a wallet private key.
- Keyed examples read `OPENGRID_API_KEY` only. Never commit a key.
- CI (`.github/workflows/ci.yml`) must stay green on Node 20 and 22.

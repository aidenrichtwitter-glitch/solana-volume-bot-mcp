#!/usr/bin/env bash
# 10-second keyless quickstart for the hosted OpenGrid MCP server.
# Read-only discovery only. This script never starts the Volume Bot.
set -euo pipefail
MCP="${OPENGRID_MCP_URL:-https://mcp.opengrid.us/mcp}"
H=(-H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -H 'User-Agent: OpenGridAgent/1.0')

# Print a short preview while consuming the rest of the response,
# so curl does not fail when it is still writing.
preview() {
  head -c 600
  cat > /dev/null
}

echo "# 1. initialize"
curl -sS -X POST "$MCP" "${H[@]}" \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"quickstart","version":"0.1.0"}}}'
echo

echo "# 2. tools/list (no key)"
curl -sS -X POST "$MCP" "${H[@]}" -d '{"jsonrpc":"2.0","id":2,"method":"tools/list"}' | preview
echo

echo "# 3. opengrid_start_here (no key)"
curl -sS -X POST "$MCP" "${H[@]}" \
  -d '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"opengrid_start_here","arguments":{}}}' | preview
echo

echo "# 4. agent_search q=solana volume bot (no key)"
curl -sS -X POST "$MCP" "${H[@]}" \
  -d '{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"agent_search","arguments":{"q":"solana volume bot"}}}' | preview
echo

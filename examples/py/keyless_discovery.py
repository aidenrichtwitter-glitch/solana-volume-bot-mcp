#!/usr/bin/env python3
"""01 - Keyless MCP discovery (Python, standard library only).

Calls initialize, tools/list, opengrid_start_here and agent_search. No API key is required.

    python3 examples/py/keyless_discovery.py
"""

import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "src", "py"))
from opengrid_client import OpenGridClient  # noqa: E402

KEYLESS = ["opengrid_start_here", "agent_search", "agent_signup_challenge"]


def main() -> int:
    client = OpenGridClient(api_key="")
    init = client.initialize("solana-volume-bot-mcp/py-keyless-discovery")
    print("MCP endpoint:", client.mcp_url)
    print("Server:", json.dumps(init.get("serverInfo")))

    tools = client.list_tools()
    names = [t.get("name") for t in tools]
    print("tools/list (no key): {} tools".format(len(tools)))
    print("Keyless tools: " + ", ".join(n for n in KEYLESS if n in names))
    print("volume_bot_control listed: " + ("yes (requires X-API-Key)" if "volume_bot_control" in names else "no"))

    err, data, text = client.call_tool("opengrid_start_here")
    print("\n=== opengrid_start_here (keyless) ===")
    print((text if isinstance(data, str) else json.dumps(data, indent=2))[:1200])
    if err:
        return 1

    err, data, text = client.call_tool("agent_search", {"q": "solana volume bot"})
    print('\n=== agent_search q="solana volume bot" (keyless) ===')
    print((text if isinstance(data, str) else json.dumps(data, indent=2))[:1200])
    if err:
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

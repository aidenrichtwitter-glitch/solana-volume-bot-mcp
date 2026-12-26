#!/usr/bin/env python3
"""03 - Solana Volume Bot status, read-only (requires OPENGRID_API_KEY).

Calls volume_bot_control with action "status" only. Never starts or stops the bot.
Any other action passed on the command line is rejected.

    python3 examples/py/volume_bot_status.py
"""

import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "src", "py"))
from opengrid_client import OpenGridClient, expect_ok, require_api_key  # noqa: E402

STATUS_ACTION = "status"


def main() -> int:
    requested = [a for a in sys.argv[1:] if not a.startswith("-")]
    if any(a.lower() != "status" for a in requested):
        sys.stderr.write('This example is read-only. It only calls volume_bot_control with action "status".\n')
        return 2

    client = OpenGridClient()
    require_api_key(client)
    client.initialize("solana-volume-bot-mcp/py-volume-bot-status")
    err, data, _ = client.call_tool("volume_bot_control", {"action": STATUS_ACTION})
    expect_ok("volume_bot_control action=status (read-only)", err, data)
    print("\nVolume Bot status check OK. Nothing was started or stopped.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

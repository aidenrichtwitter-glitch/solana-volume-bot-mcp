"""Stdlib-only client for the hosted OpenGrid MCP server and Agent API.

Uses urllib and sends a User-Agent of OpenGridAgent/1.0 (the Agent API contract
notes that the default urllib User-Agent can receive HTTP 403 otherwise).

The API key is read only from the OPENGRID_API_KEY environment variable.
"""

from __future__ import annotations

import hashlib
import json
import os
import sys
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

DEFAULT_MCP_URL = "https://mcp.opengrid.us/mcp"
DEFAULT_API_BASE = "https://opengrid.us"
PROTOCOL_VERSION = "2025-03-26"
USER_AGENT = "OpenGridAgent/1.0 (solana-volume-bot-mcp/0.1.0)"


class OpenGridError(RuntimeError):
    pass


def parse_mcp_body(raw: str, content_type: str = "") -> List[Dict[str, Any]]:
    text = raw.strip()
    if not text:
        return []
    if "text/event-stream" in content_type or text.startswith(("event:", "data:")):
        out: List[Dict[str, Any]] = []
        for line in text.splitlines():
            if line.startswith("data:"):
                payload = line[5:].strip()
                if payload and payload != "[DONE]":
                    out.append(json.loads(payload))
        return out
    parsed = json.loads(text)
    return parsed if isinstance(parsed, list) else [parsed]


class OpenGridClient:
    def __init__(
        self,
        mcp_url: Optional[str] = None,
        api_base: Optional[str] = None,
        api_key: Optional[str] = None,
        timeout: float = 180.0,
    ) -> None:
        self.mcp_url = mcp_url or os.environ.get("OPENGRID_MCP_URL") or DEFAULT_MCP_URL
        self.api_base = (api_base or os.environ.get("OPENGRID_BASE_URL") or DEFAULT_API_BASE).rstrip("/")
        self.api_key = (api_key if api_key is not None else os.environ.get("OPENGRID_API_KEY", "")).strip()
        self.timeout = timeout
        self.session_id: Optional[str] = None
        self._next_id = 1

    @property
    def has_api_key(self) -> bool:
        return bool(self.api_key)

    def _send(
        self,
        method: str,
        url: str,
        payload: Optional[Dict[str, Any]] = None,
        extra_headers: Optional[Dict[str, str]] = None,
    ) -> Tuple[int, str, Dict[str, str]]:
        headers = {"Accept": "application/json, text/event-stream", "User-Agent": USER_AGENT}
        if self.api_key:
            headers["X-API-Key"] = self.api_key
        if extra_headers:
            headers.update(extra_headers)
        data = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                return resp.status, resp.read().decode("utf-8", "replace"), {k.lower(): v for k, v in resp.headers.items()}
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read().decode("utf-8", "replace"), {k.lower(): v for k, v in exc.headers.items()}
        except urllib.error.URLError as exc:
            raise OpenGridError("Network error calling {}: {}".format(url, exc.reason)) from exc

    def request(self, method: str, params: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        rid = self._next_id
        self._next_id += 1
        extra = {"mcp-session-id": self.session_id} if self.session_id else {}
        status, raw, headers = self._send(
            "POST",
            self.mcp_url,
            {"jsonrpc": "2.0", "id": rid, "method": method, "params": params or {}},
            extra,
        )
        if headers.get("mcp-session-id"):
            self.session_id = headers["mcp-session-id"]
        try:
            frames = parse_mcp_body(raw, headers.get("content-type", ""))
        except ValueError as exc:
            raise OpenGridError("HTTP {}: non-JSON MCP response: {}".format(status, raw[:200])) from exc
        if not frames:
            raise OpenGridError("HTTP {}: empty MCP response for {}".format(status, method))
        frame = next((f for f in frames if f.get("id") == rid), frames[0])
        if "error" in frame:
            raise OpenGridError("MCP error: {}".format(frame["error"]))
        return frame

    def initialize(self, name: str = "solana-volume-bot-mcp-python") -> Dict[str, Any]:
        return self.request(
            "initialize",
            {"protocolVersion": PROTOCOL_VERSION, "capabilities": {}, "clientInfo": {"name": name, "version": "0.1.0"}},
        )["result"]

    def list_tools(self) -> List[Dict[str, Any]]:
        return self.request("tools/list")["result"].get("tools", [])

    def call_tool(self, name: str, arguments: Optional[Dict[str, Any]] = None, retries: int = 4) -> Tuple[bool, Any, str]:
        """Returns (is_error, parsed_data_or_text, raw_text).

        Retries the same call a few times when the server reports a transient upstream
        "busy ... retry" condition (for example the public Solana devnet RPC being busy).
        """
        import time

        for attempt in range(retries + 1):
            is_error, data, text = self._call_tool_once(name, arguments)
            transient = is_error and "busy" in text.lower() and "retry" in text.lower()
            if not transient or attempt >= retries:
                return is_error, data, text
            sys.stderr.write("({}: upstream busy, retrying in 10s, attempt {}/{})\n".format(name, attempt + 1, retries))
            time.sleep(10)
        return is_error, data, text  # pragma: no cover

    def _call_tool_once(self, name: str, arguments: Optional[Dict[str, Any]] = None) -> Tuple[bool, Any, str]:
        result = self.request("tools/call", {"name": name, "arguments": arguments or {}}).get("result", {})
        text = "\n".join(c.get("text", "") for c in result.get("content", []))
        try:
            data: Any = json.loads(text)
        except ValueError:
            data = text
        return bool(result.get("isError")), data, text

    def rest(self, method: str, path: str, body: Optional[Dict[str, Any]] = None) -> Tuple[int, Any]:
        status, raw, _ = self._send(method, self.api_base + path, body)
        try:
            return status, json.loads(raw)
        except ValueError:
            return status, raw


def solve_pow(prefix: str, difficulty: int, max_iterations: int = 20_000_000) -> str:
    """Find a nonce where sha256(prefix + ":" + nonce) starts with the given number of zeros."""
    target = "0" * int(difficulty)
    for n in range(max_iterations):
        nonce = str(n)
        if hashlib.sha256("{}:{}".format(prefix, nonce).encode("utf-8")).hexdigest().startswith(target):
            return nonce
    raise OpenGridError("Could not solve proof-of-work challenge")


def require_api_key(client: OpenGridClient) -> None:
    if not client.has_api_key:
        sys.stderr.write(
            "OPENGRID_API_KEY is not set. Run signup.py (or create a key in OpenGrid Settings -> Agent API keys), then:\n"
            "  export OPENGRID_API_KEY=ogk_live_...\n"
        )
        sys.exit(2)


def print_json(label: str, value: Any) -> None:
    print("\n=== {} ===".format(label))
    print(value if isinstance(value, str) else json.dumps(value, indent=2))


def expect_ok(label: str, is_error: bool, data: Any) -> Any:
    print_json(label, data)
    if is_error:
        sys.stderr.write(label + " failed.\n")
        sys.exit(1)
    return data

#!/usr/bin/env python3
"""
NEXUS CLI & MCP Server (stdio JSON-RPC 2.0)
Allows AGY, OpenCode, Claude Code, and Hermes to control NEXUS headlessly
without opening a browser or taking screenshots.

Env vars:
  NEXUS_URL       Base URL of your Nexus instance (default: https://new-nexus.onrender.com)
  NEXUS_CLI_TOKEN Secret token matching NEXUS_CLI_TOKEN on the Nexus server
"""
import base64
import json
import os
import sys
import time
import urllib.error
import urllib.request

NEXUS_URL = os.environ.get("NEXUS_URL", "https://new-nexus.onrender.com").rstrip("/")
NEXUS_CLI_TOKEN = os.environ.get("NEXUS_CLI_TOKEN", "").strip()

TOOLS = [
    {
        "name": "nexus_status",
        "description": "Check Nexus server health, synced provider counts, and available image/video models.",
        "inputSchema": {"type": "object", "properties": {}, "required": []},
    },
    {
        "name": "nexus_sync_providers",
        "description": "Upload a Nexus providers backup JSON file (e.g. nexus-ai-providers-*.json) to the Nexus server without using a browser.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "json_path": {"type": "string", "description": "Absolute path to the providers JSON file"},
            },
            "required": ["json_path"],
        },
    },
    {
        "name": "nexus_generate_media",
        "description": "Generate an image or video via Nexus ZeroGPU/HF Spaces (z-image-turbo, flux2-klein-4b, ltx-video-distilled, flux-schnell, flux-dev) and save it locally.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "prompt": {"type": "string", "description": "Text prompt"},
                "model": {
                    "type": "string",
                    "description": "Model preset: z-image-turbo, flux2-klein-4b, ltx-video-distilled, flux-schnell, flux-dev",
                    "default": "z-image-turbo",
                },
                "width": {"type": "integer", "default": 1024},
                "height": {"type": "integer", "default": 1024},
                "save_path": {"type": "string", "description": "Optional output file path"},
            },
            "required": ["prompt"],
        },
    },
    {
        "name": "nexus_search",
        "description": "Run a fast web search through Nexus (/api/cli/search).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "query": {"type": "string"},
                "max_results": {"type": "integer", "default": 8},
            },
            "required": ["query"],
        },
    },
    {
        "name": "nexus_chat",
        "description": "Send a prompt to Nexus AI chat (/api/cli/chat).",
        "inputSchema": {
            "type": "object",
            "properties": {
                "prompt": {"type": "string"},
                "system_prompt": {"type": "string", "default": ""},
            },
            "required": ["prompt"],
        },
    },
    {
        "name": "nexus_settings",
        "description": "Get or update AI Assistant toggles (webSearch, commander, tutor, scholar, coder, etc.) via /api/cli/settings.",
        "inputSchema": {
            "type": "object",
            "properties": {
                "action": {"type": "string", "enum": ["get", "set"], "default": "get"},
                "settings": {"type": "object", "description": "Toggle key-value pairs when action=set"},
            },
            "required": [],
        },
    },
    {
        "name": "nexus_jarvis",
        "description": "Ask JARVIS / Nexus AI Answer engine (/api/cli/jarvis) and log to synced activity.",
        "inputSchema": {
            "type": "object",
            "properties": {"query": {"type": "string"}},
            "required": ["query"],
        },
    },
]


def api_request(method: str, path: str, body: dict | None = None, timeout: int = 60) -> dict:
    if not NEXUS_CLI_TOKEN:
        raise RuntimeError("NEXUS_CLI_TOKEN environment variable is not set.")
    url = f"{NEXUS_URL}{path}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {
        "Authorization": f"Bearer {NEXUS_CLI_TOKEN}",
        "Content-Type": "application/json",
        "User-Agent": "nexus-mcp/1.0",
    }
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        err_body = e.read().decode("utf-8", errors="ignore")
        raise RuntimeError(f"HTTP {e.code}: {err_body}")


def handle_tool_call(name: str, args: dict) -> str:
    if name == "nexus_status":
        res = api_request("GET", "/api/cli/status", timeout=20)
        return json.dumps(res, indent=2)

    if name == "nexus_sync_providers":
        p = os.path.expanduser(args["json_path"])
        with open(p, "r", encoding="utf-8") as f:
            payload = json.load(f)
        res = api_request("POST", "/api/cli/providers", payload, timeout=30)
        return json.dumps(res, indent=2)

    if name == "nexus_generate_media":
        res = api_request(
            "POST",
            "/api/cli/generate",
            {
                "prompt": args["prompt"],
                "model": args.get("model", "z-image-turbo"),
                "width": args.get("width", 1024),
                "height": args.get("height", 1024),
            },
            timeout=160,
        )
        data_url = res.get("dataUrl") or res.get("image") or ""
        if data_url.startswith("data:") and ";base64," in data_url:
            header, b64 = data_url.split(";base64,", 1)
            mime = header[5:]
            ext = "mp4" if "mp4" in mime else "webm" if "webm" in mime else "jpg" if "jpeg" in mime else "png"
            out_path = args.get("save_path") or os.path.expanduser(
                f"~/storage/pictures/nexus_{args.get('model', 'gen')}_{int(time.time())}.{ext}"
            )
            os.makedirs(os.path.dirname(out_path), exist_ok=True)
            with open(out_path, "wb") as f:
                f.write(base64.b64decode(b64))
            return json.dumps({"ok": True, "saved_to": out_path, "mime": mime}, indent=2)
        return json.dumps(res, indent=2)

    if name == "nexus_search":
        res = api_request(
            "POST",
            "/api/cli/search",
            {"query": args["query"], "maxResults": args.get("max_results", 8)},
            timeout=35,
        )
        return json.dumps(res, indent=2)[:12000]

    if name == "nexus_chat":
        res = api_request(
            "POST",
            "/api/cli/chat",
            {"prompt": args["prompt"], "systemPrompt": args.get("system_prompt", "")},
            timeout=65,
        )
        return json.dumps(res, indent=2)

    if name == "nexus_settings":
        if args.get("action") == "set":
            res = api_request("POST", "/api/cli/settings", args.get("settings") or {}, timeout=20)
        else:
            res = api_request("GET", "/api/cli/settings", timeout=20)
        return json.dumps(res, indent=2)

    if name == "nexus_jarvis":
        res = api_request("POST", "/api/cli/jarvis", {"query": args["query"]}, timeout=65)
        return json.dumps(res, indent=2)

    raise ValueError(f"Unknown tool: {name}")


def send(msg: dict) -> None:
    sys.stdout.write(json.dumps(msg) + "\n")
    sys.stdout.flush()


def main() -> None:
    for raw in sys.stdin:
        line = raw.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except json.JSONDecodeError:
            continue
        req_id = req.get("id")
        method = req.get("method", "")

        if method == "initialize":
            send({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "protocolVersion": "2024-11-05",
                    "capabilities": {"tools": {}},
                    "serverInfo": {"name": "nexus-mcp", "version": "1.0.0"},
                },
            })
        elif method == "notifications/initialized":
            continue
        elif method == "tools/list":
            send({"jsonrpc": "2.0", "id": req_id, "result": {"tools": TOOLS}})
        elif method == "tools/call":
            params = req.get("params", {})
            try:
                text = handle_tool_call(params.get("name", ""), params.get("arguments", {}))
                send({"jsonrpc": "2.0", "id": req_id, "result": {"content": [{"type": "text", "text": text}]}})
            except Exception as exc:
                send({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {"content": [{"type": "text", "text": f"Error: {exc}"}], "isError": True},
                })
        elif req_id is not None:
            send({"jsonrpc": "2.0", "id": req_id, "error": {"code": -32601, "message": f"Method not found: {method}"}})


if __name__ == "__main__":
    main()

"""Validate the built checkout using its own interpreter and its actual MCP server."""

import asyncio
from importlib.metadata import version
from importlib.util import find_spec
import json
import os
import subprocess
import sys
from pathlib import Path

from computer_use.interaction.read.accessibility import _ax_read  # noqa: F401
from computer_use.paths import native_driver
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


def has_module(name):
    try:
        return find_spec(name) is not None
    except ModuleNotFoundError as error:
        if not name.startswith(error.name + "."):
            raise
        return False


def capabilities():
    compile = has_module("computer_use_agent.compile.compiler")
    decisions = has_module("computer_use.decisions.backend")
    if compile:
        from computer_use_agent.compile.compiler import Compiler  # noqa: F401
        import openpyxl  # noqa: F401
    if decisions:
        from computer_use.decisions.backend import DecisionsConfig  # noqa: F401
        import httpx  # noqa: F401
    return {"compile": compile, "decisions": decisions}


async def main():
    checkout = Path.cwd()
    available = capabilities()
    launcher = ["-I", str(Path(__file__).with_name("runtime.py"))]
    status = json.loads(subprocess.check_output([sys.executable, *launcher, "permissions", str(checkout)], timeout=10))
    if sys.platform == "win32":
        # Installing the SDK can finish in session zero or on a locked desktop.
        if status.get("platform") != "windows" or not isinstance(status.get("ready"), bool):
            raise RuntimeError("The Windows driver did not report its desktop session")
        expected = Path(native_driver()["command"]).resolve()
    else:
        expected = Path(status["executable"]).resolve()
        if expected.match("*.app/Contents/MacOS/*"):
            raise RuntimeError(f"The permission probe launched the bundled app: {expected}")
    if not expected.is_relative_to(checkout) or not expected.is_file():
        raise RuntimeError(f"The permission probe could not verify a driver from this checkout: {expected}")
    server = StdioServerParameters(command=sys.executable, args=[*launcher, "serve", str(checkout)], env=dict(os.environ))
    async with stdio_client(server) as (reader, writer), ClientSession(reader, writer) as session:
        await session.initialize()
        catalog = (await session.list_tools()).tools
        names = {"computer_use", "computer_use_reset"}
        tools = [tool.model_dump(by_alias=True, exclude_none=True) for tool in catalog if tool.name in names]
        if {tool["name"] for tool in tools} != names:
            raise RuntimeError("The selected branch must provide computer_use and computer_use_reset")
        # Check the worker's own resolution. A tools/list handshake never starts it.
        result = await session.call_tool("computer_use", {
            "code": "from computer_use.paths import native_driver\nprint(native_driver()['command'])",
        })
        if result.isError or len(result.content) != 1 or result.content[0].type != "text":
            raise RuntimeError("The MCP worker could not resolve its native driver")
        driver = Path(result.content[0].text.strip()).resolve()
        if driver != expected:
            raise RuntimeError(f"The MCP worker selected {driver}, but the DSH permission check uses {expected}")
        print(json.dumps({
            "tools": tools, "driver": str(driver), "capabilities": available, "version": version("openjiuwen-computeruse"),
        }))


if __name__ == "__main__":
    asyncio.run(asyncio.wait_for(main(), timeout=40))

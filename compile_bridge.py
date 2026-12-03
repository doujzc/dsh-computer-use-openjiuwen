"""Run the installed SDK compiler with the current DSH model and desktop session."""
import asyncio
import json
import sys
from pathlib import Path
from types import SimpleNamespace

from computer_use_agent.compile.compiler import Compiler


def exchange(kind, value):
    print(json.dumps({kind: value}), flush=True)
    reply = json.loads(input())
    if "error" in reply:
        raise RuntimeError(reply["error"])
    return reply["value"]


class ConversationModel:
    async def invoke(self, messages, **kwargs):
        return SimpleNamespace(content=exchange("model", messages))


async def desktop(title, code):
    raw = exchange("desktop", {"title": title, "code": code})
    return SimpleNamespace(success=not raw.get("isError"), data=tool_data(raw))


def tool_data(raw):
    return {"mcp_result": raw, "execution_progress": raw.get("_meta", {}).get("computer-use", {}).get("progress", {}),
            "content": "\n".join(b["text"] for b in raw.get("content", []) if b["type"] == "text")}


async def main():
    req = json.loads(input())
    compiler = Compiler(Path(sys.argv[1]), desktop, lambda *_: None)
    if req["op"] == "list":
        return compiler.catalog() or []
    if req["op"] == "run":
        draft = compiler.library.lookup_draft(req["program_id"]) if req.get("version") is None else None
        identity = draft[0].definition["id"] if draft else req["program_id"]
        if identity in req.get("disabled", []) or identity.split(".")[0] in req.get("packages", []):
            raise ValueError("This compiled method is disabled")
        return await compiler.run(req["program_id"], req["parameters"], version=req.get("version"))
    source = req.get("source")
    if source:
        task = compiler.begin(source["id"], req["session"], source["query"])
        for call in source["calls"]:
            compiler.record(task, call["args"], tool_data(call["raw"]))
        compiler.finish(task, {"result_type": "answer", "output": source["answer"]})
    return await compiler.compile_task(ConversationModel(), conversation_id=req["session"],
                                       instruction=req.get("instruction"), program_id=req.get("program_id"))


try:
    print(json.dumps({"result": asyncio.run(main())}), flush=True)
except Exception as exc:
    print(json.dumps({"error": str(exc)}), flush=True)

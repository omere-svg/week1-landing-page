import json
import re
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional

from key import OPENAI_API_KEY
from openai import OpenAI

TOKEN_REGEX = re.compile(r"\w+|[^\s\w]+", re.UNICODE)


def get_openai_client() -> OpenAI:
    if not OPENAI_API_KEY:
        raise RuntimeError("OPENAI_API_KEY must be set in key.py.")
    return OpenAI(api_key=OPENAI_API_KEY)


def write_file_tool(arguments: Dict[str, Any]) -> str:
    path = Path(arguments["path"])
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(arguments["content"], encoding="utf-8")
    return f"Wrote file: {path}"


def make_dir_tool(arguments: Dict[str, Any]) -> str:
    path = Path(arguments["path"])
    path.mkdir(parents=True, exist_ok=True)
    return f"Created directory: {path}"


def read_file_tool(arguments: Dict[str, Any]) -> str:
    path = Path(arguments["path"])
    if not path.exists():
        return f"File not found: {path}"
    if not path.is_file():
        return f"Not a file: {path}"
    return path.read_text(encoding="utf-8")


def list_files_tool(arguments: Dict[str, Any]) -> str:
    base = Path(arguments.get("path", "."))
    if not base.exists():
        return f"Path not found: {base}"
    items = []
    for p in sorted(base.rglob("*")):
        if ".git" in p.parts or "node_modules" in p.parts or "__pycache__" in p.parts:
            continue
        items.append(str(p))
    return "\n".join(items) if items else f"No files found under {base}"


TOOL_DEFINITIONS = [
    {
        "type": "function",
        "function": {
            "name": "write_file",
            "description": "Write text content to a file. Creates parent folders automatically.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Relative or absolute file path."},
                    "content": {"type": "string", "description": "Full text content to write into the file."},
                },
                "required": ["path", "content"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "make_dir",
            "description": "Create a directory, including parent directories.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Directory path to create."},
                },
                "required": ["path"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "read_file",
            "description": "Read a text file from disk.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "File path to read."},
                },
                "required": ["path"],
                "additionalProperties": False,
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "list_files",
            "description": "List files and folders under a path. Skips node_modules and .git.",
            "parameters": {
                "type": "object",
                "properties": {
                    "path": {"type": "string", "description": "Folder path to list. Defaults to current folder."},
                },
                "additionalProperties": False,
            },
        },
    },
]

TOOL_FUNCTIONS = {
    "write_file": write_file_tool,
    "make_dir": make_dir_tool,
    "read_file": read_file_tool,
    "list_files": list_files_tool,
}


class LLMHarness:
    def __init__(
        self,
        model: str = "gpt-4o",
        max_iterations: int = 30,
        temperature: float = 0.2,
        max_context_tokens: int = 8000,
    ):
        self.client = get_openai_client()
        self.model = model
        self.max_iterations = max_iterations
        self.temperature = temperature
        self.max_context_tokens = max_context_tokens
        self.memory: List[Dict[str, Any]] = []
        self.compaction_count: int = 0
        self.run_log: Dict[str, Any] = {}

    def _estimate_token_count(self, text: str) -> int:
        if not text:
            return 0
        return max(1, len(TOKEN_REGEX.findall(text)))

    def _system_prompt(self) -> str:
        return (
            "You are an agentic coding assistant running inside a local project folder. "
            "You can create folders, write files, read files, and list files using tools. "
            "When the user asks you to build a project or create files, actually use the tools. "
            "Do not only explain what to do. Write every required file to disk. "
            "Use relative paths like package.json, server.js, public/index.html. "
            "After writing files, call list_files and then give a concise final answer with run instructions."
        )

    def _build_memory_entry(
        self,
        role: str,
        content: str,
        name: Optional[str] = None,
        tool_call_id: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        entry: Dict[str, Any] = {
            "role": role,
            "content": content or "",
            "metadata": {
                "created_at": datetime.utcnow().isoformat() + "Z",
                "token_count": self._estimate_token_count(content),
                **(metadata or {}),
            },
        }
        if name:
            entry["name"] = name
        if tool_call_id:
            entry["tool_call_id"] = tool_call_id
        return entry

    def _append_memory(
        self,
        role: str,
        content: str,
        name: Optional[str] = None,
        tool_call_id: Optional[str] = None,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        self.memory.append(
            self._build_memory_entry(role, content, name=name, tool_call_id=tool_call_id, metadata=metadata)
        )

    def _total_context_tokens(self) -> int:
        return self._estimate_token_count(self._system_prompt()) + sum(
            entry["metadata"]["token_count"] for entry in self.memory
        )

    def _build_messages(self) -> List[Dict[str, Any]]:
        messages: List[Dict[str, Any]] = [{"role": "system", "content": self._system_prompt()}]
        for message in self.memory:
            role = message["role"]
            if role == "tool":
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": message["tool_call_id"],
                        "name": message.get("name", "unknown"),
                        "content": message.get("content", ""),
                    }
                )
            else:
                item: Dict[str, Any] = {"role": role, "content": message.get("content", "")}
                if "tool_calls" in message:
                    item["tool_calls"] = message["tool_calls"]
                messages.append(item)
        return messages

    def _message_to_dict(self, message: Any) -> Dict[str, Any]:
        if hasattr(message, "model_dump"):
            return message.model_dump(exclude_none=True)
        if isinstance(message, dict):
            return message
        return {"role": "assistant", "content": getattr(message, "content", "") or ""}

    def _get_message_text(self, message: Any) -> str:
        if isinstance(message, dict):
            return message.get("content", "") or ""
        return getattr(message, "content", "") or ""

    def _call_model(self, messages: List[Dict[str, Any]], include_tools: bool = True, max_tokens: int = 2500):
        args: Dict[str, Any] = {
            "model": self.model,
            "messages": messages,
            "temperature": self.temperature,
            "max_tokens": max_tokens,
        }
        if include_tools:
            args["tools"] = TOOL_DEFINITIONS
            args["tool_choice"] = "auto"

        estimated_input_tokens = sum(self._estimate_token_count(str(m.get("content", ""))) for m in messages)
        response = self.client.chat.completions.create(**args)

        usage_total_tokens = None
        try:
            usage = getattr(response, "usage", None)
            if usage:
                usage_total_tokens = getattr(usage, "total_tokens", None)
        except Exception:
            pass

        call_info = {
            "estimated_input_tokens": estimated_input_tokens,
            "requested_max_tokens": max_tokens,
            "usage_total_tokens": usage_total_tokens,
        }
        return response, call_info

    def _execute_tool_calls(self, assistant_message: Any) -> int:
        tool_calls = getattr(assistant_message, "tool_calls", None) or []
        if not tool_calls:
            return 0

        assistant_dict = self._message_to_dict(assistant_message)
        self.memory.append(
            {
                "role": "assistant",
                "content": assistant_dict.get("content") or "",
                "tool_calls": assistant_dict.get("tool_calls", []),
                "metadata": {
                    "created_at": datetime.utcnow().isoformat() + "Z",
                    "token_count": self._estimate_token_count(assistant_dict.get("content") or ""),
                    "source": "assistant_tool_calls",
                },
            }
        )

        count = 0
        for tool_call in tool_calls:
            function_obj = tool_call.function
            tool_name = function_obj.name
            try:
                args = json.loads(function_obj.arguments or "{}")
            except json.JSONDecodeError:
                args = {}

            tool_fn = TOOL_FUNCTIONS.get(tool_name)
            if tool_fn is None:
                result = f"Tool '{tool_name}' is not available."
            else:
                try:
                    result = tool_fn(args)
                except Exception as exc:
                    result = f"Tool '{tool_name}' failed: {exc}"

            self._append_memory(
                "tool",
                str(result),
                name=tool_name,
                tool_call_id=tool_call.id,
                metadata={"source": "tool_result", "tool_name": tool_name},
            )
            count += 1
        return count

    def run(self, user_message: str) -> str:
        self.memory = []
        self.run_log = {"calls": [], "tool_calls": 0, "trajectories": 1}
        self._append_memory("user", user_message, metadata={"source": "user_request"})

        try:
            for step in range(self.max_iterations):
                response, call_info = self._call_model(self._build_messages(), include_tools=True)
                self.run_log["calls"].append({"phase": f"step_{step + 1}", **call_info})
                assistant_message = response.choices[0].message
                tool_count = self._execute_tool_calls(assistant_message)
                self.run_log["tool_calls"] += tool_count

                if tool_count == 0:
                    assistant_response = self._get_message_text(assistant_message).strip()
                    self._append_memory("assistant", assistant_response, metadata={"source": "assistant_final"})
                    return assistant_response

            final_response, final_call_info = self._call_model(self._build_messages(), include_tools=False)
            self.run_log["calls"].append({"phase": "forced_final", **final_call_info})
            assistant_response = self._get_message_text(final_response.choices[0].message).strip()
            self._append_memory("assistant", assistant_response, metadata={"source": "assistant_forced_final"})
            return assistant_response
        except Exception as exc:
            return f"Error: {exc}"


def main() -> None:
    user_input = input("Enter your request: ").strip()
    harness = LLMHarness()
    result = harness.run(user_input)

    print("\n=== Result ===")
    print(result)

    try:
        print("\n=== Context Stats ===")
        print(f"Total context tokens approx: {harness._total_context_tokens()}")
        print(f"Max allowed context tokens: {harness.max_context_tokens}")
        print(f"Memory entries: {len(harness.memory)}")
    except Exception as exc:
        print(f"Could not compute context stats: {exc}")

    try:
        print("\n=== Run Log ===")
        calls = harness.run_log.get("calls", [])
        total_tokens_used = 0
        for idx, call in enumerate(calls, start=1):
            used = call.get("usage_total_tokens") or call.get("estimated_input_tokens") or 0
            total_tokens_used += used
            print(
                f"Call {idx}: phase={call.get('phase')} "
                f"estimated_input={call.get('estimated_input_tokens')} "
                f"usage_total={call.get('usage_total_tokens')} "
                f"requested_max={call.get('requested_max_tokens')}"
            )
        print(f"Tool calls executed: {harness.run_log.get('tool_calls', 0)}")
        print(f"Total tokens used approx: {total_tokens_used}")
    except Exception as exc:
        print(f"Could not print run log: {exc}")


if __name__ == "__main__":
    main()

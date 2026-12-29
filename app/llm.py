from __future__ import annotations

import json
import os
import re
from typing import Any

from .config import AppSettings, DEFAULT_SYSTEM_PROMPT, SCHEMA_INSTRUCTION
from .rag import RAGStore
from .tools import TOOL_SCHEMAS, execute_tool

REQUIRED_SCHEMA_KEYS = {
    "answer",
    "intent",
    "context_summary",
    "follow_up_questions",
    "confidence",
}


def extract_json_object(raw_text: str) -> dict[str, Any]:
    cleaned = raw_text.strip()
    fence = re.search(r"```(?:json)?\s*([\s\S]*?)\s*```", cleaned, flags=re.IGNORECASE)
    if fence:
        cleaned = fence.group(1).strip()
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start == -1 or end <= start:
            raise ValueError("No valid JSON object found in response.")
        parsed = json.loads(cleaned[start : end + 1])
    if not isinstance(parsed, dict):
        raise ValueError("Response must be a JSON object.")
    return parsed


def validate_structured_response(payload: dict[str, Any]) -> dict[str, Any]:
    missing = REQUIRED_SCHEMA_KEYS - set(payload.keys())
    if missing:
        raise ValueError(f"Missing required keys: {sorted(missing)}")
    for key in ("answer", "intent", "context_summary"):
        if not isinstance(payload[key], str) or not payload[key].strip():
            raise ValueError(f"'{key}' must be a non-empty string.")
    follow_ups = payload["follow_up_questions"]
    if not isinstance(follow_ups, list) or not all(isinstance(q, str) for q in follow_ups):
        raise ValueError("'follow_up_questions' must be a list of strings.")
    confidence = payload["confidence"]
    if isinstance(confidence, bool) or not isinstance(confidence, (int, float)) or not (0.0 <= float(confidence) <= 1.0):
        raise ValueError("'confidence' must be a number between 0.0 and 1.0.")
    return {
        "answer": payload["answer"].strip(),
        "intent": payload["intent"].strip(),
        "context_summary": payload["context_summary"].strip(),
        "follow_up_questions": [q.strip() for q in follow_ups[:3] if q.strip()],
        "confidence": round(float(confidence), 3),
    }


def trim_history(history: list[dict[str, str]], max_turns: int) -> list[dict[str, str]]:
    keep = max(0, (max(1, max_turns) - 1) * 2)
    if keep == 0:
        return []
    sliced = history[-keep:]
    if sliced and sliced[0].get("role") == "assistant":
        return sliced[1:]
    return sliced


class ChatbotEngine:
    def __init__(self, settings: AppSettings, rag_store: RAGStore) -> None:
        self.settings = settings
        self.rag_store = rag_store

    def _build_client(self, provider: str | None = None) -> tuple[Any, str, str]:
        from openai import OpenAI

        name, info = self.settings.resolve_provider(provider)
        api_key = os.getenv(info["api_key_env"], "").strip()
        if not api_key:
            raise EnvironmentError(f"Set {info['api_key_env']} in your environment or .env file.")
        headers = (
            {"HTTP-Referer": self.settings.app_url, "X-Title": self.settings.app_title}
            if name == "openrouter"
            else None
        )
        client = OpenAI(api_key=api_key, base_url=info["base_url"], default_headers=headers)
        model = self.settings.model or info["model"]
        return client, name, model

    def chat(
        self,
        message: str,
        history: list[dict[str, str]],
        system_prompt: str | None = None,
        provider: str | None = None,
        model: str | None = None,
        temperature: float = 0.4,
        max_tokens: int = 640,
        top_p: float = 0.95,
        max_history_turns: int = 10,
        rag_enabled: bool = True,
        rag_top_k: int = 3,
        enabled_tools: list[str] | None = None,
    ) -> dict[str, Any]:
        client, provider_name, default_model = self._build_client(provider)
        active_model = model or default_model

        citations = self.rag_store.search(message, top_k=rag_top_k) if rag_enabled else []
        rag_block = RAGStore.format_context(citations)

        system_parts = [system_prompt.strip() if system_prompt else DEFAULT_SYSTEM_PROMPT]
        if rag_block:
            system_parts.append(rag_block)
        system_parts.append(SCHEMA_INSTRUCTION)

        messages: list[dict[str, Any]] = [
            {"role": "system", "content": "\n\n".join(system_parts)},
            *trim_history(history, max_history_turns),
            {"role": "user", "content": message},
        ]

        allowed_tool_names = set(enabled_tools or [])
        active_tools = [t for t in TOOL_SCHEMAS if t["function"]["name"] in allowed_tool_names]
        tool_trace: list[dict[str, Any]] = []
        usage_totals = {"prompt_tokens": 0, "completion_tokens": 0, "total_tokens": 0}

        for _ in range(3):
            kwargs: dict[str, Any] = {
                "model": active_model,
                "messages": messages,
                "temperature": temperature,
                "max_tokens": max_tokens,
                "top_p": top_p,
            }
            if active_tools:
                kwargs["tools"] = active_tools
            else:
                kwargs["response_format"] = {"type": "json_object"}

            response = client.chat.completions.create(**kwargs)
            if response.usage:
                usage_totals["prompt_tokens"] += response.usage.prompt_tokens or 0
                usage_totals["completion_tokens"] += response.usage.completion_tokens or 0
                usage_totals["total_tokens"] += response.usage.total_tokens or 0

            choice_msg = response.choices[0].message
            if choice_msg.tool_calls:
                messages.append(
                    {
                        "role": "assistant",
                        "content": choice_msg.content or "",
                        "tool_calls": [
                            {
                                "id": tc.id,
                                "type": "function",
                                "function": {"name": tc.function.name, "arguments": tc.function.arguments},
                            }
                            for tc in choice_msg.tool_calls
                        ],
                    }
                )
                for tc in choice_msg.tool_calls:
                    try:
                        parsed_args = json.loads(tc.function.arguments or "{}")
                        trace = execute_tool(tc.function.name, parsed_args, self.rag_store)
                    except Exception as exc:
                        trace = {
                            "name": tc.function.name,
                            "arguments": {},
                            "result": json.dumps({"error": str(exc)}),
                            "duration_ms": 0.0,
                        }
                    tool_trace.append(trace)
                    messages.append(
                        {"role": "tool", "tool_call_id": tc.id, "content": trace["result"]}
                    )
                continue

            raw_content = choice_msg.content or ""
            structured = validate_structured_response(extract_json_object(raw_content))
            return {
                "structured": structured,
                "raw_json": json.dumps(structured, indent=2, ensure_ascii=False),
                "citations": citations,
                "tool_trace": tool_trace,
                "tokens": usage_totals,
                "provider": provider_name,
                "model": active_model,
            }

        raise RuntimeError("Exceeded maximum tool-calling iterations.")

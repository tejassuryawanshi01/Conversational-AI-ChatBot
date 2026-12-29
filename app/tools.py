from __future__ import annotations

import ast
import json
import math
import operator
import time
from datetime import datetime, timezone
from typing import Any, Callable

from .rag import RAGStore

_BINARY_OPS: dict[type[ast.operator], Callable[[float, float], float]] = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}

_UNARY_OPS: dict[type[ast.unaryop], Callable[[float], float]] = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}


def safe_calculate(expression: str) -> float:
    cleaned = expression.strip().replace("^", "**")
    if not cleaned or len(cleaned) > 200:
        raise ValueError("Expression must be between 1 and 200 characters.")
    tree = ast.parse(cleaned, mode="eval")

    def _eval(node: ast.AST) -> float:
        if isinstance(node, ast.Expression):
            return _eval(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
            return float(node.value)
        if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY_OPS:
            return _UNARY_OPS[type(node.op)](_eval(node.operand))
        if isinstance(node, ast.BinOp) and type(node.op) in _BINARY_OPS:
            left = _eval(node.left)
            right = _eval(node.right)
            if isinstance(node.op, (ast.Div, ast.Mod)) and right == 0:
                raise ValueError("Division by zero is not allowed.")
            if isinstance(node.op, ast.Pow) and abs(right) > 100:
                raise ValueError("Exponent exceeds safe limit.")
            return _BINARY_OPS[type(node.op)](left, right)
        raise ValueError(f"Unsupported syntax node: {type(node).__name__}")

    result = _eval(tree)
    if not math.isfinite(result):
        raise ValueError("Result is not finite.")
    return round(result, 9)


TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "calculate",
            "description": "Safely evaluate an arithmetic expression (+, -, *, /, %, ^, parentheses).",
            "parameters": {
                "type": "object",
                "properties": {"expression": {"type": "string"}},
                "required": ["expression"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_current_time",
            "description": "Return the current UTC ISO timestamp and weekday.",
            "parameters": {"type": "object", "properties": {}, "required": []},
        },
    },
    {
        "type": "function",
        "function": {
            "name": "search_knowledge_base",
            "description": "Search indexed RAG documents and return relevant snippets.",
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string"}},
                "required": ["query"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "analyze_text",
            "description": "Count characters, words, sentences, and estimated tokens in text.",
            "parameters": {
                "type": "object",
                "properties": {"text": {"type": "string"}},
                "required": ["text"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "validate_json",
            "description": "Validate a JSON string and return its top-level type, keys, or syntax error.",
            "parameters": {
                "type": "object",
                "properties": {"raw_json": {"type": "string"}},
                "required": ["raw_json"],
            },
        },
    },
]


def execute_tool(name: str, arguments: dict[str, Any], rag_store: RAGStore) -> dict[str, Any]:
    start = time.perf_counter()
    if name == "calculate":
        expr = str(arguments.get("expression", ""))
        output: Any = {"expression": expr, "result": safe_calculate(expr)}
    elif name == "get_current_time":
        now = datetime.now(timezone.utc)
        output = {"iso_utc": now.isoformat(), "weekday": now.strftime("%A")}
    elif name == "search_knowledge_base":
        query = str(arguments.get("query", ""))
        output = {"query": query, "matches": rag_store.search(query, top_k=3)}
    elif name == "analyze_text":
        text = str(arguments.get("text", ""))
        words = len(text.split()) if text.strip() else 0
        output = {
            "chars": len(text),
            "words": words,
            "estimated_tokens": max(1, (len(text) + 3) // 4) if text.strip() else 0,
        }
    elif name == "validate_json":
        raw = str(arguments.get("raw_json", ""))
        try:
            parsed = json.loads(raw)
            output = {
                "valid": True,
                "top_type": type(parsed).__name__,
                "keys": list(parsed.keys()) if isinstance(parsed, dict) else None,
            }
        except json.JSONDecodeError as exc:
            output = {"valid": False, "error": str(exc)}
    else:
        raise ValueError(f"Tool '{name}' is not allowlisted.")

    return {
        "name": name,
        "arguments": arguments,
        "result": json.dumps(output, ensure_ascii=False),
        "duration_ms": round((time.perf_counter() - start) * 1000, 2),
    }

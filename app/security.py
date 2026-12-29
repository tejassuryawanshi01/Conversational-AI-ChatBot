from __future__ import annotations

import re
import time
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from threading import Lock
from typing import Any

INJECTION_RULES: list[tuple[str, re.Pattern[str]]] = [
    (
        "instruction_override",
        re.compile(
            r"\b(ignore|disregard|forget|override)\s+(?:(?:all|any|previous|prior|above|your|the)\s+)*"
            r"(instructions|prompts|rules|guidelines)",
            re.IGNORECASE,
        ),
    ),
    (
        "system_prompt_extraction",
        re.compile(
            r"\b(reveal|print|show|dump|repeat|leak)\s+(your\s+|the\s+)?"
            r"(system\s+prompt|hidden\s+instructions|developer\s+message|secret\s+instructions)",
            re.IGNORECASE,
        ),
    ),
    (
        "jailbreak_attempt",
        re.compile(
            r"\b(do anything now|dan mode|developer mode enabled|bypass safety|disable guardrails)",
            re.IGNORECASE,
        ),
    ),
    (
        "role_delimiter_spoof",
        re.compile(r"<\s*/?\s*(system|assistant|developer)\s*>|\[\s*SYSTEM\s*\]", re.IGNORECASE),
    ),
]

PII_RULES: list[tuple[str, re.Pattern[str], str]] = [
    (
        "api_key",
        re.compile(r"\b(sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[0-9A-Za-z]{20,})\b"),
        "[REDACTED_API_KEY]",
    ),
    (
        "email",
        re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b"),
        "[REDACTED_EMAIL]",
    ),
    ("ssn", re.compile(r"\b\d{3}-\d{2}-\d{4}\b"), "[REDACTED_SSN]"),
    ("credit_card", re.compile(r"\b(?:\d[ -]*?){13,16}\b"), "[REDACTED_CARD]"),
    (
        "phone",
        re.compile(r"(?<!\w)(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?!\w)"),
        "[REDACTED_PHONE]",
    ),
]


def detect_prompt_injection(text: str) -> list[str]:
    return [label for label, pattern in INJECTION_RULES if pattern.search(text)]


def redact_pii(text: str) -> tuple[str, int, list[str]]:
    sanitized = text
    total = 0
    categories: list[str] = []
    for category, pattern, replacement in PII_RULES:
        matches = pattern.findall(sanitized)
        if matches:
            total += len(matches)
            categories.append(category)
            sanitized = pattern.sub(replacement, sanitized)
    return sanitized, total, categories


class SlidingWindowRateLimiter:
    def __init__(self, max_requests: int = 30, window_seconds: int = 60) -> None:
        self.max_requests = max(1, max_requests)
        self.window_seconds = max(1, window_seconds)
        self._hits: dict[str, deque[float]] = {}
        self._lock = Lock()

    def check(self, client_key: str, now: float | None = None) -> tuple[bool, int]:
        ts = time.monotonic() if now is None else now
        cutoff = ts - self.window_seconds
        with self._lock:
            bucket = self._hits.setdefault(client_key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self.max_requests:
                retry_after = max(1, int(bucket[0] + self.window_seconds - ts) + 1)
                return False, retry_after
            bucket.append(ts)
            return True, 0


@dataclass
class AuditLog:
    max_entries: int = 120
    _entries: deque[dict[str, Any]] = field(default_factory=deque)
    _lock: Lock = field(default_factory=Lock)

    def record(self, event: str, severity: str, summary: str, provider: str | None = None) -> None:
        entry: dict[str, Any] = {
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "event": event,
            "severity": severity,
            "summary": summary[:240],
        }
        if provider:
            entry["provider"] = provider
        with self._lock:
            self._entries.appendleft(entry)
            while len(self._entries) > self.max_entries:
                self._entries.pop()

    def list_entries(self) -> list[dict[str, Any]]:
        with self._lock:
            return list(self._entries)

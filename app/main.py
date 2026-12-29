from __future__ import annotations

import os

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from .config import PROVIDER_DEFAULTS, AppSettings
from .llm import ChatbotEngine
from .rag import RAGStore
from .security import AuditLog, SlidingWindowRateLimiter, detect_prompt_injection, redact_pii
from .tools import TOOL_SCHEMAS

settings = AppSettings()
rag_store = RAGStore()
audit_log = AuditLog()
rate_limiter = SlidingWindowRateLimiter(
    max_requests=settings.rate_limit_max,
    window_seconds=settings.rate_limit_window_sec,
)
engine = ChatbotEngine(settings=settings, rag_store=rag_store)

app = FastAPI(title="Conversational-AI-ChatBot", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "DELETE"],
    allow_headers=["Content-Type"],
)


@app.middleware("http")
async def security_headers_middleware(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Referrer-Policy"] = "no-referrer"
    return response


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=8000)
    history: list[dict[str, str]] = Field(default_factory=list)
    system_prompt: str | None = Field(default=None, max_length=4000)
    provider: str | None = None
    model: str | None = None
    temperature: float = Field(default=0.4, ge=0.0, le=2.0)
    max_tokens: int = Field(default=640, ge=128, le=2048)
    top_p: float = Field(default=0.95, gt=0.0, le=1.0)
    max_history_turns: int = Field(default=10, ge=1, le=20)
    rag_enabled: bool = True
    rag_top_k: int = Field(default=3, ge=1, le=6)
    enabled_tools: list[str] = Field(default_factory=list)
    pii_redaction: bool = True
    injection_mode: str = Field(default="block", pattern="^(block|warn|off)$")


class DocumentUploadRequest(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    category: str = Field(default="General", max_length=60)
    content: str = Field(min_length=1, max_length=50_000)


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=1000)
    top_k: int = Field(default=3, ge=1, le=8)


@app.get("/api/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/providers")
def list_providers() -> dict[str, list[dict]]:
    providers = []
    model_options = {
        "openrouter": ["openai/gpt-4o-mini", "anthropic/claude-3.5-haiku", "google/gemini-2.5-flash"],
        "openai": ["gpt-4o-mini", "gpt-4.1-mini"],
    }
    labels = {
        "openrouter": "OpenRouter",
        "openai": "OpenAI API",
    }
    for pid, info in PROVIDER_DEFAULTS.items():
        providers.append(
            {
                "id": pid,
                "label": labels.get(pid, pid.title()),
                "default_model": info["model"],
                "models": model_options.get(pid, [info["model"]]),
                "configured": bool(os.getenv(info["api_key_env"], "").strip()),
            }
        )
    return {"providers": providers}


@app.get("/api/tools")
def list_tools() -> dict[str, list[dict]]:
    return {"tools": TOOL_SCHEMAS}


@app.get("/api/audit")
def list_audit() -> dict[str, list[dict]]:
    return {"events": audit_log.list_entries()}


@app.get("/api/rag/documents")
def list_documents() -> dict:
    docs = rag_store.list_documents()
    return {"documents": docs, "total_chunks": sum(d["chunk_count"] for d in docs)}


@app.post("/api/rag/documents")
def upload_document(payload: DocumentUploadRequest) -> dict:
    doc = rag_store.add_document(payload.title, payload.content, payload.category)
    audit_log.record("rag_upload", "info", f"Indexed '{doc.title}' ({doc.chunk_count} chunks).")
    return {"document": doc.to_dict()}


@app.post("/api/rag/search")
def search_documents(payload: SearchRequest) -> dict:
    matches = rag_store.search(payload.query, top_k=payload.top_k)
    return {"matches": matches}


@app.delete("/api/rag/documents/{doc_id}")
def delete_document(doc_id: str) -> dict[str, bool]:
    if not rag_store.delete_document(doc_id):
        raise HTTPException(status_code=404, detail="Document not found.")
    audit_log.record("rag_delete", "info", f"Removed document {doc_id}.")
    return {"deleted": True}


@app.post("/api/chat")
def chat_endpoint(payload: ChatRequest, request: Request):
    client_ip = request.client.host if request.client else "unknown"
    allowed, retry_after = rate_limiter.check(client_ip)
    if not allowed:
        audit_log.record("rate_limited", "block", f"Rate limit exceeded for {client_ip}.")
        return JSONResponse(
            status_code=429,
            content={"error": "Rate limit exceeded. Please wait before retrying."},
            headers={"Retry-After": str(retry_after)},
        )

    injection_reasons = (
        detect_prompt_injection(payload.message) if payload.injection_mode != "off" else []
    )
    if injection_reasons and payload.injection_mode == "block":
        audit_log.record(
            "prompt_injection_blocked",
            "block",
            f"Blocked suspicious prompt ({', '.join(injection_reasons)}).",
        )
        raise HTTPException(
            status_code=400,
            detail=f"Blocked by prompt-injection shield: {', '.join(injection_reasons)}.",
        )
    if injection_reasons:
        audit_log.record(
            "prompt_injection_warned",
            "warn",
            f"Flagged suspicious prompt ({', '.join(injection_reasons)}).",
        )

    clean_message = payload.message
    pii_count = 0
    pii_categories: list[str] = []
    if payload.pii_redaction:
        clean_message, pii_count, pii_categories = redact_pii(clean_message)
        if pii_count > 0:
            audit_log.record(
                "pii_redacted",
                "warn",
                f"Redacted {pii_count} sensitive item(s): {', '.join(pii_categories)}.",
            )

    try:
        result = engine.chat(
            message=clean_message,
            history=payload.history,
            system_prompt=payload.system_prompt,
            provider=payload.provider,
            model=payload.model,
            temperature=payload.temperature,
            max_tokens=payload.max_tokens,
            top_p=payload.top_p,
            max_history_turns=payload.max_history_turns,
            rag_enabled=payload.rag_enabled,
            rag_top_k=payload.rag_top_k,
            enabled_tools=payload.enabled_tools,
        )
    except EnvironmentError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        audit_log.record("chat_error", "warn", f"Upstream error: {type(exc).__name__}.")
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    audit_log.record("chat_ok", "info", f"Served structured JSON turn via {result['model']}.", result["provider"])
    result["security_notice"] = {
        "injection_detected": bool(injection_reasons),
        "injection_reasons": injection_reasons,
        "pii_redacted_count": pii_count,
        "pii_categories": pii_categories,
    }
    return result

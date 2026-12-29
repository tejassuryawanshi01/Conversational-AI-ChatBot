<div align="center">

---

## Overview

**Conversational AI ChatBot** pairs a **FastAPI** Python backend (`app/`) with an animated **React.js** interface (`frontend/`). It is designed for reliable, multi-turn conversations that return schema-validated JSON responses, stay grounded with retrieved knowledge base snippets, safely invoke allowlisted tools, and protect against prompt injection and accidental PII exposure.

Source code: **[https://github.com/tejassuryawanshi01/Conversational-AI-ChatBot](https://github.com/tejassuryawanshi01/Conversational-AI-ChatBot)**

---

## ✨ Features

### Multi-Turn Chat & Structured JSON Responses

- Context-aware conversation memory with a configurable **Context Window** slider (`1`–`20` turns) and automatic history trimming.
- Pinned **System Prompts** with built-in presets (*Structured Assistant*, *Technical Tutor*, *Support Triage*).
- Every assistant turn is parsed and strictly validated before being returned:

```json
{
  "answer": "Clear, direct answer to the user query.",
  "intent": "explanation",
  "context_summary": "Brief 1-sentence summary of the conversation state so far.",
  "follow_up_questions": [
    "Relevant follow-up 1",
    "Relevant follow-up 2"
  ],
  "confidence": 0.9
}
```

### Multi-Provider LLM Support & Controls

- Switch seamlessly between **OpenRouter** (`openai/gpt-4o-mini`, `anthropic/claude-3.5-haiku`, `google/gemini-2.5-flash`) and **OpenAI API** (`gpt-4o-mini`, `gpt-4.1-mini`).
- API keys stay strictly server-side inside `.env` — never exposed to the browser.
- Fine-grained generation controls: **Temperature** (`0.0`–`2.0`), **Max Tokens** (`128`–`2048`), and **Top P** (`0.0`–`1.0`).

### Retrieval-Augmented Generation (RAG)

- Upload files or paste text into the Knowledge Base (`POST /api/rag/documents`).
- Automatically splits documents into overlapping chunks (`520` chars with `90`-char overlap) along paragraph, sentence, or word boundaries.
- Retrieves top-K matches (`1`–`6` in chat, up to `8` via direct search) using **token cosine similarity** with title-match boosting, minimum score filtering (`0.08`), and inline source citations.
- Retrieved snippets are injected as **untrusted reference data** to reduce indirect prompt-injection risk.

### Safe Allowlisted Tool Calling

- Up to `3` iterative tool-calling rounds per turn, returning a full execution trace (arguments, result, and latency in `ms`).
- Only explicitly allowlisted tools can execute:

| Tool                      | Description                                                                                                                        |
| :------------------------ | :--------------------------------------------------------------------------------------------------------------------------------- |
| `calculate`             | Safely evaluates arithmetic expressions (`+`, `-`, `*`, `/`, `%`, `^`, parentheses) via Python AST with no `eval()`. |
| `get_current_time`      | Returns the current UTC ISO-8601 timestamp and weekday.                                                                            |
| `search_knowledge_base` | Searches indexed RAG documents and returns the top matching snippets.                                                              |
| `analyze_text`          | Counts characters, words, and estimated token count for input text.                                                                |
| `validate_json`         | Validates a raw JSON string and reports its top-level type, keys, or syntax error.                                                 |

### Security Guardrails & Observability

- **Prompt-Injection Shield**: Configurable mode (`block`, `warn`, or `off`) detecting `instruction_override`, `system_prompt_extraction`, `jailbreak_attempt`, and `role_delimiter_spoof` patterns.
- **PII Redaction**: Optional automatic scrubbing before messages reach the LLM for **API keys** (`sk-`, `AIza`, `ghp_`), **emails**, **SSNs**, **credit cards**, and **phone numbers**.
- **Sliding-Window Rate Limiter**: Per-client request throttling returning HTTP `429` with a `Retry-After` header.
- **Security Headers**: Adds `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` to every response.
- **Audit Log**: Tracks recent security events, RAG uploads/deletions, tool/provider outcomes, and errors (up to `120` entries).

### Interactive React.js UI

- Four focused workspaces: **Chat**, **Knowledge**, **Security**, and **JSON Log**.
- Smooth **Framer Motion** transitions, **Light / Dark theme**, conversation persistence via `localStorage`, raw JSON toggle, one-click copy, and JSON log export.

---

## 🏗 Architecture

```mermaid
flowchart LR
    UI["React.js UI<br/>(localhost:5173)"] -->|/api/* proxy| API["FastAPI Backend<br/>(localhost:8000)"]
    API --> SEC["Guardrails<br/>Rate Limit · Injection · PII"]
    SEC --> ENGINE["ChatbotEngine<br/>(app/llm.py)"]
    ENGINE <--> RAG["RAGStore<br/>Chunking & Cosine Search"]
    ENGINE <--> TOOLS["Allowlisted Tools<br/>(app/tools.py)"]
    ENGINE <--> LLM["OpenRouter / OpenAI API"]
    SEC --> AUDIT["In-Memory Audit Log"]
    ENGINE --> JSON["Validated JSON Response"]
    JSON --> UI
```

---

## 📂 Project Structure

```text
Conversational-AI-ChatBot/
├── app/
│   ├── __init__.py
│   ├── config.py        # Settings, provider defaults, system & JSON schema prompts
│   ├── llm.py           # LLM client, history trimming, tool loop, JSON validation
│   ├── main.py          # FastAPI routes, CORS, security headers, middleware
│   ├── rag.py           # Text chunking, tokenization, cosine-similarity RAG store
│   ├── security.py      # Prompt-injection rules, PII redaction, rate limiter, audit log
│   └── tools.py         # Safe AST calculator and allowlisted tool schemas/executors
├── frontend/
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js   # Dev server (port 5173) + /api proxy to port 8000
│   └── src/
│       ├── api.js       # Fetch client for FastAPI endpoints
│       ├── App.jsx      # Chat, Knowledge, Security, and JSON Log UI
│       ├── index.css
│       └── main.jsx
├── tests/
│   ├── __init__.py
│   └── test_core.py     # Unit tests for RAG, tools, security, JSON validation
├── .env.example
├── .gitignore
├── requirements.txt
└── README.md
```

---

## 🚀 Quick Start

### Prerequisites

- **Python 3.10+**
- **Node.js 18+** & npm
- An **OpenRouter** or **OpenAI** API key

### 1. Clone the Repository

```bash
git clone https://github.com/tejassuryawanshi01/Conversational-AI-ChatBot.git
cd Conversational-AI-ChatBot
```

### 2. Start the FastAPI Backend (Terminal 1)

```bash
python -m venv .venv
```

Activate the virtual environment:

- **Windows (PowerShell):** `.venv\Scripts\Activate.ps1`
- **Windows (CMD):** `.venv\Scripts\activate.bat`
- **macOS / Linux:** `source .venv/bin/activate`

Install dependencies, configure `.env`, and run the server:

```bash
pip install -r requirements.txt
cp .env.example .env      # On Windows PowerShell: Copy-Item .env.example .env
# Add your OPENROUTER_API_KEY or OPENAI_API_KEY to .env

uvicorn app.main:app --reload --port 8000
```

### 3. Start the React.js Frontend (Terminal 2)

```bash
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** in your browser. Vite proxies all `/api/*` requests directly to FastAPI on `http://127.0.0.1:8000`.

> To create a production frontend bundle, run `npm run build` inside `frontend/`.

---

## ⚙ Environment Configuration

Copy `.env.example` to `.env` and configure the values below:

| Variable                      | Default                                                               | Description                                                                 |
| :---------------------------- | :-------------------------------------------------------------------- | :-------------------------------------------------------------------------- |
| `LLM_PROVIDER`              | `openrouter`                                                        | Default provider (`openrouter` or `openai`).                            |
| `LLM_MODEL`                 | `openai/gpt-4o-mini`                                                | Default model ID for chat completions.                                      |
| `OPENROUTER_API_KEY`        | *(empty)*                                                           | Server-side API key for OpenRouter.                                         |
| `OPENAI_API_KEY`            | *(empty)*                                                           | Server-side API key for OpenAI.                                             |
| `OPENROUTER_APP_URL`        | `http://localhost:8000`                                             | Optional `HTTP-Referer` header sent to OpenRouter.                        |
| `OPENROUTER_APP_TITLE`      | `Conversational-AI-ChatBot`                                         | Optional `X-Title` header sent to OpenRouter.                             |
| `ALLOWED_ORIGINS`           | `http://localhost:5173,http://localhost:3000,http://localhost:8000` | Comma-separated CORS allowlist (`.env.example` sets `3000` & `8000`). |
| `RATE_LIMIT_MAX_REQUESTS`   | `30`                                                                | Maximum `/api/chat` requests per client per window.                       |
| `RATE_LIMIT_WINDOW_SECONDS` | `60`                                                                | Sliding-window duration in seconds.                                         |

---

## 📡 API Reference

| Method     | Endpoint                        | Description                                                                                                           |
| :--------- | :------------------------------ | :-------------------------------------------------------------------------------------------------------------------- |
| `GET`    | `/api/health`                 | Health check (`{"status": "ok"}`).                                                                                  |
| `GET`    | `/api/providers`              | Lists configured providers, available models, and key status.                                                         |
| `GET`    | `/api/tools`                  | Lists JSON schemas for all allowlisted tools.                                                                         |
| `GET`    | `/api/audit`                  | Returns recent security and operational audit events.                                                                 |
| `GET`    | `/api/rag/documents`          | Lists indexed documents and total chunk count.                                                                        |
| `POST`   | `/api/rag/documents`          | Indexes a document (`title`, `category`, `content`).                                                            |
| `POST`   | `/api/rag/search`             | Runs similarity search (`query`, `top_k`).                                                                        |
| `DELETE` | `/api/rag/documents/{doc_id}` | Deletes a document and its indexed chunks.                                                                            |
| `POST`   | `/api/chat`                   | Sends a multi-turn chat request and returns validated JSON, citations, tool trace, token usage, and security notices. |

Interactive OpenAPI docs are available automatically at **http://localhost:8000/docs** while the backend is running.

---

## 🧪 Testing

Run the Python unit test suite from the project root:

```bash
python -m unittest discover -s tests
```

Tests in [tests/test_core.py](tests/test_core.py) cover:

- RAG document chunking and cosine-similarity retrieval
- Safe AST calculator (including division-by-zero and disallowed syntax)
- Allowlisted tool execution (`validate_json`)
- Prompt-injection detection, PII redaction, and sliding-window rate limiting
- Structured JSON extraction/validation and conversation history trimming

---

## Notes & Storage Behavior

- **In-memory state**: Indexed RAG documents, audit log entries, and rate-limiter counters are kept in memory and reset when the backend restarts.
- **Browser persistence**: Chat conversations and theme preferences are saved locally in the browser's `localStorage`.
- **Secrets handling**: Never commit `.env` to version control (it is excluded via `.gitignore`).

---

## Links

- **Repository:** [https://github.com/tejassuryawanshi01/Conversational-AI-ChatBot](https://github.com/tejassuryawanshi01/Conversational-AI-ChatBot)
- **Issues & Feedback:** [https://github.com/tejassuryawanshi01/Conversational-AI-ChatBot/issues](https://github.com/tejassuryawanshi01/Conversational-AI-ChatBot/issues)

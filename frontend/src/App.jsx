import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import {
  ArrowUp,
  Check,
  Copy,
  Download,
  FileUp,
  MessageSquarePlus,
  Moon,
  PanelLeft,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';

const EASE = [0.16, 1, 0.3, 1];
const SPRING = { type: 'spring', stiffness: 440, damping: 34, mass: 0.8 };

const PRESETS = [
  {
    id: 'structured',
    name: 'Structured Assistant',
    temp: 0.4,
    maxTokens: 640,
    prompt:
      'You are a precise, context-aware conversational AI assistant. Maintain continuity across multi-turn follow-up queries using prior conversation history.',
  },
  {
    id: 'tutor',
    name: 'Technical Tutor',
    temp: 0.3,
    maxTokens: 768,
    prompt:
      'You are a patient technical tutor. Explain concepts clearly step-by-step and build on previous turns.',
  },
  {
    id: 'support',
    name: 'Support Triage',
    temp: 0.1,
    maxTokens: 512,
    prompt:
      'You are a concise customer support triage specialist. Classify intent accurately and ask clear follow-up questions.',
  },
];

const DEFAULT_SETTINGS = {
  provider: 'openrouter',
  model: 'openai/gpt-4o-mini',
  temperature: 0.4,
  maxTokens: 640,
  topP: 0.95,
  maxHistoryTurns: 10,
  ragEnabled: true,
  ragTopK: 3,
  enabledTools: ['calculate', 'current_utc_time', 'search_knowledge_base', 'analyze_text', 'validate_json'],
  piiRedaction: true,
  injectionMode: 'block',
};

const TABS = [
  { id: 'chat', label: 'Chat' },
  { id: 'knowledge', label: 'Knowledge' },
  { id: 'security', label: 'Security' },
  { id: 'json', label: 'JSON Log' },
];

const STARTERS = [
  'Explain how RAG improves multi-turn chatbot accuracy.',
  'Calculate (145 * 18) + 275 using the calculator tool.',
  'Compare temperature 0.1 vs 0.9 for JSON responses.',
  'What time is it right now in UTC?',
];

function Switch({ id, checked, onChange, label }) {
  return (
    <label htmlFor={id} className="relative inline-flex items-center w-8 h-[18px] cursor-pointer shrink-0">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-label={label}
        className="sr-only peer"
      />
      <span
        className={`absolute inset-0 rounded-full transition-colors ${
          checked ? 'bg-blue-600 dark:bg-blue-500' : 'bg-slate-200 dark:bg-slate-700'
        }`}
      />
      <motion.span
        layout
        transition={SPRING}
        className="relative w-3.5 h-3.5 rounded-full bg-white shadow-xs pointer-events-none"
        style={{ marginLeft: checked ? '16px' : '2px' }}
      />
    </label>
  );
}

function makeConversation() {
  return {
    id: `conv-${Date.now()}`,
    title: 'New conversation',
    presetId: PRESETS[0].id,
    systemPrompt: PRESETS[0].prompt,
    messages: [],
  };
}

export default function App() {
  const [tab, setTab] = useState('chat');
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('chatbot_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [conversations, setConversations] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('chatbot_conversations') || '[]');
      if (Array.isArray(saved) && saved.length > 0) return saved;
    } catch {}
    return [makeConversation()];
  });
  const [activeId, setActiveId] = useState(() => conversations[0].id);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [providers, setProviders] = useState([
    {
      id: 'openrouter',
      label: 'OpenRouter',
      default_model: 'openai/gpt-4o-mini',
      models: ['openai/gpt-4o-mini', 'anthropic/claude-3.5-haiku', 'google/gemini-2.5-flash'],
      configured: false,
    },
    {
      id: 'openai',
      label: 'OpenAI API',
      default_model: 'gpt-4o-mini',
      models: ['gpt-4o-mini', 'gpt-4.1-mini'],
      configured: false,
    },
  ]);
  const [tools, setTools] = useState([]);
  const [docs, setDocs] = useState([]);
  const [totalChunks, setTotalChunks] = useState(0);
  const [auditEvents, setAuditEvents] = useState([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [controlsOpen, setControlsOpen] = useState(true);
  const [input, setInput] = useState('');
  const [rawViewIds, setRawViewIds] = useState({});
  const [copiedId, setCopiedId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // RAG form state
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState('Reference');
  const [docContent, setDocContent] = useState('');
  const [ragQuery, setRagQuery] = useState('');
  const [ragMatches, setRagMatches] = useState(null);
  const [ragMsg, setRagMsg] = useState('');
  const fileRef = useRef(null);
  const bottomRef = useRef(null);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === activeId) || conversations[0],
    [conversations, activeId],
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('chatbot_theme', theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    try {
      localStorage.setItem('chatbot_conversations', JSON.stringify(conversations));
    } catch {}
  }, [conversations]);

  useEffect(() => {
    api.getProviders().then((d) => {
      if (d.providers?.length) setProviders(d.providers);
    }).catch(() => {});
    api.getTools().then((d) => {
      if (d.tools?.length) setTools(d.tools);
    }).catch(() => {});
    refreshDocs();
    refreshAudit();
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeConv.messages.length, loading]);

  const refreshDocs = async () => {
    try {
      const d = await api.getDocuments();
      setDocs(d.documents || []);
      setTotalChunks(d.total_chunks || 0);
    } catch {}
  };

  const refreshAudit = async () => {
    try {
      const d = await api.getAudit();
      setAuditEvents(d.events || []);
    } catch {}
  };

  const handleNewChat = () => {
    const conv = makeConversation();
    setConversations((prev) => [conv, ...prev]);
    setActiveId(conv.id);
    setTab('chat');
    setError('');
  };

  const handleDeleteConv = (id) => {
    setConversations((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((c) => c.id !== id);
      if (activeId === id) setActiveId(next[0].id);
      return next;
    });
  };

  const handleSend = async (textOverride) => {
    const text = (textOverride ?? input).trim();
    if (!text || loading) return;
    setError('');
    setInput('');
    setLoading(true);

    const targetId = activeConv.id;
    const history = activeConv.messages.map((m) => ({
      role: m.role,
      content: m.role === 'assistant' ? m.raw_json || m.content : m.content,
    }));

    const userMsg = { id: `u-${Date.now()}`, role: 'user', content: text };
    setConversations((prev) =>
      prev.map((c) =>
        c.id === targetId
          ? {
              ...c,
              title: c.messages.length === 0 ? text.slice(0, 42) : c.title,
              messages: [...c.messages, userMsg],
            }
          : c,
      ),
    );

    try {
      const data = await api.sendChat({
        message: text,
        history,
        system_prompt: activeConv.systemPrompt,
        provider: settings.provider,
        model: settings.model,
        temperature: settings.temperature,
        max_tokens: settings.maxTokens,
        top_p: settings.topP,
        max_history_turns: settings.maxHistoryTurns,
        rag_enabled: settings.ragEnabled,
        rag_top_k: settings.ragTopK,
        enabled_tools: settings.enabledTools,
        pii_redaction: settings.piiRedaction,
        injection_mode: settings.injectionMode,
      });

      const assistantMsg = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.raw_json,
        ...data,
      };
      setConversations((prev) =>
        prev.map((c) =>
          c.id === targetId ? { ...c, messages: [...c.messages, assistantMsg] } : c,
        ),
      );
      refreshAudit();
    } catch (err) {
      setError(err.message || 'Unable to connect to FastAPI backend on port 8000.');
    } finally {
      setLoading(false);
    }
  };

  const handleUploadDoc = async (e) => {
    e.preventDefault();
    if (!docTitle.trim() || !docContent.trim()) return;
    try {
      const data = await api.uploadDocument({
        title: docTitle,
        category: docCategory,
        content: docContent,
      });
      setDocTitle('');
      setDocContent('');
      setRagMsg(`Indexed "${data.document.title}" (${data.document.chunk_count} chunks).`);
      await refreshDocs();
      await refreshAudit();
    } catch (err) {
      setRagMsg(err.message);
    }
  };

  const handleFileLoad = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setDocTitle(file.name.replace(/\.[^.]+$/, ''));
    setDocContent(text.slice(0, 50000));
    setDocCategory('Uploaded');
    e.target.value = '';
  };

  const handleSearchRag = async (e) => {
    e.preventDefault();
    if (!ragQuery.trim()) return;
    try {
      const data = await api.searchDocuments(ragQuery, 4);
      setRagMatches(data.matches || []);
    } catch (err) {
      setRagMsg(err.message);
    }
  };

  const copyText = async (id, text) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const exportSessionJson = () => {
    const blob = new Blob([JSON.stringify(activeConv, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeConv.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'chat'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredConvs = conversations.filter((c) =>
    c.title.toLowerCase().includes(searchQuery.trim().toLowerCase()),
  );
  const activeProvider = providers.find((p) => p.id === settings.provider) || providers[0];
  const assistantTurns = activeConv.messages.filter((m) => m.role === 'assistant');

  const totalTokens = assistantTurns.reduce((sum, m) => sum + (m.tokens?.total_tokens || 0), 0);

  return (
    <MotionConfig reducedMotion="user">
      <div className="h-screen flex flex-col bg-[#F6F8FB] dark:bg-[#090D16] text-[#0F172A] dark:text-[#F1F5F9] overflow-hidden">
        {/* Top Bar */}
        <header className="shrink-0 h-14 px-4 lg:px-6 flex items-center justify-between gap-4 bg-white/90 dark:bg-[#0D1321]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label="Toggle sidebar"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <span className="text-[16px] font-semibold tracking-tight whitespace-nowrap">
              Conversational AI ChatBot
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-0.5 bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200/70 dark:border-slate-800">
            {TABS.map((t) => {
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`relative px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    active
                      ? 'text-slate-900 dark:text-slate-50'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-pill"
                      transition={SPRING}
                      className="absolute inset-0 bg-white dark:bg-slate-800 rounded-lg shadow-xs border border-slate-200/70 dark:border-slate-700"
                    />
                  )}
                  <span className="relative z-10">{t.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setControlsOpen((v) => !v)}
              aria-label="Toggle controls"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={handleNewChat}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg whitespace-nowrap cursor-pointer"
            >
              <MessageSquarePlus className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">New Chat</span>
            </motion.button>
          </div>
        </header>

        {/* Workspace */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Sidebar */}
          <AnimatePresence initial={false}>
            {sidebarOpen && (
              <motion.aside
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 260, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: EASE }}
                className="hidden lg:block shrink-0 h-full overflow-hidden border-r border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0D1321]"
              >
                <div className="w-[260px] h-full flex flex-col">
                  <div className="p-4 border-b border-slate-200/70 dark:border-slate-800/70">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Filter threads..."
                        className="w-full pl-8 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
                    {filteredConvs.map((c) => {
                      const active = c.id === activeConv.id;
                      const turns = c.messages.filter((m) => m.role === 'user').length;
                      return (
                        <div
                          key={c.id}
                          className={`group flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg transition-colors ${
                            active
                              ? 'bg-slate-100 dark:bg-slate-800'
                              : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setActiveId(c.id)}
                            className="flex-1 min-w-0 text-left cursor-pointer"
                          >
                            <div className="text-[13px] font-medium truncate">{c.title}</div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {turns} {turns === 1 ? 'turn' : 'turns'}
                            </div>
                          </button>
                          {conversations.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleDeleteConv(c.id)}
                              className="opacity-0 group-hover:opacity-100 p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="p-4 border-t border-slate-200/70 dark:border-slate-800/70 space-y-2.5">
                    <h2 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Prompt Presets
                    </h2>
                    {PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setConversations((prev) =>
                            prev.map((c) =>
                              c.id === activeConv.id
                                ? { ...c, presetId: p.id, systemPrompt: p.prompt }
                                : c,
                            ),
                          );
                          setSettings((prev) => ({
                            ...prev,
                            temperature: p.temp,
                            maxTokens: p.maxTokens,
                          }));
                        }}
                        className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors cursor-pointer ${
                          activeConv.presetId === p.id
                            ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/40'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                        }`}
                      >
                        <div className="font-medium">{p.name}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          Temp {p.temp.toFixed(1)} · Max {p.maxTokens}
                        </div>
                      </button>
                    ))}
                    <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400">Theme</span>
                      <div className="inline-flex bg-slate-100 dark:bg-slate-900 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
                        <button
                          type="button"
                          onClick={() => setTheme('light')}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer ${
                            theme === 'light' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
                          }`}
                        >
                          <Sun className="w-3 h-3" /> Light
                        </button>
                        <button
                          type="button"
                          onClick={() => setTheme('dark')}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer ${
                            theme === 'dark' ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-500'
                          }`}
                        >
                          <Moon className="w-3 h-3" /> Dark
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.aside>
            )}
          </AnimatePresence>

          {/* Main Content */}
          <main className="flex-1 min-w-0 h-full overflow-hidden">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={tab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.16, ease: EASE }}
                className="h-full"
              >
                {tab === 'chat' && (
                  <div className="flex flex-col h-full">
                    <div
                      className={`flex-1 overflow-y-auto px-4 sm:px-8 py-6 ${
                        activeConv.messages.length === 0 ? 'studio-grid-bg' : ''
                      }`}
                    >
                      <div className="max-w-3xl mx-auto space-y-5">
                        {activeConv.messages.length === 0 ? (
                          <div className="py-12 space-y-6">
                            <div className="space-y-2 max-w-xl">
                              <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                                Multi-Turn Conversational AI
                              </p>
                              <h1 className="text-3xl font-semibold tracking-tight">
                                Conversations that stay on schema
                              </h1>
                              <p className="text-sm text-slate-600 dark:text-slate-400">
                                Structured JSON responses, RAG retrieval, safe tool calling, prompt-injection shield, and PII redaction powered by your Python FastAPI backend.
                              </p>
                            </div>
                            <div className="grid sm:grid-cols-2 gap-3">
                              {STARTERS.map((q) => (
                                <motion.button
                                  key={q}
                                  type="button"
                                  whileHover={{ y: -2 }}
                                  whileTap={{ scale: 0.99 }}
                                  onClick={() => handleSend(q)}
                                  className="text-left p-4 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl hover:border-blue-500 text-sm cursor-pointer"
                                >
                                  {q}
                                </motion.button>
                              ))}
                            </div>
                          </div>
                        ) : (
                          activeConv.messages.map((msg) =>
                            msg.role === 'user' ? (
                              <motion.div
                                key={msg.id}
                                initial={{ opacity: 0, y: 10 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="flex justify-end"
                              >
                                <div className="max-w-[84%] px-4 py-3 rounded-2xl rounded-tr-sm bg-slate-900 dark:bg-[#1A2540] dark:border dark:border-blue-500/25 text-white text-sm whitespace-pre-wrap">
                                  {msg.content}
                                </div>
                              </motion.div>
                            ) : (
                              <motion.article
                                key={msg.id}
                                initial={{ opacity: 0, y: 12 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                              >
                                <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                                  <span>
                                    <strong className="text-slate-900 dark:text-slate-100">
                                      {msg.structured?.intent}
                                    </strong>{' '}
                                    · {Math.round((msg.structured?.confidence || 0) * 100)}% confidence ·{' '}
                                    {msg.tokens?.total_tokens || 0} tokens
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setRawViewIds((p) => ({ ...p, [msg.id]: !p[msg.id] }))
                                      }
                                      className="px-2 py-1 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded cursor-pointer"
                                    >
                                      {rawViewIds[msg.id] ? 'Formatted' : 'Raw JSON'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => copyText(msg.id, msg.raw_json || msg.content)}
                                      className="inline-flex items-center gap-1 px-2 py-1 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded cursor-pointer"
                                    >
                                      {copiedId === msg.id ? (
                                        <>
                                          <Check className="w-3 h-3 text-emerald-500" /> Copied
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" /> Copy
                                        </>
                                      )}
                                    </button>
                                  </div>
                                </div>
                                {rawViewIds[msg.id] ? (
                                  <pre className="p-4 text-xs font-mono overflow-x-auto bg-slate-50 dark:bg-slate-950">
                                    <code>{msg.raw_json || msg.content}</code>
                                  </pre>
                                ) : (
                                  <div className="p-4 space-y-3">
                                    <p className="text-[15px] leading-relaxed whitespace-pre-wrap">
                                      {msg.structured?.answer}
                                    </p>
                                    {msg.tool_trace?.length > 0 && (
                                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] font-mono space-y-1">
                                        {msg.tool_trace.map((t, idx) => (
                                          <div
                                            key={idx}
                                            className="p-2 bg-slate-50 dark:bg-slate-900 rounded-lg border border-slate-200/70 dark:border-slate-800"
                                          >
                                            <strong>{t.name}</strong> ({t.duration_ms}ms) → {t.result}
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    {msg.citations?.length > 0 && (
                                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs space-y-1">
                                        <div className="text-[11px] font-semibold text-slate-500">
                                          RAG Sources
                                        </div>
                                        {msg.citations.map((c) => (
                                          <div
                                            key={`${c.doc_id}-${c.chunk_index}`}
                                            className="p-2 bg-slate-50 dark:bg-slate-900 rounded-lg border border-slate-200/70 dark:border-slate-800"
                                          >
                                            <strong>{c.doc_title}</strong> · score {c.score}
                                            <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                                              {c.snippet}
                                            </p>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
                                      <strong>Context summary:</strong> {msg.structured?.context_summary}
                                    </div>
                                    {msg.structured?.follow_up_questions?.length > 0 && (
                                      <div className="flex flex-wrap gap-2">
                                        {msg.structured.follow_up_questions.map((fq) => (
                                          <button
                                            key={fq}
                                            type="button"
                                            onClick={() => handleSend(fq)}
                                            className="px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 rounded-lg cursor-pointer"
                                          >
                                            {fq}
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                              </motion.article>
                            ),
                          )
                        )}
                        {loading && (
                          <div className="flex items-center gap-3 px-4 py-3 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl text-xs text-slate-500">
                            <span className="inline-flex items-end gap-0.5 h-3">
                              <span className="wave-bar" />
                              <span className="wave-bar" style={{ animationDelay: '150ms' }} />
                              <span className="wave-bar" style={{ animationDelay: '300ms' }} />
                            </span>
                            Generating structured JSON with {settings.model}…
                          </div>
                        )}
                        {error && (
                          <div className="px-4 py-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-700 dark:text-red-300">
                            {error}
                          </div>
                        )}
                        <div ref={bottomRef} />
                      </div>
                    </div>

                    {/* Composer */}
                    <div className="shrink-0 border-t border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-[#0D1321]/95 px-4 sm:px-8 py-3.5">
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleSend();
                        }}
                        className="max-w-3xl mx-auto space-y-2"
                      >
                        <div className="flex items-end gap-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-2 focus-within:border-blue-600">
                          <textarea
                            rows={2}
                            value={input}
                            onChange={(e) => setInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                handleSend();
                              }
                            }}
                            placeholder="Ask a question or follow up..."
                            className="flex-1 bg-transparent resize-none text-sm px-2 py-1 focus:outline-none"
                          />
                          <motion.button
                            type="submit"
                            whileTap={{ scale: 0.92 }}
                            disabled={!input.trim() || loading}
                            className="w-9 h-9 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white inline-flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            <ArrowUp className="w-4 h-4" />
                          </motion.button>
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 flex justify-between px-1">
                          <span>
                            {settings.model} · temp {settings.temperature.toFixed(1)} · max{' '}
                            {settings.maxTokens} · window {settings.maxHistoryTurns}
                          </span>
                          <span className="font-sans">Enter to send · Shift+Enter newline</span>
                        </div>
                      </form>
                    </div>
                  </div>
                )}

                {tab === 'knowledge' && (
                  <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
                    <div className="max-w-4xl mx-auto space-y-6">
                      <div className="flex items-end justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
                        <div>
                          <h1 className="text-2xl font-semibold">RAG Knowledge Base</h1>
                          <p className="text-xs text-slate-500">
                            Chunked documents indexed with cosine similarity retrieval.
                          </p>
                        </div>
                        <span className="text-xs font-mono text-slate-500">
                          {docs.length} docs · {totalChunks} chunks
                        </span>
                      </div>
                      <div className="grid lg:grid-cols-2 gap-5">
                        <form
                          onSubmit={handleUploadDoc}
                          className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3"
                        >
                          <div className="flex items-center justify-between">
                            <h2 className="text-xs font-semibold">Add Document</h2>
                            <button
                              type="button"
                              onClick={() => fileRef.current?.click()}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                            >
                              <FileUp className="w-3 h-3" /> Load File
                            </button>
                            <input
                              ref={fileRef}
                              type="file"
                              accept=".txt,.md,.json,.csv"
                              onChange={handleFileLoad}
                              className="hidden"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2.5">
                            <input
                              value={docTitle}
                              onChange={(e) => setDocTitle(e.target.value)}
                              placeholder="Title"
                              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                            />
                            <input
                              value={docCategory}
                              onChange={(e) => setDocCategory(e.target.value)}
                              placeholder="Category"
                              className="px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                            />
                          </div>
                          <textarea
                            rows={5}
                            value={docContent}
                            onChange={(e) => setDocContent(e.target.value)}
                            placeholder="Paste reference documentation..."
                            className="w-full px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                          />
                          {ragMsg && <p className="text-xs text-emerald-600">{ragMsg}</p>}
                          <button
                            type="submit"
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" /> Index Document
                          </button>
                        </form>

                        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                          <h2 className="text-xs font-semibold">Test Retrieval</h2>
                          <form onSubmit={handleSearchRag} className="flex gap-2">
                            <input
                              value={ragQuery}
                              onChange={(e) => setRagQuery(e.target.value)}
                              placeholder="Search indexed chunks..."
                              className="flex-1 px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                            />
                            <button
                              type="submit"
                              className="px-3 py-1.5 text-xs bg-slate-100 dark:bg-slate-800 rounded-lg cursor-pointer"
                            >
                              Search
                            </button>
                          </form>
                          <div className="space-y-2 max-h-56 overflow-y-auto">
                            {ragMatches?.map((m) => (
                              <div
                                key={`${m.doc_id}-${m.chunk_index}`}
                                className="p-2.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                              >
                                <div className="flex justify-between font-semibold">
                                  <span>{m.doc_title}</span>
                                  <span className="font-mono text-slate-500">{m.score}</span>
                                </div>
                                <p className="text-slate-500 mt-1 line-clamp-3">{m.snippet}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl divide-y divide-slate-100 dark:divide-slate-800">
                        {docs.length === 0 ? (
                          <p className="p-6 text-center text-xs text-slate-500">
                            No documents indexed yet.
                          </p>
                        ) : (
                          docs.map((d) => (
                            <div key={d.id} className="px-5 py-3 flex items-center justify-between">
                              <div>
                                <div className="text-sm font-medium">{d.title}</div>
                                <div className="text-[11px] text-slate-500 font-mono">
                                  {d.category} · {d.chunk_count} chunks · {d.char_count} chars
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  await api.deleteDocument(d.id);
                                  refreshDocs();
                                }}
                                className="p-1.5 text-slate-400 hover:text-red-500 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          ))
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {tab === 'security' && (
                  <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
                    <div className="max-w-4xl mx-auto space-y-6">
                      <div className="flex items-end justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
                        <div>
                          <h1 className="text-2xl font-semibold">Security & Audit Log</h1>
                          <p className="text-xs text-slate-500">
                            Prompt-injection shield, PII redaction, and live backend events.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={refreshAudit}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-lg cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" /> Refresh
                        </button>
                      </div>
                      <div className="grid sm:grid-cols-3 gap-4">
                        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                          <div className="text-xs font-semibold">Prompt Injection Shield</div>
                          <select
                            value={settings.injectionMode}
                            onChange={(e) =>
                              setSettings((p) => ({ ...p, injectionMode: e.target.value }))
                            }
                            className="w-full px-2.5 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                          >
                            <option value="block">Block suspicious prompts</option>
                            <option value="warn">Warn only</option>
                            <option value="off">Off</option>
                          </select>
                        </div>
                        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2">
                          <div className="flex items-center justify-between text-xs font-semibold">
                            <span>PII Redaction</span>
                            <Switch
                              id="pii-toggle"
                              checked={settings.piiRedaction}
                              onChange={(v) => setSettings((p) => ({ ...p, piiRedaction: v }))}
                              label="Enable PII redaction"
                            />
                          </div>
                          <p className="text-[11px] text-slate-500">
                            Masks emails, phones, SSNs, cards, and API keys upstream.
                          </p>
                        </div>
                        <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5">
                          <div className="flex items-center gap-1.5 text-xs font-semibold">
                            <ShieldCheck className="w-4 h-4 text-emerald-500" /> Safeguards
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 space-y-1">
                            <div>Rate limit: 30 req / 60s</div>
                            <div>Keys: backend .env only</div>
                          </div>
                        </div>
                      </div>
                      <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800">
                            <tr>
                              <th className="px-4 py-2.5">Event</th>
                              <th className="px-4 py-2.5">Level</th>
                              <th className="px-4 py-2.5">Summary</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {auditEvents.length === 0 ? (
                              <tr>
                                <td colSpan={3} className="px-4 py-6 text-center text-slate-500">
                                  No audit events yet.
                                </td>
                              </tr>
                            ) : (
                              auditEvents.map((ev, i) => (
                                <tr key={ev.id || i}>
                                  <td className="px-4 py-2 font-mono">{ev.event}</td>
                                  <td className="px-4 py-2">{ev.severity}</td>
                                  <td className="px-4 py-2 text-slate-500">{ev.summary}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                )}

                {tab === 'json' && (
                  <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
                    <div className="max-w-4xl mx-auto space-y-5">
                      <div className="flex items-end justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
                        <div>
                          <h1 className="text-2xl font-semibold">JSON Response Log</h1>
                          <p className="text-xs text-slate-500">
                            Structured conversation payload & token totals.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={exportSessionJson}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" /> Export JSON
                        </button>
                      </div>
                      <pre className="p-4 text-xs font-mono bg-[#0B1120] text-slate-100 rounded-xl border border-slate-800 overflow-x-auto max-h-[600px]">
                        <code>{JSON.stringify(activeConv, null, 2)}</code>
                      </pre>
                    </div>
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </main>

          {/* Right Controls Panel */}
          <AnimatePresence initial={false}>
            {controlsOpen && (
              <motion.aside
                initial={{ width: 0, opacity: 0 }}
                animate={{ width: 292, opacity: 1 }}
                exit={{ width: 0, opacity: 0 }}
                transition={{ duration: 0.2, ease: EASE }}
                className="hidden lg:block shrink-0 h-full overflow-hidden border-l border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-[#0D1321]"
              >
                <div className="w-[292px] h-full overflow-y-auto p-4 space-y-4 text-xs">
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold">Model Controls</h2>
                    <button
                      type="button"
                      onClick={() => setSettings(DEFAULT_SETTINGS)}
                      className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Reset
                    </button>
                  </div>
                  <div className="space-y-1">
                    <label className="font-semibold block">System Prompt</label>
                    <textarea
                      rows={4}
                      value={activeConv.systemPrompt}
                      onChange={(e) =>
                        setConversations((prev) =>
                          prev.map((c) =>
                            c.id === activeConv.id ? { ...c, systemPrompt: e.target.value } : c,
                          ),
                        )
                      }
                      className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg resize-y"
                    />
                  </div>
                  <div className="space-y-2">
                    <select
                      value={settings.provider}
                      onChange={(e) => {
                        const next = providers.find((p) => p.id === e.target.value);
                        if (next)
                          setSettings((s) => ({
                            ...s,
                            provider: next.id,
                            model: next.default_model,
                          }));
                      }}
                      className="w-full px-2.5 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      {providers.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} {p.configured ? '' : '(set key in .env)'}
                        </option>
                      ))}
                    </select>
                    <select
                      value={settings.model}
                      onChange={(e) => setSettings((s) => ({ ...s, model: e.target.value }))}
                      className="w-full px-2.5 py-2 font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
                    >
                      {(activeProvider?.models || [settings.model]).map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-3 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                    <div>
                      <div className="flex justify-between mb-1">
                        <span>Temperature</span>
                        <span className="font-mono">{settings.temperature.toFixed(1)}</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={2}
                        step={0.1}
                        value={settings.temperature}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, temperature: Number(e.target.value) }))
                        }
                        className="w-full accent-blue-600"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between mb-1">
                        <span>Max Tokens</span>
                        <span className="font-mono">{settings.maxTokens}</span>
                      </div>
                      <input
                        type="range"
                        min={128}
                        max={2048}
                        step={64}
                        value={settings.maxTokens}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, maxTokens: Number(e.target.value) }))
                        }
                        className="w-full accent-blue-600"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between mb-1">
                        <span>Context Window</span>
                        <span className="font-mono">{settings.maxHistoryTurns} turns</span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={20}
                        step={1}
                        value={settings.maxHistoryTurns}
                        onChange={(e) =>
                          setSettings((s) => ({ ...s, maxHistoryTurns: Number(e.target.value) }))
                        }
                        className="w-full accent-blue-600"
                      />
                    </div>
                  </div>
                  <div className="space-y-2.5 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold">RAG Knowledge Base</span>
                      <Switch
                        id="ctrl-rag"
                        checked={settings.ragEnabled}
                        onChange={(v) => setSettings((s) => ({ ...s, ragEnabled: v }))}
                        label="RAG Knowledge Base"
                      />
                    </div>
                    {tools.length > 0 && (
                      <div className="space-y-1.5 pt-1">
                        <div className="font-semibold">Tools</div>
                        {tools.map((t) => {
                          const name = t.function.name;
                          const on = settings.enabledTools.includes(name);
                          return (
                            <div key={name} className="flex items-center justify-between text-[11px]">
                              <span className="font-mono">{name}</span>
                              <Switch
                                id={`ctrl-tool-${name}`}
                                checked={on}
                                onChange={(checked) =>
                                  setSettings((s) => ({
                                    ...s,
                                    enabledTools: checked
                                      ? [...s.enabledTools, name]
                                      : s.enabledTools.filter((n) => n !== name),
                                  }))
                                }
                                label={name}
                              />
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/70 flex justify-between font-mono text-[11px]">
                    <span className="text-slate-500">Session Tokens</span>
                    <span>{totalTokens.toLocaleString()}</span>
                  </div>
                </div>
              </motion.aside>
            )}
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}

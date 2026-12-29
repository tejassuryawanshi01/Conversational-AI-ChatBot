// API helper connecting the React.js UI to the FastAPI backend (/api/*)

async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getHealth: () => request('/api/health'),
  getProviders: () => request('/api/providers'),
  getTools: () => request('/api/tools'),
  getAudit: () => request('/api/audit'),
  getDocuments: () => request('/api/rag/documents'),
  uploadDocument: (doc) =>
    request('/api/rag/documents', { method: 'POST', body: JSON.stringify(doc) }),
  deleteDocument: (id) =>
    request(`/api/rag/documents/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  searchDocuments: (query, topK = 4) =>
    request('/api/rag/search', {
      method: 'POST',
      body: JSON.stringify({ query, top_k: topK }),
    }),
  sendChat: (payload) =>
    request('/api/chat', { method: 'POST', body: JSON.stringify(payload) }),
};

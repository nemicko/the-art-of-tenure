// Thin wrapper around the backend API.

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? `Fehler ${response.status}`);
  return body;
}

export const api = {
  registerPlayer: (name) => request('/api/players', { method: 'POST', body: JSON.stringify({ name }) }),
  registerAlias: (alias) => request('/api/aliases', { method: 'POST', body: JSON.stringify({ alias }) }),
  submitResult: (body) => request('/api/results', { method: 'POST', body: JSON.stringify(body) }),
  leaderboard: (limit = 10) => request(`/api/leaderboard?limit=${limit}`),
  getPlayer: (id) => request(`/api/players/${encodeURIComponent(id)}`),
  createLevel: (seed) => request('/api/levels', { method: 'POST', body: JSON.stringify({ seed }) }),
  levelUrl: (seed, format) => `/api/levels/${encodeURIComponent(seed)}?format=${format}&download=1`,
};

// Thin GitHub Contents API client. No SDK, global fetch only.
// MOCK_GITHUB=1 swaps in an in-memory store so the dry run commits nothing.
const API = 'https://api.github.com';

const mockState = { files: new Map(), commits: [] };
export function mockGithub() {
  return mockState;
}
export function mockSeed(repo, path, content) {
  mockState.files.set(`${repo}/${path}`, { content, sha: `mock-${mockState.files.size}` });
}

function isMock() {
  return process.env.MOCK_GITHUB === '1';
}

function owner() {
  return process.env.GITHUB_OWNER || 'livewebstudios';
}

function headers() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN is not set in the Netlify environment variables.');
  return {
    authorization: `Bearer ${token}`,
    accept: 'application/vnd.github+json',
    'user-agent': 'lws-content-engine',
    'x-github-api-version': '2022-11-28',
  };
}

function encodePath(p) {
  return p.split('/').map(encodeURIComponent).join('/');
}

async function gh(path, init = {}) {
  return fetch(`${API}${path}`, { ...init, headers: { ...headers(), ...(init.headers || {}) } });
}

export async function getDefaultBranch(repo) {
  if (isMock()) return 'main';
  const res = await gh(`/repos/${owner()}/${repo}`);
  if (!res.ok) throw new Error(`GitHub: cannot read repo ${repo} (${res.status}). Check GITHUB_TOKEN access.`);
  const data = await res.json();
  return data.default_branch || 'main';
}

// Returns { content, sha } or null when the file does not exist.
export async function getFile(repo, path) {
  if (isMock()) {
    const hit = mockState.files.get(`${repo}/${path}`);
    return hit ? { content: hit.content, sha: hit.sha } : null;
  }
  const res = await gh(`/repos/${owner()}/${repo}/contents/${encodePath(path)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub: read ${repo}/${path} failed (${res.status}).`);
  const data = await res.json();
  const content = Buffer.from(data.content || '', 'base64').toString('utf8');
  return { content, sha: data.sha };
}

export async function putFile(repo, path, utf8Content, message, sha = null) {
  return putFileBase64(repo, path, Buffer.from(utf8Content, 'utf8').toString('base64'), message, sha);
}

export async function putFileBase64(repo, path, base64Content, message, sha = null) {
  if (isMock()) {
    const key = `${repo}/${path}`;
    const content = Buffer.from(base64Content, 'base64').toString('utf8');
    mockState.files.set(key, { content, sha: `mock-${mockState.commits.length + 1}` });
    mockState.commits.push({ repo, path, message });
    return { sha: `mock-${mockState.commits.length}`, commitSha: `mockcommit-${mockState.commits.length}`, htmlUrl: `mock://github/${key}` };
  }
  const body = { message, content: base64Content };
  if (sha) body.sha = sha;
  const res = await gh(`/repos/${owner()}/${repo}/contents/${encodePath(path)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`GitHub: write ${repo}/${path} failed (${res.status}): ${text.slice(0, 300)}`);
    err.status = res.status;
    throw err;
  }
  const data = await res.json();
  return {
    sha: data.content && data.content.sha,
    commitSha: data.commit && data.commit.sha,
    htmlUrl: (data.content && data.content.html_url) || null,
  };
}

export async function listDir(repo, path) {
  if (isMock()) {
    const prefix = `${repo}/${path}/`;
    return [...mockState.files.keys()]
      .filter((k) => k.startsWith(prefix))
      .map((k) => ({ name: k.slice(prefix.length), path: k.slice(repo.length + 1), type: 'file' }));
  }
  const res = await gh(`/repos/${owner()}/${repo}/contents/${encodePath(path)}`);
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`GitHub: list ${repo}/${path} failed (${res.status}).`);
  const data = await res.json();
  return Array.isArray(data) ? data.map((e) => ({ name: e.name, path: e.path, type: e.type })) : [];
}

// Persistent state. Default backend is the app's own GitHub repo (data/),
// so every batch, approval, and topic survives redeploys and is auditable
// as commit history. Set LOCAL_DATA_DIR to use the local filesystem instead
// (dry runs and local development).
import fs from 'node:fs';
import path from 'node:path';
import { getFile, putFile, putFileBase64, listDir } from './github.mjs';

const appRepo = () => process.env.APP_REPO || 'LWS_Content_Engine';
const localDir = () => process.env.LOCAL_DATA_DIR || null;

async function readRaw(relPath) {
  if (localDir()) {
    const p = path.join(localDir(), relPath);
    if (!fs.existsSync(p)) return null;
    return { content: fs.readFileSync(p, 'utf8'), sha: null };
  }
  return getFile(appRepo(), relPath);
}

async function writeRaw(relPath, content, message, sha) {
  if (localDir()) {
    const p = path.join(localDir(), relPath);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
    return { local: true };
  }
  return putFile(appRepo(), relPath, content, message, sha);
}

export async function readJson(relPath, fallback = null) {
  const raw = await readRaw(relPath);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw.content);
  } catch {
    return fallback;
  }
}

// Read-mutate-write with retry on a write conflict, so two near-simultaneous
// updates (an approval landing while generation saves progress) never
// clobber each other silently.
export async function updateJson(relPath, fallback, mutate, message) {
  let lastErr = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const raw = await readRaw(relPath);
    let value = structuredClone(fallback);
    if (raw) {
      try {
        value = JSON.parse(raw.content);
      } catch {
        value = structuredClone(fallback);
      }
    }
    const next = (await mutate(value)) ?? value;
    const content = JSON.stringify(next, null, 2) + '\n';
    try {
      await writeRaw(relPath, content, message, raw ? raw.sha : null);
      return next;
    } catch (err) {
      lastErr = err;
      if (err.status === 409 || err.status === 422) continue;
      throw err;
    }
  }
  throw lastErr || new Error(`Could not write ${relPath} after retries.`);
}

export async function writeJson(relPath, value, message) {
  return updateJson(relPath, value, () => value, message);
}

export async function putBinary(relPath, base64, message) {
  if (localDir()) {
    const p = path.join(localDir(), relPath);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, Buffer.from(base64, 'base64'));
    return { local: true };
  }
  const existing = await getFile(appRepo(), relPath);
  return putFileBase64(appRepo(), relPath, base64, message, existing ? existing.sha : null);
}

export function batchPath(week) {
  return `data/batches/${week}.json`;
}

export async function listBatchWeeks() {
  if (localDir()) {
    const dir = path.join(localDir(), 'data/batches');
    if (!fs.existsSync(dir)) return [];
    return fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.replace(/\.json$/, ''))
      .sort()
      .reverse();
  }
  const entries = await listDir(appRepo(), 'data/batches');
  return entries
    .filter((e) => e.name.endsWith('.json'))
    .map((e) => e.name.replace(/\.json$/, ''))
    .sort()
    .reverse();
}

// Voice sources and publish mapping, read from the repo so the deployed
// functions always use the latest committed versions.
export async function readProjectText(relPath) {
  const contextDir = process.env.LOCAL_CONTEXT_DIR || null;
  if (contextDir) {
    const p = path.join(contextDir, '..', relPath);
    return fs.readFileSync(p, 'utf8');
  }
  const f = await getFile(appRepo(), relPath);
  if (!f) throw new Error(`Missing ${relPath} in the app repo.`);
  return f.content;
}

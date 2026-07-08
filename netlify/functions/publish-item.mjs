// Approve-and-publish. Blogs commit to the site repo, Instagram fires Zapier
// only behind the feature flag, everything else flips to paste-ready.
// Only ever called from Jon's explicit per-item click in the dashboard.
import { checkAuth, json } from './lib/auth.mjs';
import { publishItem } from './lib/publish.mjs';

export default async (req) => {
  const auth = checkAuth(req);
  if (!auth.ok) return auth.res;
  if (req.method !== 'POST') return json({ error: 'POST only.' }, 405);

  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Bad JSON body.' }, 400);
  }
  const { week, itemId, cardBase64 } = body || {};
  if (!week || !itemId) return json({ error: 'week and itemId are required.' }, 400);

  try {
    const result = await publishItem({ week, itemId, cardBase64: cardBase64 || null });
    return json(result);
  } catch (err) {
    const status = err.code === 'PENDING_CONFIG' ? 409 : 500;
    return json({ error: err.message, code: err.code || null }, status);
  }
};

// Review actions that only change batch state: edit, kill, restore.
// (Approve/publish lives in publish-item; regenerate lives in generate-background.)
import { checkAuth, json } from './lib/auth.mjs';
import { updateJson, batchPath } from './lib/store.mjs';
import { scanItem } from './lib/killlist.mjs';
import { normalize } from './lib/killlist.mjs';
import { wordCount } from './lib/parse.mjs';

const EDITABLE = [
  'title', 'subtitle', 'excerpt', 'meta', 'slug', 'category', 'tag', 'body',
  'caption', 'cardHeadline', 'subject', 'firstComment', 'internalLinks', 'topic', 'shape',
];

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
  const { week, itemId, action } = body || {};
  if (!week || !itemId || !action) return json({ error: 'week, itemId, and action are required.' }, 400);

  try {
    let updated = null;
    await updateJson(batchPath(week), null, (batch) => {
      if (!batch) throw new Error(`No batch found for the week of ${week}.`);
      const item = batch.items.find((i) => i.id === itemId);
      if (!item) throw new Error(`No item ${itemId} in this batch.`);

      if (action === 'kill') {
        item.status = 'killed';
      } else if (action === 'restore') {
        if (item.status !== 'killed') throw new Error('Only killed items can be restored.');
        item.violations = scanItem(item);
        item.status = item.violations.length > 0 ? 'flagged' : 'pending';
      } else if (action === 'edit') {
        const fields = body.fields || {};
        for (const [k, v] of Object.entries(fields)) {
          if (!EDITABLE.includes(k)) continue;
          item[k] = normalize(String(v));
        }
        if (fields.hashtags !== undefined) {
          item.hashtags = String(fields.hashtags)
            .split(/\s+/)
            .map((h) => (h && !h.startsWith('#') ? `#${h}` : h))
            .filter((h) => h && h !== '#')
            .slice(0, 5);
        }
        if (item.body) item.wordCount = wordCount(item.body);
        if (item.caption) item.charCount = item.caption.length;
        // Re-scan after every edit. Violations Jon types in himself still
        // block publishing until they are gone.
        item.violations = scanItem(item);
        if (['pending', 'flagged', 'approved'].includes(item.status)) {
          item.status = item.violations.length > 0 ? 'flagged' : 'pending';
        }
      } else {
        throw new Error(`Unknown action "${action}".`);
      }
      updated = item;
      return batch;
    }, `Batch ${week}: ${itemId} ${action}`);
    return json({ item: updated });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
};

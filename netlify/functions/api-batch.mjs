// GET the latest batch, a specific week, or the list of batch weeks.
import { checkAuth, json } from './lib/auth.mjs';
import { readJson, batchPath, listBatchWeeks } from './lib/store.mjs';
import { weekKeyFor } from './lib/eastern.mjs';

export default async (req) => {
  const auth = checkAuth(req);
  if (!auth.ok) return auth.res;
  if (req.method !== 'GET') return json({ error: 'GET only.' }, 405);

  try {
    const url = new URL(req.url);
    if (url.searchParams.get('list') === '1') {
      return json({ weeks: await listBatchWeeks(), currentWeek: weekKeyFor() });
    }
    const week = url.searchParams.get('week');
    if (week) {
      const batch = await readJson(batchPath(week), null);
      return json({ batch, currentWeek: weekKeyFor() });
    }
    const weeks = await listBatchWeeks();
    const batch = weeks.length ? await readJson(batchPath(weeks[0]), null) : null;
    return json({ batch, weeks, currentWeek: weekKeyFor() });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
};

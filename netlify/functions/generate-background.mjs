// Background function (the -background suffix gives it a 15 minute budget).
// Handles the full weekly batch, single-item regeneration with Jon's note,
// and the add-a-second-Medium request. Callers get a 202 immediately and the
// dashboard watches progress through the batch file.
import { checkAuth } from './lib/auth.mjs';
import { runBatchGeneration, regenerateItem, addMediumItem } from './lib/generate.mjs';

export default async (req) => {
  const auth = checkAuth(req);
  if (!auth.ok) return auth.res;

  const body = await req.json().catch(() => ({}));
  try {
    if (body.mode === 'regen') {
      await regenerateItem({ week: body.week, itemId: body.itemId, note: body.note || '' });
    } else if (body.mode === 'add-medium') {
      await addMediumItem({ week: body.week });
    } else {
      await runBatchGeneration({
        force: Boolean(body.force),
        requestedBy: body.requestedBy || 'manual',
        mediumCount: body.mediumCount === 2 ? 2 : 1,
      });
    }
  } catch (err) {
    // Generation failures are already written onto the batch/item as red
    // flags; this log is the belt-and-suspenders trail in Netlify.
    console.error('generate-background failed:', err);
  }
  return new Response('ok', { status: 200 });
};

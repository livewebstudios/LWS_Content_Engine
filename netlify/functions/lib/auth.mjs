// Shared-password gate. Every dashboard endpoint checks this before doing
// anything, because the functions hold publish power over the site repos.
import { timingSafeEqual } from 'node:crypto';

export function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

function safeEqual(a, b) {
  const ab = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

export function checkAuth(req) {
  const expected = process.env.DASHBOARD_PASSWORD;
  if (!expected) {
    return { ok: false, res: json({ error: 'DASHBOARD_PASSWORD is not set in the Netlify environment variables.' }, 500) };
  }
  const header = req.headers.get('authorization') || '';
  const token = header.replace(/^Bearer\s+/i, '');
  if (!token || !safeEqual(token, expected)) {
    return { ok: false, res: json({ error: 'Wrong or missing dashboard password.' }, 401) };
  }
  return { ok: true };
}

// Runs on the cron in netlify.toml: Monday 01:00 and 02:00 UTC. Exactly one
// of those is 9:00 PM Sunday in America/New_York depending on DST; the other
// firing exits without doing anything. The real work happens in the
// background function so the 15 minute budget applies.
import { isSundayNinePmEastern } from './lib/eastern.mjs';

export default async () => {
  if (!isSundayNinePmEastern()) {
    return new Response('Outside the Sunday 9 PM Eastern window. Nothing to do.', { status: 200 });
  }
  const base = (process.env.URL || '').replace(/\/+$/, '');
  if (!base) return new Response('Netlify URL env var missing.', { status: 500 });

  const res = await fetch(`${base}/.netlify/functions/generate-background`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${process.env.DASHBOARD_PASSWORD || ''}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ mode: 'batch', requestedBy: 'sunday-9pm-schedule' }),
  });
  return new Response(`Weekly batch generation kicked off (${res.status}).`, { status: 200 });
};

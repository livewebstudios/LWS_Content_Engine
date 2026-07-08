// Setup status for the dashboard SETUP tab. Booleans only. No secret value
// ever leaves the server.
import { checkAuth, json } from './lib/auth.mjs';
import { loadSites, igZapierEnabled } from './lib/publish.mjs';
import { modelName } from './lib/anthropic.mjs';

export default async (req) => {
  const auth = checkAuth(req);
  if (!auth.ok) return auth.res;
  if (req.method !== 'GET') return json({ error: 'GET only.' }, 405);

  let sites = {};
  let sitesError = null;
  try {
    const cfg = await loadSites();
    for (const [key, site] of Object.entries(cfg)) {
      if (key.startsWith('_')) continue;
      sites[key] = { label: site.label, ready: Boolean(site.ready), pendingReason: site.pendingReason || null };
    }
  } catch (err) {
    sitesError = err.message;
  }

  return json({
    env: {
      anthropicKey: Boolean(process.env.ANTHROPIC_API_KEY),
      githubToken: Boolean(process.env.GITHUB_TOKEN),
      dashboardPassword: Boolean(process.env.DASHBOARD_PASSWORD),
      zapierWebhookUrl: Boolean(process.env.ZAPIER_IG_WEBHOOK_URL),
    },
    igZapierEnabled: igZapierEnabled(),
    model: modelName(),
    appRepo: process.env.APP_REPO || 'LWS_Content_Engine',
    githubOwner: process.env.GITHUB_OWNER || 'livewebstudios',
    sites,
    sitesError,
  });
};

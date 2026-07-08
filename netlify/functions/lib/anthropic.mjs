// Direct Messages API call, no SDK. The system prompt (the full voice pack)
// is marked for prompt caching since a weekly batch reuses it across ~14
// calls. MOCK_ANTHROPIC=1 routes to the offline stub so the dry run never
// touches the network.
const API_URL = 'https://api.anthropic.com/v1/messages';
const DEFAULT_MODEL = 'claude-sonnet-5';

export function modelName() {
  return process.env.ANTHROPIC_MODEL || DEFAULT_MODEL;
}

export async function complete({ system, user, maxTokens = 3000, temperature = 0.8, hint = '' }) {
  if (process.env.MOCK_ANTHROPIC === '1') {
    const { mockComplete } = await import('./mock.mjs');
    return mockComplete({ system, user, maxTokens, temperature, hint });
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('ANTHROPIC_API_KEY is not set in the Netlify environment variables.');

  const body = {
    model: modelName(),
    max_tokens: maxTokens,
    temperature,
    system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content: user }],
  };

  let lastErr = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1500 * 2 ** attempt));
    let res;
    try {
      res = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      });
    } catch (err) {
      lastErr = err;
      continue;
    }
    if (res.status === 429 || res.status === 529 || res.status >= 500) {
      lastErr = new Error(`Anthropic API ${res.status} (retrying)`);
      continue;
    }
    if (!res.ok) {
      const text = await res.text();
      throw new Error(`Anthropic API ${res.status}: ${text.slice(0, 300)}`);
    }
    const data = await res.json();
    const text = (data.content || [])
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n');
    return text.trim();
  }
  throw lastErr || new Error('Anthropic API failed after retries.');
}

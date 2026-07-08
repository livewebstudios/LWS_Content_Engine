// The publish matrix. Blogs commit to the matching site repo through the
// GitHub API (Netlify builds the site from the commit). Instagram fires the
// Zapier catch webhook only when the feature flag is on. Facebook, Medium,
// and Mailchimp never touch an API: approving them marks them paste-ready.
// Every failure lands on the item as a red flag. Nothing fails silently.
import { readJson, updateJson, batchPath, putBinary, readProjectText } from './store.mjs';
import { getFile, putFile } from './github.mjs';
import { scanItem } from './killlist.mjs';
import { easternDateString } from './eastern.mjs';
import { slugify } from './parse.mjs';

export async function loadSites() {
  return JSON.parse(await readProjectText('config/sites.json'));
}

export function igZapierEnabled() {
  return process.env.IG_ZAPIER_ENABLED === 'true' && Boolean(process.env.ZAPIER_IG_WEBHOOK_URL);
}

function yamlString(value) {
  return JSON.stringify(String(value ?? ''));
}

// Front matter mirrors context/decap-livewebstudios.yml: title, date,
// category, excerpt, draft, body. Optional empties are omitted, exactly the
// way Decap itself writes these files.
export function buildLwsMarkdown(item, dateStr, categories) {
  const fm = [`title: ${yamlString(item.title)}`, `date: ${dateStr}`];
  if (item.category && categories.includes(item.category)) fm.push(`category: ${yamlString(item.category)}`);
  if (item.excerpt) fm.push(`excerpt: ${yamlString(item.excerpt)}`);
  fm.push('draft: false');
  return `---\n${fm.join('\n')}\n---\n${String(item.body || '').trim()}\n`;
}

// jonwolfstudios posts live as a JSON list (a Decap "files" collection), so
// publishing means prepending one object to _content/posts.json.
export function buildJwsPostsJson(item, existingJsonText, dateStr) {
  let data;
  try {
    data = JSON.parse(existingJsonText);
  } catch {
    throw new Error('jonwolfstudios _content/posts.json is not valid JSON. Not touching it.');
  }
  if (!data || !Array.isArray(data.posts)) {
    throw new Error('jonwolfstudios _content/posts.json does not have the expected { "posts": [...] } shape.');
  }
  let slug = item.slug || slugify(item.title);
  const taken = new Set(data.posts.map((p) => p.slug));
  let n = 2;
  while (taken.has(slug)) slug = `${item.slug || slugify(item.title)}-${n++}`;
  const post = {
    title: item.title,
    slug,
    date: dateStr,
    tag: item.tag === 'music' ? 'music' : 'web',
    excerpt: item.excerpt || '',
    body: String(item.body || '').trim(),
  };
  const next = { ...data, posts: [post, ...data.posts] };
  return { content: JSON.stringify(next, null, 2) + '\n', slug };
}

async function publishBlog(item, sites) {
  const site = sites[item.site];
  if (!site) throw new Error(`Unknown site "${item.site}".`);
  if (!site.ready) {
    const err = new Error(`Publishing to ${site.label || item.site} is blocked: ${site.pendingReason || 'site config pending.'}`);
    err.code = 'PENDING_CONFIG';
    throw err;
  }
  const dateStr = easternDateString();

  if (site.type === 'markdown_folder') {
    let slug = item.slug || slugify(item.title);
    let path = `${site.folder}/${dateStr}-${slug}.md`;
    if (await getFile(site.repo, path)) {
      slug = `${slug}-2`;
      path = `${site.folder}/${dateStr}-${slug}.md`;
    }
    const md = buildLwsMarkdown(item, dateStr, site.categories || []);
    const res = await putFile(site.repo, path, md, `New blog post: ${item.title} (via LWS Content Engine)`);
    return { url: res.htmlUrl, path, repo: site.repo };
  }

  if (site.type === 'json_list') {
    const existing = await getFile(site.repo, site.file);
    if (!existing) throw new Error(`${site.repo}/${site.file} was not found. Not creating it from scratch.`);
    const { content, slug } = buildJwsPostsJson(item, existing.content, dateStr);
    const res = await putFile(site.repo, site.file, content, `New note: ${item.title} (via LWS Content Engine)`, existing.sha);
    return { url: res.htmlUrl, path: site.file, repo: site.repo, slug };
  }

  throw new Error(`Site "${item.site}" has an unsupported publish type "${site.type}".`);
}

export function buildZapierPayload(item, imageUrl, week) {
  const tags = (item.hashtags || []).join(' ');
  return {
    week,
    item_id: item.id,
    topic: item.topic || '',
    caption: item.caption || '',
    hashtags: tags,
    caption_full: tags ? `${item.caption}\n\n${tags}` : item.caption || '',
    image_url: imageUrl,
  };
}

async function publishInstagram(item, week, cardBase64) {
  if (!igZapierEnabled()) {
    // Paste-ready mode: approving the item is the whole action.
    return { mode: 'paste' };
  }
  if (!cardBase64) {
    throw new Error('No card image was sent with the approval. Reload the dashboard and approve again.');
  }
  const cardPath = `public/cards/${week}-${item.id}.png`;
  await putBinary(cardPath, cardBase64, `Card image for ${week} ${item.id}`);
  const base = (process.env.URL || '').replace(/\/+$/, '');
  if (!base) throw new Error('Netlify URL env var is missing; cannot build a public card URL for Zapier.');
  const imageUrl = `${base}/cards/${week}-${item.id}.png`;

  const res = await fetch(process.env.ZAPIER_IG_WEBHOOK_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(buildZapierPayload(item, imageUrl, week)),
  });
  if (!res.ok) {
    throw new Error(`Zapier webhook answered ${res.status}. The post did NOT go out.`);
  }
  return { mode: 'zapier', imageUrl };
}

// Approve-and-publish entry point for every channel. Returns the updated item.
export async function publishItem({ week, itemId, cardBase64 = null }) {
  const batch = await readJson(batchPath(week), null);
  if (!batch) throw new Error(`No batch found for the week of ${week}.`);
  const item = batch.items.find((i) => i.id === itemId);
  if (!item) throw new Error(`No item ${itemId} in the ${week} batch.`);
  if (item.status === 'published') return { item, already: true };
  if (item.status === 'killed') throw new Error('This item was killed. Restore it before publishing.');

  // Hard gate: nothing with kill-list violations goes out, ever.
  const violations = scanItem(item);
  if (violations.length > 0) {
    await saveItemState(week, itemId, (i) => {
      i.violations = violations;
      i.status = 'flagged';
    });
    throw new Error(`Blocked by the kill-list (${violations.length} violation${violations.length > 1 ? 's' : ''}). Edit or regenerate first.`);
  }

  try {
    if (item.channel === 'blog') {
      const sites = await loadSites();
      const result = await publishBlog(item, sites);
      return {
        item: await saveItemState(week, itemId, (i) => {
          i.status = 'published';
          i.publishedUrl = result.url;
          i.publishedPath = `${result.repo}/${result.path}`;
          i.publishedAt = new Date().toISOString();
          i.error = null;
        }),
      };
    }

    if (item.channel === 'instagram') {
      const result = await publishInstagram(item, week, cardBase64);
      return {
        item: await saveItemState(week, itemId, (i) => {
          i.status = result.mode === 'zapier' ? 'published' : 'approved';
          i.publishMode = result.mode;
          if (result.imageUrl) i.cardImageUrl = result.imageUrl;
          if (result.mode === 'zapier') i.publishedAt = new Date().toISOString();
          i.error = null;
        }),
        mode: result.mode,
      };
    }

    // Facebook, Medium, Mailchimp: manual paste only, by design.
    return {
      item: await saveItemState(week, itemId, (i) => {
        i.status = 'approved';
        i.publishMode = 'paste';
        i.error = null;
      }),
      mode: 'paste',
    };
  } catch (err) {
    if (err.code !== 'PENDING_CONFIG') {
      await saveItemState(week, itemId, (i) => {
        i.status = 'error';
        i.error = err.message;
      });
    }
    throw err;
  }
}

async function saveItemState(week, itemId, mutateItem) {
  let saved = null;
  await updateJson(batchPath(week), null, (batch) => {
    if (!batch) throw new Error(`Batch ${week} not found while saving.`);
    const item = batch.items.find((i) => i.id === itemId);
    if (!item) throw new Error(`Item ${itemId} not found while saving.`);
    mutateItem(item);
    saved = item;
    return batch;
  }, `Batch ${week}: ${itemId} publish update`);
  return saved;
}

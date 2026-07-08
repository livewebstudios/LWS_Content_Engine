// Batch generation orchestrator. Runs inside the background function (15
// minute budget), calls the Anthropic API once per piece, enforces the
// kill-list on every piece (one automatic revision pass, then a visible
// flag), and saves progress to the batch file after every item so the
// dashboard can watch it fill in.
import { complete } from './anthropic.mjs';
import { normalize, scanItem, describeViolations } from './killlist.mjs';
import { parseLabeled, parseJsonBlock, slugify, wordCount } from './parse.mjs';
import { readJson, updateJson, writeJson, batchPath } from './store.mjs';
import { weekKeyFor } from './eastern.mjs';
import {
  loadVoicePack, buildSystemPrompt, planPrompt, lwsBlogPrompt, lwpBlogPrompt,
  jwsBlogPrompt, igPrompt, fbPrompt, mediumPrompt, mailchimpPrompt,
  revisionPrompt, regenPrompt, audienceList,
} from './prompts.mjs';

const QUEUE_PATH = 'data/topics-queue.json';
const HISTORY_PATH = 'data/topic-history.json';

const EMPTY_QUEUE = { topics: [] };
const EMPTY_HISTORY = { topics: [] };

function nowIso() {
  return new Date().toISOString();
}

function normTopic(t) {
  return String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function topicCollides(topic, historyTopics) {
  const n = normTopic(topic);
  if (!n) return false;
  return historyTopics.some((h) => {
    const hn = normTopic(h);
    return hn === n || (hn.length > 12 && n.includes(hn)) || (n.length > 12 && hn.includes(n));
  });
}

// Normalizes every string field the parser produced (ellipsis fix, trailing
// whitespace) before the kill-list scan.
function normalizeFields(fields) {
  const out = {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = typeof v === 'string' ? normalize(v) : v;
  }
  return out;
}

// One generation call plus at most one automatic kill-list revision pass.
// Returns { fields, violations, revisionApplied, raw }.
async function generateChecked({ system, prompt, hint, maxTokens, parse, extraChecks = null }) {
  const raw = await complete({ system, user: prompt, maxTokens, hint });
  let fields = normalizeFields(parse(raw));
  let violations = scanItem(fields);
  if (extraChecks) violations = violations.concat(extraChecks(fields));
  let revisionApplied = false;

  if (violations.length > 0) {
    revisionApplied = true;
    const fixRaw = await complete({
      system,
      user: revisionPrompt(prompt, raw, describeViolations(violations)),
      maxTokens,
      hint: `${hint}-revision`,
      temperature: 0.4,
    });
    fields = normalizeFields(parse(fixRaw));
    violations = scanItem(fields);
    if (extraChecks) violations = violations.concat(extraChecks(fields));
  }
  return { fields, violations, revisionApplied };
}

// ---------- per-channel parsers ----------

function parseLwsBlog(raw) {
  const p = parseLabeled(raw, ['TITLE', 'CATEGORY', 'EXCERPT', 'META', 'SLUG', 'INTERNAL-LINKS'], 'BODY');
  return {
    title: p.title || '', category: p.category || '', excerpt: p.excerpt || '',
    meta: p.meta || '', slug: slugify(p.slug || p.title || ''), internalLinks: p.internalLinks || '',
    body: p.body || '',
  };
}

function parseLwpBlog(raw) {
  const p = parseLabeled(raw, ['TITLE', 'EXCERPT', 'META', 'SLUG'], 'BODY');
  return {
    title: p.title || '', excerpt: p.excerpt || '', meta: p.meta || '',
    slug: slugify(p.slug || p.title || ''), body: p.body || '',
  };
}

function parseJwsBlog(raw) {
  const p = parseLabeled(raw, ['TITLE', 'EXCERPT', 'SLUG'], 'BODY');
  return {
    title: p.title || '', excerpt: p.excerpt || '',
    slug: slugify(p.slug || p.title || ''), body: p.body || '',
  };
}

function parseIg(raw) {
  const p = parseLabeled(raw, ['CAPTION', 'HASHTAGS', 'CARD'], '__NOBODY__');
  const hashtags = String(p.hashtags || '')
    .split(/\s+/)
    .filter((h) => h.startsWith('#'))
    .slice(0, 5);
  return { caption: p.caption || '', hashtags, cardHeadline: p.card || '' };
}

function parseFb(raw) {
  const p = parseLabeled(raw, ['SHAPE', 'FIRST-COMMENT'], 'BODY');
  const shape = /quick/i.test(p.shape || '') ? 'quick' : 'story';
  const fc = (p.firstComment || '').trim();
  return {
    shape,
    firstComment: !fc || /^none$/i.test(fc) ? '' : fc,
    body: p.body || '',
  };
}

function parseMedium(raw) {
  const p = parseLabeled(raw, ['TITLE', 'SUBTITLE', 'TAGS'], 'BODY');
  const mediumTags = String(p.tags || '').split(',').map((t) => t.trim()).filter(Boolean).slice(0, 5);
  return { title: p.title || '', subtitle: p.subtitle || '', mediumTags, body: p.body || '' };
}

function mediumLinkCheck(fields) {
  if (!/livewebstudios\.com\/blog/i.test(fields.body || '')) {
    return [{
      id: 'missing-lws-link',
      label: 'Missing the required contextual link to https://livewebstudios.com/blog/',
      match: '(no link found)', excerpt: 'Weave one inline markdown link to https://livewebstudios.com/blog/ into the body.',
      field: 'body',
    }];
  }
  return [];
}

function parseMailchimpPack(raw) {
  const sections = {};
  const re = /^===\s*(BNI|CUSTOMERS|CONTACTS|MUSICIANS)\s*===$/gim;
  const marks = [];
  let m;
  while ((m = re.exec(raw)) !== null) marks.push({ key: m[1].toUpperCase(), index: m.index, len: m[0].length });
  for (let i = 0; i < marks.length; i++) {
    const chunk = raw.slice(marks[i].index + marks[i].len, i + 1 < marks.length ? marks[i + 1].index : undefined);
    const p = parseLabeled(chunk, ['SUBJECT'], 'BODY');
    sections[marks[i].key.toLowerCase()] = { subject: p.subject || '', body: (p.body || chunk).trim() };
  }
  return sections;
}

// ---------- batch skeleton ----------

function itemSkeleton(id, extra) {
  return {
    id,
    status: 'queued',
    violations: [],
    error: null,
    publishedUrl: null,
    publishedAt: null,
    regenNote: null,
    regenCount: 0,
    revisionApplied: false,
    ...extra,
  };
}

function buildItems(plan, mediumCount) {
  const items = [
    itemSkeleton('lws-blog', {
      channel: 'blog', site: 'livewebstudios', kind: 'anchor', label: 'LWS BLOG · ANCHOR',
      topic: plan.lwsBlog.topic, angle: plan.lwsBlog.angle || '', source: plan.lwsBlog.source || 'proposed',
      slot: plan.lwsBlog,
    }),
    itemSkeleton('lwp-blog', {
      channel: 'blog', site: 'livewebphotos', kind: 'standalone', label: 'LWP BLOG · IMAGE-LED',
      topic: plan.lwpBlog.topic, angle: plan.lwpBlog.angle || '', source: plan.lwpBlog.source || 'proposed',
      slot: plan.lwpBlog,
    }),
    itemSkeleton('jws-blog', {
      channel: 'blog', site: 'jonwolfstudios', kind: 'standalone', label: 'JWS BLOG · NOTES',
      topic: plan.jwsBlog.topic, angle: plan.jwsBlog.angle || '', source: plan.jwsBlog.source || 'proposed',
      tag: plan.jwsBlog.musicAdjacent ? 'music' : 'web',
      slot: plan.jwsBlog,
    }),
    itemSkeleton('ig-1', {
      channel: 'instagram', kind: 'derived', label: 'INSTAGRAM · FROM ANCHOR',
      topic: plan.lwsBlog.topic, source: 'anchor',
    }),
    itemSkeleton('ig-2', {
      channel: 'instagram', kind: 'standalone', label: 'INSTAGRAM · STANDALONE',
      topic: plan.igStandalone.topic, angle: plan.igStandalone.angle || '', source: plan.igStandalone.source || 'proposed',
      slot: plan.igStandalone,
    }),
    itemSkeleton('fb-1', {
      channel: 'facebook', kind: 'derived', label: 'FACEBOOK · FROM ANCHOR',
      topic: plan.lwsBlog.topic, source: 'anchor',
    }),
    itemSkeleton('fb-2', {
      channel: 'facebook', kind: 'standalone', label: 'FACEBOOK · STANDALONE',
      topic: plan.fbStandalone.topic, angle: plan.fbStandalone.angle || '', source: plan.fbStandalone.source || 'proposed',
      slot: plan.fbStandalone,
    }),
  ];

  const mediums = Array.isArray(plan.medium) ? plan.medium.slice(0, mediumCount) : [];
  mediums.forEach((slot, i) => {
    items.push(itemSkeleton(`medium-${i + 1}`, {
      channel: 'medium', kind: 'standalone', label: mediums.length > 1 ? `MEDIUM · ${i + 1}` : 'MEDIUM',
      topic: slot.topic, angle: slot.angle || '', source: slot.source || 'proposed', slot,
    }));
  });

  for (const a of audienceList()) {
    items.push(itemSkeleton(`mc-${a.key}`, {
      channel: 'mailchimp', audience: a.key, label: `NEWSLETTER · ${a.label.toUpperCase()}`,
      topic: plan.newsletter.topic, angle: plan.newsletter.angle || '', source: plan.newsletter.source || 'proposed',
      slot: plan.newsletter,
    }));
  }
  return items;
}

// ---------- plan ----------

async function planWeek(system, { jonTopics, historyTopics, mediumCount }) {
  const prompt = planPrompt({ jonTopics, historyTopics, mediumCount });
  let raw = await complete({ system, user: prompt, maxTokens: 2000, temperature: 0.7, hint: 'plan' });
  let plan;
  try {
    plan = parseJsonBlock(raw);
  } catch {
    raw = await complete({
      system,
      user: `${prompt}\n\nYour previous reply was not valid JSON. Reply with ONLY the JSON object.`,
      maxTokens: 2000, temperature: 0.5, hint: 'plan',
    });
    plan = parseJsonBlock(raw);
  }

  for (const key of ['lwsBlog', 'lwpBlog', 'jwsBlog', 'igStandalone', 'fbStandalone', 'newsletter']) {
    if (!plan[key] || !plan[key].topic) throw new Error(`Week plan is missing the ${key} slot.`);
  }
  if (!Array.isArray(plan.medium) || plan.medium.length < 1) throw new Error('Week plan is missing the medium slot.');

  // Anti-repeat check. One retry, then a visible collision flag.
  const collisions = collectCollisions(plan, historyTopics);
  if (collisions.length > 0) {
    const retryRaw = await complete({
      system,
      user: `${prompt}\n\nYour previous plan reused topics that are already in the history: ${collisions.join(' | ')}. Replace those with fresh topics. Reply with ONLY the JSON object.`,
      maxTokens: 2000, temperature: 0.8, hint: 'plan',
    });
    try {
      const retryPlan = parseJsonBlock(retryRaw);
      if (retryPlan && retryPlan.lwsBlog) plan = retryPlan;
    } catch { /* keep the first plan; collisions get flagged below */ }
  }
  plan.__collisions = collectCollisions(plan, historyTopics);
  return plan;
}

function collectCollisions(plan, historyTopics) {
  const out = [];
  const slots = [plan.lwsBlog, plan.lwpBlog, plan.jwsBlog, plan.igStandalone, plan.fbStandalone, plan.newsletter, ...(plan.medium || [])];
  for (const s of slots) {
    if (s && s.topic && s.source !== 'jon' && topicCollides(s.topic, historyTopics)) out.push(s.topic);
  }
  return out;
}

// ---------- item generation ----------

async function generateItemContent(system, item, anchor) {
  if (item.id === 'lws-blog') {
    return generateChecked({ system, prompt: lwsBlogPrompt(item.slot), hint: 'lws-blog', maxTokens: 3500, parse: parseLwsBlog });
  }
  if (item.id === 'lwp-blog') {
    return generateChecked({ system, prompt: lwpBlogPrompt(item.slot), hint: 'lwp-blog', maxTokens: 2500, parse: parseLwpBlog });
  }
  if (item.id === 'jws-blog') {
    return generateChecked({ system, prompt: jwsBlogPrompt(item.slot), hint: 'jws-blog', maxTokens: 2500, parse: parseJwsBlog });
  }
  if (item.channel === 'instagram') {
    return generateChecked({
      system, hint: 'ig', maxTokens: 800, parse: parseIg,
      prompt: igPrompt({ kind: item.kind, slot: item.slot, anchor }),
    });
  }
  if (item.channel === 'facebook') {
    return generateChecked({
      system, hint: 'fb', maxTokens: 1200, parse: parseFb,
      prompt: fbPrompt({ kind: item.kind, slot: item.slot, anchor }),
    });
  }
  if (item.channel === 'medium') {
    return generateChecked({
      system, hint: 'medium', maxTokens: 5000, parse: parseMedium,
      prompt: mediumPrompt(item.slot), extraChecks: mediumLinkCheck,
    });
  }
  throw new Error(`No generator for item ${item.id}`);
}

function applyFields(item, fields) {
  Object.assign(item, fields);
  if (fields.body) item.wordCount = wordCount(fields.body);
  if (fields.caption) item.charCount = fields.caption.length;
}

function finishItem(item, result) {
  applyFields(item, result.fields);
  item.violations = result.violations;
  item.revisionApplied = result.revisionApplied;
  item.status = result.violations.length > 0 ? 'flagged' : 'pending';
  item.error = null;
}

async function saveItem(week, item) {
  await updateJson(batchPath(week), null, (batch) => {
    if (!batch) throw new Error(`Batch ${week} disappeared mid-generation.`);
    const idx = batch.items.findIndex((i) => i.id === item.id);
    if (idx === -1) batch.items.push(item);
    else batch.items[idx] = item;
    batch.progress = {
      done: batch.items.filter((i) => !['queued', 'generating'].includes(i.status)).length,
      total: batch.items.length,
    };
    return batch;
  }, `Batch ${week}: ${item.id} ${item.status}`);
}

// ---------- public entry points ----------

export async function runBatchGeneration({ force = false, requestedBy = 'manual', mediumCount = 1 } = {}) {
  const week = weekKeyFor();
  const existing = await readJson(batchPath(week), null);
  if (existing && !force) {
    return { skipped: true, reason: `A batch for the week of ${week} already exists.`, week };
  }

  const pack = await loadVoicePack();
  const system = buildSystemPrompt(pack);
  const queue = (await readJson(QUEUE_PATH, EMPTY_QUEUE)) || EMPTY_QUEUE;
  const history = (await readJson(HISTORY_PATH, EMPTY_HISTORY)) || EMPTY_HISTORY;

  const jonTopics = queue.topics.filter((t) => !t.used).map((t) => t.topic);
  const historyTopics = history.topics.map((t) => t.topic);

  let batch = {
    week,
    generatedAt: nowIso(),
    requestedBy,
    status: 'generating',
    error: null,
    progress: { done: 0, total: 0 },
    items: [],
  };
  await writeJson(batchPath(week), batch, `Batch ${week}: generation started (${requestedBy})`);

  let plan;
  try {
    plan = await planWeek(system, { jonTopics, historyTopics, mediumCount });
  } catch (err) {
    batch.status = 'error';
    batch.error = `Week planning failed: ${err.message}`;
    await writeJson(batchPath(week), batch, `Batch ${week}: plan failed`);
    throw err;
  }

  batch.items = buildItems(plan, mediumCount);

  // Visible flag on any slot that still collides with history after the retry.
  for (const item of batch.items) {
    if (plan.__collisions.includes(item.topic)) {
      item.violations.push({
        id: 'topic-collision', field: 'topic', match: item.topic,
        label: 'Topic repeats the history. Regenerate with a note, or edit the topic.',
        excerpt: item.topic,
      });
    }
  }
  await writeJson(batchPath(week), batch, `Batch ${week}: plan ready, ${batch.items.length} items`);

  // Record every planned topic and consume Jon's queue entries now, so a
  // mid-run crash can never lead to topic reuse later.
  await recordTopics(week, plan);
  await consumeQueueTopics(week, plan, jonTopics);

  // Anchor first; derived items read it.
  const anchorItem = batch.items.find((i) => i.id === 'lws-blog');
  for (const item of batch.items.filter((i) => i.channel !== 'mailchimp')) {
    try {
      const result = await generateItemContent(system, item, anchorItem);
      const collision = item.violations.find((v) => v.id === 'topic-collision');
      finishItem(item, result);
      if (collision) {
        item.violations.push(collision);
        item.status = 'flagged';
      }
    } catch (err) {
      item.status = 'error';
      item.error = err.message;
    }
    await saveItem(week, item);
  }

  // Newsletter four-pack: one call, four items.
  const mcItems = batch.items.filter((i) => i.channel === 'mailchimp');
  try {
    const raw = await complete({ system, user: mailchimpPrompt(plan.newsletter), maxTokens: 3000, hint: 'mailchimp' });
    let sections = parseMailchimpPack(normalize(raw));
    const packViolations = Object.values(sections).flatMap((s) => scanItem(s));
    if (packViolations.length > 0) {
      const fixRaw = await complete({
        system,
        user: revisionPrompt(mailchimpPrompt(plan.newsletter), raw, describeViolations(packViolations)),
        maxTokens: 3000, hint: 'mailchimp-revision',
      });
      sections = parseMailchimpPack(normalize(fixRaw));
    }
    for (const item of mcItems) {
      const section = sections[item.audience];
      if (!section || !section.body) {
        item.status = 'error';
        item.error = `The ${item.audience} newsletter section was missing from the model output.`;
      } else {
        item.subject = normalize(section.subject);
        item.body = normalize(section.body);
        item.wordCount = wordCount(item.body);
        item.violations = scanItem(item);
        item.revisionApplied = packViolations.length > 0;
        item.status = item.violations.length > 0 ? 'flagged' : 'pending';
      }
      await saveItem(week, item);
    }
  } catch (err) {
    for (const item of mcItems) {
      item.status = 'error';
      item.error = err.message;
      await saveItem(week, item);
    }
  }

  await updateJson(batchPath(week), null, (b) => {
    if (!b) return b;
    b.status = 'ready';
    b.finishedAt = nowIso();
    return b;
  }, `Batch ${week}: ready for review`);

  return { week, ok: true };
}

async function recordTopics(week, plan) {
  const entries = [];
  const push = (slotName, slot) => {
    if (slot && slot.topic) entries.push({ topic: slot.topic, week, slot: slotName, source: slot.source || 'proposed', usedAt: nowIso() });
  };
  push('lws-blog', plan.lwsBlog);
  push('lwp-blog', plan.lwpBlog);
  push('jws-blog', plan.jwsBlog);
  push('ig-standalone', plan.igStandalone);
  push('fb-standalone', plan.fbStandalone);
  (plan.medium || []).forEach((s, i) => push(`medium-${i + 1}`, s));
  push('newsletter', plan.newsletter);

  await updateJson(HISTORY_PATH, EMPTY_HISTORY, (h) => {
    h.topics = h.topics || [];
    h.topics.push(...entries);
    return h;
  }, `Topic history: week of ${week}`);
}

async function consumeQueueTopics(week, plan, jonTopics) {
  const consumed = new Set((plan.consumedJonTopics || []).map(normTopic));
  const assigned = new Set(
    [plan.lwsBlog, plan.lwpBlog, plan.jwsBlog, plan.igStandalone, plan.fbStandalone, plan.newsletter, ...(plan.medium || [])]
      .filter(Boolean).map((s) => normTopic(s.topic)),
  );
  if (jonTopics.length === 0) return;
  await updateJson(QUEUE_PATH, EMPTY_QUEUE, (q) => {
    for (const t of q.topics || []) {
      if (t.used) continue;
      const n = normTopic(t.topic);
      if (consumed.has(n) || assigned.has(n)) t.used = { week };
    }
    return q;
  }, `Topics queue: consumed for week of ${week}`);
}

export async function regenerateItem({ week, itemId, note = '' }) {
  const batch = await readJson(batchPath(week), null);
  if (!batch) throw new Error(`No batch found for the week of ${week}.`);
  const item = batch.items.find((i) => i.id === itemId);
  if (!item) throw new Error(`No item ${itemId} in the ${week} batch.`);

  item.status = 'generating';
  await saveItem(week, item);

  try {
    const pack = await loadVoicePack();
    const system = buildSystemPrompt(pack);
    const anchor = batch.items.find((i) => i.id === 'lws-blog');

    let originalPrompt;
    let parse;
    let maxTokens = 2500;
    let extraChecks = null;
    let hint = `regen-${item.channel}`;

    if (item.channel === 'mailchimp') {
      const aud = audienceList().find((a) => a.key === item.audience);
      originalPrompt = [
        `TASK: Write ONE newsletter version for the "${aud.label}" audience.`,
        `Audience notes: ${aud.note}`,
        `Theme: ${item.topic}`,
        'Mode D newsletter rules apply. Plain text, 120 to 250 words. Subject line in sentence case.',
        'Output EXACTLY:',
        'SUBJECT: ...',
        'BODY:',
        '(the newsletter text)',
      ].join('\n');
      parse = (raw) => {
        const p = parseLabeled(raw, ['SUBJECT'], 'BODY');
        return { subject: p.subject || '', body: p.body || '' };
      };
    } else if (item.id === 'lws-blog') {
      originalPrompt = lwsBlogPrompt(item.slot); parse = parseLwsBlog; maxTokens = 3500;
    } else if (item.id === 'lwp-blog') {
      originalPrompt = lwpBlogPrompt(item.slot); parse = parseLwpBlog;
    } else if (item.id === 'jws-blog') {
      originalPrompt = jwsBlogPrompt(item.slot); parse = parseJwsBlog;
    } else if (item.channel === 'instagram') {
      originalPrompt = igPrompt({ kind: item.kind, slot: item.slot, anchor }); parse = parseIg; maxTokens = 800;
    } else if (item.channel === 'facebook') {
      originalPrompt = fbPrompt({ kind: item.kind, slot: item.slot, anchor }); parse = parseFb; maxTokens = 1200;
    } else if (item.channel === 'medium') {
      originalPrompt = mediumPrompt(item.slot); parse = parseMedium; maxTokens = 5000; extraChecks = mediumLinkCheck;
    } else {
      throw new Error(`Cannot regenerate item ${itemId}.`);
    }

    const prevContent = item.body || item.caption || '';
    const result = await generateChecked({
      system,
      prompt: regenPrompt(originalPrompt, prevContent, note || 'No note given. Take a fresh angle on the same topic.'),
      hint, maxTokens, parse, extraChecks,
    });

    finishItem(item, result);
    item.regenNote = note;
    item.regenCount = (item.regenCount || 0) + 1;
    item.publishedUrl = null;
    item.publishedAt = null;
  } catch (err) {
    item.status = 'error';
    item.error = err.message;
  }
  await saveItem(week, item);
  return { week, itemId, status: item.status };
}

export async function addMediumItem({ week }) {
  const batch = await readJson(batchPath(week), null);
  if (!batch) throw new Error(`No batch found for the week of ${week}.`);
  const existingMediums = batch.items.filter((i) => i.channel === 'medium');
  const nextId = `medium-${existingMediums.length + 1}`;

  const pack = await loadVoicePack();
  const system = buildSystemPrompt(pack);
  const history = (await readJson(HISTORY_PATH, EMPTY_HISTORY)) || EMPTY_HISTORY;
  const historyTopics = history.topics.map((t) => t.topic);

  const raw = await complete({
    system,
    user: [
      'TASK: Jon asked for a second Medium article this week. Propose ONE fresh Medium topic.',
      `Topics already used or planned, never repeat: ${historyTopics.concat(batch.items.map((i) => i.topic)).filter(Boolean).join(' | ')}`,
      'Respond with ONLY JSON: {"topic": "...", "angle": "..."}',
    ].join('\n'),
    maxTokens: 500, temperature: 0.9, hint: 'add-medium-plan',
  });
  const slot = parseJsonBlock(raw);
  if (!slot.topic) throw new Error('Could not get a fresh Medium topic from the model.');
  slot.source = 'proposed';

  const item = itemSkeleton(nextId, {
    channel: 'medium', kind: 'standalone', label: `MEDIUM · ${existingMediums.length + 1}`,
    topic: slot.topic, angle: slot.angle || '', source: 'proposed', slot,
    status: 'generating',
  });
  await saveItem(week, item);

  try {
    const result = await generateChecked({
      system, prompt: mediumPrompt(slot), hint: 'medium', maxTokens: 5000,
      parse: parseMedium, extraChecks: mediumLinkCheck,
    });
    finishItem(item, result);
    await updateJson(HISTORY_PATH, EMPTY_HISTORY, (h) => {
      h.topics = h.topics || [];
      h.topics.push({ topic: slot.topic, week, slot: nextId, source: 'proposed', usedAt: nowIso() });
      return h;
    }, `Topic history: extra Medium for ${week}`);
  } catch (err) {
    item.status = 'error';
    item.error = err.message;
  }
  await saveItem(week, item);
  return { week, itemId: nextId, status: item.status };
}

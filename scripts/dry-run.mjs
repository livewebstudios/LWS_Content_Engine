// End-to-end dry run. No network: Anthropic is mocked (with one deliberately
// dirty response to prove the kill-list catch-and-revise pass), GitHub is an
// in-memory stub, and data writes go to .dryrun-data/. Run with:
//   npm run dry-run
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);

// Wire up the offline environment BEFORE importing the app modules.
process.env.MOCK_ANTHROPIC = '1';
process.env.MOCK_GITHUB = '1';
process.env.LOCAL_DATA_DIR = path.join(root, '.dryrun-data');
process.env.LOCAL_CONTEXT_DIR = path.join(root, 'context');
process.env.IG_ZAPIER_ENABLED = 'false';
delete process.env.ZAPIER_IG_WEBHOOK_URL;

fs.rmSync(process.env.LOCAL_DATA_DIR, { recursive: true, force: true });
fs.mkdirSync(path.join(process.env.LOCAL_DATA_DIR, 'data/batches'), { recursive: true });

const { scan, normalize, scanItem } = await import('../netlify/functions/lib/killlist.mjs');
const { isSundayNinePmEastern, weekKeyFor, easternDateString } = await import('../netlify/functions/lib/eastern.mjs');
const { runBatchGeneration, regenerateItem, addMediumItem } = await import('../netlify/functions/lib/generate.mjs');
const { buildLwsMarkdown, buildJwsPostsJson, buildZapierPayload, publishItem, igZapierEnabled } = await import('../netlify/functions/lib/publish.mjs');
const { mockSeed, mockGithub } = await import('../netlify/functions/lib/github.mjs');
const { readJson, writeJson, batchPath } = await import('../netlify/functions/lib/store.mjs');
const { slugify } = await import('../netlify/functions/lib/parse.mjs');

let pass = 0;
let fail = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) {
    pass++;
    console.log(`  PASS  ${name}`);
  } else {
    fail++;
    failures.push(name);
    console.log(`  FAIL  ${name}${detail ? ` :: ${detail}` : ''}`);
  }
}

console.log('\n=== 1. Kill-list scanner ===');
check('em dash caught', scan('The site — fast and clean').some((v) => v.id === 'em-dash'));
check('disguised em dash caught', scan('The site - fast and clean').some((v) => v.id === 'disguised-em-dash'));
check('markdown bullet not flagged', !scan('Points:\n- first thing\n- second thing').some((v) => v.id === 'disguised-em-dash'));
check('"leverage" caught', scan('We can leverage this').some((v) => v.id === 'leverage'));
check('"don\'t hesitate" caught', scan("Don't hesitate to reach out").length > 0);
check('"Submit" caught', scan('Submit the form').some((v) => v.id === 'submit'));
check('clean Jon text passes', scan('The old site worked. This one is just faster. Call me anytime.').length === 0);
check('ellipsis normalize', normalize('wait for it...done') === 'wait for it…done');

console.log('\n=== 2. Eastern time gate (DST both sides) ===');
check('Mon 01:00 UTC in July = Sun 9 PM EDT fires', isSundayNinePmEastern(new Date('2026-07-13T01:00:00Z')));
check('Mon 02:00 UTC in July does not fire', !isSundayNinePmEastern(new Date('2026-07-13T02:00:00Z')));
check('Mon 02:00 UTC in January = Sun 9 PM EST fires', isSundayNinePmEastern(new Date('2026-01-12T02:00:00Z')));
check('Mon 01:00 UTC in January does not fire', !isSundayNinePmEastern(new Date('2026-01-12T01:00:00Z')));
check('Sunday night maps to next Monday', weekKeyFor(new Date('2026-07-13T01:00:00Z')) === '2026-07-13');
check('midweek maps back to its Monday', weekKeyFor(new Date('2026-07-15T16:00:00Z')) === '2026-07-13');

console.log('\n=== 3. Full batch generation (mocked model, 1 dirty response) ===');
await writeJson('data/topics-queue.json', {
  topics: [
    { topic: 'Why I answer my own phone', addedAt: '2026-07-01T12:00:00Z', used: null },
    { topic: 'What AI actually does for a plumbing company', addedAt: '2026-07-02T12:00:00Z', used: null },
  ],
}, 'seed');
await writeJson('data/topic-history.json', {
  topics: [{ topic: 'The hidden cost of outdated hosting', week: '2026-06-29', slot: 'lws-blog', source: 'proposed', usedAt: '2026-06-28T01:00:00Z' }],
}, 'seed');

const genResult = await runBatchGeneration({ requestedBy: 'dry-run' });
const week = genResult.week;
const batch = await readJson(batchPath(week), null);

check('batch created and ready', batch && batch.status === 'ready', batch && batch.status);
check('12 items generated', batch.items.length === 12, `got ${batch.items.length}`);
check('all channels present', ['blog', 'instagram', 'facebook', 'medium', 'mailchimp'].every((c) => batch.items.some((i) => i.channel === c)));
check('3 blog posts, one per site', batch.items.filter((i) => i.channel === 'blog').length === 3
  && ['livewebstudios', 'livewebphotos', 'jonwolfstudios'].every((s) => batch.items.some((i) => i.site === s)));
check('2 Instagram + 2 Facebook', batch.items.filter((i) => i.channel === 'instagram').length === 2
  && batch.items.filter((i) => i.channel === 'facebook').length === 2);
check('4 newsletter audiences', ['bni', 'customers', 'contacts', 'musicians'].every((a) => batch.items.some((i) => i.audience === a)));

const anchor = batch.items.find((i) => i.id === 'lws-blog');
check('anchor used Jon topic #1', anchor.topic === 'Why I answer my own phone' && anchor.source === 'jon');
check('dirty anchor was auto-revised clean', anchor.revisionApplied === true && anchor.violations.length === 0);
check('every item passed the kill-list', batch.items.every((i) => i.status === 'pending'),
  batch.items.filter((i) => i.status !== 'pending').map((i) => `${i.id}=${i.status}`).join(','));
check('no em dash anywhere in the batch', !JSON.stringify(batch).includes('—'));
check('IG captions + hashtags in shape', batch.items.filter((i) => i.channel === 'instagram')
  .every((i) => i.caption && i.hashtags.length >= 3 && i.hashtags.length <= 5 && i.cardHeadline));
check('Medium body links to the LWS blog', /livewebstudios\.com\/blog/.test(batch.items.find((i) => i.channel === 'medium').body));
check('JWS item carries a music/web tag', ['music', 'web'].includes(batch.items.find((i) => i.id === 'jws-blog').tag));

const queueAfter = await readJson('data/topics-queue.json');
check('Jon topics consumed from queue', queueAfter.topics.every((t) => t.used && t.used.week === week));
const historyAfter = await readJson('data/topic-history.json');
check('topic history recorded 7 new entries (one per slot)', historyAfter.topics.length === 1 + 7, `got ${historyAfter.topics.length}`);

console.log('\n=== 4. Regenerate with a note ===');
await regenerateItem({ week, itemId: 'ig-2', note: 'Less pitchy. Make it about the feeling of a fast site.' });
const batch2 = await readJson(batchPath(week), null);
const ig2 = batch2.items.find((i) => i.id === 'ig-2');
check('regen leaves item pending and clean', ig2.status === 'pending' && ig2.violations.length === 0);
check('regen note + count recorded', ig2.regenNote.includes('Less pitchy') && ig2.regenCount === 1);

console.log('\n=== 5. Add a second Medium piece ===');
await addMediumItem({ week });
const batch3 = await readJson(batchPath(week), null);
check('medium-2 exists and is clean', (() => {
  const m2 = batch3.items.find((i) => i.id === 'medium-2');
  return m2 && m2.status === 'pending' && m2.violations.length === 0;
})());
check('extra Medium topic recorded in history', (await readJson('data/topic-history.json')).topics.length === 9);

console.log('\n=== 6. Front matter builders vs the Decap configs ===');
const dateStr = easternDateString(new Date('2026-07-13T16:00:00Z'));
const md = buildLwsMarkdown(anchor, dateStr, ['AI', 'SEO', 'Web Design', 'Web Hosting', 'WordPress', 'Case Study', 'Small Business', 'LWS News', 'Tutorial']);
check('LWS front matter opens and closes', md.startsWith('---\n') && md.includes('\n---\n'));
check('LWS front matter has title/date/draft', /title: ".+"/.test(md) && md.includes(`date: ${dateStr}`) && md.includes('draft: false'));
check('LWS category is from the Decap list', /category: "Web Hosting"/.test(md));
check('LWS markdown has no em dash', !md.includes('—'));
const fmKeys = md.split('\n---\n')[0].split('\n').slice(1).map((l) => l.split(':')[0]).filter(Boolean);
check('LWS front matter uses only Decap fields', fmKeys.every((k) => ['title', 'date', 'category', 'tags', 'thumbnail', 'excerpt', 'draft'].includes(k)), fmKeys.join(','));

const jwsFixture = JSON.stringify({ posts: [{ title: 'Old note', slug: 'old-note', date: '2026-06-10', tag: 'web', excerpt: 'x', body: 'y' }] });
const jwsItem = batch3.items.find((i) => i.id === 'jws-blog');
const { content: jwsJson, slug: jwsSlug } = buildJwsPostsJson(jwsItem, jwsFixture, dateStr);
const parsed = JSON.parse(jwsJson);
check('JWS new post prepended', parsed.posts.length === 2 && parsed.posts[0].slug === jwsSlug && parsed.posts[1].slug === 'old-note');
check('JWS post has exactly the Decap fields', JSON.stringify(Object.keys(parsed.posts[0]).sort()) === JSON.stringify(['body', 'date', 'excerpt', 'slug', 'tag', 'title']));
check('JWS slug collision gets a suffix', buildJwsPostsJson({ ...jwsItem, slug: 'old-note' }, jwsFixture, dateStr).slug === 'old-note-2');

console.log('\n=== 7. Publish matrix in paste-ready mode (mock GitHub, no live calls) ===');
mockSeed('jonwolfstudios', '_content/posts.json', jwsFixture);

const lwsPub = await publishItem({ week, itemId: 'lws-blog' });
check('LWS blog commits to _posts/DATE-slug.md', lwsPub.item.status === 'published'
  && lwsPub.item.publishedPath.startsWith('livewebstudios/_posts/') && lwsPub.item.publishedPath.endsWith('.md'));

const jwsPub = await publishItem({ week, itemId: 'jws-blog' });
check('JWS blog updates _content/posts.json', jwsPub.item.status === 'published'
  && jwsPub.item.publishedPath === 'jonwolfstudios/_content/posts.json');
const committedJws = JSON.parse(mockGithub().files.get('jonwolfstudios/_content/posts.json').content);
check('JWS committed list grew to 2', committedJws.posts.length === 2);

let lwpBlocked = false;
try {
  await publishItem({ week, itemId: 'lwp-blog' });
} catch (err) {
  lwpBlocked = err.code === 'PENDING_CONFIG';
}
check('LWP publish is blocked until its Decap config arrives', lwpBlocked);
const lwpAfter = (await readJson(batchPath(week))).items.find((i) => i.id === 'lwp-blog');
check('LWP block is not treated as an item error', lwpAfter.status === 'pending' && !lwpAfter.error);

check('IG Zapier flag is OFF in this run', igZapierEnabled() === false);
const igPub = await publishItem({ week, itemId: 'ig-1' });
check('IG approve in paste mode marks it approved, fires nothing', igPub.mode === 'paste' && igPub.item.status === 'approved');

const fbPub = await publishItem({ week, itemId: 'fb-1' });
const mcPub = await publishItem({ week, itemId: 'mc-bni' });
const mdPub = await publishItem({ week, itemId: 'medium-1' });
check('FB / Mailchimp / Medium approve = paste-ready, no API calls', [fbPub, mcPub, mdPub].every((r) => r.mode === 'paste' && r.item.status === 'approved'));

const commits = mockGithub().commits;
check('exactly 2 site-repo commits happened (LWS + JWS), nothing else', commits.length === 2
  && commits.every((c) => ['livewebstudios', 'jonwolfstudios'].includes(c.repo)), JSON.stringify(commits.map((c) => c.repo)));

console.log('\n=== 8. Publish gate refuses dirty content ===');
{
  const b = await readJson(batchPath(week));
  b.items.find((i) => i.id === 'fb-2').body = 'We leverage cutting-edge solutions — moving forward.';
  await writeJson(batchPath(week), b, 'dirty edit');
}
let dirtyBlocked = false;
try {
  await publishItem({ week, itemId: 'fb-2' });
} catch (err) {
  dirtyBlocked = /kill-list/i.test(err.message);
}
check('kill-list violations block publishing', dirtyBlocked);
const fb2After = (await readJson(batchPath(week))).items.find((i) => i.id === 'fb-2');
check('blocked item is flagged with its violations', fb2After.status === 'flagged' && fb2After.violations.length >= 3);

console.log('\n=== 9. Zapier payload shape (built, not fired) ===');
const igItem = (await readJson(batchPath(week))).items.find((i) => i.id === 'ig-1');
const payload = buildZapierPayload(igItem, 'https://example.netlify.app/cards/x.png', week);
check('payload carries caption, hashtags, image_url', payload.caption.length > 0 && payload.hashtags.startsWith('#') && payload.image_url.endsWith('.png'));
check('payload caption_full = caption + tags', payload.caption_full === `${igItem.caption}\n\n${(igItem.hashtags || []).join(' ')}`);

console.log(`\n${'='.repeat(52)}`);
console.log(`DRY RUN: ${pass} passed, ${fail} failed${fail ? ' -> ' + failures.join(' | ') : ''}`);
console.log('No live publishes happened: Anthropic mocked, GitHub in memory, Zapier never called.');
process.exit(fail ? 1 : 0);

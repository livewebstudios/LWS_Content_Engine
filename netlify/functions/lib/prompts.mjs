// Prompt assembly. The system prompt is the full voice pack (the three
// context files, verbatim). Item prompts carry the per-platform shape rules
// and an exact output template the parser reads back.
import { readProjectText } from './store.mjs';

const VOICE_FILES = ['jon_voice_master.md', 'default_writing_metrics.md', 'clients.md'];

export async function loadVoicePack() {
  const pack = {};
  for (const name of VOICE_FILES) {
    pack[name] = await readProjectText(`context/${name}`);
  }
  return pack;
}

export function buildSystemPrompt(pack) {
  return [
    'You write as Jon Wolf, owner of Live Web Studios (livewebstudios.com), North Jersey, building since 2004.',
    'The three documents below are the ONLY voice and context sources. Follow them exactly. Do not invent clients, numbers, or history that is not in them.',
    '',
    '=== VOICE LAYER: jon_voice_master.md ===',
    pack['jon_voice_master.md'],
    '',
    '=== STRUCTURE LAYER: default_writing_metrics.md ===',
    pack['default_writing_metrics.md'],
    '',
    '=== CLIENT CONTEXT: clients.md ===',
    pack['clients.md'],
    '',
    '=== NON-NEGOTIABLES (every output, including headlines and image card text) ===',
    '- Zero em dashes anywhere. Not one. Use an ellipsis, a period, or a comma per the Part 1 kill-list. Never a hyphen with spaces around it as a substitute.',
    '- Run the full Part 1 structural kill-list as a final pass before you answer.',
    '- Never use: "Submit", "Click Here", bare "Learn More", "Don\'t hesitate to reach out", "Schedule a free consultation".',
    '- Approved CTAs: "Let\'s talk." / "Reach out." / "Call me." / "We should talk about this."',
    '- "AI Platformed" is always capitalized, always a proper term.',
    '- Banned vocabulary from Part 2 applies everywhere: no utilize, leverage, synergy, solutions, comprehensive, seamless, robust, streamlined, delve, game-changing.',
    '- Follow the output template you are given EXACTLY. No commentary before or after it.',
  ].join('\n');
}

// LWS and LWP service reality, used only to PROPOSE topics when Jon's queue
// does not fill every slot. Derived from the voice files and the live site.
const TOPIC_SEEDS = `
Topic territory to propose from (LWS): migrating small businesses off WordPress onto fast static HTML sites Jon calls AI Platformed (no plugin updates, no security patches, no database overhead), web design for North Jersey trades and professionals, hosting and page speed reality, SEO in plain language, AI consulting and workflow automation for small business (follow-ups, invoices, proposals, repetitive email), what AI actually changes for a plumber or a law office, case-study style observations from real builds, answering the phone as a differentiator.
Topic territory (LWP / livewebphotos.com): before/after image work where the visuals carry the post... photo restoration, cleanup and enhancement of business photos, product shots, headshots, turning phone photos into usable site images.
Topic territory (jonwolfstudios.com): the working-musician side. Gear reality (Mainstage fly rig, Kronos and Nord for drive markets), gig logistics, the music/AI crossover done concretely, notes from two parallel 20-year careers. Web topics in Jon's personal register also fit there.
`.trim();

export function planPrompt({ jonTopics, historyTopics, mediumCount }) {
  return [
    'TASK: Plan this week\'s content slate. You are assigning topics to slots, not writing content yet.',
    '',
    'Slots to fill:',
    '- lwsBlog: the anchor blog post for livewebstudios.com (Mode C1)',
    '- lwpBlog: image-led blog post for livewebphotos.com',
    '- jwsBlog: blog post for jonwolfstudios.com (decide if the topic is music-adjacent)',
    '- igStandalone: a standalone Instagram post topic (a second IG post derives from the anchor separately)',
    '- fbStandalone: a standalone Facebook post topic (a second FB post derives from the anchor separately)',
    `- medium: ${mediumCount} Medium article topic(s). MUST be different from the anchor topic.`,
    '- newsletter: one core newsletter theme (it gets adapted for four audiences later)',
    '',
    jonTopics.length
      ? `Jon entered these topics. They take priority. Use every one of them somewhere before proposing anything, assigned to the best-fitting slots:\n${jonTopics.map((t) => `- ${t}`).join('\n')}`
      : 'Jon entered no topics this week. Propose everything.',
    '',
    'For unfilled slots, propose topics from this territory:',
    TOPIC_SEEDS,
    '',
    historyTopics.length
      ? `Already used, NEVER repeat or closely rephrase any of these:\n${historyTopics.map((t) => `- ${t}`).join('\n')}`
      : 'No topic history yet.',
    '',
    'Every topic must be concrete enough to write from (an angle, an opinion, a specific situation). Not "SEO tips" but "why page speed is the SEO fix nobody wants to do".',
    '',
    'Respond with ONLY a JSON object, no other text, in exactly this shape:',
    '{',
    '  "lwsBlog": {"topic": "...", "angle": "one sentence on the take", "source": "jon" or "proposed"},',
    '  "lwpBlog": {"topic": "...", "angle": "...", "source": "..."},',
    '  "jwsBlog": {"topic": "...", "angle": "...", "source": "...", "musicAdjacent": true or false},',
    '  "igStandalone": {"topic": "...", "angle": "...", "source": "..."},',
    '  "fbStandalone": {"topic": "...", "angle": "...", "source": "..."},',
    '  "medium": [{"topic": "...", "angle": "...", "source": "..."}],',
    '  "newsletter": {"topic": "...", "angle": "...", "source": "..."},',
    '  "consumedJonTopics": ["exact strings from Jon\'s list that you used"]',
    '}',
  ].join('\n');
}

const TEMPLATE_RULES = 'Output EXACTLY the template below. Every label on its own line. No text before the first label, no text after the body.';

export function lwsBlogPrompt(slot) {
  return [
    'TASK: Write this week\'s LWS blog post. This is the ANCHOR piece for the week.',
    `Topic: ${slot.topic}`,
    `Angle: ${slot.angle || 'your call'}`,
    '',
    'Mode C1 (Jon\'s voice, first person, opinion-forward). 600 to 1,000 words.',
    'Shape per the metrics file LWS blog spec: answer the search intent in the first 150 words, H2 section every 150 to 200 words (markdown ##), grade 6 to 9 reading level, one CTA at the close from the approved list.',
    'Category must be exactly one of: AI | SEO | Web Design | Web Hosting | WordPress | Case Study | Small Business | LWS News | Tutorial',
    '',
    TEMPLATE_RULES,
    '',
    'TITLE: the post title, plain and direct',
    'CATEGORY: one from the list above',
    'EXCERPT: 1 to 2 sentences for the blog card',
    'META: search meta description, 155 characters max',
    'SLUG: lowercase-with-dashes',
    'INTERNAL-LINKS: one or two internal link ideas for livewebstudios.com, separated by " ; "',
    'BODY:',
    '(the full post in markdown)',
  ].join('\n');
}

export function lwpBlogPrompt(slot) {
  return [
    'TASK: Write this week\'s Live Web Photos blog post (livewebphotos.com).',
    `Topic: ${slot.topic}`,
    `Angle: ${slot.angle || 'your call'}`,
    '',
    '400 to 700 words, image-led: the before/after images ARE the content and the copy frames them. Blog only, no social echo.',
    'Insert image placeholders on their own lines exactly like: [IMAGE: what the before/after pair should show]',
    'Each image pair gets 1 to 2 sentences of plain-English framing. 3 to 5 image pairs total.',
    'Voice: Jon, plainspoken, demonstration-forward. The visual is the argument.',
    '',
    TEMPLATE_RULES,
    '',
    'TITLE: the post title',
    'EXCERPT: 1 to 2 sentences',
    'META: search meta description, 155 characters max',
    'SLUG: lowercase-with-dashes',
    'BODY:',
    '(the full post in markdown with [IMAGE: ...] placeholders)',
  ].join('\n');
}

export function jwsBlogPrompt(slot) {
  const voice = slot.musicAdjacent
    ? 'Mode E register: Jon writing first person as a working musician on his own site. Not band ghostwriting, not fan language. Gear and gig reality per the Mode E rules.'
    : 'Mode C1 (Jon\'s voice, first person, opinion-forward).';
  return [
    'TASK: Write this week\'s post for jonwolfstudios.com, Jon\'s personal site (music and web).',
    `Topic: ${slot.topic}`,
    `Angle: ${slot.angle || 'your call'}`,
    '',
    voice,
    'These posts are "Notes": shorter and more personal than an LWS post. 300 to 600 words. Blog only, no social echo.',
    '',
    TEMPLATE_RULES,
    '',
    'TITLE: the post title',
    'EXCERPT: 1 to 2 sentences (required)',
    'SLUG: lowercase-with-dashes',
    'BODY:',
    '(the full post in markdown)',
  ].join('\n');
}

export function igPrompt({ kind, slot, anchor }) {
  const source = kind === 'derived'
    ? `Derive it from this week's anchor blog post:\nANCHOR TITLE: ${anchor.title}\nANCHOR EXCERPT: ${anchor.excerpt}\nANCHOR OPENING:\n${String(anchor.body || '').slice(0, 900)}`
    : `Topic: ${slot.topic}\nAngle: ${slot.angle || 'your call'}`;
  return [
    'TASK: Write one Instagram post (caption plus a branded text-graphic card headline).',
    source,
    '',
    'Caption: 125 to 150 characters TOTAL. Hook is line 1. Mode D, visual-forward: the caption supports the card, it does not explain it.',
    'Hashtags: 3 to 5, highly relevant, mid-size topics (roughly 50K to 500K posts). No giant generic tags.',
    'Card headline: the text that goes ON the branded graphic. 9 words max. Punchy, something Jon would say out loud. No quote marks unless it is an actual quote. No em dash, no hyphen-as-pause.',
    '',
    TEMPLATE_RULES,
    '',
    'CAPTION: the caption text (125 to 150 characters)',
    'HASHTAGS: #tag1 #tag2 #tag3',
    'CARD: the card headline',
  ].join('\n');
}

export function fbPrompt({ kind, slot, anchor }) {
  const source = kind === 'derived'
    ? `Derive it from this week's anchor blog post (tell the story or the outcome, no process talk):\nANCHOR TITLE: ${anchor.title}\nANCHOR EXCERPT: ${anchor.excerpt}\nANCHOR OPENING:\n${String(anchor.body || '').slice(0, 900)}`
    : `Topic: ${slot.topic}\nAngle: ${slot.angle || 'your call'}`;
  return [
    'TASK: Write one Facebook post for Jon\'s personal page (about 1,500 warm followers who already know him).',
    source,
    '',
    'Pick the shape that fits the topic, per the metrics file:',
    '- quick: under 80 characters, one line, one thought.',
    '- story: 150 to 300 words, first 125 characters are the hook, paragraphs of 1 to 3 sentences, heavy white space.',
    'Mode D casual. The room knows Jon. Dry humor welcome. One real thing per post. NO hashtags. No link in the post body... if a link matters, it goes in the first comment.',
    '',
    TEMPLATE_RULES,
    '',
    'SHAPE: quick or story',
    'FIRST-COMMENT: text for a first comment (usually a link note), or NONE',
    'BODY:',
    '(the post text)',
  ].join('\n');
}

export function mediumPrompt(slot) {
  return [
    'TASK: Write this week\'s Medium article.',
    `Topic: ${slot.topic} (deliberately different from the week's anchor blog post)`,
    `Angle: ${slot.angle || 'your call'}`,
    '',
    'Mode C1, long-form home. 1,400 to 1,750 words (a 7-minute read).',
    'Headline: sentence case, conversational, like something a person would say.',
    'Shape per the metrics file Medium spec: hook in the first 100 words, H2 (markdown ##) every 150 to 200 words carrying the argument, grade 6 to 8 reading level, close that lands and circles back to the open.',
    'REQUIRED: one contextual inline markdown link to https://livewebstudios.com/blog/ woven naturally into the body (Jon may retarget it to a specific post before pasting).',
    '',
    TEMPLATE_RULES,
    '',
    'TITLE: sentence case headline',
    'SUBTITLE: one-line kicker under the headline',
    'TAGS: five Medium tags, comma separated',
    'BODY:',
    '(the full article in markdown)',
  ].join('\n');
}

const AUDIENCES = [
  { key: 'bni', label: 'BNI member', note: 'Fellow BNI chapter members. They see Jon weekly, they refer him work. Professional but familiar. Sign-off: Jon Wolf / Live Web Studios.' },
  { key: 'customers', label: 'LWS current customers', note: 'Active hosting and site clients. They already trust him. Useful, zero selling pressure, remind them he answers his own phone. Sign-off: Thanks, Jon.' },
  { key: 'contacts', label: 'LWS other contacts', note: 'Past clients, leads, people who know LWS but are not active customers. Warm but slightly more context given. Sign-off: Jon Wolf / Live Web Studios.' },
  { key: 'musicians', label: 'Musicians / band', note: 'Band contacts and musician peers. Mode E energy allowed, peer to peer, no business pitch. Sign-off: Jon.' },
];

export function audienceList() {
  return AUDIENCES;
}

export function mailchimpPrompt(slot) {
  return [
    'TASK: Write this week\'s Mailchimp newsletter as FOUR versions of the same core idea, one per audience group. Same theme, rewritten for each room. Never copy-paste between versions.',
    `Theme: ${slot.topic}`,
    `Angle: ${slot.angle || 'your call'}`,
    '',
    'Mode D newsletter rules: open straight into the topic or an observation, never "Hi [First Name]", never a company announcement leading with the company name. One CTA placed where it lands naturally. "I" for opinions, "we" for LWS work. One exclamation point max, only if earned.',
    'Plain text only. No markdown, no headers, no links other than plain URLs if truly needed. 120 to 250 words per version.',
    'Subject lines: sentence case, no clickbait, something Jon would actually send.',
    '',
    'Audiences:',
    ...AUDIENCES.map((a) => `- ${a.label}: ${a.note}`),
    '',
    'Output EXACTLY this template, all four sections, in this order:',
    '',
    '=== BNI ===',
    'SUBJECT: ...',
    'BODY:',
    '(version for BNI members)',
    '=== CUSTOMERS ===',
    'SUBJECT: ...',
    'BODY:',
    '(version for current customers)',
    '=== CONTACTS ===',
    'SUBJECT: ...',
    'BODY:',
    '(version for other contacts)',
    '=== MUSICIANS ===',
    'SUBJECT: ...',
    'BODY:',
    '(version for musicians)',
  ].join('\n');
}

export function revisionPrompt(originalPrompt, failedOutput, violationText) {
  return [
    'Your previous output failed the kill-list scan. Fix every violation listed below and return the COMPLETE corrected output in the exact same template. Change nothing else about the content.',
    '',
    'VIOLATIONS:',
    violationText,
    '',
    'THE ORIGINAL TASK WAS:',
    originalPrompt,
    '',
    'YOUR PREVIOUS OUTPUT:',
    failedOutput,
  ].join('\n');
}

export function regenPrompt(originalPrompt, previousContent, note) {
  return [
    'Jon reviewed the previous version of this piece and wants it regenerated with this note:',
    `NOTE FROM JON: ${note}`,
    '',
    'Write a fresh version that takes the note seriously. Same topic unless the note says otherwise. Same output template as the original task.',
    '',
    'THE ORIGINAL TASK:',
    originalPrompt,
    '',
    'THE PREVIOUS VERSION (for reference, do not repeat it):',
    String(previousContent || '').slice(0, 2500),
  ].join('\n');
}

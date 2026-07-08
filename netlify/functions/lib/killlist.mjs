// Part 1 structural kill-list enforcement (context/jon_voice_master.md) plus
// the global forbidden-copy list. Regex catches the lexical tells here; the
// structural rules (burstiness, no triads) ride along inside the prompts.
// Nothing reaches the review queue without passing this scan.

const RULES = [
  { id: 'em-dash', label: 'Em dash (banned everywhere)', re: /[—―]/g },
  { id: 'disguised-em-dash', label: 'Hyphen with spaces used as an em dash', re: /\S[ \t]-[ \t](?=\S)/g },
  { id: 'utilize', label: '"utilize" (say "use")', re: /\butiliz(e|es|ed|ing)\b/gi },
  { id: 'leverage', label: '"leverage" (say "use")', re: /\bleverag(e|es|ed|ing)\b/gi },
  { id: 'synergy', label: '"synergy"', re: /\bsynerg(y|ies|istic)\b/gi },
  { id: 'moving-forward', label: '"moving forward"', re: /\bmoving forward\b/gi },
  { id: 'circle-back', label: '"circle back"', re: /\bcircl(e|ing) back\b/gi },
  { id: 'solutions', label: '"solutions" (say what it actually is)', re: /\bsolutions?\b/gi },
  { id: 'comprehensive', label: '"comprehensive" (say what is included)', re: /\bcomprehensive\b/gi },
  { id: 'seamless', label: '"seamless / seamlessly"', re: /\bseamless(ly)?\b/gi },
  { id: 'cutting-edge', label: '"cutting-edge"', re: /\bcutting[- ]edge\b/gi },
  { id: 'best-in-class', label: '"best-in-class"', re: /\bbest[- ]in[- ]class\b/gi },
  { id: 'excited-to-announce', label: '"excited to announce"', re: /\bexcited to announce\b/gi },
  { id: 'dont-hesitate', label: '"don\'t hesitate" (delete it)', re: /\b(don't|do not|dont) hesitate\b/gi },
  { id: 'finds-you-well', label: '"hope this finds you well"', re: /\bhope this (email |message )?finds you well\b/gi },
  { id: 'game-changing', label: '"game-changing"', re: /\bgame[- ]chang(er|ing)\b/gi },
  { id: 'delve', label: '"delve"', re: /\bdelv(e|es|ed|ing)\b/gi },
  { id: 'dive-deep', label: '"dive deep / deep dive"', re: /\b(dive deep|deep dive)\b/gi },
  { id: 'robust', label: '"robust"', re: /\brobust\b/gi },
  { id: 'streamlined', label: '"streamlined"', re: /\bstreamlin(e|ed|ing)\b/gi },
  { id: 'furthermore', label: '"furthermore"', re: /\bfurthermore\b/gi },
  { id: 'moreover', label: '"moreover"', re: /\bmoreover\b/gi },
  { id: 'additionally', label: '"additionally"', re: /\badditionally\b/gi },
  { id: 'digital-landscape', label: '"in today\'s digital landscape" opener', re: /\bin today's (digital |fast-paced |ever-changing )?(landscape|world|market)\b/gi },
  { id: 'not-only', label: '"not only... but also" symmetry', re: /\bnot only\b/gi },
  { id: 'floating-restatement', label: 'Floating restatement tail (", marking / reflecting / underscoring...")', re: /,\s+(marking|reflecting|underscoring|highlighting|signaling|demonstrating|showcasing)\s/gi },
  { id: 'submit', label: '"Submit" (use "Send" or a contextual verb)', re: /\bsubmit\b/gi },
  { id: 'click-here', label: '"Click Here"', re: /\bclick here\b/gi },
  { id: 'learn-more', label: '"Learn More"', re: /\blearn more\b/gi },
  { id: 'free-consultation', label: '"Schedule a free consultation"', re: /\bschedule a free consultation\b/gi },
  { id: 'sign-up-now', label: '"Sign up now"', re: /\bsign up now\b/gi },
  { id: 'limited-time', label: '"Limited time offer"', re: /\blimited[- ]time offer\b/gi },
];

// Mechanical, meaning-safe cleanup before scanning: Jon's trademark ellipsis
// character instead of three periods, and no trailing whitespace.
export function normalize(text) {
  return String(text ?? '')
    .replace(/\.{3}/g, '…')
    .replace(/[ \t]+$/gm, '');
}

export function scan(text) {
  const t = String(text ?? '');
  const violations = [];
  for (const rule of RULES) {
    rule.re.lastIndex = 0;
    let m;
    while ((m = rule.re.exec(t)) !== null) {
      const start = Math.max(0, m.index - 35);
      const end = Math.min(t.length, m.index + m[0].length + 35);
      violations.push({
        id: rule.id,
        label: rule.label,
        match: m[0],
        excerpt: (start > 0 ? '…' : '') + t.slice(start, end).replace(/\n/g, ' ') + (end < t.length ? '…' : ''),
      });
      if (violations.length > 40) return violations;
    }
  }
  return violations;
}

// Scans every text field on a generated item, including image card text.
const TEXT_FIELDS = [
  'title', 'subtitle', 'excerpt', 'meta', 'body', 'caption', 'cardHeadline',
  'subject', 'firstComment', 'internalLinks',
];

export function scanItem(item) {
  const violations = [];
  for (const field of TEXT_FIELDS) {
    if (!item[field]) continue;
    for (const v of scan(item[field])) violations.push({ ...v, field });
  }
  if (Array.isArray(item.hashtags)) {
    for (const v of scan(item.hashtags.join(' '))) violations.push({ ...v, field: 'hashtags' });
  }
  return violations;
}

export function describeViolations(violations) {
  return violations
    .map((v) => `- [${v.field || 'text'}] ${v.label}: "${v.match}" in …${v.excerpt}…`)
    .join('\n');
}

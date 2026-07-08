// Parses the labeled-template responses the generation prompts ask for:
//   TITLE: ...
//   EXCERPT: ...
//   BODY:
//   (everything to the end)
export function parseLabeled(text, labels, bodyLabel = 'BODY') {
  const out = {};
  const t = String(text ?? '').replace(/\r\n/g, '\n').trim();

  const bodyRe = new RegExp(`^${bodyLabel}:[ \t]*\n?`, 'm');
  const bodyMatch = bodyRe.exec(t);
  let head = t;
  if (bodyMatch) {
    head = t.slice(0, bodyMatch.index);
    out[bodyLabel.toLowerCase()] = t.slice(bodyMatch.index + bodyMatch[0].length).trim();
  }

  for (const label of labels) {
    if (label === bodyLabel) continue;
    const re = new RegExp(`^${label}:[ \t]*(.*)$`, 'm');
    const m = re.exec(head);
    if (m) out[label.toLowerCase().replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = m[1].trim();
  }
  return out;
}

// Pulls the first JSON object out of a model response, tolerating code fences.
export function parseJsonBlock(text) {
  const t = String(text ?? '').trim();
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : t;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) throw new Error('No JSON object found in model response.');
  return JSON.parse(candidate.slice(start, end + 1));
}

export function slugify(text, max = 60) {
  let s = String(text ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (s.length > max) {
    s = s.slice(0, max);
    const i = s.lastIndexOf('-');
    if (i > 30) s = s.slice(0, i);
  }
  return s || 'post';
}

export function wordCount(text) {
  const t = String(text ?? '').trim();
  return t ? t.split(/\s+/).length : 0;
}

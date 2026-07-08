/* LWS Content Engine dashboard.
   Vanilla JS, no dependencies. Talks to the Netlify functions with the
   dashboard password as a bearer token. Nothing here ever publishes without
   an explicit per-item click. */
(() => {
  'use strict';

  const KEY_STORAGE = 'lws_ce_key';
  const state = {
    key: localStorage.getItem(KEY_STORAGE) || '',
    view: (location.hash || '#week').slice(1),
    batch: null,
    weeks: [],
    currentWeek: null,
    config: null,
    topics: null,
    openEdit: null,     // itemId with edit form open
    openRegen: null,    // itemId with regen note open
    busy: {},           // itemId -> true while a request runs
    pollTimer: null,
    cardOverrides: {},  // itemId -> dataURL for USE MY IMAGE (session only)
  };

  const main = document.getElementById('main');
  const lock = document.getElementById('lock');

  // ---------- helpers ----------

  const esc = (s) => String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  async function api(path, opts = {}) {
    const res = await fetch(`.netlify/functions/${path}`, {
      ...opts,
      headers: {
        authorization: `Bearer ${state.key}`,
        'content-type': 'application/json',
        ...(opts.headers || {}),
      },
    });
    if (res.status === 401) {
      showLock('Wrong password. Try again.');
      throw new Error('unauthorized');
    }
    let data = null;
    try { data = await res.json(); } catch { /* background fns return text */ }
    if (!res.ok) throw new Error((data && data.error) || `Request failed (${res.status})`);
    return data;
  }

  function toast(msg, isError = false) {
    let el = document.getElementById('toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'toast';
      el.style.cssText = 'position:fixed;bottom:18px;right:18px;z-index:60;padding:12px 18px;'
        + 'border-radius:6px;font-weight:bold;font-size:13px;letter-spacing:.5px;max-width:340px;';
      document.body.appendChild(el);
    }
    el.style.background = isError ? '#d9534f' : '#2D6A9F';
    el.style.color = '#fff';
    el.textContent = msg;
    el.style.display = 'block';
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.style.display = 'none'; }, isError ? 7000 : 3500);
  }

  async function copyText(text, okMsg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(okMsg || 'Copied.');
    } catch {
      toast('Copy failed. Select and copy by hand.', true);
    }
  }

  // ---------- lock screen ----------

  function showLock(message) {
    lock.classList.remove('hidden');
    const err = document.getElementById('lock-error');
    if (message) { err.textContent = message; err.classList.remove('hidden'); }
    else err.classList.add('hidden');
    document.getElementById('lock-input').focus();
  }

  document.getElementById('lock-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    state.key = document.getElementById('lock-input').value;
    localStorage.setItem(KEY_STORAGE, state.key);
    try {
      await api('api-config');
      lock.classList.add('hidden');
      boot();
    } catch (err) {
      if (err.message !== 'unauthorized') showLock(err.message);
    }
  });

  // ---------- nav ----------

  document.getElementById('nav').addEventListener('click', (e) => {
    const a = e.target.closest('a[data-view]');
    if (!a) return;
    document.querySelectorAll('#nav a').forEach((x) => x.classList.toggle('active', x === a));
  });

  window.addEventListener('hashchange', () => {
    state.view = (location.hash || '#week').slice(1).split('/')[0];
    render();
  });

  // ---------- data loads ----------

  async function loadBatch(week) {
    const q = week ? `?week=${encodeURIComponent(week)}` : '';
    const data = await api(`api-batch${q}`);
    state.batch = data.batch;
    state.currentWeek = data.currentWeek;
    if (data.weeks) state.weeks = data.weeks;
    schedulePolling();
  }

  async function loadWeeks() {
    const data = await api('api-batch?list=1');
    state.weeks = data.weeks;
    state.currentWeek = data.currentWeek;
  }

  function schedulePolling() {
    const generating = state.batch && (
      state.batch.status === 'generating'
      || (state.batch.items || []).some((i) => ['queued', 'generating'].includes(i.status))
    );
    clearTimeout(state.pollTimer);
    if (generating && state.view === 'week') {
      state.pollTimer = setTimeout(async () => {
        try { await loadBatch(state.batch ? state.batch.week : null); } catch { /* keep polling */ }
        render();
      }, 4000);
    }
  }

  // ---------- card renderer (locked brand template) ----------

  const BRAND = { blue: '#009BCC', navy: '#2D6A9F', dark: '#1A1A1A' };
  const logoImg = new Image();
  let logoReady = false;
  logoImg.onload = () => { logoReady = true; redrawAllCards(); };
  logoImg.src = 'images/logoRGB.png';

  function wrapLines(ctx, text, maxWidth) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const w of words) {
      const probe = line ? `${line} ${w}` : w;
      if (ctx.measureText(probe).width > maxWidth && line) {
        lines.push(line);
        line = w;
      } else {
        line = probe;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawCard(canvas, headline, customDataUrl) {
    const size = 1080;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    const paint = (bgImage) => {
      ctx.clearRect(0, 0, size, size);
      ctx.fillStyle = BRAND.dark;
      ctx.fillRect(0, 0, size, size);

      if (bgImage) {
        const r = Math.max(size / bgImage.width, size / bgImage.height);
        const w = bgImage.width * r;
        const h = bgImage.height * r;
        ctx.drawImage(bgImage, (size - w) / 2, (size - h) / 2, w, h);
        const grad = ctx.createLinearGradient(0, size * 0.25, 0, size);
        grad.addColorStop(0, 'rgba(26,26,26,0.05)');
        grad.addColorStop(1, 'rgba(26,26,26,0.94)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size);
      }

      // Left brand bar
      ctx.fillStyle = BRAND.blue;
      ctx.fillRect(0, 0, 26, size);

      // Headline block
      const left = 110;
      const maxW = size - left - 90;
      let fontSize = 92;
      let lines;
      do {
        ctx.font = `bold ${fontSize}px Arial`;
        lines = wrapLines(ctx, headline, maxW);
        if (lines.length <= (bgImage ? 4 : 6)) break;
        fontSize -= 6;
      } while (fontSize > 44);

      const lineH = fontSize * 1.18;
      const blockH = lines.length * lineH;
      const baseY = bgImage
        ? size - 190 - blockH + lineH * 0.8
        : (size - blockH) / 2 + lineH * 0.8;

      // Navy accent rule above the headline
      ctx.fillStyle = BRAND.navy;
      ctx.fillRect(left, baseY - lineH * 0.8 - 42, 170, 8);

      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${fontSize}px Arial`;
      lines.forEach((l, i) => ctx.fillText(l, left, baseY + i * lineH));

      // Footer lockup
      const footY = size - 74;
      if (logoReady) {
        const h = 62;
        const w = logoImg.width * (h / logoImg.height);
        ctx.drawImage(logoImg, left, footY - h + 14, w, h);
      } else {
        ctx.font = 'bold 40px Arial';
        ctx.fillStyle = BRAND.blue;
        ctx.fillText('LWS', left, footY);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 28px Arial';
        ctx.fillText('LIVE WEB STUDIOS', left + 105, footY - 2);
      }
      ctx.font = '34px Arial';
      ctx.fillStyle = BRAND.blue;
      const site = 'livewebstudios.com';
      ctx.fillText(site, size - 90 - ctx.measureText(site).width, footY);
    };

    if (customDataUrl) {
      const img = new Image();
      img.onload = () => paint(img);
      img.src = customDataUrl;
    } else {
      paint(null);
    }
  }

  function redrawAllCards() {
    if (!state.batch) return;
    for (const item of state.batch.items || []) {
      if (item.channel !== 'instagram') continue;
      const canvas = document.getElementById(`card-${item.id}`);
      if (canvas) drawCard(canvas, item.cardHeadline || item.topic || '', state.cardOverrides[item.id] || null);
    }
  }

  function cardFileName(item) {
    // Jon's file naming: YY_MN_DY_descriptivename.ext, dated to the batch week.
    const [y, m, d] = String(state.batch.week).split('-');
    return `${y.slice(2)}_${m}_${d}_instagram-card-${item.id}.png`;
  }

  // ---------- week view ----------

  const GROUPS = [
    { key: 'blog', title: 'BLOG POSTS' },
    { key: 'instagram', title: 'INSTAGRAM' },
    { key: 'facebook', title: 'FACEBOOK' },
    { key: 'medium', title: 'MEDIUM' },
    { key: 'mailchimp', title: 'NEWSLETTER (MAILCHIMP)' },
  ];

  const PILL_TEXT = {
    queued: 'QUEUED', generating: 'GENERATING', pending: 'REVIEW',
    flagged: 'FLAGGED', approved: 'PASTE-READY', published: 'PUBLISHED',
    killed: 'KILLED', error: 'ERROR',
  };

  function statusPill(item) {
    return `<span class="pill ${esc(item.status)}">${PILL_TEXT[item.status] || esc(item.status).toUpperCase()}</span>`;
  }

  function approveLabel(item) {
    if (item.channel === 'blog') return 'APPROVE + PUBLISH';
    if (item.channel === 'instagram' && state.config && state.config.igZapierEnabled) return 'APPROVE + SEND';
    return 'APPROVE';
  }

  function copyPayload(item) {
    if (item.channel === 'instagram') {
      const tags = (item.hashtags || []).join(' ');
      return tags ? `${item.caption}\n\n${tags}` : (item.caption || '');
    }
    if (item.channel === 'mailchimp') return item.body || '';
    if (item.channel === 'medium') {
      return `${item.title}\n${item.subtitle ? item.subtitle + '\n' : ''}\n${item.body || ''}`;
    }
    if (item.channel === 'blog') return `# ${item.title}\n\n${item.body || ''}`;
    return item.body || '';
  }

  function metaRow(item) {
    const bits = [];
    if (item.topic) bits.push(`<span>TOPIC <b>${esc(item.topic)}</b></span>`);
    if (item.source) bits.push(`<span>SOURCE <b>${item.source === 'jon' ? 'YOUR TOPIC' : esc(item.source).toUpperCase()}</b></span>`);
    if (item.wordCount) bits.push(`<span>WORDS <b>${item.wordCount}</b></span>`);
    if (item.charCount) bits.push(`<span>CHARS <b>${item.charCount}</b></span>`);
    if (item.slug) bits.push(`<span>SLUG <b>${esc(item.slug)}</b></span>`);
    if (item.category) bits.push(`<span>CATEGORY <b>${esc(item.category)}</b></span>`);
    if (item.tag) bits.push(`<span>TAG <b>${esc(item.tag)}</b></span>`);
    if (item.meta) bits.push(`<span>META <b>${esc(item.meta)}</b></span>`);
    if (item.internalLinks) bits.push(`<span>LINK IDEAS <b>${esc(item.internalLinks)}</b></span>`);
    if (item.mediumTags && item.mediumTags.length) bits.push(`<span>TAGS <b>${esc(item.mediumTags.join(', '))}</b></span>`);
    if (item.shape) bits.push(`<span>SHAPE <b>${esc(item.shape).toUpperCase()}</b></span>`);
    if (item.regenCount) bits.push(`<span>REGENERATED <b>x${item.regenCount}</b></span>`);
    return bits.length ? `<div class="meta-row">${bits.join('')}</div>` : '';
  }

  function violationsBox(item) {
    if (!item.violations || item.violations.length === 0) return '';
    return `<div class="flag-box"><b>KILL-LIST FLAGS (publishing is blocked until these are gone):</b><ul>${
      item.violations.map((v) => `<li>${esc(v.label)} ${v.field ? `in <b>${esc(v.field)}</b>` : ''}: &quot;${esc(v.match)}&quot;</li>`).join('')
    }</ul></div>`;
  }

  function errorBox(item) {
    if (!item.error) return '';
    return `<div class="flag-box"><b>PUBLISH / GENERATION ERROR:</b> ${esc(item.error)}</div>`;
  }

  function pendingConfigBox(item) {
    if (item.channel !== 'blog' || !state.config) return '';
    const site = state.config.sites && state.config.sites[item.site];
    if (site && !site.ready) {
      return `<div class="warn-box">PUBLISH BLOCKED for ${esc(site.label || item.site)}: ${esc(site.pendingReason || 'config pending')} Copy the markdown below and post it by hand, or wait for the config.</div>`;
    }
    return '';
  }

  function contentPreview(item) {
    if (item.channel === 'instagram') {
      return `
        <div class="ig-card-wrap">
          <canvas id="card-${esc(item.id)}"></canvas>
          <div class="ig-card-side">
            <div class="item-sub">CARD TEXT</div>
            <div class="content-box">${esc(item.cardHeadline || '')}</div>
            <div class="item-sub">CAPTION + HASHTAGS</div>
            <div class="content-box">${esc(copyPayload(item))}</div>
          </div>
        </div>`;
    }
    const label = item.channel === 'mailchimp' ? `SUBJECT: ${esc(item.subject || '')}` : '';
    const body = item.body || '';
    const open = body.length < 700 ? ' open' : '';
    return `
      ${label ? `<div class="item-sub">${label}</div>` : ''}
      <details class="content-details"${open}>
        <summary>SHOW CONTENT (${item.wordCount ? `${item.wordCount} words` : `${body.length} chars`})</summary>
        <div class="content-box">${esc(body)}</div>
      </details>
      ${item.firstComment ? `<div class="item-sub">FIRST COMMENT</div><div class="content-box">${esc(item.firstComment)}</div>` : ''}`;
  }

  function editForm(item) {
    const f = [];
    const text = (name, label, value) => f.push(
      `<label>${label}<input data-field="${name}" value="${esc(value || '')}"></label>`,
    );
    const area = (name, label, value, short = false) => f.push(
      `<label>${label}<textarea data-field="${name}" class="${short ? 'short' : ''}">${esc(value || '')}</textarea></label>`,
    );

    if (item.channel === 'blog') {
      text('title', 'TITLE', item.title);
      if (item.site === 'livewebstudios') text('category', 'CATEGORY', item.category);
      if (item.site === 'jonwolfstudios') {
        f.push(`<label>TAG<select data-field="tag">
          <option value="web"${item.tag !== 'music' ? ' selected' : ''}>web</option>
          <option value="music"${item.tag === 'music' ? ' selected' : ''}>music</option>
        </select></label>`);
      }
      area('excerpt', 'EXCERPT', item.excerpt, true);
      if (item.meta !== undefined) text('meta', 'META DESCRIPTION', item.meta);
      text('slug', 'SLUG', item.slug);
      area('body', 'BODY (MARKDOWN)', item.body);
    } else if (item.channel === 'instagram') {
      area('caption', 'CAPTION (125 TO 150 CHARS)', item.caption, true);
      text('hashtags', 'HASHTAGS (SPACE SEPARATED, 3 TO 5)', (item.hashtags || []).join(' '));
      text('cardHeadline', 'CARD TEXT (MAX 9 WORDS)', item.cardHeadline);
    } else if (item.channel === 'facebook') {
      f.push(`<label>SHAPE<select data-field="shape">
        <option value="quick"${item.shape === 'quick' ? ' selected' : ''}>quick (under 80 chars)</option>
        <option value="story"${item.shape !== 'quick' ? ' selected' : ''}>story (150 to 300 words)</option>
      </select></label>`);
      area('body', 'POST', item.body);
      area('firstComment', 'FIRST COMMENT (OPTIONAL)', item.firstComment, true);
    } else if (item.channel === 'medium') {
      text('title', 'TITLE', item.title);
      text('subtitle', 'SUBTITLE', item.subtitle);
      area('body', 'BODY (MARKDOWN)', item.body);
    } else if (item.channel === 'mailchimp') {
      text('subject', 'SUBJECT', item.subject);
      area('body', 'BODY (PLAIN TEXT)', item.body);
    }

    return `<div class="edit-form" data-edit="${esc(item.id)}">
      ${f.join('')}
      <div class="actions">
        <button class="btn primary" data-action="save-edit" data-item="${esc(item.id)}">SAVE</button>
        <button class="btn quiet" data-action="cancel-edit" data-item="${esc(item.id)}">CANCEL</button>
      </div>
    </div>`;
  }

  function itemActions(item) {
    const b = [];
    const busy = state.busy[item.id];
    const dis = busy ? ' disabled' : '';
    if (['pending', 'flagged', 'approved', 'error'].includes(item.status)) {
      b.push(`<button class="btn primary" data-action="approve" data-item="${esc(item.id)}"${dis}>${approveLabel(item)}</button>`);
    }
    if (item.channel === 'instagram') {
      b.push(`<button class="btn" data-action="download-card" data-item="${esc(item.id)}">DOWNLOAD CARD</button>`);
      b.push(`<button class="btn" data-action="use-my-image" data-item="${esc(item.id)}">USE MY IMAGE</button>`);
      if (state.cardOverrides[item.id]) {
        b.push(`<button class="btn quiet" data-action="clear-my-image" data-item="${esc(item.id)}">BACK TO BRAND CARD</button>`);
      }
    }
    if (item.status !== 'killed' && !['queued', 'generating'].includes(item.status)) {
      b.push(`<button class="btn" data-action="copy" data-item="${esc(item.id)}">COPY</button>`);
      if (item.channel === 'mailchimp') {
        b.push(`<button class="btn" data-action="copy-subject" data-item="${esc(item.id)}">COPY SUBJECT</button>`);
      }
      b.push(`<button class="btn" data-action="toggle-edit" data-item="${esc(item.id)}"${dis}>EDIT</button>`);
      b.push(`<button class="btn" data-action="toggle-regen" data-item="${esc(item.id)}"${dis}>REGENERATE</button>`);
      b.push(`<button class="btn danger" data-action="kill" data-item="${esc(item.id)}"${dis}>KILL</button>`);
    }
    if (item.status === 'killed') {
      b.push(`<button class="btn" data-action="restore" data-item="${esc(item.id)}"${dis}>RESTORE</button>`);
    }
    return `<div class="actions">${b.join('')}</div>`;
  }

  function regenForm(item) {
    return `<div class="regen-form">
      <textarea id="regen-note-${esc(item.id)}" placeholder="Tell it what to change... angle, tone, length, anything."></textarea>
      <button class="btn primary" data-action="regen" data-item="${esc(item.id)}">REGENERATE NOW</button>
      <button class="btn quiet" data-action="toggle-regen" data-item="${esc(item.id)}">CANCEL</button>
    </div>`;
  }

  function itemCard(item) {
    const title = item.title || item.subject || item.caption || '';
    return `<div class="card status-${esc(item.status)}" id="item-${esc(item.id)}">
      <div class="card-head">
        <span class="card-label">${esc(item.label || item.id)}</span>
        ${statusPill(item)}
        ${item.revisionApplied ? '<span class="pill" title="The kill-list caught something and the model fixed it automatically">AUTO-CLEANED</span>' : ''}
        ${item.publishMode === 'paste' && item.status === 'approved' ? '<span class="pill approved">COPY AND PASTE IT</span>' : ''}
      </div>
      ${['queued', 'generating'].includes(item.status)
        ? `<div class="topic-line">Topic: <b>${esc(item.topic || '')}</b></div><div class="item-sub">Writing this one now…</div>`
        : `
      ${title ? `<div class="item-title">${esc(title)}</div>` : ''}
      ${metaRow(item)}
      ${errorBox(item)}
      ${violationsBox(item)}
      ${pendingConfigBox(item)}
      ${contentPreview(item)}
      ${item.publishedUrl ? `<div class="item-sub">Committed: <a href="${esc(item.publishedUrl)}" target="_blank" rel="noopener" style="color:#009BCC">${esc(item.publishedPath || item.publishedUrl)}</a> (Netlify builds it live from here)</div>` : ''}
      ${item.channel === 'medium' && item.status !== 'published' ? '<div class="item-sub">Before pasting to Medium: the body links to livewebstudios.com/blog/ ... swap it for the exact post URL once the anchor is live.</div>' : ''}
      ${state.openEdit === item.id ? editForm(item) : ''}
      ${state.openRegen === item.id ? regenForm(item) : ''}
      ${itemActions(item)}`}
    </div>`;
  }

  function weekView() {
    const b = state.batch;
    const weekOptions = state.weeks.map((w) => `<option value="${esc(w)}"${b && b.week === w ? ' selected' : ''}>Week of ${esc(w)}</option>`).join('');
    const hasCurrent = state.weeks.includes(state.currentWeek);

    let bodyHtml = '';
    if (!b) {
      bodyHtml = `<div class="notice">No batch yet for the week of <b>${esc(state.currentWeek || '')}</b>.
        The engine generates one automatically every Sunday at 9:00 PM Eastern.
        You can also run it now.</div>`;
    } else {
      if (b.status === 'generating') {
        const done = (b.progress && b.progress.done) || 0;
        const total = (b.progress && b.progress.total) || 12;
        bodyHtml += `<div class="notice">Generating this week's batch… ${done} of ${total} pieces done. This page updates itself.
          <div class="progress"><span style="width:${total ? Math.round((done / total) * 100) : 4}%"></span></div>
        </div>`;
      }
      if (b.status === 'error') {
        bodyHtml += `<div class="notice error">Batch failed: ${esc(b.error || 'unknown error')}. Fix the cause on the SETUP tab if it is an environment problem, then use GENERATE AGAIN.</div>`;
      }
      const mediumCount = (b.items || []).filter((i) => i.channel === 'medium').length;
      for (const g of GROUPS) {
        const items = (b.items || []).filter((i) => i.channel === g.key);
        if (!items.length) continue;
        bodyHtml += `<div class="group-title">${g.title}</div>`;
        bodyHtml += items.map(itemCard).join('');
        if (g.key === 'medium' && mediumCount === 1 && b.status === 'ready') {
          bodyHtml += `<button class="btn" data-action="add-medium">ADD A SECOND MEDIUM PIECE</button>`;
        }
      }
    }

    return `
      <div class="toolbar">
        <h2>WEEKLY QUEUE</h2>
        ${state.weeks.length ? `<select id="week-select">${weekOptions}</select>` : ''}
        <span class="spacer"></span>
        ${!hasCurrent ? `<button class="btn primary" data-action="generate">GENERATE NOW (WEEK OF ${esc(state.currentWeek || '')})</button>` : ''}
        ${b && b.status === 'error' ? '<button class="btn" data-action="generate-force">GENERATE AGAIN</button>' : ''}
      </div>
      ${bodyHtml}`;
  }

  // ---------- topics view ----------

  function topicsView() {
    const t = state.topics;
    if (!t) return '<div class="loading">Loading topics…</div>';
    const unused = t.queue.filter((x) => !x.used);
    const used = t.queue.filter((x) => x.used);
    return `
      <div class="toolbar"><h2>TOPICS</h2></div>
      <div class="notice">Anything you add here gets first priority in the next batch. Empty slots get proposals from LWS and LWP services and the AI Platformed positioning. Used topics never repeat.</div>
      <form class="topic-add" id="topic-form">
        <input id="topic-input" placeholder="Drop a topic idea in… e.g. why I answer my own phone">
        <button type="submit" class="btn primary">ADD TOPIC</button>
      </form>
      <div class="group-title">WAITING FOR THE NEXT BATCH (${unused.length})</div>
      <div class="topic-list">
        ${unused.length ? unused.map((x) => `
          <div class="topic-row">
            <span class="t">${esc(x.topic)}</span>
            <span class="when">${esc((x.addedAt || '').slice(0, 10))}</span>
            <button class="btn quiet" data-action="remove-topic" data-topic="${esc(x.topic)}">REMOVE</button>
          </div>`).join('') : '<div class="topic-row"><span class="t" style="color:#9a9a9a">Nothing queued. The engine will propose topics on its own.</span></div>'}
      </div>
      ${used.length ? `<div class="group-title">ALREADY USED FROM YOUR QUEUE</div>
      <div class="topic-list">${used.map((x) => `
        <div class="topic-row">
          <span class="t" style="color:#9a9a9a">${esc(x.topic)}</span>
          <span class="when">week of ${esc(x.used.week)}</span>
        </div>`).join('')}</div>` : ''}`;
  }

  function historyView() {
    const t = state.topics;
    if (!t) return '<div class="loading">Loading history…</div>';
    const rows = [...t.history].reverse();
    return `
      <div class="toolbar"><h2>TOPIC HISTORY</h2></div>
      <div class="notice">Every topic the engine has ever used. The planner checks this list before proposing anything, so nothing repeats.</div>
      ${rows.length ? `<table class="history">
        <tr><th>WEEK</th><th>SLOT</th><th>TOPIC</th><th>SOURCE</th></tr>
        ${rows.map((r) => `<tr>
          <td class="dim">${esc(r.week)}</td>
          <td class="dim">${esc(r.slot)}</td>
          <td>${esc(r.topic)}</td>
          <td class="dim">${r.source === 'jon' ? 'YOU' : 'PROPOSED'}</td>
        </tr>`).join('')}
      </table>` : '<div class="notice">Nothing used yet. The first batch will start filling this.</div>'}`;
  }

  // ---------- setup view ----------

  function setupView() {
    const c = state.config;
    if (!c) return '<div class="loading">Loading setup…</div>';
    const row = (ok, what, why) => `<div class="check-row">
      <span class="${ok ? 'ok' : 'bad'}">${ok ? 'OK' : 'MISSING'}</span>
      <span class="what">${what}</span><span class="why">${why}</span>
    </div>`;
    return `
      <div class="toolbar"><h2>SETUP</h2></div>
      <div class="check-list">
        ${row(c.env.anthropicKey, '<code class="env">ANTHROPIC_API_KEY</code>', 'Writes the weekly batch.')}
        ${row(c.env.githubToken, '<code class="env">GITHUB_TOKEN</code>', 'Stores batches and topics, commits approved blog posts.')}
        ${row(c.env.dashboardPassword, '<code class="env">DASHBOARD_PASSWORD</code>', 'This login.')}
        ${row(true, `Model: <b>${esc(c.model)}</b>`, 'Override with ANTHROPIC_MODEL.')}
        ${row(true, `Data repo: <b>${esc(c.githubOwner)}/${esc(c.appRepo)}</b>`, 'Batches, topics, and history live in data/ as commits.')}
      </div>
      <div class="group-title">PUBLISH TARGETS</div>
      <div class="check-list">
        ${c.sitesError ? `<div class="check-row"><span class="bad">ERROR</span><span class="what">${esc(c.sitesError)}</span></div>` : ''}
        ${Object.entries(c.sites || {}).map(([k, s]) => row(s.ready, `<b>${esc(s.label || k)}</b>`, s.ready ? 'Approved posts commit straight to the repo.' : esc(s.pendingReason || ''))).join('')}
      </div>
      <div class="group-title">INSTAGRAM VIA ZAPIER</div>
      <div class="check-list">
        ${row(c.igZapierEnabled, c.igZapierEnabled ? 'Zapier hand-off is ON' : 'Paste-ready mode (Zapier hand-off is OFF)',
          c.igZapierEnabled
            ? 'Approving an IG item sends caption + card URL to your Zap.'
            : 'Approving an IG item marks it ready; you download the card and post by hand. Flip on with IG_ZAPIER_ENABLED=true + ZAPIER_IG_WEBHOOK_URL once the IG account is Business/Creator and the Zap exists.')}
      </div>
      <div class="setup-note">
        <b>Weekly automation:</b> a scheduled function runs Sunday nights and generates the batch at exactly 9:00 PM Eastern. Monday morning the queue is waiting here. A skipped week publishes nothing and waits for you.<br><br>
        <b>The rules this thing lives by:</b> nothing publishes without your per-item click. Every piece passes the jon_voice_master kill-list before it reaches you, and anything that slips through gets a red flag and a blocked publish. Zero em dashes, anywhere, including the image cards.
      </div>`;
  }

  // ---------- render ----------

  function render() {
    let html = '';
    if (state.view === 'topics') html = topicsView();
    else if (state.view === 'history') html = historyView();
    else if (state.view === 'setup') html = setupView();
    else html = weekView();
    main.innerHTML = html;
    if (state.view === 'week') redrawAllCards();
    schedulePolling();
  }

  // ---------- actions ----------

  function currentItem(id) {
    return state.batch && state.batch.items.find((i) => i.id === id);
  }

  async function refresh() {
    try {
      if (state.view === 'week') await loadBatch(state.batch ? state.batch.week : null);
      if (state.view === 'topics' || state.view === 'history') state.topics = await api('api-topics');
      if (state.view === 'setup') state.config = await api('api-config');
    } catch (err) {
      if (err.message !== 'unauthorized') toast(err.message, true);
    }
    render();
  }

  main.addEventListener('submit', async (e) => {
    if (e.target.id === 'topic-form') {
      e.preventDefault();
      const input = document.getElementById('topic-input');
      const topic = input.value.trim();
      if (!topic) return;
      try {
        await api('api-topics', { method: 'POST', body: JSON.stringify({ action: 'add', topic }) });
        input.value = '';
        toast('Topic queued. It gets first priority next batch.');
        await refresh();
      } catch (err) { toast(err.message, true); }
    }
  });

  main.addEventListener('change', async (e) => {
    if (e.target.id === 'week-select') {
      try { await loadBatch(e.target.value); } catch (err) { toast(err.message, true); }
      render();
    }
  });

  main.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const itemId = btn.dataset.item;
    const item = itemId ? currentItem(itemId) : null;

    const run = async (fn, busyKey) => {
      if (busyKey) { state.busy[busyKey] = true; render(); }
      try { await fn(); } catch (err) {
        if (err.message !== 'unauthorized') toast(err.message, true);
      }
      if (busyKey) delete state.busy[busyKey];
      await refresh();
    };

    if (action === 'generate' || action === 'generate-force') {
      if (!confirm('Generate this week\'s full batch now? This calls the Anthropic API and takes a few minutes.')) return;
      await run(async () => {
        await api('generate-background', { method: 'POST', body: JSON.stringify({ mode: 'batch', requestedBy: 'dashboard', force: action === 'generate-force' }) });
        toast('Generation started. Watch it fill in here.');
        await loadBatch(state.currentWeek);
      });
    }

    if (action === 'add-medium') {
      if (!confirm('Add a second Medium piece to this week? New topic, checked against history.')) return;
      await run(async () => {
        await api('generate-background', { method: 'POST', body: JSON.stringify({ mode: 'add-medium', week: state.batch.week }) });
        toast('Second Medium piece on the way.');
      });
    }

    if (!item) return;

    if (action === 'approve') {
      const isBlog = item.channel === 'blog';
      const zap = item.channel === 'instagram' && state.config && state.config.igZapierEnabled;
      let msg = 'Approve this item?';
      if (isBlog) {
        const site = state.config && state.config.sites && state.config.sites[item.site];
        msg = `Publish "${item.title}" to ${site ? site.label : item.site}? This commits to the live repo and Netlify builds it.`;
      } else if (zap) {
        msg = 'Approve and SEND this post to Zapier for Instagram? It goes out for real.';
      }
      if (!confirm(msg)) return;
      await run(async () => {
        let cardBase64 = null;
        if (zap) {
          const canvas = document.getElementById(`card-${item.id}`);
          if (canvas) cardBase64 = canvas.toDataURL('image/png').split(',')[1];
        }
        const res = await api('publish-item', { method: 'POST', body: JSON.stringify({ week: state.batch.week, itemId: item.id, cardBase64 }) });
        if (res.mode === 'paste') toast('Approved. It is paste-ready: copy it and post it.');
        else if (item.channel === 'blog') toast('Committed. Netlify is building it live now.');
        else toast('Sent to Zapier.');
      }, item.id);
    }

    if (action === 'kill') {
      if (!confirm('Kill this item? It will not publish this week. You can restore it later.')) return;
      await run(() => api('api-item', { method: 'POST', body: JSON.stringify({ week: state.batch.week, itemId: item.id, action: 'kill' }) }), item.id);
    }

    if (action === 'restore') {
      await run(() => api('api-item', { method: 'POST', body: JSON.stringify({ week: state.batch.week, itemId: item.id, action: 'restore' }) }), item.id);
    }

    if (action === 'toggle-edit') {
      state.openEdit = state.openEdit === item.id ? null : item.id;
      state.openRegen = null;
      render();
    }
    if (action === 'cancel-edit') { state.openEdit = null; render(); }

    if (action === 'save-edit') {
      const form = main.querySelector(`.edit-form[data-edit="${item.id}"]`);
      const fields = {};
      form.querySelectorAll('[data-field]').forEach((el) => { fields[el.dataset.field] = el.value; });
      await run(async () => {
        await api('api-item', { method: 'POST', body: JSON.stringify({ week: state.batch.week, itemId: item.id, action: 'edit', fields }) });
        state.openEdit = null;
        toast('Saved. The kill-list re-checked it.');
      }, item.id);
    }

    if (action === 'toggle-regen') {
      state.openRegen = state.openRegen === item.id ? null : item.id;
      state.openEdit = null;
      render();
    }

    if (action === 'regen') {
      const note = (document.getElementById(`regen-note-${item.id}`) || {}).value || '';
      await run(async () => {
        await api('generate-background', { method: 'POST', body: JSON.stringify({ mode: 'regen', week: state.batch.week, itemId: item.id, note }) });
        state.openRegen = null;
        toast('Regenerating with your note…');
      }, item.id);
    }

    if (action === 'copy') await copyText(copyPayload(item), 'Copied. Paste it where it goes.');
    if (action === 'copy-subject') await copyText(item.subject || '', 'Subject copied.');

    if (action === 'download-card') {
      const canvas = document.getElementById(`card-${item.id}`);
      if (!canvas) return;
      const a = document.createElement('a');
      a.download = cardFileName(item);
      a.href = canvas.toDataURL('image/png');
      a.click();
      toast('Card downloaded.');
    }

    if (action === 'use-my-image') {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = () => {
        const file = input.files && input.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          state.cardOverrides[item.id] = reader.result;
          render();
          toast('Your image is on the card. It applies when you approve or download.');
        };
        reader.readAsDataURL(file);
      };
      input.click();
    }

    if (action === 'clear-my-image') {
      delete state.cardOverrides[item.id];
      render();
    }

    if (action === 'remove-topic') {
      await run(() => api('api-topics', { method: 'POST', body: JSON.stringify({ action: 'remove', topic: btn.dataset.topic }) }));
    }
  });

  // ---------- boot ----------

  async function boot() {
    main.innerHTML = '<div class="loading">Loading…</div>';
    try {
      state.config = await api('api-config');
      await loadBatch(null);
      state.topics = await api('api-topics');
      render();
    } catch (err) {
      if (err.message !== 'unauthorized') {
        main.innerHTML = `<div class="notice error">Could not load: ${esc(err.message)}. Check the SETUP tab items in Netlify env vars, then reload.</div>`;
      }
    }
  }

  if (!state.key) showLock();
  else boot();
})();

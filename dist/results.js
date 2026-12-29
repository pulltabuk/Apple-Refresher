// The admin's Results tab: the site's week on Google against the week
// before, what was added to it, and a few things worth doing next. The
// figures come from netlify/functions/results.js; this draws them.
//
// window.ResultsPage.open(root, { token, editProduct, writePost })

(function () {
  'use strict';

  const SVG = 'http://www.w3.org/2000/svg';
  const seen = new Map(); // week -> its answer, kept while the admin is open
  let root = null; let actions = null; let week = ''; let shown = null; let measure = 'clicks'; let turn = 0;

  // Everything is put in as text, never as HTML: searches are typed by strangers.
  function el(tag, attrs, ...kids) {
    const n = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v == null || v === false) return;
      if (k === 'class') n.className = v;
      else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    });
    kids.flat().forEach((c) => { if (c != null && c !== false) n.append(c); });
    return n;
  }
  function svg(tag, attrs, ...kids) {
    const n = document.createElementNS(SVG, tag);
    Object.entries(attrs || {}).forEach(([k, v]) => n.setAttribute(k, v));
    n.append(...kids);
    return n;
  }

  const num = (n) => Math.round(n).toLocaleString('en-GB');
  const place = (n) => (n == null ? '\u2013' : n.toFixed(1));
  const percent = (r) => (r.shown ? (r.clicks / r.shown * 100).toFixed(1) + '%' : '\u2013');
  const plural = (n, one, many) => num(n) + ' ' + (n === 1 ? one : (many || one + 's'));
  const date = (day) => new Date(day + 'T12:00:00Z');
  const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
  const say = (day, opts) => date(day).toLocaleDateString('en-GB', Object.assign({ timeZone: 'UTC' }, opts));
  function weekName(start) {
    const end = addDays(start, 6);
    const same = start.slice(0, 7) === end.slice(0, 7);
    return say(start, same ? { day: 'numeric' } : { day: 'numeric', month: 'short' }) + ' to ' + say(end, { day: 'numeric', month: same ? 'long' : 'short', year: 'numeric' });
  }

  async function call(body) {
    const token = await actions.token();
    if (!token) throw new Error('You\u2019re signed out. Log in again.');
    const res = await fetch('/.netlify/functions/results', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok) throw new Error(data.error || 'The site answered ' + res.status + '. Try again in a minute.');
    return data;
  }

  async function load(asked, fresh) {
    const mine = ++turn;
    if (!fresh && seen.has(asked)) { show(seen.get(asked)); return; }
    // The last figures stay up, dimmed, while the next ones come.
    root.classList.add('is-loading');
    root.setAttribute('aria-busy', 'true');
    if (!shown) root.replaceChildren(el('p', { class: 'rs-note' }, 'Getting your week\u2026'));
    try {
      const data = await call({ action: 'report', week: asked || undefined });
      if (!data.problem) { seen.set(data.week, data); if (!asked) seen.set('', data); }
      if (mine === turn) show(data);
    } catch (err) {
      if (mine !== turn) return;
      shown = null;
      root.replaceChildren(el('div', { class: 'rs-card' }, el('p', {}, err.message), el('button', { type: 'button', class: 'admin-btn', onclick: () => load(asked, true) }, 'Try again')));
    } finally {
      if (mine === turn) { root.classList.remove('is-loading'); root.removeAttribute('aria-busy'); }
    }
  }

  function show(data) {
    shown = data;
    week = data.week;
    const g = data.google;
    root.replaceChildren(...[
      weekBar(data),
      g && g.settling && el('p', { class: 'rs-note' }, 'Google is still adding figures from ' + say(g.settling, { weekday: 'long' }) + ' onwards, so this week will rise a little.'),
      !g && setup(data),
      g && tiles(g.weeks),
      g && todo(g.todo, g.waiting || []),
      g && missing(),
      g && chart(g.weeks),
      g && el('div', { class: 'rs-pair' },
        table('Top searches', 'What people typed', g.searches, (r) => r.key, true),
        table('Top pages', 'Where they landed', g.pages, pageLink)),
      g && el('div', { class: 'rs-pair' }, moved('Going up', g.up, true), moved('Going down', g.down, false)),
      g && wins(g.wins),
      added(data.added),
      g && el('p', { class: 'rs-foot' }, 'Google search figures from Search Console. ', el('button', { type: 'button', class: 'rs-link', onclick: disconnect }, 'Disconnect')),
    ].filter(Boolean));
  }

  function weekBar(data) {
    const step = (n, label, off, path) => el('button', { type: 'button', class: 'rs-step', 'aria-label': label, title: label, disabled: off, onclick: () => load(addDays(week, n)) },
      svg('svg', { viewBox: '0 0 24 24', width: 20, height: 20, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, svg('path', { d: path })));
    return el('div', { class: 'rs-week' },
      step(-7, 'The week before', false, 'M15 5l-7 7 7 7'),
      el('h2', { 'aria-live': 'polite' }, weekName(data.week)),
      step(7, 'The week after', data.week >= data.last, 'M9 5l7 7-7 7'));
  }

  // --- The four figures. Up is always the better way. ---
  function change(diff, text) {
    if (!diff) return el('span', { class: 'rs-change' }, 'No change');
    const up = diff > 0;
    return el('span', { class: 'rs-change ' + (up ? 'is-good' : 'is-bad') }, (up ? '\u25b2 ' : '\u25bc ') + text);
  }
  function tiles(weeks) {
    const now = weeks[weeks.length - 1]; const was = weeks[weeks.length - 2];
    const count = (a, b) => change(a - b, num(Math.abs(a - b)) + (b ? ' (' + Math.round(Math.abs(a - b) / b * 100) + '%)' : ''));
    const rate = (r) => (r.shown ? r.clicks / r.shown * 100 : 0);
    const rateDiff = Math.round((rate(now) - rate(was)) * 10) / 10;
    const placeDiff = now.place != null && was.place != null ? Math.round((was.place - now.place) * 10) / 10 : 0; // nearer 1 is better
    const tile = (label, value, delta, hint) => el('div', { class: 'rs-tile' }, el('span', { class: 'rs-tile-label' }, label), el('strong', {}, value), delta, el('span', { class: 'rs-tile-hint' }, hint));
    return el('div', { class: 'rs-tiles' },
      tile('Clicks', num(now.clicks), count(now.clicks, was.clicks), 'Visits from Google'),
      tile('Times shown', num(now.shown), count(now.shown, was.shown), 'In Google\u2019s results'),
      tile('Click rate', percent(now), change(rateDiff, Math.abs(rateDiff).toFixed(1) + ' points'), 'Clicks for every 100 showings'),
      tile('Average place', place(now.place), change(placeDiff, Math.abs(placeDiff).toFixed(1) + (placeDiff > 0 ? ' better' : ' worse')), '1 is the top result'));
  }

  function todo(list, waiting) {
    if (!list.length && !waiting.length) return null;
    const button = (t) => (t.act.kind === 'edit' ? el('button', { type: 'button', class: 'admin-btn', onclick: () => actions.editProduct(t.act.slug) }, 'Edit product')
      : t.act.kind === 'post' ? el('button', { type: 'button', class: 'admin-btn', onclick: () => actions.writePost(t.act.topic) }, 'Write a post')
        : el('a', { class: 'admin-btn', href: t.path, target: '_blank', rel: 'noopener' }, 'Open the page'));
    return el('section', { class: 'rs-card' }, el('h3', {}, 'Do next'),
      list.length ? el('ol', { class: 'rs-todo' }, list.map((t) => el('li', {}, el('div', {}, el('strong', {}, t.title), el('p', {}, t.text)), button(t)))) : el('p', { class: 'rs-none' }, 'Nothing new this week.'),
      // Searches whose page already says the words.
      waiting.length ? el('div', { class: 'rs-waiting' }, el('h4', {}, 'Done, waiting for Google'),
        el('ul', {}, waiting.map((w) => el('li', {}, el('span', {}, '\u201c' + w.query + '\u201d is answered on '), el('a', { href: w.path, target: '_blank', rel: 'noopener' }, w.name), el('span', {}, ', around place ' + Math.round(w.place) + '.'))))) : null);
  }

  // --- Pages Google doesn't list. Google is asked a few pages at a time, so
  // a full check is many calls in a row; leaving stops it, and the next one
  // carries on from there. ---
  const REASONS = [
    ['read', 'Read, but not listed', 'The ones to work on. Add a few sentences of your own to the page, and link to it from another.'],
    ['copy', 'Taken for a copy of another page', 'Make the words on these more different from the page Google chose.'],
    ['other', 'Something else', 'Google\u2019s own reason is beside each one.'],
    ['known', 'Not read yet', 'Google knows about these and will get to them. Nothing to do.'],
    ['unknown', 'Not found yet', 'Usually new pages. Nothing to do for a week or two.'],
  ];
  let index = null; let checking = null;
  function missing() {
    const box = el('section', { class: 'rs-card rs-missing' });
    const draw = (note) => {
      const d = index; const busy = !!checking;
      const listed = d ? d.seen - d.missing.length : 0;
      const label = busy ? 'Stop' : !d || !d.seen ? 'Check my pages' : d.seen < d.total || d.since && d.left ? 'Carry on' : 'Check again';
      const button = el('button', { type: 'button', class: 'admin-btn', onclick: () => { if (checking) { checking.stop = true; checking = null; draw(); } else run(); } }, label);
      const head = !d ? 'Which of your pages Google hasn\u2019t listed.'
        : !d.seen ? 'Google can be asked about each of your ' + num(d.total) + ' pages. It takes a few minutes.'
          : num(listed) + ' of ' + (d.seen < d.total ? 'the ' + num(d.seen) + ' pages checked so far' : 'your ' + num(d.total) + ' pages') + ' are on Google' + (d.missing.length ? '. ' + (d.missing.length === 1 ? 'One isn\u2019t.' : num(d.missing.length) + ' aren\u2019t.') : '.');
      const groups = d ? REASONS.map(([why, title, advice]) => [d.missing.filter((m) => m.why === why), title, advice]).filter(([list]) => list.length) : [];
      box.replaceChildren(...[
        el('div', { class: 'rs-head' }, el('h3', {}, 'Missing from Google'), button),
        el('p', { class: 'rs-missing-sum' }, head),
        busy && d && el('progress', { max: checking.total || d.total, value: checking.total ? checking.total - d.left : 0, 'aria-label': 'Pages checked' }),
        el('p', { class: 'rs-status', role: 'status' }, busy ? 'Asking Google\u2026 ' + (d && d.left ? num(d.left) + ' to go. Keep this page open.' : '') : note || (d && d.problem) || ''),
        ...groups.map(([list, title, advice]) => el('details', { class: 'rs-more', open: list.length <= 12 }, el('summary', {}, title + ' (' + num(list.length) + ')'), el('p', { class: 'rs-small' }, advice),
          el('ul', {}, list.map((m) => el('li', {}, pageLink(m), m.why === 'other' && m.state ? ': ' + m.state : '', m.copyOf ? el('span', {}, ', taken for ', el('a', { href: /^https:\/\//.test(m.copyOf) ? m.copyOf : '/', target: '_blank', rel: 'noopener' }, m.copyOf.replace(/^https:\/\/[^/]+/, '') || '/')) : ''))))),
        d && d.checked && !busy && el('p', { class: 'rs-small' }, 'Checked ' + say(d.checked.slice(0, 10), { day: 'numeric', month: 'long' }) + '. Google can take a few days to catch up with a change.'),
      ].filter(Boolean));
    };
    // The drawing of the page now on show, for a check already going.
    missing.draw = draw;
    async function run() {
      const mine = { stop: false, total: index && index.left ? index.left : 0 }; checking = mine;
      // A fresh check looks at every page again; one left part done goes on.
      const since = index && index.seen && !index.left ? new Date().toISOString() : index && index.since;
      let note = ''; let stuck = 0;
      missing.draw();
      try {
        do {
          const before = index ? index.left : Infinity;
          index = Object.assign(await call({ action: 'index', since }), { since });
          if (!mine.total) mine.total = Math.max(index.left, 1);
          stuck = index.left < before || !Number.isFinite(before) || (since && before === 0) ? 0 : stuck + 1;
          if (!mine.stop && checking === mine) missing.draw();
        } while (!mine.stop && index.left && !index.problem && stuck < 3 && root.isConnected && root.clientWidth);
        if (stuck >= 3) note = 'Google didn\u2019t answer for ' + plural(index.left, 'page') + '. Try again in a minute.';
      } catch (err) { note = err.message; }
      // Stopped: the answer that was on its way still counts.
      if (checking === mine || !checking) { checking = null; missing.draw(note); }
    }
    draw();
    if (!index) call({ action: 'index', peek: true }).then((d) => { if (!index) { index = d; missing.draw(); } }, (err) => { if (!index) missing.draw(err.message); });
    return box;
  }

  // --- Week by week: one column each, the week on show in navy. ---
  const niceTop = (max) => { const p = Math.pow(10, Math.floor(Math.log10(Math.max(max, 10)))); return [1, 1.2, 1.6, 2, 3, 4, 6, 8, 10].map((m) => m * p).find((v) => v >= max); };
  function chart(weeks) {
    const box = el('section', { class: 'rs-card' });
    const names = { clicks: 'Clicks', shown: 'Times shown' };
    const draw = () => {
      const W = Math.max(280, Math.min(960, (root.clientWidth || 700) - 40)); const H = 210; const left = 46; const base = H - 26; const roof = 22;
      const top = niceTop(Math.max(...weeks.map((w) => w[measure])));
      const y = (v) => base - (v / top) * (base - roof);
      const slot = (W - left) / weeks.length; const wide = Math.min(24, slot - 4);
      const tip = el('div', { class: 'rs-tip', role: 'status' }); tip.hidden = true;
      const plot = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, width: '100%', role: 'group', 'aria-label': names[measure] + ' from Google for the last ' + weeks.length + ' weeks' });
      [0, top / 2, top].forEach((v) => {
        plot.append(svg('line', { x1: left, x2: W, y1: y(v), y2: y(v), class: 'rs-grid' }), svg('text', { x: left - 8, y: y(v) + 4, class: 'rs-axis', 'text-anchor': 'end' }, v >= 10000 ? (v / 1000) + 'K' : num(v)));
      });
      const every = Math.ceil(56 / slot);
      weeks.forEach((w, i) => {
        const x = left + slot * i + (slot - wide) / 2; const t = Math.min(y(w[measure]), base - (w[measure] ? 2 : 0)); const h = base - t; const r = Math.min(4, h);
        const on = i === weeks.length - 1; const mid = x + wide / 2;
        const about = weekName(w.start) + ': ' + plural(w.clicks, 'click') + ', shown ' + plural(w.shown, 'time');
        const col = svg('g', { class: 'rs-col' + (on ? ' is-on' : ''), tabindex: 0, role: on ? 'img' : 'button', 'aria-label': about + (on ? '' : '. Show this week') },
          svg('rect', { x: left + slot * i, y: roof - 10, width: slot, height: base - roof + 10, fill: 'transparent' }),
          svg('path', { class: 'rs-bar', d: h ? 'M' + x + ' ' + base + 'V' + (t + r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (wide - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'V' + base + 'z' : '' }));
        const point = () => {
          tip.replaceChildren(el('strong', {}, num(w[measure]) + (measure === 'clicks' ? (w.clicks === 1 ? ' click' : ' clicks') : ' showings')), el('span', {}, weekName(w.start)), el('span', {}, measure === 'clicks' ? 'Shown ' + plural(w.shown, 'time') : plural(w.clicks, 'click')));
          tip.hidden = false;
          const share = mid / W;
          tip.style.left = share * 100 + '%'; tip.style.top = (t / H) * 100 + '%';
          tip.style.transform = 'translate(' + (share < 0.2 ? '-12%' : share > 0.8 ? '-88%' : '-50%') + ', calc(-100% - 8px))';
        };
        const away = () => { tip.hidden = true; };
        col.addEventListener('pointerenter', point); col.addEventListener('focus', point); col.addEventListener('pointerleave', away); col.addEventListener('blur', away);
        if (!on) {
          col.addEventListener('click', () => load(w.start));
          col.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); load(w.start); } });
        }
        plot.append(col);
        if (on) plot.append(svg('text', { x: mid, y: t - 7, class: 'rs-cap', 'text-anchor': 'middle' }, num(w[measure])));
        if ((weeks.length - 1 - i) % every === 0) plot.append(svg('text', { x: mid, y: H - 8, class: 'rs-axis', 'text-anchor': on && slot < 50 ? 'end' : 'middle', dx: on && slot < 50 ? wide / 2 : 0 }, say(w.start, { day: 'numeric', month: 'short' })));
      });
      const pick = (m) => el('button', { type: 'button', class: 'rs-pick', 'aria-pressed': String(measure === m), onclick: () => { measure = m; draw(); box.querySelector('.rs-pick[aria-pressed="true"]').focus(); } }, names[m]);
      const open = box.querySelector('details') && box.querySelector('details').open;
      box.replaceChildren(
        el('div', { class: 'rs-head' }, el('h3', {}, 'Week by week'), el('div', { class: 'rs-picks', role: 'group', 'aria-label': 'What the chart shows' }, pick('clicks'), pick('shown'))),
        el('div', { class: 'rs-plot' }, plot, tip),
        el('details', { class: 'rs-more', open }, el('summary', {}, 'Show as a table'),
          el('table', { class: 'rs-table' }, el('thead', {}, el('tr', {}, ['Week', 'Clicks', 'Shown', 'Place'].map((t) => el('th', { scope: 'col' }, t)))),
            el('tbody', {}, weeks.slice().reverse().map((w) => el('tr', {}, el('th', { scope: 'row' }, weekName(w.start)), el('td', {}, num(w.clicks)), el('td', {}, num(w.shown)), el('td', {}, place(w.place))))))));
    };
    draw();
    box.redraw = draw;
    return box;
  }

  // --- Lists. ---
  const pageLink = (r) => el('a', { href: r.key || r.path, target: '_blank', rel: 'noopener' }, r.name);
  const small = (text, kind) => el('small', { class: kind || '' }, text);
  function table(title, hint, rows, name, changes) {
    return el('section', { class: 'rs-card' }, el('h3', {}, title),
      rows.length ? el('table', { class: 'rs-table' },
        el('thead', {}, el('tr', {}, [hint, 'Clicks', 'Shown', 'Place'].map((t) => el('th', { scope: 'col' }, t)))),
        el('tbody', {}, rows.map((r) => {
          const d = changes ? r.clicks - r.was : 0;
          return el('tr', {}, el('th', { scope: 'row' }, name(r)), el('td', {}, num(r.clicks), d ? small((d > 0 ? '\u25b2' : '\u25bc') + num(Math.abs(d)), d > 0 ? 'is-good' : 'is-bad') : null), el('td', {}, num(r.shown)), el('td', {}, place(r.place)));
        }))) : el('p', { class: 'rs-none' }, 'Nothing from Google for this week.'));
  }
  function moved(title, rows, up) {
    return el('section', { class: 'rs-card' }, el('h3', {}, title),
      rows.length ? el('ul', { class: 'rs-moved' }, rows.map((r) => el('li', {}, pageLink(r), el('span', {}, num(r.was) + ' to ' + num(r.clicks) + ' clicks'), el('b', { class: up ? 'is-good' : 'is-bad' }, (up ? '\u25b2 ' : '\u25bc ') + num(Math.abs(r.clicks - r.was))))))
        : el('p', { class: 'rs-none' }, up ? 'No page gained more than a click.' : 'No page lost more than a click.'));
  }
  function wins(rows) {
    return el('section', { class: 'rs-card' }, el('h3', {}, 'Nearly there'),
      el('p', { class: 'rs-hint' }, 'Searches where you already appear, just too far down to be clicked. The last 4 weeks.'),
      rows.length ? el('table', { class: 'rs-table' },
        el('thead', {}, el('tr', {}, ['Search', 'Shown', 'Clicks', 'Place'].map((t) => el('th', { scope: 'col' }, t)))),
        el('tbody', {}, rows.map((r) => el('tr', {}, el('th', { scope: 'row' }, r.query, el('small', {}, pageLink(r))), el('td', {}, num(r.shown)), el('td', {}, num(r.clicks)), el('td', {}, place(r.place))))))
        : el('p', { class: 'rs-none' }, 'None yet. They show up as Google shows the site more often.'));
  }

  function added(a) {
    const photos = a.albums.reduce((n, x) => n + x.photos, 0);
    const part = (count, label, items) => el('div', { class: 'rs-added' }, el('strong', {}, num(count)), el('span', {}, label),
      items.length ? el('details', { class: 'rs-more' }, el('summary', {}, 'See ' + (items.length === 1 ? 'it' : 'them')), el('ul', {}, items.map((i) => el('li', {}, i)))) : null);
    return el('section', { class: 'rs-card' }, el('h3', {}, 'What you added'),
      el('div', { class: 'rs-adds' },
        part(a.products.length, a.products.length === 1 ? 'product' : 'products', a.products.map((p) => pageLink({ key: p.path, name: p.name }))),
        part(photos, photos === 1 ? 'photo' : 'photos', a.albums.map((x) => x.name + ' (' + x.photos + ')')),
        part(a.facts.length, a.facts.length === 1 ? 'fact' : 'facts', a.facts),
        part(a.posts.length, a.posts.length === 1 ? 'X post' : 'X posts', a.posts)));
  }

  // --- Connecting Google, once. ---
  function setup(data) {
    const code = data.problem && data.problem.code;
    const note = el('p', { class: 'rs-status', role: 'status' }, data.problem ? data.problem.text : '');
    const again = (label) => el('button', { type: 'button', class: 'admin-btn admin-btn--primary', onclick: () => load(week, true) }, label);
    // Connected, but something passing went wrong: no need for the steps.
    if (data.connected && code === 'error') return el('section', { class: 'rs-card' }, el('h3', {}, 'Google didn\u2019t answer'), note, again('Try again'));

    const out = (href, text) => el('a', { href, target: '_blank', rel: 'noopener' }, text);
    const file = el('input', { type: 'file', id: 'rs-key', accept: '.json,application/json', class: 'admin-file-input' });
    file.addEventListener('change', async () => {
      const f = file.files && file.files[0];
      if (!f) return;
      note.textContent = 'Checking the key with Google\u2026';
      try {
        let k = null;
        try { k = JSON.parse(await f.text()); } catch (e) { /* the server says what is wrong */ }
        // Only the three parts that are needed leave this page.
        await call({ action: 'connect', key: k && (k.installed || k.web) ? { web: true } : k ? { type: k.type, client_email: k.client_email, private_key: k.private_key } : 'x' });
        load(week, true);
      } catch (err) { note.textContent = err.message; }
      file.value = '';
    });
    const step = (n, title, done, ...body) => el('li', { class: done ? 'is-done' : '' }, el('span', { class: 'rs-n', 'aria-hidden': 'true' }, done ? '\u2713' : String(n)), el('div', {}, el('strong', {}, title, done ? el('span', { class: 'rs-sr' }, ' (done)') : null), ...body));
    const hasKey = data.connected && code !== 'key';
    const apis = el('p', {}, 'Open ', out('https://console.cloud.google.com/apis/library/searchconsole.googleapis.com', 'Search Console API'), ' and press Enable, then do the same for the ', out('https://console.cloud.google.com/apis/library/siteverification.googleapis.com', 'Site Verification API'), '. Check your own project, such as Apple Sunset, is named at the top of both.');
    const first = step(1, 'Switch on two things', hasKey && code !== 'api', hasKey && code !== 'api' ? null : apis, code === 'api' ? again('Try again') : null);
    const third = hasKey && code !== 'api' ? proofStep(step, note, first, apis) : step(3, 'Prove the site is yours', false, el('p', {}, 'This page gives you a line to add to your domain\u2019s settings once the key is in.'));
    return el('section', { class: 'rs-card' }, el('h3', {}, 'Connect Google'),
      el('p', { class: 'rs-hint' }, 'Once only, and free. It gives this page a login of its own for your Search Console figures. Easiest on a computer.'),
      el('ol', { class: 'rs-steps' }, first,
        step(2, 'Make the login and its key', hasKey,
          hasKey ? null : el('p', {}, 'Open ', out('https://console.cloud.google.com/iam-admin/serviceaccounts', 'Service accounts'), ' in the same project. If the list is empty, press Create service account, name it apple sunset results, press Create and continue, then Done: it needs no roles.'),
          hasKey ? null : el('p', {}, 'Click its address in the list, then Keys, Add key, Create new key, JSON, Create. A file downloads. Choose it here; it is stored encrypted, so you can delete the file afterwards.'),
          hasKey ? null : el('label', { for: 'rs-key', class: 'admin-btn admin-btn--primary' }, 'Choose the key file'), hasKey ? null : file),
        third),
      note,
      hasKey ? el('p', { class: 'rs-foot' }, el('button', { type: 'button', class: 'rs-link', onclick: disconnect }, 'Start again with another key')) : null);
  }

  // Step 3: the line Google wants to see in the domain's settings.
  function proofStep(step, note, first, apis) {
    const body = el('div', {}, el('p', {}, 'Getting your line from Google\u2026'));
    const button = (label, does, main) => { const b = el('button', { type: 'button', class: 'admin-btn' + (main ? ' admin-btn--primary' : ''), onclick: () => does(b) }, label); return b; };
    const fetchIt = async () => {
      try {
        const got = await call({ action: 'proof' });
        const value = el('code', { class: 'rs-address' }, got.record);
        const copy = button('Copy value', async (b) => { try { await navigator.clipboard.writeText(got.record); b.textContent = 'Copied'; } catch (e) { window.getSelection().selectAllChildren(value); b.textContent = 'Selected: now copy it'; } });
        const check = button('Check now', async (b) => {
          b.disabled = true; note.textContent = 'Asking Google to look\u2026';
          try { await call({ action: 'prove' }); note.textContent = 'Found. Getting your figures\u2026'; load(week, true); } catch (err) { note.textContent = err.message; b.disabled = false; }
        }, true);
        const row = (k, v) => el('tr', {}, el('th', { scope: 'row' }, k), el('td', {}, v));
        body.replaceChildren(
          el('p', {}, 'Go to where your domain\u2019s DNS settings are' + (got.host ? ': yours look to be at ' + got.host : '') + '. Add a new record with these details. Leave every record already there as it is.'),
          el('table', { class: 'rs-record' }, el('tbody', {}, row('Type', 'TXT'), row('Name or host', '@ (or leave it empty)'), row('Value', value))),
          el('div', { class: 'rs-row' }, copy, check),
          el('p', { class: 'rs-small' }, 'Google counts a login that proves a site this way as an owner in Search Console. This page only ever reads figures with it. Keep the record in place, or the figures stop.'));
      } catch (err) {
        note.textContent = err.message;
        if (/switched off/.test(err.message)) { first.classList.remove('is-done'); first.querySelector('.rs-n').textContent = '1'; if (!apis.isConnected) first.lastChild.append(apis); }
        body.replaceChildren(button('Try again', () => { note.textContent = ''; body.replaceChildren(el('p', {}, 'Getting your line from Google\u2026')); fetchIt(); }, true));
      }
    };
    fetchIt();
    return step(3, 'Prove the site is yours', false, body);
  }
  async function disconnect() {
    if (!window.confirm('Forget the Google key? This page stops showing Google figures until you connect again.')) return;
    try { await call({ action: 'disconnect' }); seen.clear(); index = null; if (checking) checking.stop = true; checking = null; load(week, true); } catch (err) { window.alert(err.message); }
  }

  let resizing = 0; let lastWidth = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizing);
    resizing = setTimeout(() => {
      if (!root || !root.clientWidth || root.clientWidth === lastWidth) return;
      lastWidth = root.clientWidth;
      root.querySelectorAll('.rs-card').forEach((c) => { if (c.redraw) c.redraw(); });
    }, 150);
  });

  window.ResultsPage = {
    open(at, does) { root = at; actions = does; lastWidth = root.clientWidth; load(shown ? week : ''); },
  };
}());

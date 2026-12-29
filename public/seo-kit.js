// The search-facing words of a product page and a family page: the page
// title, the main heading, the one-or-two sentence answer under it, the
// question headings with their answers, and the meta description.
//
// One copy, used twice: by the build (src/templates.js) and by the
// browser when it redraws a product page from live data (public/app.js),
// so the two can never say different things. Only facts on the product's
// record are stated: nothing here guesses a spec, a price or a date.
(function () {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const DAY = 86400000;

  function esc(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  // Dates on record are a day (1998-08-15), a month (1998-08) or only a
  // year (1998), and are said as exactly as they are known.
  function precision(d) {
    const s = String(d || '');
    return /^\d{4}-\d{2}-\d{2}$/.test(s) ? 'day' : /^\d{4}-\d{2}$/.test(s) ? 'month' : /^\d{4}$/.test(s) ? 'year' : null;
  }
  function dateText(d) {
    const s = String(d || '');
    const p = precision(s);
    if (p === 'year') return s;
    if (p === 'month') return MONTHS[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4);
    if (p === 'day') return Number(s.slice(8, 10)) + ' ' + MONTHS[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4);
    return '';
  }
  function onDate(d) {
    const t = dateText(d);
    return t ? (precision(d) === 'day' ? 'on ' : 'in ') + t : '';
  }
  function yearOf(d) {
    const y = String(d || '').slice(0, 4);
    return /^\d{4}$/.test(y) ? y : '';
  }
  function asTime(d) {
    const s = String(d || '');
    return Date.parse(precision(s) === 'year' ? s + '-01-01' : precision(s) === 'month' ? s + '-01' : s);
  }
  function num(n) { return Number(n).toLocaleString('en-GB'); }
  function days(n) { return num(n) + (Number(n) === 1 ? ' day' : ' days'); }
  // "4 years, 7 months" between two dates (whole months).
  function spanText(a, b) {
    const from = new Date(asTime(a));
    const to = new Date(asTime(b));
    if (isNaN(from) || isNaN(to) || to < from) return '';
    let months = (to.getUTCFullYear() - from.getUTCFullYear()) * 12 + (to.getUTCMonth() - from.getUTCMonth());
    if (to.getUTCDate() < from.getUTCDate()) months -= 1;
    months = Math.max(0, months);
    const y = Math.floor(months / 12);
    const m = months % 12;
    const parts = [];
    if (y) parts.push(y + (y === 1 ? ' year' : ' years'));
    if (m) parts.push(m + (m === 1 ? ' month' : ' months'));
    return parts.join(', ') || 'under a month';
  }
  // A price as the site shows it; nothing for "N/A" or an empty field.
  function priceText(price) {
    const t = String(price || '').trim();
    if (!/\d/.test(t)) return '';
    return /^[£$€]/.test(t) ? t : '£' + t;
  }
  // The first of the wordings that fits; the last one whatever its length.
  function fit(options, max) {
    for (let i = 0; i < options.length; i++) if (options[i].length <= max) return options[i];
    return options[options.length - 1];
  }
  // A description of 145 to 160 characters where the facts allow: the
  // fullest wording that fits, then short true additions if it runs short.
  function describe(options, extras) {
    const adds = (extras || []).filter(Boolean);
    // Every way of adding the short extras, fewest first.
    const tails = [''];
    adds.forEach((a) => tails.push(' ' + a));
    for (let i = 0; i < adds.length; i++) for (let j = i + 1; j < adds.length; j++) tails.push(' ' + adds[i] + ' ' + adds[j]);
    let best = '';
    for (let o = 0; o < options.length; o++) {
      for (let t = 0; t < tails.length; t++) {
        const out = options[o] + tails[t];
        if (out.length >= 145 && out.length <= 160) return out;
        if (out.length <= 160 && out.length > best.length) best = out;
      }
    }
    if (best) return best;
    return options[options.length - 1].slice(0, 157).replace(/\s+\S*$/, '') + '\u2026';
  }

  // --- Buy or wait -----------------------------------------------------
  // fresh / aging / overdue are the thirds of the refresh cycle the
  // site's colours already use (computeStatus in src/status.js).
  const VERDICTS = {
    fresh: { kind: 'fresh', label: 'Fresh release' },
    aging: { kind: 'aging', label: 'Buy now' },
    overdue: { kind: 'overdue', label: 'Consider waiting' },
    // Still on sale, but its replacement is already out.
    superseded: { kind: 'superseded', label: 'Newer model available' },
  };
  function verdictFor(c) {
    const p = c.product;
    if (p.discontinued || c.comingOn || !c.status) return null;
    if (c.successor && c.successor.out) return VERDICTS.superseded;
    if (c.status.hasCycle) return VERDICTS[c.status.status] || null;
    // One release and no line before it: no cycle to judge by. New for
    // its first six months, and after that simply the one to buy.
    return c.status.daysSince < 183 ? VERDICTS.fresh : VERDICTS.aging;
  }
  function cyclePercent(c) {
    return c.status && c.status.hasCycle && c.status.avgCycleDays > 0 ? Math.max(1, Math.round(c.status.ratio * 100)) : null;
  }
  function kindOf(c) {
    return c.product.discontinued ? 'discontinued' : c.comingOn ? 'upcoming' : 'active';
  }

  // --- <title> ---------------------------------------------------------
  // Products on sale whose title leads with the release date, because that is
  // what people search for on Google. Being tried on one page first.
  const RELEASE_DATE_TITLES = ['apple-tv-4k-4th-generation'];
  // What Google is told a product is called, where its own name is shared by
  // a whole family: people search for the "original iPhone". Only the title
  // and description; the page itself keeps the name.
  const SEARCH_NAMES = { iphone: 'original iPhone' };
  const searchName = (p) => (Object.prototype.hasOwnProperty.call(SEARCH_NAMES, p.slug) ? SEARCH_NAMES[p.slug] : p.name);
  function productTitle(c) {
    const own = searchName(c.product);
    const n = own === c.product.name ? own : own.charAt(0).toUpperCase() + own.slice(1);
    const kind = kindOf(c);
    if (kind === 'upcoming') {
      return fit([n + ' Release Date: Coming ' + dateText(c.comingOn), n + ' Release Date (' + c.year + ')', n + ' Release Date'], 60);
    }
    if (kind === 'discontinued') {
      const from = yearOf(c.launch);
      const to = yearOf(c.product.discontinued_date);
      const years = from && to ? (from === to ? ' (' + from + ')' : ' (' + from + '\u2013' + to + ')') : from ? ' (' + from + ')' : '';
      return fit([
        n + years + ': Release Date, Specs & History',
        n + years + ': Release Date & History',
        n + years + ': History',
        n + years,
        n,
      ], 60);
    }
    if (RELEASE_DATE_TITLES.indexOf(c.product.slug) !== -1) {
      return fit([n + ' Release Date: Buy or Wait? (' + c.year + ')', n + ' Release Date: Buy or Wait?', n + ' Release Date'], 60);
    }
    return fit([
      'Should You Buy ' + n + ' Right Now? Release Date & Next Update (' + c.year + ')',
      'Should You Buy ' + n + ' Right Now? Release Date (' + c.year + ')',
      'Should You Buy ' + n + ' Right Now? (' + c.year + ')',
      'Should You Buy ' + n + '? (' + c.year + ')',
    ], 60);
  }

  // --- <h1> ------------------------------------------------------------
  // The product's name stays the largest thing; the question around it is
  // set smaller (see .product-h1 in styles.css).
  function productH1Text(c) {
    const n = c.product.name;
    const kind = kindOf(c);
    if (kind === 'upcoming') return n + ': Release Date & Countdown';
    if (kind === 'discontinued') return n + ': Release Date, Original Price & Discontinued History';
    return 'Should You Buy ' + n + ' in ' + c.year + '? (Release Date & Refresh Cycle)';
  }
  function productH1Html(c) {
    // A hyphenated word ("13-inch") stays on one line at headline size.
    const n = esc(c.product.name).replace(/[^\s()]+-[^\s(),]+/g, '<span class="product-h1-nb">$&</span>');
    const kind = kindOf(c);
    if (kind === 'upcoming') {
      return '<h1 class="tone-plain product-h1"><span class="product-h1-name">' + n + '<span class="product-h1-colon">:</span></span> <span class="product-h1-sub">Release Date &amp; Countdown</span></h1>';
    }
    if (kind === 'discontinued') {
      return '<h1 class="tone-plain product-h1"><span class="product-h1-name">' + n + '<span class="product-h1-colon">:</span></span> <span class="product-h1-sub">Release Date, Original Price &amp; Discontinued History</span></h1>';
    }
    return '<h1 class="tone-plain product-h1"><span class="product-h1-lead">Should You Buy</span> <span class="product-h1-name">' + n + ' <span class="product-h1-tail">in ' + esc(c.year) + '?</span></span> <span class="product-h1-sub">(Release Date &amp; Refresh Cycle)</span></h1>';
  }

  // --- The answer under the heading -------------------------------------
  function productAnswer(c) {
    const p = c.product;
    const n = p.name;
    const kind = kindOf(c);
    const price = priceText(p.price);
    let verdict = null;
    let text = '';
    if (kind === 'discontinued') {
      const from = c.launch;
      const to = p.discontinued_date;
      const exact = precision(from) === 'day' && precision(to) === 'day';
      const length = from && to ? (exact ? days(Math.round((asTime(to) - asTime(from)) / DAY)) : spanText(from, to)) : '';
      const span = length ? length + ' on sale' : '';
      text = 'The ' + n +
        (from ? ' launched ' + onDate(from) : '') +
        (from ? ' and was discontinued' : ' was discontinued') +
        (to ? ' ' + onDate(to) : '') +
        (span ? ', after ' + span : '') + '.' +
        (price ? ' Its launch price was from ' + price + '.' : '');
    } else if (kind === 'upcoming') {
      const away = Math.max(0, Math.ceil((asTime(c.comingOn) - asTime(c.today)) / DAY));
      text = 'The ' + n + ' is due ' + onDate(c.comingOn) + (away ? ', ' + days(away) + ' from now' : '') + '.' + (price ? ' Its launch price is from ' + price + '.' : '');
    } else if (c.status) {
      verdict = verdictFor(c);
      const pct = cyclePercent(c);
      text = 'The ' + n + ' was released ' + days(c.status.daysSince) + ' ago' + (c.latest ? ', ' + onDate(c.latest) : '') +
        (pct !== null ? ', which is ' + num(pct) + '% of its usual ' + num(c.status.avgCycleDays) + '-day refresh cycle' : '') + '.' +
        (verdict && verdict.kind === 'superseded' ? ' Its replacement, the ' + c.successor.name + ', is already on sale.'
          : pct === null ? ' With one release so far, it has no refresh cycle of its own yet.' : '');
    }
    if (!text) return { verdict: null, text: '', html: '' };
    // The tag leading the answer: the verdict, or simply where the
    // product stands (the plain text keeps to the verdict alone).
    const tone = verdict ? verdict.kind : kind === 'discontinued' ? 'gone' : kind === 'upcoming' ? 'soon' : '';
    const tag = verdict ? verdict.label : kind === 'discontinued' ? 'Discontinued' : kind === 'upcoming' ? 'Coming soon' : '';
    const html = '<p class="answer-box' + (tone ? ' answer-box--' + tone : '') + '">' +
      (tag ? '<strong class="answer-verdict">' + esc(tag) + '</strong> ' : '') +
      '<span class="answer-text">' + esc(text) + '</span></p>';
    return { verdict, text: (verdict ? verdict.label + '. ' : '') + text, html };
  }

  // The one panel at the top of a product page: the answer and the day
  // count (or countdown, or the end of the line) together, in the colour
  // of the verdict. Its shape follows what the count is: 'count' a
  // number of days, 'soon' a countdown, 'end' the last of a line, 'words'
  // the answer alone. Used by the build and by the redraw in app.js.
  // A product's video, small: its picture, its title and a play button.
  // Nothing loads from the video's site until the button is pressed;
  // app.js then puts the player in the card (data-play). The build's
  // title and picture ride on the card (data-title, data-thumb) so the
  // live redraw, which cannot look them up, can draw the same card.
  // v: { src (the player's address), host, vertical, name, title, thumb,
  // labelHtml (whose video it is), watchUrl (its own page) }.
  function videoCard(v) {
    const src = String((v && v.src) || '');
    if (!/^https:\/\/(www\.youtube-nocookie\.com\/embed\/|player\.vimeo\.com\/video\/)/.test(src)) return '';
    const yt = /youtube-nocookie\.com\/embed\/([A-Za-z0-9_-]{11})/.exec(src);
    const thumb = v.thumb || (yt ? 'https://i.ytimg.com/vi/' + yt[1] + '/hqdefault.jpg' : '');
    const title = v.title || v.name + ' video';
    return '<section class="video-card' + (v.vertical ? ' video-card--vertical' : '') + '" data-src="' + esc(src) + '" data-play="' + esc(src + (src.indexOf('?') === -1 ? '?' : '&') + 'autoplay=1') + '" data-title="' + esc(v.title || '') + '" data-thumb="' + esc(v.thumb || '') + '" data-host="' + esc(v.host || '') + '">' +
      '<button type="button" class="video-card-play" aria-label="Play video: ' + esc(title) + '">' +
      (thumb ? '<img src="' + esc(thumb) + '" alt="" width="480" height="360" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">' : '') +
      '<span class="video-card-btn" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" focusable="false"><path d="M8 5.2v13.6a.8.800 0 0 0 1.220.680l10.900-6.800a.8.800 0 0 0 0-1.360L9.220 4.520A.8.800 0 0 0 8 5.200z" fill="currentColor"/></svg></span></button>' +
      '<div class="video-card-words"><h2 class="video-card-title">' + esc(title) + '</h2>' + (v.labelHtml || '') +
      '<p class="video-card-meta"><button type="button" class="video-card-play video-card-go">Play video</button>' +
      (v.watchUrl ? '<a href="' + esc(v.watchUrl) + '" target="_blank" rel="noopener">Watch on ' + esc(v.host || 'its own page') + '&nbsp;&#8599;</a>' : '') + '</p></div></section>';
  }

  function verdictPanel(answerHtml, heroHtml) {
    const a = answerHtml || '';
    const h = heroHtml || '';
    if (!a && !h) return '';
    const found = (/answer-box--([a-z]+)/.exec(a) || /days-hero--([a-z]+)/.exec(h) || [])[1] || 'plain';
    const tone = found === 'upcoming' ? 'soon' : found === 'discontinued' ? 'gone' : found;
    const shape = /days-hero--end/.test(h) ? 'end' : /days-hero--upcoming/.test(h) ? 'soon' : /days-hero-number/.test(h) ? 'count' : 'words';
    return '<div class="verdict verdict--' + tone + ' verdict--' + shape + '">' + a + h + '</div>';
  }


  // --- The sky over each answer -------------------------------------------
  // Each quick answer sits under a small sky, and where the sun is in it
  // is the answer: rising on a release day, part-way along its arc for a
  // product part-way through its usual cycle, on the horizon when an
  // update is due, gone (with stars) for a product that has been
  // discontinued. Drawings only: every fact is also in the words below.
  const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
  function shortDate(d) {
    const s = String(d || '');
    const p = precision(s);
    if (p === 'year') return s;
    if (p === 'month') return SHORT_MONTHS[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4);
    if (p === 'day') return Number(s.slice(8, 10)) + ' ' + SHORT_MONTHS[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4);
    return '';
  }
  function monthYear(d) {
    const s = String(d || '');
    const p = precision(s);
    return p === 'year' ? s : p ? SHORT_MONTHS[Number(s.slice(5, 7)) - 1] + ' ' + s.slice(0, 4) : '';
  }
  // The same scatter of stars for the same product, every time.
  function seeded(text) {
    let h = 2166136261;
    const t = String(text || 'apple');
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return function () { h ^= h << 13; h ^= h >>> 17; h ^= h << 5; return ((h >>> 0) % 10000) / 10000; };
  }
  const SKY_W = 480;
  const SKY_H = 108;
  const HORIZON = 86;
  // The sun's path: a shallow arc from one end of the horizon to the other.
  const ARC = { x0: 44, x1: 436, top: 20 };
  ARC.r = (Math.pow((ARC.x1 - ARC.x0) / 2, 2) + Math.pow(HORIZON - ARC.top, 2)) / (2 * (HORIZON - ARC.top));
  ARC.cy = ARC.top + ARC.r;
  ARC.half = Math.asin(((ARC.x1 - ARC.x0) / 2) / ARC.r) * 180 / Math.PI;
  const r1 = (n) => Math.round(n * 10) / 10;
  const SKIES = {
    dawn: ['#eef6fb', '#d3e8f4', '#a9d0e6'],
    morning: ['#cfe7f8', '#e0eff6', '#f0f7fb'],
    day: ['#bfdff7', '#dceef8', '#eef6fb'],
    afternoon: ['#dcecf6', '#bcdcee', '#93c4e0'],
    dusk: ['#9cc8e2', '#5b9cc6', '#2f74a6'],
    late: ['#102a43', '#1b4468', '#2f6f9e'],
    predawn: ['#0f2238', '#173a5a', '#3a7fae'],
    night: ['#0b1a2c', '#102a43', '#17395a'],
    sunset: ['#dcecf6', '#a9cfe6', '#5f9fc8'],
    relay: null,
  };
  function skyDefs(id, sky) {
    const c = SKIES[sky] || SKIES.day;
    const grad = sky === 'relay'
      ? '<linearGradient id="' + id + '-sky" x1="0" y1="0" x2="1" y2="0">' + RELAY_STOPS.map((st) => '<stop offset="' + st[0] + '" stop-color="' + st[1] + '"/>').join('') + '</linearGradient>'
      : '<linearGradient id="' + id + '-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + c[0] + '"/><stop offset="0.55" stop-color="' + c[1] + '"/><stop offset="0.8" stop-color="' + c[2] + '"/></linearGradient>';
    return '<defs>' + grad +
      '<linearGradient id="' + id + '-sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd166"/><stop offset="0.5" stop-color="#f29a3b"/></linearGradient>' +
      '<radialGradient id="' + id + '-glow"><stop offset="0" stop-color="#ffe08a" stop-opacity="0.85"/><stop offset="0.45" stop-color="#ffc869" stop-opacity="0.3"/><stop offset="1" stop-color="#ffc869" stop-opacity="0"/></radialGradient>' +
      '<clipPath id="' + id + '-above"><rect x="0" y="0" width="' + SKY_W + '" height="' + HORIZON + '"/></clipPath></defs>';
  }
  // The site's own sun: the plain one from the logo.
  function sunSvg(id, r, glow) {
    const k = r1(r / 20 * 100) / 100;
    return (glow ? '<circle class="qs-glow" r="' + glow + '" fill="url(#' + id + '-glow)"/>' : '') +
      '<g transform="scale(' + k + ')"><circle r="20" fill="url(#' + id + '-sun)"/></g>';
  }
  function skyBack(id) {
    return '<rect width="' + SKY_W + '" height="' + SKY_H + '" fill="url(#' + id + '-sky)"/>';
  }
  // The land under the sky, with the sun's light lying on it.
  function ground(sunX, lit) {
    const x = r1(sunX);
    return '<rect y="' + HORIZON + '" width="' + SKY_W + '" height="' + (SKY_H - HORIZON) + '" fill="#14213d"/>' +
      (lit === false || sunX == null ? '' : '<g class="qs-light" fill="#f68b2c"><rect x="' + (x - 17) + '" y="' + (HORIZON + 4) + '" width="34" height="2" rx="1" opacity="0.9"/><rect x="' + (x - 11) + '" y="' + (HORIZON + 9.5) + '" width="22" height="2" rx="1" opacity="0.6"/><rect x="' + (x - 6) + '" y="' + (HORIZON + 15) + '" width="12" height="2" rx="1" opacity="0.35"/></g>');
  }
  function starField(rand, count, maxY, opacity) {
    let out = '<g class="qs-stars" fill="#fff">';
    for (let i = 0; i < count; i++) {
      out += '<circle cx="' + r1(8 + rand() * (SKY_W - 16)) + '" cy="' + r1(6 + rand() * (maxY - 8)) + '" r="' + r1(0.5 + rand() * 0.9) + '" opacity="' + r1((0.25 + rand() * 0.6) * (opacity || 1)) + '"' + (i % 4 === 0 ? ' class="qs-twinkle" style="animation-delay:' + r1(rand() * 3) + 's"' : '') + '/>';
    }
    return out + '</g>';
  }
  // Which sky a scene is under. The tile paints the same colour behind
  // the drawing, so a sky taller than its drawing carries on upwards.
  function skyName(scene) {
    if (scene.type === 'arc') {
      const t = Number(scene.t) || 0;
      return scene.sky || (t > 1 ? 'late' : t < 0.34 ? 'morning' : t < 0.67 ? 'day' : t < 0.88 ? 'afternoon' : 'dusk');
    }
    if (scene.type === 'dawn') return scene.sky || 'dawn';
    if (scene.type === 'night') return scene.set ? 'late' : 'night';
    if (scene.type === 'cycle') return 'sunset';
    return scene.type === 'relay' ? 'relay' : 'day';
  }
  const RELAY_STOPS = [['0', '#3a7fae'], ['0.3', '#173a5a'], ['0.5', '#0f2238'], ['0.72', '#1b4468'], ['1', '#9cc8e2']];
  function skyPaint(sky) {
    return sky === 'relay'
      ? 'linear-gradient(90deg,' + RELAY_STOPS.map((st) => st[1] + ' ' + Number(st[0]) * 100 + '%').join(',') + ')'
      : (SKIES[sky] || SKIES.day)[0];
  }
  function arcPoint(t) {
    const a = (-ARC.half + 2 * ARC.half * t) * Math.PI / 180;
    return { x: SKY_W / 2 + ARC.r * Math.sin(a), y: ARC.cy - ARC.r * Math.cos(a), deg: -ARC.half + 2 * ARC.half * t };
  }
  const ARC_PATH = 'M' + ARC.x0 + ' ' + HORIZON + ' A' + r1(ARC.r) + ' ' + r1(ARC.r) + ' 0 0 1 ' + ARC.x1 + ' ' + HORIZON;
  // The sun somewhere along its arc. t: 0 the release, 1 the usual time
  // of the next one; past 1 it has gone down. app.js sets it moving from
  // the horizon when the tile scrolls into view (the drawing is complete
  // without that).
  function arcScene(id, scene) {
    const over = scene.t > 1;
    const t = Math.max(0.03, Math.min(over ? 1.03 : 0.985, Number(scene.t) || 0));
    const sky = skyName(scene);
    const dark = sky === 'late' || sky === 'night';
    const pt = arcPoint(t);
    const line = dark ? '#ffffff' : '#14213d';
    return skyDefs(id, sky) + skyBack(id) +
      (dark ? starField(seeded(scene.seed), 26, 56, 0.8) : '') +
      // The last of its line: a crescent moon is up as its sun goes down.
      (scene.moon ? '<mask id="' + id + '-moon"><rect x="-16" y="-16" width="32" height="32" fill="#fff"/><circle cx="5.6" cy="-3.6" r="11.2" fill="#000"/></mask><g transform="translate(58 30)"><circle r="13" fill="#f4e8c8" mask="url(#' + id + '-moon)"/></g>' : '') +
      '<path d="' + ARC_PATH + '" fill="none" stroke="' + line + '" stroke-opacity="' + (dark ? 0.4 : 0.28) + '" stroke-width="1.6" stroke-linecap="round" stroke-dasharray="' + (scene.open ? '1.5 7' : '5 6') + '"/>' +
      (scene.open ? '' : '<path class="qs-travelled" d="' + ARC_PATH + '" pathLength="100" fill="none" stroke="#f0792c" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="' + r1(Math.min(t, 1) * 100) + ' 200" style="--len:' + r1(Math.min(t, 1) * 100) + '"/>') +
      '<g clip-path="url(#' + id + '-above)"><g class="qs-orbit" style="--a:' + r1(pt.deg) + 'deg;--from:' + r1(-ARC.half - 4) + 'deg;transform-origin:' + SKY_W / 2 + 'px ' + r1(ARC.cy) + 'px"><g class="qs-upright" style="transform-origin:' + SKY_W / 2 + 'px ' + ARC.top + 'px"><g transform="translate(' + SKY_W / 2 + ' ' + ARC.top + ')">' + sunSvg(id, 15, 44) + '</g></g></g></g>' +
      ground(pt.x) +
      '<circle cx="' + ARC.x0 + '" cy="' + HORIZON + '" r="3.4" fill="#fff" stroke="#14213d" stroke-width="1.6"/>' +
      '<circle cx="' + ARC.x1 + '" cy="' + HORIZON + '" r="3.4" fill="' + (scene.open ? '#14213d' : '#fff') + '" stroke="' + (scene.open ? '#8791ab' : '#14213d') + '" stroke-width="1.6"' + (scene.open ? ' stroke-dasharray="2 2"' : '') + '/>';
  }
  // A release: the sun coming up.
  function dawnScene(id, scene) {
    const x = 366;
    return skyDefs(id, scene.sky || 'dawn') + skyBack(id) +
      (scene.sky === 'predawn' ? starField(seeded(scene.seed), 22, 50, 0.7) : '') +
      '<g fill="#fff" opacity="' + (scene.sky === 'predawn' ? 0.1 : 0.55) + '"><rect x="52" y="34" width="92" height="7" rx="3.5"/><rect x="84" y="46" width="60" height="5" rx="2.5"/><rect x="214" y="22" width="64" height="6" rx="3"/></g>' +
      '<g clip-path="url(#' + id + '-above)"><g class="qs-rise" style="--drop:' + (scene.below ? 0 : 30) + 'px"><g transform="translate(' + x + ' ' + (scene.below ? HORIZON + 26 : HORIZON) + ')">' + sunSvg(id, 34, scene.below ? 96 : 84) + '</g></g></g>' +
      ground(x, !scene.below);
  }
  // A line that has ended: the sun gone, the sky left behind.
  function nightScene(id, scene) {
    const rand = seeded(scene.seed);
    const x = scene.moon ? 372 : 392;
    return skyDefs(id, scene.set ? 'late' : 'night') + skyBack(id) + starField(rand, 34, 70, 1) +
      (scene.moon ? '<g transform="translate(' + x + ' 38)"><circle r="15" fill="#f4e8c8"/><circle cx="6.5" cy="-4" r="13" fill="#141d3d"/></g>' : '') +
      (scene.set ? '<g clip-path="url(#' + id + '-above)"><g transform="translate(' + x + ' ' + (HORIZON + 8) + ')">' + sunSvg(id, 26, 78) + '</g></g>' : '') +
      ground(scene.set ? x : null);
  }
  // One sun going down as the next comes up: a product and its successor.
  function relayScene(id) {
    return skyDefs(id, 'relay') + skyBack(id) + starField(seeded('relay'), 16, 44, 0.75) +
      '<path d="M112 62 Q240 2 368 62" fill="none" stroke="#fff" stroke-opacity="0.5" stroke-width="1.6" stroke-dasharray="2 6" stroke-linecap="round"/>' +
      '<path d="M360 51 l9 11 -14 1" fill="none" stroke="#fff" stroke-opacity="0.75" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<g clip-path="url(#' + id + '-above)"><g transform="translate(96 ' + (HORIZON + 9) + ')">' + sunSvg(id, 25, 70) + '</g>' +
      '<g class="qs-rise" style="--drop:22px"><g transform="translate(384 ' + (HORIZON - 3) + ')">' + sunSvg(id, 25, 76) + '</g></g></g>' +
      ground(384);
  }
  // Midday: everything on record, in full light.
  function noonScene(id) {
    return skyDefs(id, 'day') + skyBack(id) +
      '<g fill="#fff" opacity="0.8"><rect x="60" y="30" width="98" height="8" rx="4"/><rect x="92" y="43" width="66" height="6" rx="3"/><rect x="330" y="52" width="82" height="7" rx="3.5"/><rect x="352" y="64" width="50" height="5" rx="2.5"/></g>' +
      '<g transform="translate(240 34)">' + sunSvg(id, 17, 50) + '</g>' + ground(240);
  }
  // The refresh cycle, as a cycle: someone riding into the sunset, with
  // a flag at the roadside for each release they have passed. The rider
  // is at the latest one. app.js sets them riding in from the first,
  // the wheels turning exactly as far as the road needs.
  const INK = '#14213d';
  function wheelSvg(x) {
    return '<g transform="translate(' + x + ' -8.5)"><g class="qs-wheel"><g class="qs-roll"><circle r="7.6" fill="none" stroke="' + INK + '" stroke-width="1.9"/>' +
      '<path d="M-7.6 0H7.6M0 -7.6V7.6M-5.4 -5.4L5.4 5.4M-5.4 5.4L5.4 -5.4" stroke="' + INK + '" stroke-width="0.7"/></g></g></g>';
  }
  const RIDER = wheelSvg(-13) + wheelSvg(13) +
    '<g fill="none" stroke="' + INK + '" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M-13 -8.5L-2 -8L-6 -20.5M-13 -8.5L-5.5 -19L8 -20L-2 -8M13 -8.5L7.4 -23.5L11.5 -24.5" stroke-width="1.8"/>' +
    '<path d="M-9.5 -21.2H-3" stroke-width="2.6"/>' +
    '<path d="M-6 -24L3 -33.500" stroke-width="5"/>' +
    '<path d="M3 -33L10.500 -24.800" stroke-width="2.2"/>' +
    '<path d="M-6 -23L2.500 -17L-1 -8.500M-6 -23L1 -19.500L-3 -12.500" stroke-width="2.6"/>' +
    '</g><circle cx="6.5" cy="-38" r="3.4" fill="' + INK + '"/>';
  function cycleScene(id, scene) {
    const dates = (scene.dates || []).filter((d) => !isNaN(asTime(d))).slice(-18);
    const first = dates.length ? asTime(dates[0]) : 0;
    const last = dates.length ? asTime(dates[dates.length - 1]) : 0;
    const from = 46;
    const bike = 388;
    const posts = dates.slice(0, -1).map((d, i) => from + (last > first ? (asTime(d) - first) / (last - first) : i / (dates.length - 1)) * (bike - from));
    // Flags that fall on top of each other are nudged apart, and all of
    // them kept clear of the rider.
    for (let i = 1; i < posts.length; i++) if (posts[i] - posts[i - 1] < 12) posts[i] = posts[i - 1] + 12;
    const reach = posts.length ? posts[posts.length - 1] : 0;
    const limit = bike - 48;
    if (reach > limit) posts.forEach((x, i) => { posts[i] = from + (x - from) * (limit - from) / (reach - from); });
    const start = posts.length ? posts[0] : bike - 150;
    const ride = bike - start;
    return skyDefs(id, 'sunset') + skyBack(id) +
      '<g fill="#fff" opacity="0.4"><rect x="70" y="26" width="84" height="6" rx="3"/><rect x="104" y="37" width="52" height="5" rx="2.5"/><rect x="236" y="16" width="58" height="5" rx="2.5"/></g>' +
      '<g clip-path="url(#' + id + '-above)"><g transform="translate(' + (bike + 3) + ' ' + (HORIZON + 3) + ')">' + sunSvg(id, 45, 104) + '</g></g>' +
      ground(bike + 3) +
      '<path class="qs-join" d="M' + r1(start) + ' ' + (HORIZON + 1.2) + 'H' + (bike + 12) + '" pathLength="100" fill="none" stroke="#f68b2c" stroke-width="2.4" stroke-linecap="round"/>' +
      posts.map((x) => '<g transform="translate(' + r1(x) + ' ' + HORIZON + ')"><g class="qs-post" style="--d:' + r1(0.2 + (ride > 0 ? (x - start) / ride : 0) * 1.53) + 's">' +
        '<path d="M0 0V-16" stroke="' + INK + '" stroke-width="2" stroke-linecap="round"/><path d="M1 -16.8L9.6 -13.4L1 -10Z" fill="' + INK + '"/></g></g>').join('') +
      '<g transform="translate(' + bike + ' ' + HORIZON + ')"><g class="qs-ride" style="--ride:' + r1(-ride) + 'px;--turn:' + Math.round(-ride / 69.2 * 360) + 'deg"><g transform="scale(1.45)">' + RIDER + '</g></g></g>';
  }
  const SCENES = { arc: arcScene, dawn: dawnScene, night: nightScene, relay: relayScene, noon: noonScene, cycle: cycleScene };
  function sceneHtml(scene, id) {
    if (!scene || !SCENES[scene.type]) return '';
    return '<div class="qa-sky qa-sky--' + scene.type + '" aria-hidden="true" style="background:' + skyPaint(skyName(scene)) + '">' +
      '<svg viewBox="0 0 ' + SKY_W + ' ' + SKY_H + '" preserveAspectRatio="xMidYMid slice" focusable="false">' + SCENES[scene.type](id, scene) + '</svg>' +
      (scene.left ? '<span class="qa-end qa-end--l">' + esc(scene.left) + '</span>' : '') +
      (scene.right ? '<span class="qa-end qa-end--r">' + esc(scene.right) + '</span>' : '') +
      (scene.chip ? '<span class="qa-chip' + (scene.type === 'arc' && Number(scene.t) < 0.5 ? ' qa-chip--r' : '') + '">' + esc(scene.chip) + '</span>' : '') + '</div>';
  }


  // --- The details cards: drawings both copies share ------------------------
  // (The cards themselves are put together in src/templates.js and again
  // in public/app.js; the parts that would be tedious to keep in step by
  // hand live here.)
  const ROW_ICONS = {
    family: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
    status: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
    type: '<path d="M5.5 21V4"/><path d="M5.5 4.5h11l-2.2 4 2.2 4h-11"/>',
    support: '<path d="M12 3.5 5 6v5.5c0 4.2 2.9 7.3 7 9 4.1-1.7 7-4.8 7-9V6l-7-2.500z"/><path d="m9 12 2.200 2.200L15.200 10"/>',
    days: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    waiting: '<circle cx="9" cy="8.5" r="3.2"/><path d="M3 19.5c.6-3.300 3-5 6-5s5.400 1.700 6 5"/><path d="M16 5.600a3.200 3.200 0 0 1 0 5.800"/><path d="M17.500 14.800c1.900.6 3.100 2.200 3.500 4.700"/>',
    apple: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17"/><path d="M12 3.500c2.600 2.400 3.900 5.200 3.900 8.500s-1.300 6.100-3.900 8.500c-2.600-2.400-3.900-5.200-3.900-8.500s1.300-6.100 3.900-8.500z"/>',
    specs: '<path d="M9 6.500h11M9 12h11M9 17.500h11"/><path d="M4.500 6.500h.01M4.500 12h.01M4.500 17.500h.01"/>',
    press: '<path d="M3.500 10v4h3l9 5V5l-9 5h-3z"/><path d="M18.500 9.200a3.200 3.200 0 0 1 0 5.600"/><path d="M7.500 14.500 9 19.500h2.600l-1.300-4.300"/>',
    video: '<rect x="3.500" y="5.500" width="17" height="13" rx="3"/><path d="m10.500 9.300 4.600 2.700-4.600 2.700z"/>',
    more: '<path d="M12 6.500c-2-1.300-4.500-1.800-7.500-1.500v13c3-.3 5.500.2 7.500 1.500 2-1.300 4.500-1.800 7.500-1.500V5c-3-.3-5.500.2-7.500 1.500z"/><path d="M12 6.500v13"/>',
  };
  function detailIcon(name) {
    return ROW_ICONS[name] ? '<span class="detail-ico" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">' + ROW_ICONS[name] + '</svg></span>' : '';
  }
  // What stands in for a product's picture when there is no product to
  // show: nothing came before, nothing came after, or it isn't on record.
  const LINE_MARKS = {
    first: '<svg viewBox="0 0 48 48" width="48" height="48" fill="none" focusable="false"><defs><linearGradient id="lm-first" x2="0" y2="1"><stop stop-color="#ffd166"/><stop offset="1" stop-color="#f29a3b"/></linearGradient></defs><path d="M12.500 28a11.500 11.500 0 0 1 23 0z" fill="url(#lm-first)"/><path d="M8 33h32" stroke="#0f2c48" stroke-width="2.600" stroke-linecap="round"/></svg>',
    end: '<svg viewBox="0 0 48 48" width="48" height="48" fill="none" focusable="false"><defs><linearGradient id="lm-end" x2="0" y2="1"><stop stop-color="#ffd166"/><stop offset="1" stop-color="#f29a3b"/></linearGradient></defs><path d="M24 7v8m0 0-3.200-3.200M24 15l3.200-3.200" stroke="#46627b" stroke-width="2.200" stroke-linecap="round" stroke-linejoin="round"/><path d="M14.500 30a9.500 9.500 0 0 1 19 0z" fill="url(#lm-end)"/><path d="M8 35h32" stroke="#0f2c48" stroke-width="2.600" stroke-linecap="round"/></svg>',
    current: '<svg viewBox="0 0 48 48" width="48" height="48" fill="none" focusable="false"><circle class="line-mark-ring" cx="24" cy="24" r="13" fill="#e6f2dc"/><circle cx="24" cy="24" r="7" fill="#3d8a1a"/></svg>',
    next: '<svg viewBox="0 0 48 48" width="48" height="48" fill="none" focusable="false"><path d="M12.500 28a11.500 11.500 0 0 1 23 0" stroke="#f29a3b" stroke-width="2.600" stroke-linecap="round" stroke-dasharray="0.1 5.040"/><path d="M8 33h32" stroke="#0f2c48" stroke-width="2.600" stroke-linecap="round"/></svg>',
    unknown: '<svg viewBox="0 0 48 48" width="48" height="48" fill="none" focusable="false"><path d="M19.500 19.500a4.700 4.700 0 1 1 6.700 4.300c-1.400.7-2.200 1.600-2.200 3.200" stroke="#98948b" stroke-width="2.600" stroke-linecap="round"/><path d="M24 32.500v.2" stroke="#98948b" stroke-width="3" stroke-linecap="round"/></svg>',
  };
  // Before, this model, after: three stops on one line. Each stop is
  // { name (already safe HTML), icon (HTML), href } for a product, or
  // { mark, name, note } when there is none (mark: first, end, current,
  // next, unknown). note: a small line under the name.
  function lineageHtml(stops) {
    const given = (g) => g || { mark: 'unknown', name: 'Not recorded' };
    const before = given(stops.before);
    const now = given(stops.now);
    const after = given(stops.after);
    const stop = (which, label, g) => {
      const inner = '<span class="lineage-icon">' + (g.mark ? LINE_MARKS[g.mark] || LINE_MARKS.unknown : g.icon || '') + '</span><span class="lineage-name">' + g.name + '</span>' + (g.note ? '<span class="lineage-note">' + g.note + '</span>' : '');
      return '<li class="lineage-stop lineage-stop--' + which + (g.mark ? ' is-empty lineage-stop--' + g.mark : '') + '"><span class="lineage-when">' + label + '</span>' +
        (g.href ? '<a class="lineage-node" href="' + esc(g.href) + '">' + inner + '</a>' : '<span class="lineage-node">' + inner + '</span>') + '</li>';
    };
    // The line through the three is the sun's path: up from the horizon
    // at the model before, over this one, down to the one after. A stretch to or
    // from nothing is dotted; one towards a model still to come, dotted
    // in the sunrise colour.
    const leg = (g) => (!g.mark ? 'solid' : g.mark === 'next' ? 'next' : 'none');
    const a = leg(before);
    const z = leg(after);
    return '<div class="lineage">' +
      '<svg class="lineage-arc" viewBox="0 0 600 120" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
      '<defs><linearGradient id="lineage-ink" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="600" y2="0"><stop offset="0" stop-color="#9cc8e2" stop-opacity="0"/><stop offset="0.17" stop-color="#6aa9d1"/><stop offset="0.5" stop-color="#1c6495"/><stop offset="0.83" stop-color="#4f97c4"/><stop offset="1" stop-color="#9cc8e2" stop-opacity="0"/></linearGradient>' +
      '<linearGradient id="lineage-land" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="600" y2="0"><stop offset="0" stop-color="#14213d" stop-opacity="0"/><stop offset="0.07" stop-color="#14213d" stop-opacity="0.3"/><stop offset="0.27" stop-color="#14213d" stop-opacity="0.3"/><stop offset="0.36" stop-color="#14213d" stop-opacity="0"/><stop offset="0.64" stop-color="#14213d" stop-opacity="0"/><stop offset="0.73" stop-color="#14213d" stop-opacity="0.3"/><stop offset="0.93" stop-color="#14213d" stop-opacity="0.3"/><stop offset="1" stop-color="#14213d" stop-opacity="0"/></linearGradient></defs>' +
      '<path class="lineage-land" d="M0 112L600 112.01"/>' +
      '<path class="lineage-far" d="M0 112L100 80"/><path class="lineage-leg lineage-leg--' + a + '" d="M100 80Q200 48 300 48"/>' +
      '<path class="lineage-leg lineage-leg--' + z + '" d="M300 48Q400 48 500 80"/><path class="lineage-far" d="M500 80L600 112"/></svg>' +
      '<span class="lineage-chev lineage-chev--a lineage-chev--' + a + '" aria-hidden="true"></span><span class="lineage-chev lineage-chev--z lineage-chev--' + z + '" aria-hidden="true"></span>' +
      '<ol class="lineage-stops">' + stop('before', 'Before', before) + stop('now', 'This model', now) + stop('after', 'After', after) + '</ol></div>';
  }
  // The line under a product at one of the stops: when it came out.
  function stopDate(date, today) {
    if (!date || isNaN(asTime(date))) return '';
    return (today && String(date).slice(0, 10) > today ? 'Due ' : '') + monthYear(date);
  }

  // --- Question headings and their answers ------------------------------
  // Each: { q, text (plain, for the FAQ data), html, question (false for
  // a heading that isn't a question) }.
  function productLink(p) { return '<a href="/products/' + esc(p.slug) + '/">' + esc(p.name) + '</a>'; }
  // --- Saying each thing once. An answer can name the fact its figure
  // states (says: { big: 'count:1', small: 'no-cycle' }); the tiles are
  // then checked against each other before they are drawn:
  //  1. an answer marked weak is left out when every fact it states is
  //     already stated by the other answers (a "1 release, no cycle yet"
  //     tile beside "No cycle yet, one release so far");
  //  2. a fact that is one answer's headline figure is not also said in
  //     another's small print;
  //  3. a tile left holding nothing but the facts-and-links part joins
  //     the other tile, so the page shows one tile, not a thin second one.
  function settle(list) {
    const facts = (item) => Object.keys(item.says || {}).map((k) => item.says[k]).filter(Boolean);
    let kept = list.filter((item) => {
      const mine = item.weak ? facts(item) : [];
      if (!mine.length) return true;
      const said = [];
      list.forEach((other) => { if (other !== item && !other.weak) facts(other).forEach((f) => said.push(f)); });
      return !mine.every((f) => said.indexOf(f) !== -1);
    });
    const headline = {};
    kept.forEach((item) => { if (item.big && item.says && item.says.big && !headline[item.says.big]) headline[item.says.big] = item; });
    kept = kept.map((item) => {
      const f = item.small && item.says ? item.says.small : '';
      return f && headline[f] && headline[f] !== item ? Object.assign({}, item, { small: '' }) : item;
    });
    const drawn = kept.filter((item) => !item.elsewhere);
    const keys = drawn.map((item) => item.tile || '').filter((k, i, all) => all.indexOf(k) === i);
    if (keys.length === 2) {
      const thin = keys.filter((k) => drawn.filter((item) => (item.tile || '') === k).every((item) => item.raw))[0];
      if (thin !== undefined) {
        const other = keys.filter((k) => k !== thin)[0];
        kept = kept.map((item) => (!item.elsewhere && (item.tile || '') === thin ? Object.assign({}, item, { tile: other }) : item));
      }
    }
    return kept;
  }

  // Families where people search for the next model by its number ("airpods
  // max 3 release date"), so the page answers by that name. Being tried on
  // one family first.
  const NUMBERED_NEXT = ['AirPods Max'];
  // "AirPods Max 3" for the AirPods Max 2, unless it is already in the list.
  function nextByNumber(product, names) {
    const m = /^(.*\S) (\d{1,2})$/.exec(product.name || '');
    if (!m || product.discontinued || NUMBERED_NEXT.indexOf(product.category) === -1) return '';
    const next = m[1] + ' ' + (Number(m[2]) + 1);
    return (names || []).some((name) => String(name).toLowerCase() === next.toLowerCase()) ? '' : next;
  }
  const withArticle = (name) => (/^[aeiou]/i.test(name) ? 'an ' : 'a ') + name;
  // The same question on the family's page, answered from its release dates.
  function nextModelHtml(category, products, today) {
    const list = (products || []).filter((p) => p.category === category);
    const newest = list.filter((p) => !p.discontinued && (p.refresh_history || []).some((d) => d <= today))
      .sort((a, b) => (b.refresh_history.slice().sort().pop() || '').localeCompare(a.refresh_history.slice().sort().pop() || ''))[0];
    const next = newest ? nextByNumber(newest, list.map((p) => p.name)) : '';
    if (!next) return '';
    const dates = [];
    list.forEach((p) => (p.refresh_history || []).forEach((d) => { if (d <= today && dates.indexOf(d) === -1) dates.push(d); }));
    dates.sort();
    const gaps = dates.slice(1).map((d, i) => spanText(dates[i], d)).slice(-2);
    return '<section class="next-model"><h2>When is the ' + esc(next) + ' coming out?</h2><p>Apple has not announced ' + esc(withArticle(next)) + ', so there is no release date yet.' +
      (gaps.length === 2 ? ' The last two gaps between models were ' + esc(gaps[0]) + ' and ' + esc(gaps[1]) + '.' : '') + '</p></section>';
  }

  // Families where people search for the generations ("ipod nano
  // generations"), so the page says how many there were. Being tried on one
  // family first. Counted from the product names ("7th generation").
  const COUNT_GENERATIONS = ['iPod nano'];
  function generationsHtml(category, products) {
    if (COUNT_GENERATIONS.indexOf(category) === -1) return '';
    const list = (products || []).filter((p) => p.category === category).map((p) => {
      const m = /\b(\d{1,2})(st|nd|rd|th) generation/i.exec(p.name || '');
      return { n: m ? Number(m[1]) : 0, nth: m ? m[1] + m[2] : '', date: (p.refresh_history || []).slice().sort()[0] || '' };
    }).sort((a, b) => a.n - b.n || a.date.localeCompare(b.date));
    // One product without a generation or a date and the count can't be trusted.
    if (list.length < 2 || list.some((g) => !g.n || !g.date)) return '';
    const gens = list.filter((g, i) => !i || g.n !== list[i - 1].n);
    const last = gens[gens.length - 1];
    if (gens.length < 2 || last.n !== gens.length) return '';
    const again = list.filter((g) => g.n === last.n).slice(1);
    const when = (d) => dateText(d.slice(0, 7));
    const gone = (products || []).every((p) => p.category !== category || p.discontinued);
    return '<section class="next-model"><h2>How many ' + esc(category) + ' generations ' + (gone ? 'were' : 'are') + ' there?</h2><p>' +
      'There ' + (gone ? 'were ' : 'are ') + gens.length + ' ' + esc(category) + ' generations, from the ' + gens[0].nth + ' in ' + esc(when(gens[0].date)) + ' to the ' + last.nth + ' in ' + esc(when(last.date)) + '.' +
      (again.length === 1 ? ' Apple updated the ' + last.nth + ' in ' + esc(when(again[0].date)) + ', so it is listed twice.' : '') + '</p></section>';
  }

  // Products people ask "is it discontinued?" about: the answer card asks
  // that and says yes, in place of "When was it released and discontinued?".
  const ASKED_IF_GONE = ['iphone-16e'];

  function productQa(c) {
    return settle(productAnswers(c));
  }
  function productAnswers(c) {
    const p = c.product;
    const n = p.name;
    const kind = kindOf(c);
    const list = [];
    // look: { scene, big, small, tone }: the sky over the answer and the
    // few words that are the answer at a glance. Also:
    //   tile: answers with the same tile share one card, under the sky of
    //     the first of them that has one ('when': the dates; 'line': the
    //     line it belongs to and what is on record).
    //   note: what the card says under the figure, in place of the full
    //     sentence (which repeats the figure): only what the figure
    //     doesn't already say. '' for nothing.
    const add = (q, text, html, question, look) => { if (text) list.push(Object.assign({ q, text, html: html || esc(text), question: question !== false && !!q }, look || {})); };
    const seed = p.slug || n;
    const familyLink = c.categoryHref ? '<a href="' + esc(c.categoryHref) + '">' + esc(p.category) + ' release history</a>' : '';
    // What is on the product's record that the page doesn't already say
    // above: the chip, Apple's support for it, and where to read more.
    // (The price and the family are above, so they are left out. Model
    // identifiers and OS history are not kept, so they are never
    // promised.) A link that is not on record is not shown. tile: which
    // card it joins.
    const addSpecs = (tile) => {
      const rows = [];
      const links = [];
      if (p.chip) rows.push(['Chip', p.chip]);
      // "Obsolete (Apple no longer services it)": the word, and its note under it.
      const support = /^(.*?)\s*\((.+)\)$/.exec(String(c.support || '')) || (c.support ? [0, String(c.support), ''] : null);
      if (support) rows.push(['Apple support', support[1], support[2] ? support[2].charAt(0).toUpperCase() + support[2].slice(1) : '']);
      // Further reading first, as the one filled button.
      if (c.more && c.more.url) links.push([/(^|\.)wikipedia\.org\//i.test(String(c.more.url).replace(/^https?:\/\//i, '')) ? 'Read more on Wikipedia' : c.more.label || 'More information', c.more.url, true]);
      if (c.specsUrl) links.push(['Tech specs', c.specsUrl]);
      if (c.appleUrl) links.push(['Apple\u2019s page', c.appleUrl]);
      if (c.pressUrl) links.push([c.pressLabel || 'Press release', c.pressUrl]);
      if (c.video && c.video.url) links.push([c.video.label || 'Watch the video', c.video.url]);
      if (!rows.length && !links.length) return;
      const text = rows.map((r) => r[0] + ': ' + r[1]).join('. ') + (rows.length ? '.' : '') +
        (links.length ? ' More: ' + links.map((l) => l[0]).join(', ') + '.' : '');
      const book = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 6.500c-2-1.300-4.500-1.800-7.500-1.500v13c3-.3 5.500.2 7.500 1.500 2-1.300 4.500-1.800 7.500-1.500V5c-3-.3-5.500.2-7.500 1.500z"/><path d="M12 6.500v13"/></svg>';
      const html = (rows.length ? '<ul class="qa-list">' +
        rows.map((r) => '<li><span>' + esc(r[0]) + '</span> ' + esc(r[1]) + (r[2] ? '<small>' + esc(r[2]) + '</small>' : '') + '</li>').join('') + '</ul>' : '') +
        (links.length ? '<p class="qa-links">' + links.map((l) => '<a' + (l[2] ? ' class="qa-link-main"' : '') + ' href="' + esc(l[1]) + '" target="_blank" rel="noopener">' + (l[2] ? book : '') + esc(l[0]) + '&nbsp;&#8599;</a>').join('') + '</p>' : '');
      // Headed "specs" only when there is a spec under it: the chip, or
      // Apple's spec sheet.
      add(p.chip || c.specsUrl ? n + ' specs' : '', text.trim(), html, false, { scene: { type: 'noon' }, tile, raw: true });
    };
    if (kind === 'discontinued') {
      const from = c.launch;
      const to = p.discontinued_date;
      const announcedNote = c.announced && c.announced !== from ? 'Apple announced it ' + onDate(c.announced) + '.' : '';
      // One card for when it was on sale and for how long: the number of
      // days is the answer at a glance, with both dates set out under it.
      if (from && to) {
        const exact = precision(from) === 'day' && precision(to) === 'day';
        const span = spanText(from, to);
        const count = exact ? days(Math.round((asTime(to) - asTime(from)) / DAY)) : '';
        const length = exact ? count + ' (' + span + ')' : span ? 'about ' + span : '';
        const asked = ASKED_IF_GONE.indexOf(p.slug) !== -1;
        add(asked ? 'Is the ' + n + ' discontinued?' : 'When was the ' + n + ' released and discontinued?',
          (asked ? 'Yes. ' : '') + 'The ' + n + ' was released ' + onDate(from) + ' and discontinued ' + onDate(to) + (length ? ', after ' + length + ' on sale' : '') + '.' +
          (c.announced && c.announced !== from ? ' Apple announced it ' + onDate(c.announced) + '.' : ''), '', true,
          { tile: 'when', note: announcedNote, scene: { type: 'arc', t: 1.2, seed, moon: !!c.endOfLine && !c.successor, left: yearOf(from), right: yearOf(to) },
            big: asked ? 'Yes' : exact ? count : span ? 'About ' + span : monthYear(from) + ' \u2013 ' + monthYear(to),
            small: asked && length ? 'after ' + (exact ? count : length) + ' on sale' : exact ? span + ' on sale' : span ? 'on sale' : 'from release to the end',
            dates: [['Released', shortDate(from)], ['Discontinued', shortDate(to)]] });
      } else if (from || to) {
        add('When was the ' + n + ' released and discontinued?',
          'The ' + n + (from ? ' was released ' + onDate(from) : ' was discontinued ' + onDate(to)) + '.' +
          (c.announced && c.announced !== from ? ' Apple announced it ' + onDate(c.announced) + '.' : ''), '', true,
          { tile: 'when', note: announcedNote, scene: { type: 'night', set: true, seed }, big: shortDate(to || from), small: to ? 'discontinued' : 'released' });
      }
      if (c.successor || c.endOfLine || c.predecessor) {
        const s = c.successor;
        const lead = s
          ? 'The ' + n + ' was replaced by the ' + s.name + (s.released ? ', released ' + onDate(s.released) : s.due ? ', due ' + onDate(s.due) : '') + '.'
          : c.endOfLine ? 'Nothing replaced the ' + n + ': it was the last of its line.' : '';
        const before = c.predecessor ? (lead ? ' It followed the ' : 'The ' + n + ' followed the ') + c.predecessor.name + '.' : '';
        const leadHtml = s
          ? 'The ' + esc(n) + ' was replaced by the ' + productLink(s) + (s.released ? ', released ' + onDate(s.released) : s.due ? ', due ' + onDate(s.due) : '') + '.'
          : esc(lead);
        const beforeHtml = c.predecessor ? (lead ? ' It followed the ' : 'The ' + esc(n) + ' followed the ') + productLink(c.predecessor) + '.' : '';
        if (lead || before) {
          // Asked over the Before and after card, which shows the answer
          // (elsewhere: 'line'), so it is not drawn again as a tile.
          add('What replaced the ' + n + '?', lead + before, leadHtml + beforeHtml, true, { elsewhere: 'line' });
        }
      }
      addSpecs('when');
      return list;
    }
    if (kind === 'upcoming') {
      add('When is the ' + n + ' coming out?',
        'The ' + n + ' is due ' + onDate(c.comingOn) + '.' + (c.announced ? ' Apple announced it ' + onDate(c.announced) + '.' : ''), '', true,
        (() => {
          const away = Math.max(0, Math.ceil((asTime(c.comingOn) - asTime(c.today)) / DAY));
          return { tile: 'when', note: c.announced ? 'Apple announced it ' + onDate(c.announced) + '.' : '', scene: { type: 'dawn', sky: 'predawn', below: true, seed }, big: shortDate(c.comingOn), small: away ? 'in ' + days(away) : 'today' };
        })());
      addSpecs('line');
      return list;
    }
    if (!c.status) return list;
    // On sale.
    if (c.latest) {
      add('When was the ' + n + ' released?',
        'The ' + n + ' was released ' + onDate(c.latest) + ', ' + days(c.status.daysSince) + ' ago.' +
        (c.announced && c.announced !== c.latest ? ' Apple announced it ' + onDate(c.announced) + '.' : '') +
        (c.launch && c.launch !== c.latest ? ' It first went on sale ' + onDate(c.launch) + '.' : ''), '', true,
        { tile: 'when', big: shortDate(c.latest), small: days(c.status.daysSince) + ' ago',
          note: (c.announced && c.announced !== c.latest ? 'Apple announced it ' + onDate(c.announced) + '.' : '') +
            (c.launch && c.launch !== c.latest ? (c.announced && c.announced !== c.latest ? ' ' : '') + 'It first went on sale ' + onDate(c.launch) + '.' : '') });
    }
    const s = c.successor;
    let next = '';
    let nextHtml = '';
    let nextLook = null;
    let nextNote = '';
    const pct = cyclePercent(c);
    const follow = s ? '' : nextByNumber(p, c.names);
    const one = follow ? withArticle(follow) : 'one';
    // (How long the cycle is stands in the card beside this one.)
    const cycleEnds = { left: 'Released', right: c.status.hasCycle ? 'Usual refresh' : '' };
    if (s && (s.out || s.due)) {
      const came = s.released ? ' came out ' + onDate(s.released) : ' is already out';
      next = s.out
        ? 'It has already been replaced: the ' + s.name + came + '. The ' + n + ' is still on sale alongside it.'
        : 'Its successor, the ' + s.name + ', is due ' + onDate(s.due) + '.';
      nextHtml = s.out
        ? 'It has already been replaced: the ' + productLink(s) + came + '. The ' + esc(n) + ' is still on sale alongside it.'
        : 'Its successor, the ' + productLink(s) + ', is due ' + onDate(s.due) + '.';
      nextLook = s.out
        ? { scene: { type: 'relay' }, big: 'Already here', small: 'the ' + s.name + (s.released ? ', out ' + shortDate(s.released) : '') }
        : { scene: { type: 'dawn', sky: 'predawn', below: true, seed }, big: shortDate(s.due), small: 'the ' + s.name + ' is due' };
      nextNote = s.out
        ? 'The ' + productLink(s) + ' has replaced it. The ' + esc(n) + ' is still on sale alongside it.'
        : 'Its successor is the ' + productLink(s) + '.';
    } else if (c.status.hasCycle && !c.status.canForecast) {
      next = 'Apple has not announced ' + one + ', and with only two releases on record, ' + days(c.status.avgCycleDays) + ' apart, it is too early to ' + (follow ? 'forecast a release date.' : 'tell.');
      nextLook = { scene: Object.assign({ type: 'arc', t: c.status.ratio, seed, chip: pct !== null ? num(pct) + '% of the last gap' : '' }, cycleEnds, { right: 'Last gap' }), big: 'Too early to tell', small: 'two releases on record', says: { small: 'count:2' } };
      nextNote = 'Apple has not announced ' + one + (follow ? ', so there is no release date yet.' : '.');
    } else if (c.status.hasCycle && c.status.avgCycleDays > 0) {
      const due = new Date(new Date(c.status.lastRefresh).getTime() + c.status.avgCycleDays * DAY);
      const when = MONTHS[due.getUTCMonth()] + ' ' + due.getUTCFullYear();
      const over = c.status.daysSince - c.status.avgCycleDays;
      next = 'Apple has not announced ' + one + '. Going by its usual refresh cycle of about ' + days(c.status.avgCycleDays) +
        (over > 0 ? ', an update was due around ' + when + ', so it is now ' + days(over) + ' overdue.' : ', the next update would be due around ' + when + '.');
      const shortWhen = SHORT_MONTHS[due.getUTCMonth()] + ' ' + due.getUTCFullYear();
      nextLook = over > 0
        ? { scene: Object.assign({ type: 'arc', t: c.status.ratio, seed, chip: 'Past its usual cycle' }, cycleEnds), big: days(over) + ' overdue', small: 'an update was due around ' + shortWhen, tone: 'over' }
        : { scene: Object.assign({ type: 'arc', t: c.status.ratio, seed, chip: pct !== null ? num(pct) + '% of its usual cycle' : '' }, cycleEnds), big: 'Around ' + shortWhen, small: 'in about ' + days(Math.max(1, c.status.avgCycleDays - c.status.daysSince)) };
      nextNote = over > 0 ? 'Apple has not announced ' + one + '. This goes by its usual refresh cycle.' : 'Apple has not announced ' + one + (follow ? ' or a release date' : '') + ', so this goes by its usual refresh cycle.';
    } else {
      next = 'Apple has not announced ' + one + ', and with a single release so far there is no refresh cycle to forecast from.';
      nextLook = { scene: { type: 'arc', t: 0.12, open: true, seed, left: 'Released', right: 'Next: unknown' }, big: 'No cycle yet', small: 'one release so far', says: { big: 'no-cycle', small: 'count:1' } };
      nextNote = 'Apple has not announced ' + one + (follow ? ', so there is no release date yet.' : '.');
    }
    add('When is the ' + (follow || 'next ' + n) + ' coming out?', next, nextHtml, true, Object.assign({ tile: 'when', note: nextNote }, nextLook));
    const count = Number(c.lineCount) || 0;
    const history = count >= 2 && c.status.hasCycle
      ? num(count) + ' releases are on record for this line, ' + (c.status.canForecast ? 'about ' + days(c.status.avgCycleDays) + ' apart on average.' : days(c.status.avgCycleDays) + ' apart.')
      : 'One release is on record so far, so there is no cycle to measure yet.';
    add(n + ' refresh cycle history', history,
      esc(history) + (c.hasTimeline ? ' <a href="#release-history">See the full timeline&nbsp;&darr;</a>' : '') + (familyLink ? ' More in the ' + familyLink + '.' : ''), false,
      (() => {
        const dates = (c.lineDates || []).filter((d) => d <= c.today);
        return {
          tile: 'line',
          note: [c.hasTimeline ? '<a href="#release-history">See the full timeline&nbsp;&darr;</a>' : '', familyLink ? (c.hasTimeline ? 'More in the ' : 'See the ') + familyLink + '.' : ''].filter(Boolean).join(' '),
          scene: { type: 'cycle', dates, seed, left: dates.length > 1 ? yearOf(dates[0]) : '', right: dates.length > 1 ? yearOf(dates[dates.length - 1]) : '' },
          big: count >= 2 ? num(count) + ' releases' : '1 release',
          small: count >= 2 && c.status.hasCycle ? (c.status.canForecast ? 'about ' : '') + days(c.status.avgCycleDays) + ' apart' : 'no cycle to measure yet',
          // Left out when the answer before it has already said all of this.
          weak: true,
          says: { big: 'count:' + (count >= 2 ? count : 1), small: count >= 2 && c.status.hasCycle ? 'gap' : 'no-cycle' },
        };
      })());
    addSpecs('line');
    return list;
  }
  // Answers that share a tile are drawn as one card: one sky, then each
  // answer under its own heading.
  function qaHtml(list) {
    if (!list || !list.length) return '';
    const tiles = [];
    list.filter((item) => !item.elsewhere).forEach((item) => {
      const found = item.tile ? tiles.find((t) => t.key === item.tile) : null;
      if (found) found.parts.push(item); else tiles.push({ key: item.tile || '', parts: [item] });
    });
    const arrow = '<span class="qa-dates-to" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" focusable="false"><path d="M4 12h15M13 6l6 6-6 6"/></svg></span>';
    const part = (item) => {
      const words = typeof item.note === 'string' ? item.note : item.html;
      return '<div class="qa-part' + (item.tone ? ' qa-part--' + esc(item.tone) : '') + (item.raw ? ' qa-part--more' : '') + '">' + (item.q ? '<h2 class="qa-q">' + esc(item.q) + '</h2>' : '') +
        (item.big ? '<p class="qa-fig"><span class="qa-fig-big">' + esc(item.big) + '</span>' + (item.small ? ' <span class="qa-fig-small">' + esc(item.small) + '</span>' : '') + '</p>' : '') +
        // From one date to the other: [['Released', '28 Feb 2006'], ['Discontinued', '5 Sept 2007']].
        (item.dates && item.dates.length ? '<dl class="qa-dates">' + item.dates.map((d) => '<div class="qa-date"><dt>' + esc(d[0]) + '</dt><dd>' + esc(d[1]) + '</dd></div>').join(arrow) + '</dl>' : '') +
        (!words ? '' : item.raw && words === item.html ? words : '<p class="qa-a">' + words + '</p>') + '</div>';
    };
    return '<section class="qa" aria-label="Quick answers">' + tiles.map((tile, i) => {
      const sky = (tile.parts.find((item) => item.scene) || {}).scene;
      return '<div class="qa-item' + (sky ? ' qa-item--sky' : '') + (tile.key ? ' qa-item--' + esc(tile.key) : '') + '">' +
        sceneHtml(sky, 'qs' + i) + '<div class="qa-body">' + tile.parts.map(part).join('') + '</div></div>';
    }).join('') + '</section>';
  }

  // --- Meta description -------------------------------------------------
  function productDescription(c) {
    const p = c.product;
    const n = searchName(p);
    const kind = kindOf(c);
    const price = priceText(p.price);
    if (kind === 'discontinued') {
      const from = c.launch;
      const to = p.discontinued_date;
      const exact = precision(from) === 'day' && precision(to) === 'day';
      const span = from && to ? (exact ? days(Math.round((asTime(to) - asTime(from)) / DAY)) : spanText(from, to)) : '';
      const lead = 'The ' + n + (from ? ' launched ' + onDate(from) + ' and' : '') + ' was discontinued' + (to ? ' ' + onDate(to) : '') + (span ? ' after ' + span : '') + '.';
      return describe([
        lead + ' Explore full history, dates, and successor info.',
        lead + ' Explore the full history, key dates, and successor info.',
        lead + ' Explore its full release history, key dates, and successor info.',
        lead + ' Full history and successor info.',
        lead,
      ], [price ? 'Launch price: from ' + price + '.' : '', 'On Apple Sunset.', 'Updated daily.']);
    }
    if (kind === 'upcoming') {
      return describe([
        'The ' + n + ' is due ' + onDate(c.comingOn) + '. See the countdown, launch price and the full release history of the line it joins.',
        'The ' + n + ' is due ' + onDate(c.comingOn) + '. See the countdown and release history.',
      ], ['Updated daily.']);
    }
    if (!c.status) return describe([n + ' on Apple Sunset: release dates, refresh cycle and full history.'], ['Updated daily.']);
    const pct = cyclePercent(c);
    const since = days(c.status.daysSince) + ' since release' + (pct !== null ? ' (' + num(pct) + '% of usual cycle)' : '');
    return describe([
      'Is the ' + n + ' worth buying? It has been ' + since + '. View full release history and next update forecast.',
      'Is the ' + n + ' worth buying? It has been ' + since + '. View its full release history and next update forecast.',
      'Is the ' + n + ' worth buying? ' + since.replace(/^./, (ch) => ch.toUpperCase()) + '. Release history and next update forecast.',
      'Is the ' + n + ' worth buying? ' + since.replace(/^./, (ch) => ch.toUpperCase()) + '.',
    ], [price ? 'Launch price from ' + price + '.' : '', 'Updated daily.', 'On Apple Sunset.']);
  }

  // Everything a product page says to a search engine, in one call.
  // What stands at the "After" stop of a product still on sale with no
  // successor on record: when the next one is expected, going by its
  // cycle (the same reasoning as the "When is the next..." answer).
  function nextStop(c) {
    if (kindOf(c) !== 'active' || (c.successor && (c.successor.out || c.successor.due))) return null;
    const st = c.status || {};
    if (st.hasCycle && !st.canForecast) return { name: 'No successor yet', note: 'Too early to tell when' };
    if (st.hasCycle && st.avgCycleDays > 0) {
      const due = new Date(new Date(st.lastRefresh).getTime() + st.avgCycleDays * DAY);
      const when = SHORT_MONTHS[due.getUTCMonth()] + ' ' + due.getUTCFullYear();
      return st.daysSince > st.avgCycleDays
        ? { name: 'Overdue a refresh', note: 'Was due around ' + when }
        : { name: 'Due around ' + when, note: 'By its usual cycle' };
    }
    return { name: 'No successor yet', note: 'One release so far' };
  }

  function product(given) {
    let c = given;
    const end = c.product && c.product.discontinued ? c.product.discontinued_date : '';
    if (c.launch && end && asTime(c.launch) > asTime(end)) c = Object.assign({}, c, { launch: '' });
    const answer = productAnswer(c);
    const qa = productQa(c);
    return {
      kind: kindOf(c),
      launch: c.launch || '',
      title: productTitle(c),
      h1Text: productH1Text(c),
      h1Html: productH1Html(c),
      description: productDescription(c),
      verdict: answer.verdict,
      answerText: answer.text,
      answerHtml: answer.html,
      qa,
      qaHtml: qaHtml(qa),
      // The question the Before and after card answers, when there is one.
      lineQ: (qa.filter((item) => item.elsewhere === 'line')[0] || {}).q || '',
      nextStop: nextStop(c),
    };
  }

  // --- Family pages -----------------------------------------------------
  // A family with something still on sale is a buy-or-wait page; one that
  // has ended (iPod, Macintosh) is a history page, and says so.
  function category(c) {
    const n = c.category;
    if (!c.currentCount) {
      return {
        title: fit([n + ' Release History: Every Model, Dates & Prices', n + ' Release History: Every Model', n + ' Release History'], 60),
        h1Text: n + ' Release History: Every Model, Release Date & Discontinued Date',
        h1Html: '<h1 class="tone-plain product-h1"><span class="product-h1-name">' + esc(n) + ' Release History<span class="product-h1-colon">:</span></span> <span class="product-h1-sub">Every Model, Release Date &amp; Discontinued Date</span></h1>',
        description: describe([
          'Every ' + n + ' model Apple made: release dates, launch prices, how long each was on sale and when it was discontinued, in one timeline.',
          'Every ' + n + ' model Apple made: release dates, launch prices, how long each was on sale and when each was discontinued, in one timeline.',
          'Every ' + n + ' model: release dates, launch prices and discontinued dates.',
        ], ['On Apple Sunset.', 'Updated daily.']),
      };
    }
    return {
      title: fit([
        n + ' Release History & Next Update (' + c.year + ') \u2014 Buy or Wait?',
        n + ' Release History (' + c.year + ') \u2014 Buy or Wait?',
        n + ' Release History \u2014 Buy or Wait?',
        n + ' Release History (' + c.year + ')',
      ], 60),
      h1Text: n + ' Release History: What to Buy or Wait For in ' + c.year,
      h1Html: '<h1 class="tone-plain product-h1"><span class="product-h1-name">' + esc(n) + ' Release History<span class="product-h1-colon">:</span></span> <span class="product-h1-sub">What to Buy or Wait For in ' + esc(c.year) + '</span></h1>',
      description: describe([
        n + ' release history and next update forecast: days since each model was released, its usual refresh cycle, and whether to buy now or wait.',
        n + ' release history and next update forecast: the days since each model was released, its usual refresh cycle, and whether to buy now or wait.',
        n + ' release history: days since each release, refresh cycles, and whether to buy or wait.',
      ], ['Updated daily.', 'On Apple Sunset.']),
    };
  }

  // The photo album that is about one product, for its page: the album's
  // name starts with the product's ("iPod HiFi" for iPod Hi-Fi, "iPhone Duo
  // at Apple Store, Cardiff" for iPhone Duo). An album belongs to the
  // longest name it starts with, and never to a shorter one when what
  // follows is another model ("iPhone 18 Launch Day" is not the iPhone).
  // The newest album if there are several.
  const words = (v) => String(v || '').toLowerCase().replace(/([a-z])[-\u2011](?=[a-z])/g, '$1').split(/[^a-z0-9]+/).filter(Boolean);
  const MODEL_WORD = /\d|^(pro|max|plus|mini|air|ultra|se|e|duo|neo|classic|nano|shuffle|touch|studio)$/;
  function startsWith(album, name) {
    if (!name.length) return false;
    const key = name.join(''); let built = ''; let n = 0;
    while (n < album.length && built.length < key.length) built += album[n++];
    return built === key && !(n < album.length && MODEL_WORD.test(album[n]));
  }
  function albumFor(product, photos, products) {
    const name = words(product && product.name);
    const longer = (products || []).map((p) => words(p.name)).filter((w) => w.join('').length > name.join('').length);
    return (photos || []).filter((photo) => {
      const album = words(photo && photo.caption);
      return startsWith(album, name) && !longer.some((w) => startsWith(album, w));
    }).sort((a, b) => String(b.date_taken || '').localeCompare(String(a.date_taken || '')) || String(b.created_at || '').localeCompare(String(a.created_at || '')))[0] || null;
  }

  // The other way round: the product an album is about, or null.
  function productFor(photo, products) {
    return (products || []).find((product) => albumFor(product, [photo], products)) || null;
  }

  const SeoKit = { albumFor, productFor, nextModelHtml, generationsHtml, stopDate, product, category, qaHtml, verdictPanel, videoCard, dateText, onDate, priceText, spanText, detailIcon, lineageHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = SeoKit;
  if (typeof window !== 'undefined') window.SeoKit = SeoKit;
})();

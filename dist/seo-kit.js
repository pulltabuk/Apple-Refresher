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
  function productTitle(c) {
    const n = c.product.name;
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
  function verdictPanel(answerHtml, heroHtml) {
    const a = answerHtml || '';
    const h = heroHtml || '';
    if (!a && !h) return '';
    const found = (/answer-box--([a-z]+)/.exec(a) || /days-hero--([a-z]+)/.exec(h) || [])[1] || 'plain';
    const tone = found === 'upcoming' ? 'soon' : found === 'discontinued' ? 'gone' : found;
    const shape = /days-hero--end/.test(h) ? 'end' : /days-hero--upcoming/.test(h) ? 'soon' : /days-hero-number/.test(h) ? 'count' : 'words';
    return '<div class="verdict verdict--' + tone + ' verdict--' + shape + '">' + a + h + '</div>';
  }

  // --- Question headings and their answers ------------------------------
  // Each: { q, text (plain, for the FAQ data), html, question (false for
  // a heading that isn't a question) }.
  function productLink(p) { return '<a href="/products/' + esc(p.slug) + '/">' + esc(p.name) + '</a>'; }
  function productQa(c) {
    const p = c.product;
    const n = p.name;
    const kind = kindOf(c);
    const list = [];
    const add = (q, text, html, question) => { if (text) list.push({ q, text, html: html || esc(text), question: question !== false }); };
    const familyLink = c.categoryHref ? '<a href="' + esc(c.categoryHref) + '">' + esc(p.category) + ' release history</a>' : '';
    if (kind === 'discontinued') {
      const from = c.launch;
      const to = p.discontinued_date;
      if (from || to) {
        add('When was the ' + n + ' released and discontinued?',
          'The ' + n + (from ? ' was released ' + onDate(from) : '') + (from && to ? ' and discontinued ' + onDate(to) : to ? ' was discontinued ' + onDate(to) : '') + '.' +
          (c.announced && c.announced !== from ? ' Apple announced it ' + onDate(c.announced) + '.' : ''));
      }
      if (from && to) {
        const exact = precision(from) === 'day' && precision(to) === 'day';
        const span = spanText(from, to);
        add('How long was the ' + n + ' sold?',
          'The ' + n + ' was on sale for ' + (exact ? days(Math.round((asTime(to) - asTime(from)) / DAY)) + ' (' + span + ')' : 'about ' + span) +
          ', from ' + dateText(from) + ' to ' + dateText(to) + '.');
      }
      // Only what is on the product's record. Model identifiers and OS
      // history are not kept, so they are never stated.
      const rows = [];
      const links = [];
      if (p.category) rows.push(['Family', p.category, c.categoryHref ? '<a href="' + esc(c.categoryHref) + '">' + esc(p.category) + '</a>' : '']);
      if (p.chip) rows.push(['Chip', p.chip]);
      if (priceText(p.price)) rows.push(['Launch price', 'from ' + priceText(p.price)]);
      if (c.specsUrl) links.push(['Apple\u2019s technical specifications', c.specsUrl]);
      if (c.appleUrl) links.push(['Apple\u2019s page for it', c.appleUrl]);
      if (c.pressUrl) links.push(['Press release', c.pressUrl]);
      if (rows.length || links.length) {
        const text = rows.map((r) => r[0] + ': ' + r[1]).join('. ') + (rows.length ? '.' : '') +
          (links.length ? ' Full specifications: ' + links.map((l) => l[0]).join(', ') + '.' : '');
        const html = '<ul class="qa-list">' +
          rows.map((r) => '<li><span>' + esc(r[0]) + '</span> ' + (r[2] || esc(r[1])) + '</li>').join('') +
          links.map((l) => '<li><a href="' + esc(l[1]) + '" target="_blank" rel="noopener">' + esc(l[0]) + '&nbsp;&#8599;</a></li>').join('') +
          '</ul><p class="qa-note">Apple Sunset records dates, prices and what came before and after. Model identifiers and OS versions are not on record for this product.</p>';
        add('Key specs, model identifiers & OS history', text.trim(), html, false);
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
          add('What replaced the ' + n + '?', lead + before,
            leadHtml + beforeHtml + (familyLink ? ' See every model in the ' + familyLink + '.' : ''));
        }
      }
      return list;
    }
    if (kind === 'upcoming') {
      add('When is the ' + n + ' coming out?',
        'The ' + n + ' is due ' + onDate(c.comingOn) + '.' + (c.announced ? ' Apple announced it ' + onDate(c.announced) + '.' : ''));
      return list;
    }
    if (!c.status) return list;
    // On sale.
    if (c.latest) {
      add('When was the ' + n + ' released?',
        'The ' + n + ' was released ' + onDate(c.latest) + ', ' + days(c.status.daysSince) + ' ago.' +
        (c.announced && c.announced !== c.latest ? ' Apple announced it ' + onDate(c.announced) + '.' : '') +
        (c.launch && c.launch !== c.latest ? ' It first went on sale ' + onDate(c.launch) + '.' : ''));
    }
    const s = c.successor;
    let next = '';
    let nextHtml = '';
    if (s && (s.out || s.due)) {
      const came = s.released ? ' came out ' + onDate(s.released) : ' is already out';
      next = s.out
        ? 'It has already been replaced: the ' + s.name + came + '. The ' + n + ' is still on sale alongside it.'
        : 'Its successor, the ' + s.name + ', is due ' + onDate(s.due) + '.';
      nextHtml = s.out
        ? 'It has already been replaced: the ' + productLink(s) + came + '. The ' + esc(n) + ' is still on sale alongside it.'
        : 'Its successor, the ' + productLink(s) + ', is due ' + onDate(s.due) + '.';
    } else if (c.status.hasCycle && !c.status.canForecast) {
      next = 'Apple has not announced one, and with only two releases on record, ' + days(c.status.avgCycleDays) + ' apart, it is too early to tell.';
    } else if (c.status.hasCycle && c.status.avgCycleDays > 0) {
      const due = new Date(new Date(c.status.lastRefresh).getTime() + c.status.avgCycleDays * DAY);
      const when = MONTHS[due.getUTCMonth()] + ' ' + due.getUTCFullYear();
      const over = c.status.daysSince - c.status.avgCycleDays;
      next = 'Apple has not announced one. Going by its usual refresh cycle of about ' + days(c.status.avgCycleDays) +
        (over > 0 ? ', an update was due around ' + when + ', so it is now ' + days(over) + ' overdue.' : ', the next update would be due around ' + when + '.');
    } else {
      next = 'Apple has not announced one, and with a single release so far there is no refresh cycle to forecast from.';
    }
    add('When is the next ' + n + ' coming out?', next, nextHtml);
    const count = Number(c.lineCount) || 0;
    const history = count >= 2 && c.status.hasCycle
      ? num(count) + ' releases are on record for this line, ' + (c.status.canForecast ? 'about ' + days(c.status.avgCycleDays) + ' apart on average.' : days(c.status.avgCycleDays) + ' apart.')
      : 'One release is on record so far, so there is no cycle to measure yet.';
    add(n + ' refresh cycle history', history,
      esc(history) + (c.hasTimeline ? ' <a href="#release-history">See the full timeline&nbsp;&darr;</a>' : '') + (familyLink ? ' More in the ' + familyLink + '.' : ''), false);
    return list;
  }
  function qaHtml(list) {
    if (!list || !list.length) return '';
    return '<section class="qa" aria-label="Quick answers">' + list.map((item) =>
      '<div class="qa-item"><h2 class="qa-q">' + esc(item.q) + '</h2>' +
      (/^<ul/.test(item.html) ? item.html : '<p class="qa-a">' + item.html + '</p>') + '</div>').join('') + '</section>';
  }

  // --- Meta description -------------------------------------------------
  function productDescription(c) {
    const p = c.product;
    const n = p.name;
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

  const SeoKit = { product, category, qaHtml, verdictPanel, dateText, onDate, priceText, spanText };
  if (typeof module !== 'undefined' && module.exports) module.exports = SeoKit;
  if (typeof window !== 'undefined') window.SeoKit = SeoKit;
})();

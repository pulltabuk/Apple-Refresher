// "Did you know?" facts, shared by the admin panel (admin.js) and the
// phone app (upload.js): working out fact candidates from product data,
// the tweet text, and the image card that goes with a tweet.
(function () {
  // The tweet links to the fact's own page (/facts/<id>/), whose preview
  // image is the fact's card, so X shows the card under the tweet.
  function buildTweetText(factText, link, products) {
    const lower = factText.toLowerCase();
    let emoji = '\ud83c\udf4e';
    const addTag = (keyword, tag, tagEmoji) => {
      if (lower.indexOf(keyword) !== -1 && tagEmoji) emoji = tagEmoji;
    };
    addTag('iphone', '#iPhone', '\ud83d\udcf1');
    addTag('apple tv', '#AppleTV', '\ud83d\udcfa');
    addTag('airtag', '#AirTag', '\ud83d\udccd');
    addTag('vision pro', '#VisionPro', '\ud83e\udd7d');
    addTag('apple pencil', '#ApplePencil', '\u270f\ufe0f');
    addTag('watch', '#AppleWatch', '\u231a');
    addTag('airpods', '#AirPods', '\ud83c\udfa7');
    addTag('mac', '#Mac', '\ud83d\udcbb');
    addTag('ipad', '#iPad', '\ud83d\udcf2');
    // #Apple and the product's family (see hashtagsFor).
    const uniqueHashtags = hashtagsFor(factText, products);

    const hook = emoji + ' Apple Fact:';
    const footer = uniqueHashtags.join(' ') + '\n' + (link || window.location.host);
    let body = hook + ' ' + factText;
    let full = body + '\n\n' + footer;

    // Twitter's 280-char limit: trim the fact text itself (never the
    // hashtags or link) if the combined text runs over.
    // X counts any link as 23 characters, however long it is.
    const linkAllowance = link ? link.length - 23 : 0;
    if (full.length - linkAllowance > 280) {
      const trimmed = shortenToFit(factText, (t) => (hook + ' ' + t + '\n\n' + footer).length - linkAllowance <= 280);
      body = hook + ' ' + trimmed;
      full = body + '\n\n' + footer;
    }
    return full;
  }

  // The longest start of the text that passes fits(): whole sentences off
  // the end first, as long as a proper sentence or two is left; otherwise
  // cut at a word, with an ellipsis. Never mid-word.
  function shortenToFit(text, fits) {
    const t = String(text || '').trim();
    if (fits(t)) return t;
    const ends = [];
    const re = /[.!?]["'\u201d\u2019)]?(?=\s)/g;
    let m;
    while ((m = re.exec(t))) ends.push(m.index + m[0].length);
    for (let i = ends.length - 1; i >= 0; i--) {
      const kept = t.slice(0, ends[i]).trim();
      if (kept.length < 60) break;
      if (fits(kept)) return kept;
    }
    const words = t.split(/\s+/);
    while (words.length > 1) {
      words.pop();
      const cut = words.join(' ').replace(/[\s,;:.\u2013\u2014-]+$/, '') + '\u2026';
      if (fits(cut)) return cut;
    }
    return t;
  }

  // The line icons for each product family (40x40, drawn as strokes),
  // used by the site (src/templates.js) and the cards below.
  const CATEGORY_ICONS = {
    iPhone: `<rect x="13" y="4" width="14" height="32" rx="3"/><line x1="17" y1="31" x2="23" y2="31"/>`,
    Mac: `<rect x="8" y="9" width="24" height="16" rx="1.5"/><path d="M5 30h30l-2.5-3h-25z"/>`,
    iPad: `<rect x="7" y="8" width="26" height="24" rx="3"/><line x1="19" y1="27" x2="21" y2="27"/>`,
    'Apple Watch': `<rect x="10.5" y="11" width="18" height="18" rx="5.5"/><path d="M14.5 11l1.2-6.5h7.6l1.2 6.5M14.5 29l1.2 6.5h7.6l1.2-6.5"/><rect x="28.5" y="17" width="2.8" height="6" rx="1"/>`,
    AirPods: `<path d="M18 13V31a2.25 2.25 0 0 1-4.5 0V19.2A6.5 6.5 0 1 1 18 13Z"/><path d="M22 13V31a2.25 2.25 0 0 0 4.5 0V19.2A6.5 6.5 0 1 0 22 13Z"/>`,
    'Vision Pro': `<path d="M6 18c0-4 3-6 14-6s14 2 14 6-3 6-14 6S6 22 6 18z"/><circle cx="15" cy="18" r="2.5"/><circle cx="25" cy="18" r="2.5"/>`,
    'Apple TV': `<rect x="9" y="9" width="22" height="22" rx="4"/><text x="20" y="24" font-size="9" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">TV</text>`,
    AirTag: `<circle cx="20" cy="20" r="14"/><circle cx="20" cy="20" r="10.5"/>`,
    'Apple Pencil': `<path d="M17 6c0-1.5 1.3-2.5 3-2.5s3 1 3 2.5v22l-3 8-3-8V6z"/><line x1="20" y1="9" x2="20" y2="14"/>`,
    HomePod: `<path d="M9 17c0-6.5 5-10 11-10s11 3.5 11 10v5c0 7-5 11-11 11S9 29 9 22z"/><ellipse cx="20" cy="12" rx="6" ry="2"/>`,
    iPod: `<rect x="11" y="4" width="18" height="32" rx="3"/><rect x="14" y="7.5" width="12" height="10" rx="1.2"/><circle cx="20" cy="26.5" r="5"/><circle cx="20" cy="26.5" r="1.5"/>`,
    Other: `<rect x="8" y="8" width="24" height="24" rx="4"/>`,
  };

  // --- The 1200x675 card that goes with a post, in the site's blues and
  // the yellow and orange of its sun, with the logo. ---

  // Topic icons for cards that aren't about one product: the composer
  // offers them by name, and suggests one from the wording.
  const CARD_ICONS = {
    calendar: `<rect x="7" y="9" width="26" height="24" rx="3"/><path d="M7 16h26M14 6v6M26 6v6M13 22h3M19 22h3M25 22h3M13 27h3M19 27h3"/>`,
    clock: `<circle cx="20" cy="20" r="13"/><path d="M20 12v8l5 4"/>`,
    hourglass: `<path d="M12 6h16M12 34h16M14 6c0 8 12 8 12 14s-12 6-12 14M26 6c0 8-12 8-12 14s12 6 12 14"/>`,
    chart: `<path d="M7 33h26"/><rect x="10" y="21" width="5" height="12" rx="1"/><rect x="18" y="14" width="5" height="19" rx="1"/><rect x="26" y="8" width="5" height="25" rx="1"/>`,
    up: `<path d="M6 30l9-9 6 6 13-13"/><path d="M26 14h8v8"/>`,
    down: `<path d="M6 12l9 9 6-6 13 13"/><path d="M26 28h8v-8"/>`,
    money: `<circle cx="20" cy="20" r="13"/><path d="M24.5 14.5c-1-1.4-2.6-2-4.5-2-2.6 0-4.2 1.3-4.2 3.2 0 4.6 8.7 2.6 8.7 7.3 0 2-1.9 3.5-4.6 3.5-1.9 0-3.6-.7-4.6-2.2M20 9.5v3M20 26.5v3.5"/>`,
    tag: `<path d="M7 7h12l14 14-12 12L7 19z"/><circle cx="13.5" cy="13.5" r="2"/>`,
    invite: `<rect x="7" y="11" width="26" height="18" rx="2"/><path d="M7 13l13 9 13-9"/>`,
    megaphone: `<path d="M8 17v6h5l11 7V10l-11 7z"/><path d="M28 15a6 6 0 0 1 0 10M13 23l2 8h4l-2-7"/>`,
    rumour: `<path d="M8 9h24v16H18l-7 6v-6H8z"/><path d="M17.5 14.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M20 21.5v.5"/>`,
    eye: `<path d="M5 20s5-9 15-9 15 9 15 9-5 9-15 9S5 20 5 20z"/><circle cx="20" cy="20" r="4"/>`,
    box: `<path d="M20 6l13 6v16l-13 6-13-6V12z"/><path d="M7 12l13 6 13-6M20 18v16"/>`,
    store: `<path d="M7 15h26l-2-7H9z"/><path d="M9 15v17h22V15M17 32v-8h6v8"/>`,
    home: `<path d="M7 19L20 8l13 11"/><path d="M10 17v15h20V17M17 32v-8h6v8"/>`,
    rocket: `<path d="M20 5c5 4 7 10 6 17l-6 5-6-5c-1-7 1-13 6-17z"/><circle cx="20" cy="15" r="2.5"/><path d="M14 22l-4 4 2 5 4-3M26 22l4 4-2 5-4-3M18 30l2 5 2-5"/>`,
    sparkle: `<path d="M20 6l2.5 9.5L32 18l-9.5 2.5L20 30l-2.5-9.5L8 18l9.5-2.5z"/><path d="M31 6v5M28.5 8.5h5"/>`,
    star: `<path d="M20 7l3.9 8 8.8 1.2-6.4 6.1 1.6 8.7L20 26.8 12.1 31l1.6-8.7-6.4-6.1 8.8-1.2z"/>`,
    trophy: `<path d="M13 8h14v6a7 7 0 0 1-14 0z"/><path d="M13 10H8a5 5 0 0 0 5 6M27 10h5a5 5 0 0 1-5 6M20 21v6M15 32h10M17 27h6v5h-6z"/>`,
    fire: `<path d="M20 5c1 6 8 9 8 17a8 8 0 0 1-16 0c0-4 2-6 3-8 1 3 3 4 3 4 0-5 0-9 2-13z"/>`,
    heart: `<path d="M20 32S7 24 7 15a6.5 6.5 0 0 1 13-2 6.5 6.5 0 0 1 13 2c0 9-13 17-13 17z"/>`,
    refresh: `<path d="M31 17a11 11 0 0 0-20-4M9 23a11 11 0 0 0 20 4"/><path d="M11 7v6h6M29 33v-6h-6"/>`,
    warning: `<path d="M20 6l15 26H5z"/><path d="M20 15v8M20 27v.5"/>`,
    sunset: `<path d="M6 28h28M10 32h20"/><path d="M11 28a9 9 0 0 1 18 0"/><path d="M20 9v4M9 15l3 2.5M31 15l-3 2.5"/>`,
    chip: `<rect x="11" y="11" width="18" height="18" rx="2"/><rect x="16" y="16" width="8" height="8"/><path d="M15 6v5M20 6v5M25 6v5M15 29v5M20 29v5M25 29v5M6 15h5M6 20h5M6 25h5M29 15h5M29 20h5M29 25h5"/>`,
    battery: `<rect x="6" y="13" width="25" height="14" rx="2.5"/><path d="M34 18v4"/><rect x="9" y="16" width="12" height="8" rx="1"/>`,
    camera: `<path d="M7 13h6l2-3h10l2 3h6v17H7z"/><circle cx="20" cy="21" r="5"/>`,
    music: `<path d="M16 28V10l14-3v18"/><circle cx="12.5" cy="28" r="3.5"/><circle cx="26.5" cy="25" r="3.5"/>`,
    globe: `<circle cx="20" cy="20" r="13"/><path d="M7 20h26M20 7c4 4 4 22 0 26M20 7c-4 4-4 22 0 26"/>`,
    idea: `<path d="M16 30h8M17 34h6M20 6a9 9 0 0 0-5.3 16.3c.9.7 1.5 1.8 1.5 3V26h7.6v-.7c0-1.2.6-2.3 1.5-3A9 9 0 0 0 20 6z"/>`,
  };
  const CARD_ICON_NAMES = {
    calendar: 'Calendar', clock: 'Clock', hourglass: 'Hourglass', chart: 'Chart', up: 'Going up', down: 'Going down',
    money: 'Money', tag: 'Price tag', invite: 'Invitation', megaphone: 'Announcement', rumour: 'Rumour', eye: 'Spotted',
    box: 'Box', store: 'Store', home: 'Home', rocket: 'Launch', sparkle: 'New', star: 'Star', trophy: 'Record',
    fire: 'Hot', heart: 'Love', refresh: 'Refresh', warning: 'Warning', sunset: 'Sunset', chip: 'Chip',
    battery: 'Battery', camera: 'Camera', music: 'Music', globe: 'World', idea: 'Light bulb',
  };
  // Quick emoji for the card's icon (any other can be typed).
  const CARD_EMOJI = ['🍎', '📱', '💻', '⌚', '🎧', '📅', '⏳', '🎉', '🔥', '👀', '🤔', '💯', '🚀', '✨', '💌', '📦', '🏠', '🛍️', '💰', '📈', '📉', '⚠️', '🏆', '❤️', '🎵', '📷', '🔋', '🌅', '🗞️', '🤫'];
  const MONTHS_RE = /\b(january|february|march|april|may|june|july|august|september|october|november|december)\b/i;
  function suggestCardIcon(text) {
    const t = String(text || '');
    if (/\brumou?r|\breported(ly)?\b|\bleak|\bsources say\b|\bexpected to\b/i.test(t)) return 'rumour';
    if (/\bearnings\b|\brevenue\b|\bprofit\b|[$£€]\s?\d|\bbillion\b/i.test(t)) return 'money';
    if (/\bon this day\b|\banniversary\b|\bbirthday\b/i.test(t) || MONTHS_RE.test(t) || /\b(19[7-9]\d|20\d\d)\b/.test(t)) return 'calendar';
    if (/\binvit|\bkeynote\b|\bevent\b/i.test(t)) return 'invite';
    if (/\bdiscontinued\b|\bkilled\b|\bend of the line\b/i.test(t)) return 'warning';
    if (/\blongest\b|\brecord\b|\bmost\b|\bfirst ever\b/i.test(t)) return 'trophy';
    if (/\bprice\b|\bcosts?\b/i.test(t)) return 'tag';
    if (/\bsmart home\b|\bhome\b/i.test(t)) return 'home';
    if (/\bstores?\b/i.test(t)) return 'store';
    if (/%|\baverage\b|per ?cent|\btracked\b|\btracking\b/i.test(t)) return 'chart';
    if (/\blaunch|\breleased?\b|\bannounced?\b/i.test(t)) return 'rocket';
    if (/\bdays?\b|\bweeks?\b|\bwait/i.test(t)) return 'clock';
    return 'idea';
  }

  // The card icon picker in the X composers (admin and phone app): every
  // icon and quick emoji as a button, kept in step with the select (icon
  // by name, or "auto") and the emoji box (anything else).
  // Pickers on the page, redrawn when the families' icons arrive.
  const iconPickers = [];
  function mountIconPicker(box, select, emojiInput, onChange) {
    if (!box || box.dataset.ready) return;
    box.dataset.ready = '1';
    Object.keys(CARD_ICONS).forEach((key) => {
      if (![...select.options].some((o) => o.value === key)) select.add(new Option(CARD_ICON_NAMES[key], key));
    });
    const make = (value, inner, label, isEmoji) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'icon-pick' + (isEmoji ? ' icon-pick--emoji' : '');
      btn.dataset.value = value;
      btn.title = label;
      btn.setAttribute('aria-label', label);
      btn.innerHTML = inner;
      btn.addEventListener('click', () => {
        if (isEmoji) { select.value = 'auto'; emojiInput.value = value; }
        else { select.value = value; emojiInput.value = ''; }
        mark();
        onChange();
      });
      box.appendChild(btn);
      return btn;
    };
    const svg = (shape) => '<svg viewBox="0 0 40 40" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + shape + '</svg>';
    const auto = make('auto', '<span class="icon-pick-auto">Auto</span>', 'Automatic', false);
    // Every family's icon (value "family:<name>"), kept together straight
    // after Automatic: its own picture when it has one, else its shape.
    const drawFamilies = () => {
      [...box.querySelectorAll('.icon-pick--family')].forEach((b) => b.remove());
      let after = auto;
      cardFamilies().forEach((name) => {
        const value = 'family:' + name;
        if (![...select.options].some((o) => o.value === value)) select.add(new Option(name, value));
        const url = customCategoryIcon(name);
        const btn = make(value, url ? '<img src="' + String(url).replace(/"/g, '&quot;') + '" alt="">' : svg(iconShapeFor(name) || CATEGORY_ICONS.Other), name + ' icon', false);
        btn.classList.add('icon-pick--family');
        if (url) btn.classList.add('icon-pick--image');
        after.insertAdjacentElement('afterend', btn);
        after = btn;
      });
      mark();
    };
    Object.keys(CARD_ICONS).forEach((key) => make(key, svg(CARD_ICONS[key]), CARD_ICON_NAMES[key], false));
    CARD_EMOJI.forEach((e) => make(e, e, 'Emoji ' + e, true));
    function mark() {
      const emoji = emojiInput.value.trim();
      [...box.children].forEach((b) => b.classList.toggle('is-picked', emoji ? b.dataset.value === emoji : b.dataset.value === select.value));
    }
    box.markPicked = mark;
    box.autoButton = auto;
    emojiInput.addEventListener('input', () => { if (emojiInput.value.trim()) select.value = 'auto'; mark(); });
    select.addEventListener('change', mark);
    drawFamilies();
    iconPickers.push(drawFamilies);
    // The families' own pictures come with the products: fetch them now,
    // then the picker redraws itself.
    ensureCardProducts().then(drawFamilies).catch(() => {});
  }


  const FONT = '-apple-system, BlinkMacSystemFont, "Helvetica Neue", Helvetica, Arial, sans-serif';

  // The site's logo: a plain half sun on its horizon (as in the header,
  // LOGO_MARK in templates.js). x, y is its top left corner; it is half
  // as tall as it is wide. line: the horizon's colour, white on a dark
  // card and navy on a light one. sun: one colour, where its own yellow
  // would not show.
  function drawMark(ctx, x, y, w, line, sun) {
    const k = w / 46;
    ctx.save();
    ctx.shadowColor = 'transparent';
    ctx.translate(x, y);
    ctx.scale(k, k);
    const g = ctx.createLinearGradient(0, 0.5, 0, 15.5);
    g.addColorStop(0, '#ffd166');
    g.addColorStop(1, '#f29a3b');
    ctx.fillStyle = sun || g;
    ctx.beginPath();
    ctx.arc(23, 15.5, 15, Math.PI, Math.PI * 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = line || '#fff';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(2, 21);
    ctx.lineTo(44, 21);
    ctx.stroke();
    ctx.restore();
  }
  // At the foot of a card, level with the address beside it.
  function footMark(ctx, style, x, middle, w, onGround) {
    drawMark(ctx, x, middle - w / 4 - 1, w, onGround ? '#fff' : style.text, style.id === 'sunshine' ? style.text : '');
  }

  function roundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Wraps to maxWidth, keeping the writer's own line breaks: each line
  // typed (a list item, say) starts a new line. lines.starts holds the
  // index of each typed line's first wrapped line, for the gap between.
  function wrapLines(ctx, text, maxWidth) {
    const lines = [];
    lines.starts = [];
    String(text || '').split(/\n/).forEach((para) => {
      const words = para.split(/[ \t\r]+/).filter(Boolean);
      if (!words.length) return;
      lines.starts.push(lines.length);
      let line = '';
      words.forEach((word) => {
        const test = line ? line + ' ' + word : word;
        if (ctx.measureText(test).width > maxWidth && line) {
          lines.push(line);
          line = word;
        } else {
          line = test;
        }
      });
      if (line) lines.push(line);
    });
    return lines;
  }

  // Apple's own spelling for product and category names (used by the
  // site via src/templates.js, and on the cards).
  const APPLE_WORDS = [
    [/\bairpods\b/gi, 'AirPods'], [/\bairtag(s?)\b/gi, 'AirTag$1'], [/\bimac\b/gi, 'iMac'], [/\bmacbook\b/gi, 'MacBook'],
    [/\bhomepod\b/gi, 'HomePod'], [/\biphone\b/gi, 'iPhone'], [/\bipad\b/gi, 'iPad'], [/\bipod\b/gi, 'iPod'],
    [/\bmac\b/gi, 'Mac'], [/\bapple watch\b/gi, 'Apple Watch'], [/\bapple\b/gi, 'Apple'], [/\bpro\b/gi, 'Pro'], [/\bmax\b/gi, 'Max'], [/\bultra\b/gi, 'Ultra'],
    [/\bair\b/gi, 'Air'], [/\bse\b/gi, 'SE'], [/\btv\b/gi, 'TV'], [/\bhi-?fi\b/gi, (m) => (m.indexOf('-') !== -1 ? 'Hi-Fi' : 'HiFi')],
    // "mini" is lower case after Mac, iPad, HomePod and iPhone (iPhone 13 mini).
    [/\b(Mac|iPad|HomePod|iPhone(?: \d+)?) mini\b/gi, (m, what) => what + ' mini'],
  ];
  function appleName(name) {
    if (name == null) return name;
    return APPLE_WORDS.reduce((s, [re, to]) => s.replace(re, to), String(name));
  }

  // --- What the card shows. The post's text already says the fact, so
  // the card shows its subject instead: the product with its icon and
  // one live figure, or the statistic's key number, never the sentence.

  let cardProducts = [];
  let cardProductsLoader = null;
  let cardProductsLoading = null;
  // admin and the phone app pass a loader; the products are fetched once.
  function setCardProductsLoader(fn) { cardProductsLoader = fn; }
  function setCardProducts(list) { cardProducts = list || []; }
  // Family icons uploaded in admin (category_icons), which win over the
  // built-in shapes, as on the site.
  let cardCategoryIcons = {};
  function setCardCategoryIcons(map) {
    cardCategoryIcons = map || {};
    // The card icon pickers list every family's icon: redraw them.
    iconPickers.forEach((redraw) => { try { redraw(); } catch (err) { /* a picker no longer on the page */ } });
  }
  // Every family with an icon: the built-in ones, then those given one
  // in admin (Apple II, PowerBook G4...), by name.
  function cardFamilies() {
    const names = Object.keys(CATEGORY_ICONS).filter((k) => k !== 'Other');
    Object.keys(cardCategoryIcons).forEach((k) => {
      if (k && k.toLowerCase() !== 'other' && !names.some((n) => n.toLowerCase() === k.toLowerCase())) names.push(k);
    });
    (cardProducts || []).forEach((p) => {
      const k = p && p.category;
      if (k && k.toLowerCase() !== 'other' && !names.some((n) => n.toLowerCase() === k.toLowerCase())) names.push(k);
    });
    return names.sort((a, b) => a.localeCompare(b));
  }
  function customCategoryIcon(category) {
    const key = Object.keys(cardCategoryIcons).find((k) => k.toLowerCase() === String(category || '').toLowerCase());
    return key ? cardCategoryIcons[key] : null;
  }
  // Runs the loader once (it also brings the family icons), even when
  // the products were already handed over with setCardProducts.
  async function ensureCardProducts() {
    if (!cardProductsLoader) return cardProducts;
    if (!cardProductsLoading) {
      cardProductsLoading = Promise.resolve(cardProductsLoader())
        .then((list) => { if (list && list.length) cardProducts = list; })
        .catch(() => {});
    }
    await cardProductsLoading;
    return cardProducts;
  }

  function iconShapeFor(category) {
    const key = Object.keys(CATEGORY_ICONS).find((k) => k.toLowerCase() === String(category || '').toLowerCase());
    return key ? CATEGORY_ICONS[key] : null;
  }

  // A family named in the text (longest name wins), for a statistic's icon.
  function categoryNamed(text) {
    const hay = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
    // Any family, the ones added in admin included (so "Automatic" picks
    // the PowerBook G4 icon for a post about the PowerBook G4).
    return cardFamilies().filter((k) => hay.indexOf(' ' + k.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ') !== -1)
      .sort((a, b) => b.length - a.length)[0] || null;
  }

  function cardDate(iso) {
    const p = String(iso).split('-').map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2] || 1)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  function cardSpanText(fromIso, toIso) {
    const months = Math.round((new Date(toIso) - new Date(fromIso)) / (86400000 * 30.44));
    if (months < 24) return months + ' month' + (months === 1 ? '' : 's');
    const years = Math.round(months / 12);
    return 'about ' + years + ' years';
  }

  // The model a product replaced, by name, when it is known.
  function predecessorName(p) {
    const prev = p && p.previous_model;
    if (!prev || prev === '__new__') return '';
    const hit = (cardProducts || []).find((x) => x.slug === prev);
    return hit ? appleName(hit.name) : '';
  }

  // One live figure for a product: days since its last release, days
  // until a coming release, or the year it was discontinued.
  function productFigure(p) {
    const today = new Date().toISOString().slice(0, 10);
    const releases = pastReleases(p);
    const first = p.original_launch_date || releases[0] || null;
    const future = (p.refresh_history || []).filter((d) => d > today).sort()[0];
    if (p.discontinued && p.discontinued_date) {
      return { kind: 'gone', big: p.discontinued_date.slice(0, 4), caption: 'the year it was discontinued' + (first ? ', after ' + cardSpanText(first, p.discontinued_date) + ' on sale' : ''), sub: first ? 'First released ' + cardDate(first) : '' };
    }
    if (future) {
      const days = Math.max(0, Math.round((new Date(future) - new Date(today)) / 86400000));
      return { kind: 'coming', big: days.toLocaleString('en-GB'), caption: (days === 1 ? 'day' : 'days') + ' until it arrives', sub: 'Coming ' + cardDate(future) };
    }
    if (releases.length) {
      const last = releases[releases.length - 1];
      const days = Math.round((new Date(today) - new Date(last)) / 86400000);
      return {
        kind: 'since',
        big: days.toLocaleString('en-GB'),
        caption: (days === 1 ? 'day' : 'days') + ' since its last release',
        // A successor's one release isn't the line's only one: it names
        // the model it replaced instead (HomePod mini 2 after HomePod mini).
        sub: releases.length === 1
          ? (predecessorName(p) ? 'Replaced the ' + predecessorName(p) + ' ' + cardDate(last) : 'Only release: ' + cardDate(last))
          : releases.length + ' releases since ' + releases[0].slice(0, 4),
      };
    }
    return { kind: '', big: '', caption: '', sub: '' };
  }

  // Whether a post is about what the product's live figure says, so the
  // card can show it ("discontinued 2023" only on a post about it ending).
  const FIGURE_TOPICS = {
    gone: /discontinu|retired|axed|dropped|replaced|end of (the )?line|no longer (sold|on sale)|killed off|lifespan|on sale for/i,
    coming: /coming|arriv|launch|pre-?order|on sale (from|on)|countdown|days? (until|to go)|release date/i,
    since: /\bdays? since\b|refresh|since (its|the|it was) (last|launch|release)|waiting|overdue|last (release|update)|still on sale|unchanged|has(n.?t| not) (been )?(updated|refreshed|changed)/i,
  };

  const MONTH_NAMES = '(?:january|february|march|april|may|june|july|august|september|october|november|december)';
  // "8 October 2014", "October 8" or "October 8, 2014".
  const DATE_RE = new RegExp('\\b(?:\\d{1,2}(?:st|nd|rd|th)?\\s+' + MONTH_NAMES + '|' + MONTH_NAMES + '\\s+\\d{1,2}(?:st|nd|rd|th)?\\b)(?:,?\\s+(?:19|20)\\d\\d)?\\b', 'i');

  // A card headline never ends in a comma, full stop or other punctuation.
  function cardHeadline(text) {
    return String(text || '').trim().replace(/[\s,.;:!?\u2013\u2014-]+$/, '');
  }

  // A number written in words, as figures: "Fifty years" is "50 years",
  // "Nearly eleven years" is "Nearly 11 years". The card's big headline
  // is always a figure where the post has a number.
  const NUMBER_UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  const NUMBER_TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
  const NUMBER_WORDS_RE = new RegExp('\\b(?:(' + NUMBER_TENS.join('|') + ')(?:[-\\s](' + NUMBER_UNITS.slice(1, 10).join('|') + '))?|(' + NUMBER_UNITS.slice().reverse().join('|') + '))(?:\\s+(hundred|thousand|million|billion))?\\b', 'gi');
  function numbersAsFigures(text) {
    return String(text || '').replace(NUMBER_WORDS_RE, (all, tens, unit, small, big) => {
      let n = tens ? (NUMBER_TENS.indexOf(tens.toLowerCase()) + 2) * 10 + (unit ? NUMBER_UNITS.indexOf(unit.toLowerCase()) : 0) : NUMBER_UNITS.indexOf(small.toLowerCase());
      const scale = String(big || '').toLowerCase();
      if (scale === 'hundred') return String(n * 100);
      if (scale === 'thousand') return (n * 1000).toLocaleString('en-GB');
      return scale ? n + ' ' + scale : String(n);
    });
  }

  // The card's line, kept as short as it can be: only the sentence, and
  // within it the clause (between commas), that the headline's figure
  // sits in. The full wording is in the post itself; the card only needs
  // enough to place the figure. With no figure the first sentence stays whole.
  function shortCardLine(line, headline) {
    let text = String(line || '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    const figure = (String(headline || '').match(/[$£€]?\d[\d,.]*\d|\d/) || [''])[0];
    // The figure itself, not the same digits inside another number (the
    // "5" of "5x" is not in "iPhone 15").
    const figureRe = figure ? new RegExp('(?<![\\d.,])' + figure.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!\\d)') : null;
    const has = (part) => !!figureRe && figureRe.test(numbersAsFigures(part));
    const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z0-9"'‘“$£])/);
    text = (sentences.find(has) || sentences[0]).replace(/[.!?]+$/, '');
    const clauses = text.split(/\s*[,;:–—]\s+/).map((c) => c.trim()).filter(Boolean);
    const at = clauses.findIndex(has);
    if (clauses.length > 1 && at !== -1) {
      let pick = clauses[at];
      // A clause that is only figures ("$159 and $199") needs the words before it.
      if (!/[a-z]{3,}\s+[a-z]{2,}/i.test(pick.replace(/[$£€]?\d[\d,.]*/g, '')) && at > 0) pick = clauses[at - 1] + ', ' + pick;
      if (pick.length >= 12) text = pick;
    }
    // What follows "when", "where", "which" and the like is detail: it
    // goes, as long as the figure stays and enough is left to read.
    const tail = /\s+(?:when|where|while|because|which|who|after|before|until|although|though|so that|and (?=(?:it|said|was|were|did|had|came|dropped|left|kept|sold)\b))\s*/gi;
    let m;
    while ((m = tail.exec(text))) {
      const head = text.slice(0, m.index);
      if (head.length >= 20 && (!figure || has(head))) { text = head; break; }
    }
    // A clause lifted from mid-sentence doesn't start on its joining word.
    text = text.replace(/^(?:and|but|which|who|that|while|so)\s+/i, '').trim();
    if (!text) return '';
    // (iPhone, iPad and iMac keep their small "i".)
    return (/^[a-z][A-Z]/.test(text) ? text : text.charAt(0).toUpperCase() + text.slice(1)) + '.';
  }

  // Links say nothing the card should show: a date in a MacRumors
  // address ("/2026/10/18/") was being read as the card's big figure.
  // Nor do @names: "via @9to5mac" was becoming a headline of "9".
  const withoutLinks = (text) => String(text || '').replace(/https?:\/\/\S+/gi, ' ')
    .replace(/(^|\s)(?:via\s+)?@\w+/gi, ' ').replace(/[ \t]+/g, ' ').trim();

  // A post that is a list ("Coming up 📅" then a line per date): its
  // items, one per line, without the opening line or a closing question.
  const ITEM_RE = /^(?:[-*\u2022\u25aa\u2013]\s|\d{1,2}[.)]\s|\p{Extended_Pictographic}|\d{1,2}\s+[A-Za-z]{3,})/u;
  function listItems(text) {
    const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
    const items = lines.filter((l) => ITEM_RE.test(l) && !/^#/.test(l));
    return items.length >= 2 ? items : null;
  }

  // --- Reading a post for its card. The post is read a sentence at a
  // time and the card is about one of them, the focus: the news when
  // there is some ("goes on sale today"), otherwise the sentence with
  // the most to show, usually the first. The title, headline and line
  // all come from that one sentence, so a card never names one product
  // and shows a figure about another. The heading at the top says what
  // kind of post it is: On this day, Launch day, Rumour and so on.

  const EMOJI_RE = /[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}][\uFE0F\u200D\u20E3\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}]*/gu;
  const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const capFirst = (s) => String(s || '').replace(/^(\W*)(\w)/, (m, p, c) => p + c.toUpperCase());
  const blankOut = (str) => str.replace(/[^\s]/g, ' ');
  const wordsIn = (s) => String(s || '').match(/[A-Za-z0-9\u00c0-\u024f'\u2019$\u00a3\u20ac%]+/g) || [];

  // The post as the card reads it: no links, @names, emoji or hashtags,
  // and its opening tag ("Did you know?", "Big news:") taken off and kept
  // as the card's heading.
  const OPENERS = [
    [/^did you know\b\s*(?:[?:!,.]\s*|that\s+|(?=[a-z]))/i, 'Did you know?'],
    [/^it['\u2019]s official\s*[:!.\u2013\u2014-]\s*/i, 'It\u2019s official'],
    [/^(?:fun|quick|apple) fact\s*[:!.\u2013\u2014-]\s*/i, null],
    [/^(?:big|huge|good|sad) news\s*[:!.\u2013\u2014-]\s*/i, null],
    [/^breaking(?: news)?\s*[:!.\u2013\u2014-]\s*/i, 'Breaking'],
    [/^just in\s*[:!.\u2013\u2014-]\s*/i, 'Just in'],
    [/^(?:reminder|heads up|psa)\s*[:!.\u2013\u2014-]\s*/i, null],
    [/^rumou?r(?: has it)?\s*[:!.\u2013\u2014-]\s*/i, 'Rumour'],
    [/^(?:throwback|flashback)(?: \w+day)?\s*[:!.\u2013\u2014-]\s*/i, 'Throwback'],
    [/^(?:poll|quick question|question)\s*[:!.\u2013\u2014-]\s*/i, 'Over to you'],
    [/^(?:hot take|unpopular opinion)\s*[:!.\u2013\u2014-]\s*/i, null],
  ];
  function cardSource(text) {
    let t = withoutLinks(text)
      .replace(EMOJI_RE, ' ')
      .replace(/(?:^|\s)(?:#\w+[ \t]*)+$/g, ' ')
      .replace(/(^|\s)#([A-Za-z]\w*)/g, '$1$2')
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .trim();
    let opener = '';
    OPENERS.some(([re, label]) => {
      const m = t.match(re);
      if (!m) return false;
      opener = label || capFirst(m[0].replace(/[\s:!.\u2013\u2014-]+$/, '').toLowerCase());
      const asked = /^did you know\s*(?:that\s+|[a-z])/i.test(m[0]) || /^did you know\s+(?=[a-z])/i.test(t);
      t = capFirst(t.slice(m[0].length));
      if (asked) t = t.replace(/^([^?\n]*)\?/, '$1.');
      return true;
    });
    return { text: t, opener };
  }

  // Sentences, keeping "4.5mm", "$102.5bn" and "U.S." whole.
  function splitSentences(text) {
    const out = [];
    String(text || '').split(/\n+/).forEach((para) => {
      let start = 0;
      const re = /[.!?\u2026]+["\u201d\u2019')\]]*(?=\s+["\u201c\u2018(]?[A-Z0-9$\u00a3\u20ac])/g;
      let m;
      while ((m = re.exec(para))) {
        const before = para.slice(start, m.index);
        if (/(?:^|\s)(?:vs|mr|mrs|ms|dr|st|inc|ltd|approx|no|e\.g|i\.e|u\.s|u\.k)$/i.test(before)) continue;
        out.push(para.slice(start, m.index + m[0].length).trim());
        start = m.index + m[0].length;
      }
      if (para.slice(start).trim()) out.push(para.slice(start).trim());
    });
    return out.filter((s) => /[A-Za-z0-9]/.test(s));
  }

  // The products a sentence names, in order: a name matches whatever its
  // spacing or punctuation ("iPod Hi-Fi" matches "iPod HiFi"), and of
  // names starting at the same place the longest wins ("iPhone 17 Pro"
  // over "iPhone 17").
  const nameRes = new Map();
  function productNameRe(name) {
    const key = String(name || '');
    if (!nameRes.has(key)) {
      const tokens = key.toLowerCase().match(/[a-z0-9]+/g) || [];
      nameRes.set(key, tokens.length ? new RegExp('(?<![a-z0-9])' + tokens.map(escRe).join('[^a-z0-9\\n]{0,2}') + '(?:s|\u2019s|\'s)?(?![a-z0-9])', 'gi') : null);
    }
    return nameRes.get(key);
  }
  function productsIn(s) {
    const found = [];
    (cardProducts || []).forEach((p) => {
      const name = String((p && p.name) || '');
      if (name.replace(/[^a-z0-9]/gi, '').length <= 2) return;
      const re = productNameRe(name);
      if (!re) return;
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(s))) found.push({ p, index: m.index, end: m.index + m[0].length, text: m[0] });
    });
    found.sort((a, b) => a.index - b.index || (b.end - b.index) - (a.end - a.index));
    const kept = [];
    found.forEach((f) => { if (!kept.some((k) => f.index < k.end && f.end > k.index)) kept.push(f); });
    return kept;
  }

  // Product families named in general ("the original iPod", "iPhones",
  // "the iPhone 7"), for a card's title and icon when no product on the
  // site is named.
  const FAMILY_WORDS = [
    ['Apple Watch', 'apple\\s?watch(?:es)?'], ['Apple TV', 'apple\\s?tv'], ['Apple Pencil', 'apple\\s?pencils?'], ['Vision Pro', 'vision\\s?pro'],
    ['AirPods', 'airpods'], ['AirTag', 'airtags?'], ['HomePod', 'homepods?'], ['iPhone', 'iphones?'], ['iPad', 'ipads?'], ['iPod', 'ipods?'],
    ['Mac', 'macbooks?|imacs?|macintosh(?:es)?|macs?'],
  ];
  const FAMILY_RE = new RegExp('(?<![a-z0-9])(?:' + FAMILY_WORDS.map(([, re]) => '(' + re + ')').join('|') + ')(?![a-z0-9])', 'gi');
  const MODEL_AFTER = /^\s(?:(?:\d{1,2}[a-z]?|X[SR]?|SE|Series\s\d{1,2})(?![\d,a-z])(?:\s(?:Pro|Plus|Max|mini|Ultra|Air|e))*|(?:Pro|Plus|Max|mini|Ultra|Air|nano|shuffle|touch|classic|Studio)(?![a-z])(?:\s(?:Max|mini|\d{1,2}))*)/i;
  function familiesIn(s) {
    const out = [];
    FAMILY_RE.lastIndex = 0;
    let m;
    while ((m = FAMILY_RE.exec(s))) {
      const i = m.slice(1).findIndex(Boolean);
      const family = FAMILY_WORDS[i][0];
      let word = /^airpods$/i.test(m[0]) ? 'AirPods' : m[0].replace(/(watch|macintosh)es$/i, '$1').replace(/s$/i, '');
      word = /^macintosh$/i.test(word) ? 'Macintosh' : appleName(word.toLowerCase());
      const after = s.slice(m.index + m[0].length);
      const model = m[0] === word || /^airpods$/i.test(m[0]) ? after.match(MODEL_AFTER) : null;
      const before = s.slice(0, m.index);
      const original = /\b(?:the\s+)?(?:original|first|very first)\s+$/i.test(before) && !model;
      const end = m.index + m[0].length + (model ? model[0].length : 0);
      const title = original ? 'Original ' + word : model ? appleName(word + model[0]) : word;
      out.push({ family, index: m.index, end, text: s.slice(m.index, end), title, original });
    }
    return out;
  }

  // Apple's software by version ("iOS 27"), which is a name, not a figure.
  const SOFTWARE_RE = /(?<![a-z0-9])(?:iOS|iPadOS|macOS|watchOS|tvOS|visionOS)\s?\d{1,2}(?:\.\d{1,2})*(?![\d])/gi;

  // Numbers that are part of a name, not a figure: products, "iPhone 7",
  // "iOS 27", "M5", "Q4", "4th generation", a "20th-anniversary iPhone".
  function maskNames(s, spans) {
    let out = s;
    spans.forEach((f) => { out = out.slice(0, f.index) + blankOut(out.slice(f.index, f.end)) + out.slice(f.end); });
    return out
      .replace(SOFTWARE_RE, blankOut)
      .replace(/\b(?:iPhone|iPad|iPod|iMac|Mac|MacBook|AirPods|HomePod|Watch|Series|Gen|Wi-?Fi|USB|Bluetooth|CarPlay|Siri)\s?\d{1,2}(?:\.\d)?[a-z]{0,2}\b/gi, blankOut)
      .replace(/\b[MASHUR]\d{1,2}(?:\s(?:Pro|Max|Ultra|Bionic))?\b/g, blankOut)
      .replace(/\bQ[1-4]\b|\b[2-6]G\b|\bFY\s?\d{2,4}\b/g, blankOut)
      .replace(/\b\d{1,2}(?:st|nd|rd|th)[\s-]+gen(?:eration)?\b/gi, blankOut)
      .replace(/\b\d{1,3}(?:st|nd|rd|th)-\w+/gi, blankOut);
  }

  // A sentence's figures, with how much each would say as the card's big
  // headline: a price or a percentage most, then a span of time, a
  // measurement or a big count, then dates, times and bare years.
  // A number never takes the comma after it ("In 2012, the ..."), which
  // used to make the line under it start without a capital.
  const NUM = '\\d(?:[\\d,]*\\d)?(?:\\.\\d+)?';
  const SCALE = '(?:\\s?(?:bn|billion|million|trillion|tn|m|k)(?![a-z]))';
  const FIGURE_RE = new RegExp([
    '(?<ord>\\d{1,3}(?:st|nd|rd|th)\\s+(?:birthday|anniversary))',
    '(?<money>[$\u00a3\u20ac]\\s?' + NUM + SCALE + '?)',
    '(?<pct>' + NUM + '\\s?(?:%|per\\s?cent(?![a-z])|percent(?![a-z])))',
    '(?<date>' + DATE_RE.source + '|\\b' + MONTH_NAMES + '\\s+(?:19|20)\\d\\d\\b)',
    '(?<span>(?:' + NUM + '|\\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty)(?=\\s))\\s(?:days?|weeks?|months?|years?|decades?)(?![a-z])(?:\\s(?:ago|later)(?![a-z])|\\son(?=\\s*[,.;:!?]|$))?)',
    '(?<inch>' + NUM + '-inch(?:es)?(?![a-z]))',
    '(?<measure>' + NUM + '\\s?(?:GB|TB|MB|KB|mAh|kWh|Wh|GHz|MHz|kHz|nm|ppi|mm|cm|kg|g|lbs?|inch(?:es)?|"|\u201d|hours?|hrs?|minutes?|mins?|seconds?|nits|Hz|fps|MP|megapixels?|W|watts?|mph|cores?|x|times)(?![a-z]))',
    '(?<time>\\d{1,2}(?::\\d{2})?\\s?(?:am|pm)(?![a-z])|\\b\\d{1,2}:\\d{2}(?!\\d))',
    '(?<when>\\b(?:(?:this|next)\\s)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|tomorrow|tonight)(?:\\s(?:at|from)\\s\\d{1,2}(?::\\d{2})?\\s?(?:am|pm))?(?![a-z])|\\bnext\\s(?:week|month|year)\\b|\\blater\\sthis\\s(?:week|month|year)\\b|\\bthis\\s(?:week|weekend|month)\\b)',
    '(?<year>(?<![\\d,.$\u00a3\u20ac])(?:19[7-9]\\d|20\\d\\d)(?!\\d|,\\d))',
    '(?<count>(?<![\\d.])' + NUM + SCALE + '?)',
  ].join('|'), 'gi');
  const QUALIFIER_RE = /(?:^|\s)((?:(?:up to|more than|over|nearly|almost|under|less than|at least|from|just|only|about|around|roughly|approximately|exactly|some|every|a whopping|a record)\s+){1,2})$/i;
  const COUNT_NOUN_STOP = /^(?:as|has|was|is|its|this|his|plus|us|yes|less|across|unless|thus|does|goes|takes|makes|gets|hits|sits|runs|means|lets|this|these|those|years?|days?)$/i;
  const NUMBER_WORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twenty: 20, thirty: 30, forty: 40, fifty: 50 };

  function figuresIn(s, masked) {
    const out = [];
    FIGURE_RE.lastIndex = 0;
    let m;
    while ((m = FIGURE_RE.exec(masked))) {
      if (!m[0].trim()) { FIGURE_RE.lastIndex++; continue; }
      const kind = Object.keys(m.groups).find((k) => m.groups[k] !== undefined);
      let index = m.index;
      let end = m.index + m[0].length;
      let raw = s.slice(index, end);
      let score = { money: 5, pct: 5, ord: 4, span: 4, measure: 4, inch: 3, date: 2, when: 2, time: 1, year: 1, count: 2 }[kind];
      let big = raw.replace(/,(?=\s)/g, '').replace(/\s?per\s?cent|\s?percent/i, '%');
      const qm = masked.slice(0, index).match(QUALIFIER_RE);
      const quals = qm ? qm[1].trim().toLowerCase().split(/\s+(?=up to|more than|over|nearly|almost|under|less than|at least|from|just|only|about|around|roughly|approximately|exactly|some|every|a whopping|a record)/) : [];
      let link = false;
      if (kind === 'span') {
        if (/\s(?:later|on)$/i.test(raw)) link = true;
        if (!/\sago$/i.test(raw)) big = big.replace(/\s(?:later|on)$/i, '');
      }
      // "a 20th anniversary iPhone" names a model; "25th birthday" is the news.
      if (kind === 'ord' && /^\s+(?:edition\s+)?(?:i[A-Z]|Mac|Apple|AirPods|HomePod|Vision)/.test(s.slice(end))) score = 0;
      if (kind === 'count') {
        const n = Number(raw.replace(/[^\d.]/g, ''));
        if (/[a-z]/i.test(raw)) score = 4;
        else if (n >= 1000) score = 3;
        // "1,000 songs", "64 Apple products": the count with what it counts.
        // Apple's own plurals count too: "300,000 iPads", "1 million Macs".
        const noun = s.slice(end).match(/^\s((?:Apple\s)?(?:[a-z][a-z-]{2,}s|i[A-Z][a-z]+s|Macs|AirTags|HomePods|AirPods))(?![a-z])/);
        if (noun && !COUNT_NOUN_STOP.test(noun[1])) { big += ' ' + noun[1]; end += noun[0].length; score += 1; }
      }
      if (kind === 'date') {
        const at = masked.slice(end).match(/^\s(?:at|from)\s(\d{1,2}(?::\d{2})?\s?(?:am|pm))(?![a-z])/i);
        if (at) { big = big + ', ' + at[1].replace(/\s/g, ''); end += at[0].length; }
      }
      if (kind === 'when') {
        big = /day\b|tomorrow|tonight/i.test(raw) ? capFirst(raw.replace(/^(?:this|next)\s(?=[a-z]+day\b)/i, '').replace(/\s(?:at|from)\s/i, ', ')) : capFirst(raw);
      }
      if (kind === 'measure') big = big.replace(/\s?(GB|TB|MB|KB|mAh|mm|cm|kg|g|lbs?)$/i, (u) => u.trim());
      if (kind === 'span') big = capFirst(big);
      // Qualifiers that change the meaning stay ("Up to 40%", "3 billion+",
      // "Every 365 days", "From £1,099"); the rest go.
      let qualText = '';
      quals.forEach((q) => {
        if (/^(?:just|only|a whopping|a record)$/.test(q)) score += 1;
        if (/^(?:more than|over|at least)$/.test(q) && kind !== 'date' && kind !== 'year') big = big.replace(/^([$\u00a3\u20ac]?[\d,.]+(?:\s?(?:bn|billion|million|trillion|tn|m|k))?)/i, '$1+');
        else if (/^(?:up to|nearly|almost|under|less than|from|every)$/.test(q) && kind !== 'date' && kind !== 'year') qualText = qualText ? qualText : q;
      });
      if (quals.length) index -= qm[1].length;
      if (qualText) big = capFirst(qualText) + ' ' + big;
      out.push({ kind, index, end, start: m.index, raw: s.slice(m.index, end), big: cardHeadline(big), score, link });
    }
    // "On this day in 2001", "25 years ago today", "Today marks 10 years":
    // the post's own date is its headline.
    const opener = s.match(/^(?:on this day(?: back)?(?: in)?|today in apple history[,:]?(?: in)?)\s+((?:19|20)\d\d)\b/i) ||
      s.match(/^(?:exactly\s+)?(\d+\s(?:years?|months?))\sago\s+today\b/i) ||
      s.match(/^(?:today|this week|this month)\s+marks\s+(?:exactly\s+)?(\d+\s(?:years?|months?))\b/i);
    if (opener) {
      const at = s.indexOf(opener[1], opener.index);
      const f = out.find((x) => x.start === at);
      if (f) { f.score = 9; f.opener = true; if (/ago\s+today/i.test(opener[0])) f.big = cardHeadline(opener[1] + ' ago'); }
    }
    return out;
  }

  // Words that tell what kind of post it is, and the news it carries.
  const STATUS = [
    [/\b(?:(?:goes|go|went|is|are)\s+)?on\s+sale\s+(today|now)\b/i, 'sale', (m) => 'On sale ' + m[1].toLowerCase()],
    [/\b(?:(?:is|are)\s+)?(?:out|here|available)\s+(today|now)\b/i, 'sale', (m) => 'Out ' + m[1].toLowerCase()],
    [/\b(?:(?:is|are)\s+)?now\s+available\s+to\s+pre-?order\b/i, 'preorder', () => 'Open now'],
    [/\b(?:(?:is|are)\s+)?now\s+(?:available|on\s+sale)(?:\s+to\s+order)?\b/i, 'sale', (m) => (/order/i.test(m[0]) ? 'Order now' : 'Out now')],
    [/\b(?:is|are)\s+(?:finally\s+|officially\s+)?(?:here|out)(?=\s*[.!,]|\s*$)/i, 'sale', () => 'Out now'],
    [/\b(?:arrives?|arrived|lands?|launch(?:es|ed)?|ships?|debuts?|hits\s+(?:stores|shelves)|(?:is|are)\s+released)\s+today\b/i, 'sale', () => 'Out today'],
    [/(?<!\bago\s)\btoday,?\s+(?:[^.,;!?]{0,60}?\s)?(?:arrives|lands|launches|goes\s+on\s+sale|ships|debuts|hits\s+stores)\b/i, 'sale', () => 'Out today'],
    [/\bpre-?orders?\s+(?:are\s+)?(?:now\s+)?(?:open(?:ed)?|live)(?:\s+(?:today|now))?(?=\s*[.!]|\s*$|\s+(?:for|in|at\s+apple))/i, 'preorder', () => 'Open now'],
    [/\b(?:has|have)\s+(?:now\s+|just\s+|quietly\s+|officially\s+|finally\s+)?(?:discontinued|killed(?:\s+off)?|axed|retired)\b|\bdiscontinued\s+today\b|\b(?:is|are)\s+no\s+longer\s+(?:sold|on\s+sale|available)\b|\b(?:is|are)\s+(?:officially\s+)?dead\b/i, 'gone', () => 'Discontinued'],
    [/\b(?:just|today)\s+(?:got\s+)?(?:updated|refreshed)\b|\b(?:updated|refreshed)\s+today\b|\b(?:finally\s+)?(?:gets?|got)\s+(?:an?\s+|its\s+first\s+)?(?:update|refresh)\s+today\b/i, 'updated', () => 'Out today'],
    [/\b(?:just|today)\s+(?:announced|unveiled|revealed|launched|introduced)\b|\b(?:announced|unveiled|revealed|introduced)\s+today\b|\bapple\s+(?:announces|unveils|reveals|introduces)\b|\b(?:has|have)\s+(?:just\s+)?(?:announced|unveiled|revealed)\b/i, 'announce', () => ''],
    [/\bpre-?orders?\b/i, 'preorder-soon', () => ''],
    [/\b\d[\d,]*\s(?:days?|weeks?)\s(?:to\s+go|until|till)\b|\bcountdown\b|\bcoming\s+(?:soon|next|later|this)\b|\b(?:arrives?|launch(?:es)?|lands?|ships?|comes?\s+out)\s+(?:next|later|on|in|this|tomorrow|from)\b|(?<!\b(?:went|was|were|been)\s)\bon\s+sale\s+(?:from|on)\b|\bgoes\s+on\s+sale\s+(?:on|this|next|in|from|tomorrow)\b/i, 'coming', () => ''],
  ];
  const EVENT_RE = /\b(?:apple\s+)?(?:event|keynote|wwdc)\b/i;
  const STATUS_LABELS = { sale: 'Launch day', preorder: 'Pre-orders', 'preorder-soon': 'Pre-orders', gone: 'End of the line', updated: 'Just updated', announce: 'Just announced', coming: 'Coming soon' };
  function statusIn(s) {
    for (const [re, kind, headline] of STATUS) {
      const m = s.match(re);
      if (m) return { kind, now: !/soon|coming|announce/.test(kind), headline: headline(m), index: m.index, end: m.index + m[0].length, text: m[0] };
    }
    return null;
  }
  const ON_THIS_DAY_RE = /^(?:on this day\b|today in apple history|(?:exactly\s+)?\d+\s+years?\s+ago\s+today|(?:today|this week)\s+marks\s+(?:exactly\s+)?\d+\s+years|happy\s+\d+(?:st|nd|rd|th)\s+(?:birthday|anniversary))|\b(?:happy|turns|celebrates|marks)\s+(?:its\s+)?\d+(?:st|nd|rd|th)\s+(?:birthday|anniversary)\b|\b\d+(?:st|nd|rd|th)\s+(?:birthday|anniversary)\s+today\b|\bturns\s+\d+\s+today\b|\byears?\s+ago\s+today\b/i;
  const RUMOUR_RE = /\brumou?r|\breported(?:ly)?\b|\bleak(?:s|ed)?\b|\bsources?\s+say\b|\bexpected\s+to\b|\baccording\s+to\s+(?:a\s+)?(?:new\s+)?(?:report|analyst|sources?|leaker)\b|\bsaid\s+to\s+be\b|\bis\s+working\s+on\b|\bplanning\s+(?:a|an|to)\b/i;
  const WAITING_RE = /\bsince\s+(?:apple\s+)?(?:last\s+)?(?:updated|refreshed)\b|\bstill\s+waiting\b|\bwithout\s+an?\s+(?:update|refresh)\b|\bha(?:s|ve)n['\u2019]?t\s+(?:been\s+)?(?:updated|refreshed)|\bha(?:s|ve)\s+not\s+(?:been\s+)?(?:updated|refreshed)|\bsince\s+(?:its|the)\s+last\s+(?:update|refresh|release)\b|\bwait(?:ing)?\s+for\s+an?\s+(?:update|refresh)\b/i;
  const EARNINGS_RE = /\b(?:earnings|revenue|quarterly\s+results|profits?)\b/i;

  // Words that say nothing on their own, for telling whether a sentence
  // has anything left to say once its title and headline are taken out.
  const FILLER_WORDS = /^(?:the|a|an|is|are|was|were|be|been|it|its|it's|it\u2019s|this|that|these|those|to|of|for|on|in|at|and|or|but|with|from|by|as|so|today|now|just|finally|happy|yes|wow|here|there|has|have|had|also|still|officially|quietly|exactly|again|apple|apple's|apple\u2019s)$/i;
  function contentLeft(s, spans) {
    let rest = s;
    spans.filter(Boolean).sort((a, b) => b.index - a.index).forEach((sp) => { rest = rest.slice(0, sp.index) + ' ' + rest.slice(sp.end); });
    return wordsIn(rest).filter((w) => !FILLER_WORDS.test(w));
  }

  function readSentence(s, i) {
    const products = productsIn(s);
    const families = familiesIn(s).filter((f) => !products.some((p) => f.index < p.end && f.end > p.index));
    SOFTWARE_RE.lastIndex = 0;
    const software = [...s.matchAll(SOFTWARE_RE)].map((m) => ({ index: m.index, end: m.index + m[0].length, title: m[0].replace(/\s+/, ' ') }));
    // A screen size naming a model ("the 13-inch MacBook Pro") is part of its name.
    products.concat(families).forEach((m) => {
      const size = s.slice(0, m.index).match(/(\d{1,2}(?:\.\d)?-inch)\s+$/i);
      if (size) { m.index -= size[0].length; m.size = size[1]; m.text = s.slice(m.index, m.end); }
    });
    const masked = maskNames(s, products.concat(families.filter((f) => f.text !== f.title.replace(/^Original /, '') || /\d/.test(f.text) || f.size)));
    const figures = figuresIn(s, masked).filter((f) => !f.link);
    const links = figuresIn(s, masked).filter((f) => f.link);
    const status = statusIn(s);
    const question = /\?["\u201d\u2019')]*\s*$/.test(s);
    return { text: s, i, products, families, software, figures, links, status, question };
  }

  // The card's title: the product the sentence names (or the two it
  // compares), else Apple software by version, else a product family.
  function titleOf(r) {
    const [a, b] = r.products;
    if (a && b && a.p !== b.p && /^\W*(?:or|vs\.?|versus|than|compared\s+(?:to|with)|against|and)\s+(?:the\s+|an?\s+)?$/i.test(r.text.slice(a.end, b.index))) {
      const both = appleName(a.p.name) + ' vs ' + appleName(b.p.name);
      if (both.length <= 44) return { title: both, product: a.p, mention: a };
    }
    if (a) return { title: (a.size ? a.size + ' ' : '') + appleName(a.p.name), product: a.p, mention: a };
    if (r.software[0]) return { title: r.software[0].title, mention: r.software[0] };
    const f = r.families[0];
    if (f) return { title: f.title, family: f.family, mention: f };
    return { title: '' };
  }

  // "the original iPod" from "Apple announced the original iPod: ...",
  // for a later sentence's "25 years later".
  function anchorIn(r) {
    const m = r.products[0] || r.families[0];
    if (!m) return '';
    const before = r.text.slice(0, m.index).match(/(?:\b(?:the|its|an?|his|their|original|first|very|debut|classic)\s+){1,3}$/i);
    const phrase = (before ? before[0] : 'the ') + r.text.slice(m.index, m.end);
    return /^(?:the|its|an?|his|their)\s/i.test(phrase) ? phrase.replace(/^The\s/, 'the ') : 'the ' + phrase;
  }

  const finishLine = (line) => {
    let t = String(line || '').replace(/\s+([,.;:!?])/g, '$1').replace(/([,;:])(?:\s*[,;:])+/g, '$1').replace(/\s{2,}/g, ' ')
      .replace(/^[\s,;:\u2013\u2014-]+/, '').replace(/[\s,;:\u2013\u2014-]+$/, '').trim();
    t = t.replace(/[,;:]+\s*([.!?])/g, '$1');
    if (!t) return '';
    if (!/[.!?\u2026]["\u201d\u2019')\]]*$/.test(t) && !/["\u201d]$/.test(t)) t += '.';
    if (/[.!?]["\u201d\u2019')]*\.$/.test(t)) t = t.slice(0, -1);
    return t;
  };

  // The line under a figure: what the figure's sentence says about it. A
  // figure starting the sentence leads into the rest ("604 days" then
  // "since Apple last updated the Mac Pro"); one ending it follows the
  // words before it; one in the middle shows the whole sentence.
  const LEAD_IN = /^(?:(?:it['\u2019]s been|it has been|there are|there have been|there were|that['\u2019]s|that is|today marks|this marks|this week marks|on this day(?: back)?(?: in)?|today in apple history[,:]?(?: in)?|in|exactly|just|only|about|around|roughly|nearly|almost|over|more than|up to|some|a whopping|so far)[\s,]*)*$/i;
  function lineAround(r, fig) {
    const s = r.text;
    const before = s.slice(0, fig.index);
    const after = s.slice(fig.end);
    if (LEAD_IN.test(before.trim())) {
      let lead = after.match(/^\s*(?:ago\b)?\s*(?:today\b)?[\s,;:.!?\u2013\u2014-]*/i)[0];
      let rest = after.slice(lead.length);
      // "9,131 days, or exactly 25 years, since ...": the aside goes.
      const aside = rest.match(/^(?:or|that['\u2019]s|which is|i\.e\.)\s[^,]{1,30},\s*/i);
      if (aside) { rest = rest.slice(aside[0].length); lead = ' '; }
      // A new clause after a comma starts with a capital; "since ..."
      // or "until ..." carries straight on from the figure.
      const carriesOn = /^(?:since|until|till|to|of|after|before|for|in|on|between|from|than|more|less|later|left|ago|and)\b/i.test(rest);
      if (/[a-z]{3}/i.test(rest)) return finishLine(/[,;:\u2013\u2014]/.test(lead) && !carriesOn ? capFirst(rest) : rest);
      // "On this day in 2001" and nothing more: the heading says it all.
      if (fig.opener) return '';
    }
    if (!/[a-z]/i.test(after)) {
      // The figure ends the sentence: the words before it, when they read
      // as a whole ("The HomePod mini is Apple's cheapest speaker" before
      // "at £99"). A tacked-on ", starting at" goes with the figure; a
      // verb that needs it ("starts at", "held") keeps the whole sentence.
      let head = before.replace(/[\s,;:\u2013\u2014-]+$/, '');
      const clause = head.match(/,\s*(?:starting|priced|selling|retailing|costing)(?:\s+(?:at|from|for))?$/i);
      if (clause) head = head.slice(0, clause.index);
      else if (!/,\s*$/.test(before)) {
        const prep = head.match(/\s+(?:on|in|at|of|for|from|by|with|after|before|since|until|lasting)$/i);
        head = prep ? head.slice(0, prep.index) : '';
        if (/\b(?:starts?|starting|priced|costs?|costing|retails?|sells?|sold|selling|weighs|measures|lasts|held|holds|has|had|is|was|are|were|be|been|and|or|but|just|only|of|to)$/i.test(head)) head = '';
      }
      head = head.replace(/[\s,;:]+$/, '');
      const lastClause = head.split(/,\s*/).pop();
      if (wordsIn(head).length >= 3 && wordsIn(lastClause).length >= 3) return finishLine(head);
    }
    return finishLine(s);
  }

  // A long line loses what it can spare: brackets, "based on ..." and,
  // if it's still long, the clause after the main one.
  function trimLine(line) {
    let t = line;
    if (t.length > 90) t = finishLine(t.replace(/\s*\([^)]*\)/g, ''));
    if (t.length > 90) t = finishLine(t.replace(/,\s*(?:based on|according to|as tracked by|tracked by|per)\b[^.!?]*/i, ''));
    if (t.length > 115) {
      const cut = t.lastIndexOf(', ');
      const head = cut > 40 ? t.slice(0, cut) : '';
      if (head && wordsIn(head).length >= 6) t = finishLine(head);
    }
    return t;
  }

  // The line under a news headline ("On sale today"): the sentence with
  // the news and the product's name taken out, "25 years later" spelt
  // out from the sentence before ("25 years after the original iPod"),
  // and a description of the product put first ("Apple's first foldable").
  function newsLine(r, title, anchor) {
    let t = r.text;
    if (r.status && r.status.headline) {
      const st = r.status;
      const inner = st.text.match(/^today,?\s+(.*?)\s*\b(arrives|lands|launches|goes\s+on\s+sale|ships|debuts|hits\s+stores)\b$/i);
      t = inner ? t.slice(0, st.index) + inner[1] + t.slice(st.end) : t.slice(0, st.index) + ' ' + t.slice(st.end);
    }
    if (anchor) t = t.replace(/\b((?:(?:exactly|nearly|almost|just|some|about)\s+)?\d[\d,]*\s(?:years?|months?|weeks?|days?|decades?))\s(?:later|on)\b/i, '$1 after ' + anchor);
    if (title.mention && title.product) {
      const re = new RegExp('(^|,\\s*)(?:the\\s+)?' + escRe(title.mention.text) + '\\s*(?=[,.!?;:]|$)', 'i');
      t = t.replace(re, '$1');
    }
    t = finishLine(t.replace(/^\s*(?:today|now|and|so|finally)\b[\s,]*/i, ''));
    const lead = t.match(/^((?:(?:exactly|nearly|almost|just|some|about)\s+)?\d[\d,]*\s(?:years?|months?|weeks?|days?|decades?)\s(?:after|since|on\s+from)\s[^,]+),\s+([^,]+?)[.!]?$/i);
    if (lead && wordsIn(lead[2]).length <= 6) t = capFirst(lead[2]) + ', ' + lead[1].replace(/^\w/, (c) => c.toLowerCase()) + '.';
    return contentLeft(t, []).length >= 2 ? capFirst(t) : '';
  }

  // --- "On this day" posts. The title is the day it happened ("Tuesday
  // 23 October 2012": today's date in that year), the headline the figure
  // that says most about it ("221 days", "1,000 songs", "$99") or else how
  // long ago it was ("14 years ago"), and the line what happened, without
  // the "On this day in 2012" it opened with. A post that leads with its
  // own span ("25 years ago today", "Today marks 11 years", "Happy 25th
  // birthday") keeps that as the headline.
  const OTD_LEAD = /^(?:on this day(?: back)?(?: in (?:19|20)\d\d)?|today in apple history[,:]?(?: in (?:19|20)\d\d)?|(?:exactly\s+)?\d+\s+years?\s+ago\s+today|(?:today|this week|this month)\s+marks\s+(?:exactly\s+)?\d+\s+years?(?:\s+since)?|happy\s+\d+(?:st|nd|rd|th)\s+(?:birthday|anniversary)(?:\s+to)?)[\s,:\u2013\u2014-]*/i;
  const WEEKDAY_TITLE_RE = /^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\s\d/;
  function onThisDayPlan(sentences, focus, after, now) {
    const today = now || new Date();
    const thisYear = today.getFullYear();
    const whole = sentences.map((r) => r.text).join(' ');
    let year = null;
    let lead = '';
    let m;
    if ((m = whole.match(/^(?:on this day(?: back)?(?: in)?|today in apple history[,:]?(?: in)?)\s+((?:19|20)\d\d)\b/i))) year = Number(m[1]);
    else if ((m = whole.match(/\b(?:exactly\s+)?(\d+)\s+(years?)\s+ago\s+today\b/i))) { year = thisYear - Number(m[1]); lead = m[1] + ' ' + m[2] + ' ago'; }
    else if ((m = whole.match(/^(?:today|this week|this month)\s+marks\s+(?:exactly\s+)?(\d+)\s+(years?)\b/i))) { year = thisYear - Number(m[1]); lead = m[1] + ' ' + m[2]; }
    else if ((m = whole.match(/\b(\d+)(st|nd|rd|th)\s+(birthday|anniversary)\b/i))) { year = thisYear - Number(m[1]); lead = m[1] + m[2] + ' ' + m[3].toLowerCase(); }
    else if ((m = whole.match(/\bturns\s+(\d+)\s+today\b/i))) { year = thisYear - Number(m[1]); lead = 'Turns ' + m[1]; }
    else if ((m = focus.text.match(/\b((?:19|20)\d\d)\b/))) year = Number(m[1]);
    if (!year || year >= thisYear || year < 1976) return null;
    // Today's day and month, that year (no 29 February in other years).
    const when = new Date(Date.UTC(year, today.getMonth(), today.getDate()));
    if (when.getUTCMonth() !== today.getMonth()) return null;
    const title = when.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/,/g, '');

    // The headline: the post's own span, else the figure that says most
    // (a price, a percentage, a span, a measurement, a big count), else
    // how long ago. Years and dates are already in the title.
    let fig = null;
    if (!lead) {
      fig = focus.figures
        .filter((f) => !f.opener && !/^(?:date|year|time|when)$/.test(f.kind) && !/^(?:19|20)\d\d$/.test(f.big) && f.score >= 3)
        .reduce((a, f) => (!a || f.score > a.score ? f : a), null);
    }
    const ago = thisYear - year;
    const headline = fig ? fig.big : lead ? capFirst(lead) : ago + (ago === 1 ? ' year' : ' years') + ' ago';

    // The line: what happened, from the sentence it opened with, or the
    // next one when that sentence was only the date.
    const repeats = (r) => /\b\d+\s+years?\s+(?:ago|later|on)\b/i.test(r.text) && contentLeft(r.text, r.figures).length <= 2;
    let detail = focus;
    let line = focus.text.replace(OTD_LEAD, '');
    if (contentLeft(line, []).length < 2) {
      const next = after.find((r) => !repeats(r));
      if (next) { detail = next; line = next.text; } else line = '';
    }
    line = line ? trimLine(finishLine(capFirst(line))) : '';
    // A short line takes the next sentence too, unless it only says how
    // long ago ("That was 14 years ago."), which the card already shows.
    if (line && line.length < 70) {
      const more = after.find((r) => r !== detail && !repeats(r) && line.indexOf(r.text) === -1);
      const extra = more ? finishLine(more.text) : '';
      if (extra && line.length + 1 + extra.length <= 105) line = line + ' ' + extra;
    }
    return { title, headline: cardHeadline(headline), line, figure: fig };
  }

  // Everything the card shows, worked out from the post.
  function cardPlan(text) {
    const src = cardSource(text);
    // A list keeps its emoji, which mark its items and show on the card.
    const items = listItems(withoutLinks(text));
    if (items) {
      const first = withoutLinks(text).split('\n')[0].trim();
      const heading = !ITEM_RE.test(first) ? first.replace(EMOJI_RE, '').replace(/[:\s]+$/, '').trim() : '';
      if (heading.length > 24 || /[.?]$/.test(heading)) return { kind: 'list', label: src.opener || '', title: '', headline: '', line: items.join('\n'), product: null, family: null, focus: src.text };
      return { kind: 'list', label: src.opener || heading || '', title: '', headline: '', line: items.join('\n'), product: null, family: null, focus: src.text };
    }
    const sentences = splitSentences(src.text).map(readSentence);
    if (!sentences.length) return { label: src.opener, title: '', headline: '', line: '', product: null, family: null, focus: '' };
    const anyStatement = sentences.some((r) => !r.question);
    const scoreOf = (r) => {
      let n = r.i === 0 ? 1 : 0;
      if (r.status && r.status.now) n += 4;
      else if (r.status) n += 2;
      if (r.products.length) n += 2;
      else if (r.families.length || r.software.length) n += 1;
      const best = r.figures.reduce((a, f) => Math.max(a, f.score), 0);
      n += best >= 9 ? 3 : best >= 4 ? 2 : best >= 2 ? 1 : 0;
      if (r.question && anyStatement) n -= 3;
      return n;
    };
    const focus = sentences.reduce((best, r) => (scoreOf(r) > scoreOf(best) ? r : best), sentences[0]);
    const title = titleOf(focus);
    const others = sentences.filter((r) => r !== focus);
    const after = others.filter((r) => r.i > focus.i).concat(others.filter((r) => r.i < focus.i).reverse());
    const bestFig = (r) => r.figures.reduce((a, f) => (!a || f.score > a.score ? f : a), null);

    // The heading: the post's own opening words, then what kind of post
    // it is, else "Did you know?".
    const whole = src.text;
    let label = src.opener ||
      (ON_THIS_DAY_RE.test(whole) ? 'On this day' : '') ||
      (RUMOUR_RE.test(whole) ? 'Rumour' : '') ||
      (focus.status ? STATUS_LABELS[focus.status.kind] : '') ||
      (WAITING_RE.test(whole) ? 'Still waiting' : '') ||
      (EARNINGS_RE.test(whole) ? 'Earnings' : '') ||
      (EVENT_RE.test(focus.text) && focus.figures.some((f) => f.kind === 'date' || f.kind === 'when') ? 'Save the date' : '') ||
      (!anyStatement ? 'Over to you' : '') ||
      'Did you know?';

    if (label === 'On this day') {
      const otd = onThisDayPlan(sentences, focus, after);
      if (otd) {
        return {
          label, title: otd.title, headline: otd.headline, line: otd.line,
          product: title.product || null, family: title.family || null, focus: focus.text, figure: otd.figure,
        };
      }
    }

    // The headline: the focus's best figure. A sentence that's only news
    // ("The iPhone Duo is out today.") lends the card to the next one.
    let detail = focus;
    let fig = bestFig(focus);
    const st = focus.status && focus.status.headline ? focus.status : null;
    const spent = !fig && contentLeft(focus.text, [title.mention, st]).length <= 1;
    const sameSubject = (r) => !r.products.some((m) => title.product && m.p !== title.product);
    if (spent) {
      const next = after.find(sameSubject);
      if (next) { detail = next; fig = bestFig(next); }
    }
    let headline = fig ? fig.big : '';
    let line = '';
    let usedAnchor = null;
    if (fig) {
      // A figure that is all the sentence says ("Happy 25th birthday to
      // the iPod!"): the next sentence explains it.
      line = lineAround(detail, fig);
      if (!contentLeft(detail.text, [title.mention, fig, detail === focus ? st : null]).length && after.length) {
        const next = after.find((r) => r !== detail);
        if (next) { line = finishLine(next.text); detail = next; }
      }
    } else if (st) {
      // No figure, but news: the news is the headline ("On sale today").
      headline = st.headline;
      if (spent) line = detail !== focus ? finishLine(detail.text) : '';
      else {
        // News ending its clause ("..., goes on sale today."): the rest
        // of the sentence says what's new about it.
        const prev = sentences.slice(0, focus.i).reverse().find((r) => r.products.length || r.families.length);
        const anchor = prev && focus.links.length ? anchorIn(prev) : '';
        if (/^\s*(?:[.!?,;:]|$)/.test(focus.text.slice(st.end))) line = newsLine(focus, title, anchor);
        if (!line) line = finishLine(focus.text);
        if (anchor && line.indexOf(anchor) !== -1) usedAnchor = prev;
      }
    } else {
      line = finishLine(detail.text);
      // Nothing to count in it ("The iPhone Duo is Apple's first
      // foldable."): a figure from the next sentence on the same subject.
      const next = detail === focus ? after.find((r) => r.i === focus.i + 1 && sameSubject(r)) : null;
      const borrowed = next && bestFig(next);
      if (borrowed && borrowed.score >= 3) {
        headline = borrowed.big;
        fig = borrowed;
        const both = line + ' ' + finishLine(next.text);
        line = both.length <= 125 ? both : lineAround(next, borrowed);
        detail = next;
      }
    }
    if (!line && after.length && !spent) { detail = after[0]; line = finishLine(detail.text); }
    line = trimLine(line);

    // A short line takes the next sentence too, when it fits and stays on
    // the same subject ("... the Mac Pro. Its usual gap is 640 days.").
    if (line && line.length < 70) {
      const more = after.find((r) => r !== detail && r !== usedAnchor && line.indexOf(r.text) === -1);
      const extra = more ? finishLine(more.text) : '';
      const otherProduct = more && more.products.some((m) => !title.product || m.p !== title.product);
      if (extra && line.length + 1 + extra.length <= 105 && (!otherProduct || extra.length <= 45)) line = line + ' ' + extra;
    }
    return {
      label, title: title.title, headline: cardHeadline(headline), line,
      product: title.product || null, family: title.family || null, focus: focus.text, figure: fig,
    };
  }

  // The card's subject: its title and icon, headline and line. With no
  // figure of its own, a product's live figure when the post is about
  // what it says ("discontinued 2023" only on a post about it ending).
  function subjectOf(plan, text) {
    const product = plan.product;
    let big = plan.headline;
    let caption = plan.line;
    let sub = '';
    if (product && !big && plan.kind !== 'list') {
      const live = productFigure(product);
      if (live.kind && live.big !== '0' && FIGURE_TOPICS[live.kind].test(plan.focus)) {
        // "1,228 days" over "since its last release".
        const unit = live.kind !== 'gone' && live.caption.match(/^(days?)\s+/);
        big = unit ? live.big + ' ' + unit[1] : live.big;
        caption = unit ? live.caption.slice(unit[0].length) : live.caption;
        sub = live.sub || '';
      }
    }
    if (product) {
      return { title: plan.title, shape: iconShapeFor(product.category) || CATEGORY_ICONS.Other, iconUrl: product.icon_url || customCategoryIcon(product.category) || null, big, caption, sub };
    }
    // Not about one product: its family's icon, or a topic icon (the Apple
    // Sunset logo always sits small in the corner).
    const family = iconFamily(plan, text);
    return { title: plan.title, shape: family ? (iconShapeFor(family) || CATEGORY_ICONS.Other) : CARD_ICONS[suggestCardIcon(plan.focus || text)], iconUrl: family ? customCategoryIcon(family) : null, big, caption, sub };
  }
  // The family whose icon a post with no product gets: the one the post
  // names, counting the families added in admin (Apple II, PowerBook G4),
  // and the more exact of two ("MacBook Pro" over "Mac"). Only a family
  // that has an icon to show.
  function iconFamily(plan, text) {
    const named = categoryNamed(plan.focus || text) || categoryNamed(text);
    const usable = named && (customCategoryIcon(named) || iconShapeFor(named));
    if (usable && (!plan.family || named.length > plan.family.length)) return named;
    return plan.family || null;
  }
  function cardSubject(text) {
    return subjectOf(cardPlan(text), text);
  }

  // The card's heading, title, headline and line as the composer
  // pre-fills them: the best guess from the post, to keep or change.
  // A bare multiple or percentage says nothing alone ("5x", "18%"): it
  // takes the word it measures from the post ("5x zoom", "18% thinner").
  const FIGURE_STOP = /^(?:and|or|the|a|an|of|for|to|in|on|at|by|with|than|from|was|were|is|are|as|it|its|that|this|which|when|while|but|so)$/i;
  function figureWithUnit(headline, text) {
    const figure = String(headline || '').trim();
    if (!/^[\d][\d.,]*\s?(?:x|\u00d7|%)?$/i.test(figure) || /^(?:19|20)\d\d$/.test(figure)) return figure;
    const m = new RegExp('(?<![\\d.,])' + figure.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s+([A-Za-z][A-Za-z-]{2,})').exec(String(text || ''));
    return m && !FIGURE_STOP.test(m[1]) ? figure + ' ' + m[1] : figure;
  }

  // opts.about: the product the post is about when the caller knows it
  // (a draft made from that product's fact, a post linking to its page).
  // It is the card's title when the words alone don't give one, so a card
  // never shows a figure with nothing to say whose it is.
  function cardGuess(text, opts) {
    const plan = cardPlan(text);
    const subject = subjectOf(plan, text);
    // The headline's numbers as figures, and as little text under it as
    // will place the figure.
    // ("Twenty-five years": the figure is read whole, not as "five years".)
    let big = cardHeadline(subject.big);
    const before = big ? String(text || '').slice(0, Math.max(0, String(text || '').toLowerCase().indexOf(big.toLowerCase()))) : '';
    const tens = /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[-\s]$/i.exec(before);
    if (tens && new RegExp('^(?:' + NUMBER_UNITS.slice(1, 10).join('|') + ')\\b', 'i').test(big)) big = tens[1] + '-' + big;
    let headline = figureWithUnit(numbersAsFigures(big), text);
    // A small number with nothing to count is part of a name ("iPhone
    // 4"), and a year in brackets only dates the product: neither is a
    // headline. The sentence itself, large, says more.
    if (/^\d{1,2}$/.test(headline) || (/^(?:19|20)\d\d$/.test(headline) && String(text || '').indexOf('(' + headline + ')') !== -1)) headline = '';
    // The product's name put in front of a fact for context ("iPhone 15
    // Pro Max: Only the Pro Max...") is the card's title already.
    const named = String(subject.title || '').trim();
    let caption = String(subject.caption || '');
    if (named && caption.toLowerCase().indexOf(named.toLowerCase() + ':') === 0) caption = caption.slice(named.length + 1).trim();
    const about = opts && opts.about ? appleName(String(opts.about)) : '';
    return { headline, line: shortCardLine(caption, headline), title: subject.title || about, icon: 'auto', label: plan.label || 'Did you know?' };
  }

  // What "Automatic" will show, in words, for the composer.
  function cardAutoIconName(text) {
    const plan = cardPlan(text);
    if (plan.product) return appleName(plan.product.name) + ' icon';
    const family = iconFamily(plan, text);
    if (family) return family + ' icon';
    return CARD_ICON_NAMES[suggestCardIcon(plan.focus || text)];
  }

  function loadImage(src, cors) {
    return new Promise((resolve) => {
      const img = new Image();
      if (cors) img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function iconImage(shape, colour) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="400" height="400" fill="none" stroke="' + colour + '" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">' +
      shape.replace(/<text /, '<text fill="' + colour + '" stroke="none" ') + '</svg>';
    return loadImage('data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), false);
  }

  // An uploaded icon (a black drawing, sometimes with white parts or on a
  // white ground) redrawn in one colour with nothing behind it, trimmed to
  // the drawing. The darkest parts take the colour in full, white parts
  // clear, and tones between are part see-through. An icon in one tone,
  // even a pale one, keeps its whole shape. null when the picture isn't an
  // icon to recolour: a photo that fills its frame, or one that can't be read.
  function inkIcon(img, colour) {
    const ratio = (img.naturalWidth || img.width || 1) / (img.naturalHeight || img.height || 1);
    const size = 680;
    const w = Math.max(1, Math.round(ratio >= 1 ? size : size * ratio));
    const h = Math.max(1, Math.round(ratio >= 1 ? size / ratio : size));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext('2d');
    c.drawImage(img, 0, 0, w, h);
    let data;
    try { data = c.getImageData(0, 0, w, h); } catch (err) { return null; }
    const px = data.data;
    const tone = (i) => 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    const photo = [0, w - 1, (h - 1) * w, h * w - 1].every((n) => px[n * 4 + 3] > 200 && tone(n * 4) < 225);
    if (photo) return null;
    const counts = new Array(256).fill(0);
    let seen = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128) { counts[Math.round(tone(i))]++; seen++; }
    if (!seen) return null;
    // The darkest and lightest tones that aren't just a few stray pixels.
    const edge = seen * 0.01;
    let dark = 0;
    let light = 255;
    for (let n = 0; dark < 255 && (n += counts[dark]) < edge; dark++);
    for (let n = 0; light > 0 && (n += counts[light]) < edge; light--);
    const flat = light - dark < 40;
    const rgb = [1, 3, 5].map((n) => parseInt(colour.slice(n, n + 2), 16));
    let x0 = w; let y0 = h; let x1 = -1; let y1 = -1;
    for (let i = 0; i < px.length; i += 4) {
      const strength = flat ? 1 : Math.max(0, Math.min(1, (255 - tone(i)) / (255 - dark)));
      px[i] = rgb[0]; px[i + 1] = rgb[1]; px[i + 2] = rgb[2];
      px[i + 3] = Math.round(px[i + 3] * strength);
      if (px[i + 3] > 24) {
        const x = (i / 4) % w;
        const y = (i / 4 - x) / w;
        if (x < x0) x0 = x; if (x > x1) x1 = x;
        if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
    }
    if (x1 < x0) return null;
    c.putImageData(data, 0, 0);
    const out = document.createElement('canvas');
    out.width = x1 - x0 + 1;
    out.height = y1 - y0 + 1;
    out.getContext('2d').drawImage(canvas, -x0, -y0);
    return out;
  }

  // Draws text wrapped to maxWidth in at most maxLines, shrinking the
  // font until it fits: no line wider than maxWidth (a long figure such
  // as "1,000,000" is one word, so it has to shrink rather than wrap) and
  // nothing below maxBottom when given. Returns the y below the last line.
  // keepWhole: for a list, keep shrinking (down to that size) until every
  // typed line fits on one line, before letting any wrap. leading: the
  // line height as a multiple of the font size (1.18 when not given).
  function fitText(ctx, text, x, y, maxWidth, weight, size, minSize, maxLines, maxBottom, keepWhole, leading) {
    const LH = leading || 1.18;
    let lines;
    let s = size;
    // A little extra space between typed lines (list items), so an item
    // that wraps still reads as one.
    let starts = [];
    const gapsBefore = (n) => starts.filter((i) => i > 0 && i < n).length;
    const gapOf = (sz) => Math.round(sz * 0.32);
    const bottomAt = (n, sz) => y + sz + (n - 1) * Math.round(sz * LH) + gapsBefore(n) * gapOf(sz) + Math.round(sz * 0.3);
    for (;;) {
      ctx.font = weight + ' ' + s + 'px ' + FONT;
      lines = wrapLines(ctx, text, maxWidth);
      starts = lines.starts || [];
      const widest = lines.reduce((w, l) => Math.max(w, ctx.measureText(l).width), 0);
      const whole = !keepWhole || s <= keepWhole || lines.length === starts.length;
      const fits = whole && lines.length <= maxLines && widest <= maxWidth && (!maxBottom || bottomAt(lines.length, s) <= maxBottom);
      if (fits || s <= minSize) break;
      s -= 2;
    }
    // Still too tall at the smallest size: fewer lines, with the cut shown.
    let allowed = maxLines;
    if (maxBottom) while (allowed > 1 && bottomAt(allowed, s) > maxBottom) allowed -= 1;
    if (lines.length > allowed) {
      fitText.cut = true;
      lines = lines.slice(0, allowed);
      // Show the cut, rather than ending mid-sentence as if complete.
      let last = lines[allowed - 1];
      while (last && ctx.measureText(last + '\u2026').width > maxWidth) last = last.replace(/\s*\S+$/, '');
      lines[allowed - 1] = (last || '') + '\u2026';
    }
    const lh = Math.round(s * LH);
    // maxWidth here squeezes a word that is still too wide at the
    // smallest size, rather than letting it run off the card.
    lines.forEach((line, i) => ctx.fillText(line, x, y + s + i * lh + gapsBefore(i + 1) * gapOf(s), maxWidth));
    return bottomAt(lines.length, s);
  }

  // --- The card's main text with formatting: **bold**, _italic_, and
  // lines starting "• " as a bulleted list (a wrapped line hangs under the
  // words, not the bullet). Text with none of these is drawn by fitText
  // exactly as before. With bold in it, the rest is set a little lighter
  // so the bold stands out. Same arguments as fitText, less the weight. ---
  const CARD_BOLD_RE = /\*\*[^*\n]+\*\*/;
  const CARD_ITALIC_RE = /(^|[^\w])_([^_\n]+)_(?!\w)/;
  const CARD_BULLET_RE = /^\s*•\s+/;
  function hasCardMarks(text) {
    const t = String(text || '');
    return CARD_BOLD_RE.test(t) || CARD_ITALIC_RE.test(t) || /^\s*•\s/m.test(t);
  }
  function stripCardMarks(text) {
    return String(text || '').replace(/\*\*([^*\n]+)\*\*/g, '$1').replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1$2');
  }
  // One paragraph as runs of text: [{ text, bold, italic }].
  function cardRuns(para) {
    const runs = [];
    String(para).split(/(\*\*[^*\n]+\*\*)/).forEach((part, i) => {
      const bold = i % 2 === 1;
      const inner = bold ? part.slice(2, -2) : part;
      const re = new RegExp(CARD_ITALIC_RE.source, 'g');
      let last = 0;
      let m;
      while ((m = re.exec(inner))) {
        const start = m.index + m[1].length;
        if (start > last) runs.push({ text: inner.slice(last, start), bold, italic: false });
        runs.push({ text: m[2], bold, italic: true });
        last = re.lastIndex;
      }
      if (last < inner.length) runs.push({ text: inner.slice(last), bold, italic: false });
    });
    return runs.filter((r) => r.text);
  }
  // Runs as words, each a list of pieces (a word can change style
  // part-way, e.g. bold with a plain comma after it).
  function cardWords(runs) {
    const words = [];
    let cur = [];
    runs.forEach((r) => {
      r.text.split(/([ \t]+)/).forEach((piece, j) => {
        if (j % 2 === 1) { if (cur.length) words.push(cur); cur = []; return; }
        if (piece) cur.push({ text: piece, bold: r.bold, italic: r.italic });
      });
    });
    if (cur.length) words.push(cur);
    return words;
  }
  function fitRichText(ctx, text, x, y, maxWidth, size, minSize, maxLines, maxBottom, keepWhole, leading) {
    const LH = leading || 1.18;
    const base = CARD_BOLD_RE.test(text) ? '500' : '700';
    const fontOf = (seg, sz) => (seg.italic ? 'italic ' : '') + (seg.bold ? '800' : base) + ' ' + sz + 'px ' + FONT;
    const paras = String(text || '').split('\n').filter((p) => p.trim()).map((p) => ({
      bullet: CARD_BULLET_RE.test(p),
      words: cardWords(cardRuns(p.replace(CARD_BULLET_RE, '').trim())),
    }));
    const widthOf = (word, sz) => word.reduce((t, seg) => { ctx.font = fontOf(seg, sz); return t + ctx.measureText(seg.text).width; }, 0);
    const gapOf = (sz) => Math.round(sz * 0.32);
    const bottomAt = (n, sz, starts) => y + sz + (n - 1) * Math.round(sz * LH) + starts.filter((i) => i > 0 && i < n).length * gapOf(sz) + Math.round(sz * 0.3);
    let space = 0;
    const layout = (sz) => {
      ctx.font = base + ' ' + sz + 'px ' + FONT;
      space = ctx.measureText(' ').width;
      const indent = ctx.measureText('•').width + space * 1.8;
      const out = [];
      out.starts = [];
      out.widest = 0;
      paras.forEach((p) => {
        out.starts.push(out.length);
        const ind = p.bullet ? indent : 0;
        let line = [];
        let lw = 0;
        let first = true;
        const flush = () => {
          out.push({ words: line, width: lw, ind, bullet: p.bullet && first });
          out.widest = Math.max(out.widest, lw + ind);
          first = false;
          line = [];
          lw = 0;
        };
        p.words.forEach((w) => {
          const ww = widthOf(w, sz);
          if (line.length && lw + space + ww > maxWidth - ind) flush();
          lw = line.length ? lw + space + ww : ww;
          line.push({ pieces: w, width: ww });
        });
        if (line.length) flush();
      });
      return out;
    };
    let s = size;
    let lines;
    for (;;) {
      lines = layout(s);
      const whole = !keepWhole || s <= keepWhole || lines.length === lines.starts.length;
      const fits = whole && lines.length <= maxLines && lines.widest <= maxWidth && (!maxBottom || bottomAt(lines.length, s, lines.starts) <= maxBottom);
      if (fits || s <= minSize) break;
      s -= 2;
    }
    const starts = lines.starts;
    let allowed = maxLines;
    if (maxBottom) while (allowed > 1 && bottomAt(allowed, s, starts) > maxBottom) allowed -= 1;
    if (lines.length > allowed) {
      // Too long even at the smallest size: cut, with the cut shown.
      fitText.cut = true;
      lines = lines.slice(0, allowed);
      const last = lines[allowed - 1];
      const dots = { text: '…', bold: false, italic: false };
      ctx.font = fontOf(dots, s);
      const dw = ctx.measureText(dots.text).width;
      while (last.words.length > 1 && last.ind + last.width + dw > maxWidth) {
        const dropped = last.words.pop();
        last.width -= dropped.width + space;
      }
      const end = last.words[last.words.length - 1];
      if (end) { end.pieces = end.pieces.concat([dots]); end.width += dw; last.width += dw; }
    }
    const lh = Math.round(s * LH);
    const textColour = ctx.fillStyle;
    lines.forEach((line, i) => {
      const ly = y + s + i * lh + starts.filter((k) => k > 0 && k <= i).length * gapOf(s);
      if (line.bullet) {
        ctx.font = '800 ' + s + 'px ' + FONT;
        ctx.fillStyle = '#ffd59a';
        ctx.fillText('•', x, ly);
        ctx.fillStyle = textColour;
      }
      let px = x + line.ind;
      line.words.forEach((word, k) => {
        if (k) px += space;
        word.pieces.forEach((seg) => {
          ctx.font = fontOf(seg, s);
          ctx.fillText(seg.text, px, ly);
          px += ctx.measureText(seg.text).width;
        });
      });
    });
    return bottomAt(lines.length, s, starts);
  }

  // --- A product's video, from its one video_url: an uploaded file plays
  // in a <video>; a YouTube or Vimeo link plays in that site's player; any
  // other link becomes a "Watch on ..." link. public/app.js keeps a copy
  // (videoInfoJS) for the live page refresh. ---
  // Whose video it is, said under it on the product page. Chosen in
  // admin and kept on the end of the video's own address ("#as=official"),
  // which players ignore, so it needs no place of its own in the database.
  const VIDEO_KINDS = {
    official: { label: 'Official Apple video', note: 'From Apple\u2019s own channel' },
    apple: { label: 'Original Apple video', note: 'Made by Apple, from an archive copy' },
    independent: { label: 'Independent video', note: 'Not made by Apple' },
  };
  function videoKind(url) {
    const m = /#(?:[^#]*&)?as=(official|apple|independent)(?:&|$)/.exec(String(url || ''));
    return m ? m[1] : '';
  }
  // The address without the mark, and with one put on.
  function videoPlain(url) {
    return String(url || '').replace(/([#&])as=(?:official|apple|independent)(&|$)/, (all, a, b) => (a === '#' && b ? '#' : '')).replace(/#$/, '');
  }
  function videoWithKind(url, kind) {
    const plain = videoPlain(url);
    if (!plain || !VIDEO_KINDS[kind]) return plain;
    return plain + (plain.indexOf('#') === -1 ? '#' : '&') + 'as=' + kind;
  }
  // The label under a video: '' when nobody has said whose it is.
  function videoLabelHtml(url) {
    const kind = videoKind(url);
    if (!kind) return '';
    const k = VIDEO_KINDS[kind];
    return '<p class="video-label video-label--' + kind + '"><span class="video-label-pill">' + (kind === 'independent' ? '' : '\u2713 ') + k.label + '</span><span class="video-label-note">' + k.note + '</span></p>';
  }

  // --- A product's press release link. Most are Apple's own, in Apple
  // Newsroom. An older product often has only an archive copy of Apple's
  // release, or someone else's coverage (TechRadar, say), and the page
  // must not pass those off as Apple Newsroom. Which it is is chosen in
  // admin and rides on the link the way a video's does ("#as=official");
  // unmarked, the site it points to decides. public/app.js keeps a copy
  // (pressRowJS) for the live page refresh. ---
  const PRESS_SITES = {
    'techradar.com': 'TechRadar', 'macrumors.com': 'MacRumors', '9to5mac.com': '9to5Mac', 'theverge.com': 'The Verge',
    'appleinsider.com': 'AppleInsider', 'bloomberg.com': 'Bloomberg', 'macworld.com': 'Macworld', 'engadget.com': 'Engadget', 'cnet.com': 'CNET',
    'wired.com': 'Wired', 'arstechnica.com': 'Ars Technica', 'techcrunch.com': 'TechCrunch', 'bbc.co.uk': 'BBC', 'bbc.com': 'BBC',
    'theguardian.com': 'The Guardian', 'nytimes.com': 'The New York Times', 'wikipedia.org': 'Wikipedia', 'everymac.com': 'EveryMac',
    'lowendmac.com': 'Low End Mac', 'archive.org': 'the Internet Archive', 'tech-insider.org': 'Tech Insider', 'apple.com': 'Apple',
    'cultofmac.com': 'Cult of Mac', 'macstories.net': 'MacStories', 'sixcolors.com': 'Six Colors', 'daringfireball.net': 'Daring Fireball',
    'macobserver.com': 'The Mac Observer', 'idownloadblog.com': 'iDownloadBlog', 'tomsguide.com': 'Tom\u2019s Guide', 'zdnet.com': 'ZDNET',
    'theregister.com': 'The Register', 'gizmodo.com': 'Gizmodo', 'pcmag.com': 'PCMag', 'ifixit.com': 'iFixit',
    'theinformation.com': 'The Information', 'reuters.com': 'Reuters', 'cnbc.com': 'CNBC', 'ft.com': 'the Financial Times',
    'wsj.com': 'The Wall Street Journal', 'nikkei.com': 'Nikkei Asia', 'axios.com': 'Axios',
  };
  // "www.techradar.com" -> "TechRadar"; a site not listed keeps its address.
  function linkSite(url) {
    let host = '';
    try { host = new URL(videoPlain(String(url || '').trim())).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { return ''; }
    const known = Object.keys(PRESS_SITES).filter((d) => host === d || host.slice(-d.length - 1) === '.' + d)[0];
    return known ? PRESS_SITES[known] : host;
  }
  // The kind a link has been given, or the one its site suggests:
  // apple.com is Apple's own, a known archive holds a copy of Apple's
  // release, and anywhere else is someone else's coverage.
  function pressKind(url) {
    const marked = videoKind(url);
    if (marked) return marked;
    let host = '';
    try { host = new URL(String(url || '').trim()).hostname.toLowerCase(); } catch (e) { return ''; }
    if (/(^|\.)apple\.com$/.test(host)) return 'official';
    if (/(^|\.)(archive\.org|tech-insider\.org)$/.test(host)) return 'apple';
    return 'independent';
  }
  // The row on the product page: { label, html }, or null for no link.
  function pressRow(url) {
    const href = videoPlain(String(url || '').trim());
    const kind = pressKind(url);
    if (!/^https?:\/\//i.test(href) || !kind) return null;
    const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const link = (words) => '<a href="' + esc(href) + '" target="_blank" rel="noopener">' + esc(words) + '&nbsp;&#8599;</a>';
    const site = linkSite(href);
    const ownSite = site === 'Apple';
    if (kind === 'official') return { label: 'Press release', short: 'Press release', html: link(ownSite ? 'Apple Newsroom' : 'Apple press release') };
    if (kind === 'apple') return { label: 'Press release', short: 'Press release', html: link('Apple press release') + (ownSite ? '' : ' <span class="source-tag source-tag--apple">Archive copy' + (site ? ' on ' + esc(site) : '') + '</span>') };
    return { label: 'Press release', short: site ? 'Coverage on ' + site : 'Press coverage', html: link(site ? 'Coverage on ' + site : 'Read the coverage') + ' <span class="source-tag source-tag--independent">Not from Apple</span>' };
  }

  function videoInfo(url) {
    const u = videoPlain(String(url || '').trim());
    if (!/^https?:\/\//i.test(u)) return null;
    let m = u.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
    if (m) {
      const start = u.match(/[?&#](?:t|start)=(\d+)s?(?:[&#]|$)/);
      return { kind: 'embed', host: 'YouTube', vertical: /\/shorts\//i.test(u), src: 'https://www.youtube-nocookie.com/embed/' + m[1] + (start ? '?start=' + start[1] : '') };
    }
    m = u.match(/vimeo\.com\/(?:video\/)?(\d{6,})/i);
    if (m) return { kind: 'embed', host: 'Vimeo', vertical: false, src: 'https://player.vimeo.com/video/' + m[1] };
    if (/\.(mp4|m4v|mov|webm|ogv)(?:[?#]|$)/i.test(u) || /\/storage\/v1\/object\/public\//.test(u)) return { kind: 'file', src: u };
    let host = '';
    try { host = new URL(u).hostname.replace(/^www\./i, ''); } catch (e) { return null; }
    return { kind: 'link', host, src: u };
  }

  // --- Sharing someone else's article on X: its headline, credit to the
  // site (its X account when the page names one), and the article's own
  // link, so X shows the article's preview. ---
  function articlePostText(info, opts) {
    const site = String((info && info.site) || '').trim();
    let title = String((info && info.title) || '').replace(/\s+/g, ' ').trim();
    // A page title often ends " - MacRumors" or " | 9to5Mac".
    if (site) {
      const safe = site.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      title = title.replace(new RegExp('\\s*[|\\-\u2013\u2014:\u00b7]\\s*' + safe + '\\s*$', 'i'), '');
    }
    const handle = String((info && info.via) || '').replace(/^@/, '').trim();
    const credit = /^[A-Za-z0-9_]{1,15}$/.test(handle) ? 'via @' + handle : site ? 'via ' + site : '';
    // opts.angle: this site's own figure for the product the story is
    // about (articleAngle), as a paragraph of its own between the headline
    // and the credit. Its second sentence goes first if the post is too
    // long (opts.fits says whether a wording fits), then all of it.
    // opts.context: failing that, a line on what the story says, from the
    // article's own summary (articleContext), shortened the same way.
    const o = opts || {};
    const build = (a) => [title, a, credit].filter(Boolean).join('\n\n');
    const fits = o.fits || (() => true);
    const firstOf = (t) => (t.match(/^.*?[.!?](?=\s|$)/) || [t])[0];
    const lines = [o.angle && o.angle.text ? String(o.angle.text) : '', articleContext(o.context, title)].filter(Boolean);
    for (let i = 0; i < lines.length; i++) {
      if (fits(build(lines[i]))) return build(lines[i]);
      const first = firstOf(lines[i]);
      if (first !== lines[i] && fits(build(first))) return build(first);
    }
    return [title, credit].filter(Boolean).join(' ');
  }

  // A headline worked out from an article's own link, for a site that
  // can't be read: ".../iphone-duo-passes-million-fold-milestone" ->
  // "iPhone Duo passes million fold milestone". Apple's names are spelt
  // its way. '' when the link has no words to go on (an id, a short code).
  function headlineFromLink(url, products) {
    let parts = [];
    try { parts = new URL(String(url || '').trim()).pathname.split('/').filter(Boolean); } catch (e) { return ''; }
    let slug = '';
    for (let i = parts.length - 1; i >= 0 && !slug; i--) {
      let part = parts[i];
      try { part = decodeURIComponent(part); } catch (e) { /* as it is */ }
      part = part.replace(/\.(?:html?|php|aspx?)$/i, '');
      if ((part.match(/[a-z]{2,}/gi) || []).length >= 4 && /[-_]/.test(part)) slug = part;
    }
    if (!slug) return '';
    // An id at either end ("12345-story-words", "story-words-a1b2c3d4").
    const words = slug.split(/[-_]+/).filter(Boolean);
    while (words.length && /^\d{4,}$/.test(words[0])) words.shift();
    while (words.length && (/^\d{4,}$/.test(words[words.length - 1]) || /^(?=.*\d)[a-z0-9]{8,}$/i.test(words[words.length - 1]))) words.pop();
    if (words.length < 4) return '';
    let text = appleName(words.join(' ').toLowerCase());
    tagLines(products).forEach((line) => {
      text = text.replace(new RegExp('(?<![\\w])' + line.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+') + '(s?)(?![\\w])', 'gi'), line.name + '$1');
    });
    // A link has no full stops or capitals: "ios 27 3" is iOS 27.3, and
    // the commonest initials and chip names get theirs back.
    text = text.replace(/\b((?:iOS|iPadOS|macOS|watchOS|tvOS|visionOS) \d{1,2}) (\d)\b/g, '$1.$2')
      .replace(/\b(?:oled|lcd|usb|wwdc|ceo|eu|uk|ai|ar|vr|ssd|ram|nfc|uwb|5g)\b/g, (m) => m.toUpperCase())
      .replace(/\b([ma])(\d{1,2})\b/g, (m, letter, n) => letter.toUpperCase() + n)
      .replace(/\besim\b/g, 'eSIM');
    // A first word that is all lower case takes a capital ("iPhone" doesn't).
    return /^[a-z]+\b/.test(text) ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  }

  // One or two sentences of an article's own summary, as a line of
  // context under its headline: whole sentences only, none that merely
  // repeats the headline or teases ("Here's what's new"), 190 characters
  // at most. '' when the summary has nothing of the kind.
  function articleContext(description, title) {
    let text = String(description || '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    // A summary cut short by the site ends "..." mid-sentence.
    const cut = /(?:\.\.\.|\u2026)\s*$/.test(text);
    text = text.replace(/\s*(?:\.\.\.|\u2026)\s*$/, '');
    // (A full stop inside a figure, "iOS 27.3", ends nothing.)
    const sentences = text.match(/(?:[^.!?]|[.!?](?!\s|$))+(?:[.!?]+(?=\s|$)|$)/g) || [];
    const words = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const head = words(title);
    const out = [];
    for (let i = 0; i < sentences.length; i++) {
      const one = sentences[i].trim();
      const whole = /[.!?]$/.test(one);
      // The last, unfinished sentence of a cut summary is left out when
      // there is a finished one before it.
      if (!whole && cut && (out.length || i < sentences.length - 1 || sentences.length > 1)) continue;
      if (/^(?:here(?:\u2019|')s|here is|here are|read on|read more|find out|learn more|click|check out|watch|subscribe|follow)\b/i.test(one)) continue;
      const w = words(one);
      if (!w || w.split(' ').length < 4) continue;
      if (head && (w === head || head.indexOf(w) !== -1 || w.indexOf(head) === 0 && w.length < head.length + 12)) continue;
      const next = out.concat(whole ? one : one + '\u2026').join(' ');
      if (next.length > 190) {
        if (out.length) break;
        // One long sentence: cut at a word, and show the cut.
        let short = one.slice(0, 186).replace(/\s+\S*$/, '').replace(/[,;:\u2013\u2014-]+$/, '');
        out.push(short + '\u2026');
        break;
      }
      out.push(whole ? one : one + '\u2026');
      if (out.length === 2) break;
    }
    return out.join(' ');
  }

  // What this site can add to someone else's story: its own figure for
  // the product line the headline names ("It's been 1,409 days since
  // Apple last updated the HomePod"). { text, figure, meaning, family,
  // product } or null when the headline names no line the site tracks.
  function lineNamedIn(text, products) {
    const hay = ' ' + String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
    const spaced = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    let best = '';
    (products || []).forEach((p) => {
      const c = p && p.category ? spaced(p.category) : '';
      if (c.length > 2 && !/\/|^other$|^accessories$|^displays$/i.test(String(p.category).trim()) && hay.indexOf(' ' + c + ' ') !== -1 && c.length > spaced(best).length) best = p.category;
    });
    if (best) return best;
    const product = productNamed(text, products);
    return product && product.category ? product.category : '';
  }
  // A headline about a whole family ("new Macs next year") names no one
  // line, so its figure is the line of that family waiting longest.
  const UMBRELLAS = [
    { re: /\bmacbooks?\b/i, name: 'MacBook', plural: 'MacBooks', lines: /^macbook\b/i },
    { re: /\bmacs?\b/i, name: 'Mac', plural: 'Macs', lines: /^(?:mac|macbook|imac)\b/i },
    { re: /\bipads?\b/i, name: 'iPad', plural: 'iPads', lines: /^ipad\b/i },
    { re: /\biphones?\b/i, name: 'iPhone', plural: 'iPhones', lines: /^iphone\b/i },
    { re: /\bapple watch(?:es)?\b/i, name: 'Apple Watch', plural: 'Apple Watches', lines: /^apple watch\b/i },
    { re: /\bairpods\b/i, name: 'AirPods', plural: 'AirPods', lines: /^airpods\b/i },
  ];
  function familyAngle(title, products, today) {
    const group = UMBRELLAS.find((u) => u.re.test(String(title || '')));
    if (!group) return null;
    const seen = {};
    const ideas = [];
    (products || []).forEach((p) => {
      const c = p && p.category ? String(p.category).trim() : '';
      if (!c || seen[c] || !group.lines.test(c)) return;
      seen[c] = true;
      const idea = xReplyIdea(c, products, today);
      if (idea && idea.days > 21) ideas.push(idea);
    });
    if (ideas.length < 2) return null;
    ideas.sort((a, b) => b.days - a.days);
    const most = ideas[0];
    const least = ideas[ideas.length - 1];
    const n = (x) => x.toLocaleString('en-GB');
    return {
      text: 'Of Apple\u2019s current ' + group.plural + ', the ' + most.family + ' has waited longest for an update: ' + n(most.days) + ' days. ' +
        'The most recently updated is the ' + least.family + ', ' + n(least.days) + ' days ago.',
      figure: most.figure,
      meaning: 'the ' + most.family + '\u2019s wait, longest of any ' + group.name,
      family: most.family,
      product: most.product,
    };
  }
  function articleAngle(title, products, today) {
    const family = lineNamedIn(title, products);
    const idea = family ? xReplyIdea(family, products, today) : null;
    return idea ? { text: idea.text, figure: idea.figure, meaning: idea.meaning, family: idea.family, product: idea.product } : familyAngle(title, products, today);
  }

  // --- The card styles. Every one is made from the site's own palette:
  // its blues, white, and the yellow and orange of its setting sun. Two
  // layouts: 'sky' (the words over a wide sky with a horizon, as on the
  // site's answer tiles) and 'tile' (a large icon beside the words).
  //   sunset:    a deep blue evening, the sun half set. Facts, anything else.
  //   sunshine:  the sun's own yellow with navy words. Facts, taking turns.
  //   deep:      deep blue, the logo's sun behind the words. Facts too.
  //   night:     navy, a crescent moon and stars. "On this day": history.
  //   ember:     the sun far along its dotted arc. "Still waiting".
  //   dawn:      a pale morning sky, the sun coming up. "Coming soon".
  //   dusk:      the last sliver of sun. Discontinued, end of a line.
  //   paper:     pale blue squared paper. "By the numbers".
  // text: main text; accent: the big headline; soft: small print; ink: the
  // icon, drawn straight onto the card, white on a dark one and black on a
  // light one; pill and pillText: the heading; shadow: drop shadow under
  // text (none on light cards).
  const CARD_STYLES = {
    sunset: { name: 'Sunset', layout: 'sky', bg: [[0, '#0f2c48'], [0.55, '#1f5c8f'], [1, '#4f8fc0']], text: '#ffffff', accent: '#ffd166', soft: 'rgba(255, 255, 255, 0.86)', ink: '#ffffff', pill: '#ffd166', pillText: '#0f2c48', shadow: 'rgba(8, 24, 42, 0.45)', motif: 'sunset' },
    sunshine: { name: 'Sunshine', layout: 'tile', bg: [[0, '#ffdc85'], [0.5, '#ffd166'], [1, '#f5b942']], text: '#0f2c48', accent: '#16446d', soft: 'rgba(15, 44, 72, 0.85)', ink: '#000000', pill: '#0f2c48', pillText: '#ffffff', shadow: null, motif: 'beams' },
    deep: { name: 'Deep blue', layout: 'tile', bg: [[0, '#1f5c8f'], [0.6, '#16446d'], [1, '#0f2c48']], text: '#ffffff', accent: '#ffd166', soft: 'rgba(255, 255, 255, 0.86)', ink: '#ffffff', pill: 'rgba(255, 255, 255, 0.16)', pillText: '#ffffff', shadow: 'rgba(8, 24, 42, 0.4)', motif: 'stripes' },
    night: { name: 'Night', layout: 'sky', bg: [[0, '#081a2e'], [0.6, '#0f2c48'], [1, '#1f5c8f']], text: '#ffffff', accent: '#ffd166', soft: 'rgba(255, 255, 255, 0.84)', ink: '#ffffff', pill: 'rgba(255, 255, 255, 0.16)', pillText: '#ffffff', shadow: 'rgba(4, 14, 26, 0.5)', motif: 'night' },
    ember: { name: 'Long wait', layout: 'sky', bg: [[0, '#16446d'], [0.6, '#1f5c8f'], [1, '#3f80b3']], text: '#ffffff', accent: '#ffd166', soft: 'rgba(255, 255, 255, 0.86)', ink: '#ffffff', pill: '#e8752c', pillText: '#ffffff', shadow: 'rgba(8, 24, 42, 0.42)', motif: 'arc' },
    dawn: { name: 'Daybreak', layout: 'sky', bg: [[0, '#cfe5f6'], [0.6, '#eef5fb'], [1, '#fff1cf']], text: '#0f2c48', accent: '#1f5c8f', soft: 'rgba(255, 255, 255, 0.86)', ink: '#000000', pill: '#1f5c8f', pillText: '#ffffff', shadow: null, motif: 'dawn' },
    dusk: { name: 'Last light', layout: 'sky', bg: [[0, '#0b2138'], [0.7, '#16446d'], [1, '#8a5a3c']], text: '#ffffff', accent: '#f5b942', soft: 'rgba(255, 255, 255, 0.82)', ink: '#ffffff', pill: '#566573', pillText: '#ffffff', shadow: 'rgba(4, 14, 26, 0.5)', motif: 'dusk' },
    paper: { name: 'Blueprint', layout: 'tile', bg: [[0, '#f6fafd'], [1, '#dcebf7']], text: '#0f2c48', accent: '#1f5c8f', soft: 'rgba(15, 44, 72, 0.78)', ink: '#000000', pill: '#16446d', pillText: '#ffffff', shadow: null, motif: 'grid' },
  };
  // The style a card's heading asks for. Facts take turns between three,
  // so a run of them doesn't look like one picture over and over: which
  // one is worked out from the card's own words, so a card keeps its look.
  const FACT_STYLES = ['sunset', 'sunshine', 'deep'];
  function cardStyleFor(label, fields) {
    const l = String(label || '').toLowerCase();
    if (/on this day|today in|this day in|anniversar/.test(l)) return 'night';
    if (/still waiting|waiting|overdue|days since|no update/.test(l)) return 'ember';
    if (/coming soon|just launched|new today|out now|launch day|pre-?order|arriv/.test(l)) return 'dawn';
    if (/discontinued|end of the line|farewell|goodbye|retired|rip\b/.test(l)) return 'dusk';
    if (/by the numbers|in numbers|numbers|league|ranking|top \d/.test(l)) return 'paper';
    if (/did you know/.test(l) && fields) {
      const words = String(fields.title || '') + String(fields.headline || '') + String(fields.line || '');
      let n = 0;
      for (let i = 0; i < words.length; i++) n = (n * 31 + words.charCodeAt(i)) % 100003;
      return FACT_STYLES[n % FACT_STYLES.length];
    }
    return 'sunset';
  }
  // fields.style names one, or is 'auto' (or missing) for the heading's own.
  function cardStyle(label, fields) {
    const picked = fields && fields.style && CARD_STYLES[fields.style] ? fields.style : cardStyleFor(label, fields);
    return Object.assign({ id: picked }, CARD_STYLES[picked]);
  }

  // The sky cards' horizon, and the dark ground under it that carries the
  // logo and address.
  const SKY_LINE = 556;
  // The logo's sun, whole. With `line`, only what is above that height
  // shows: a sun that is setting (or rising) behind the horizon.
  // flat: one colour instead of the sun's own, for a faint one behind words.
  function drawSun(ctx, cx, cy, R, line, flat) {
    const top = cy - R;
    const bottom = line === undefined || line === null ? cy + R : Math.min(cy + R, line);
    ctx.save();
    ctx.beginPath();
    ctx.rect(cx - R, top, R * 2, bottom - top);
    ctx.clip();
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    [[0, '#ffd166'], [0.5, '#f29a3b'], [1, '#e8752c']].forEach(([stop, colour]) => g.addColorStop(stop, colour));
    ctx.fillStyle = flat || g;
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  function drawGlow(ctx, x, y, r, rgb, strength) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(' + rgb + ', ' + strength + ')');
    g.addColorStop(1, 'rgba(' + rgb + ', 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // The ground, with the light on it under the sun or moon.
  function drawGround(ctx, W, H, x, width, rgb) {
    ctx.fillStyle = '#0b2138';
    ctx.fillRect(0, SKY_LINE, W, H - SKY_LINE);
    if (!width) return;
    ctx.lineCap = 'round';
    ctx.lineWidth = 7;
    [[1, 0.95], [0.66, 0.65], [0.36, 0.38]].forEach(([part, alpha], i) => {
      ctx.strokeStyle = 'rgba(' + rgb + ', ' + alpha + ')';
      ctx.beginPath();
      ctx.moveTo(x - width * part / 2, SKY_LINE + 26 + i * 24);
      ctx.lineTo(x + width * part / 2, SKY_LINE + 26 + i * 24);
      ctx.stroke();
    });
  }
  // What sets each style apart, drawn behind the words. On a sky card
  // the scene keeps to the right (x from about 880), clear of them.
  function drawCardMotif(ctx, style, W, H) {
    ctx.save();
    const X = 1010;
    if (style.motif === 'sunset') {
      drawGlow(ctx, X, SKY_LINE, 430, '255, 209, 102', 0.55);
      drawSun(ctx, X, SKY_LINE, 132, SKY_LINE);
      drawGround(ctx, W, H, X, 230, '242, 154, 59');
    } else if (style.motif === 'dawn') {
      drawGlow(ctx, X, SKY_LINE, 420, '255, 209, 102', 0.75);
      ctx.strokeStyle = 'rgba(245, 185, 66, 0.4)';
      ctx.lineWidth = 3;
      [190, 250, 320].forEach((r) => { ctx.beginPath(); ctx.arc(X, SKY_LINE, r, Math.PI, Math.PI * 2); ctx.stroke(); });
      drawSun(ctx, X, SKY_LINE - 20, 126, SKY_LINE);
      drawGround(ctx, W, H, X, 230, '255, 209, 102');
    } else if (style.motif === 'dusk') {
      drawGlow(ctx, X, SKY_LINE, 460, '232, 117, 44', 0.55);
      drawSun(ctx, X, SKY_LINE + 82, 138, SKY_LINE);
      drawGround(ctx, W, H, X, 170, '232, 117, 44');
    } else if (style.motif === 'night') {
      // Stars, fixed so the same card always looks the same.
      const spots = [[0.74, 0.1, 3], [0.8, 0.42, 2.2], [0.9, 0.08, 3.2], [0.96, 0.32, 2], [0.76, 0.6, 1.8], [0.97, 0.66, 2.6], [0.6, 0.06, 2], [0.45, 0.09, 1.6], [0.7, 0.75, 2], [0.93, 0.76, 1.6], [0.35, 0.05, 1.8], [0.985, 0.14, 1.6]];
      spots.forEach(([x, y, r]) => { ctx.beginPath(); ctx.arc(W * x, H * y, r, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255, 255, 255, ' + (0.4 + r / 8) + ')'; ctx.fill(); });
      const my = 420;
      drawGlow(ctx, X, my, 260, '255, 233, 178', 0.3);
      // A crescent: the moon's disc less a second one set over its side.
      const moon = document.createElement('canvas');
      moon.width = 220; moon.height = 220;
      const m = moon.getContext('2d');
      const g = m.createLinearGradient(0, 20, 0, 200);
      g.addColorStop(0, '#fff3d0'); g.addColorStop(1, '#ffd166');
      m.fillStyle = g;
      m.beginPath(); m.arc(110, 110, 86, 0, Math.PI * 2); m.fill();
      m.globalCompositeOperation = 'destination-out';
      m.beginPath(); m.arc(148, 88, 74, 0, Math.PI * 2); m.fill();
      ctx.drawImage(moon, X - 110, my - 110);
      drawGround(ctx, W, H, X, 150, '255, 233, 178');
    } else if (style.motif === 'arc') {
      // The sun's dotted path from the last release, as on the site's
      // answer tiles, with the sun well past the top of it.
      const cx = 1012;
      const rx = 132;
      const ry = 210;
      ctx.setLineDash([3, 17]);
      ctx.lineCap = 'round';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.beginPath(); ctx.ellipse(cx, SKY_LINE, rx, ry, 0, Math.PI, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      const at = -0.62;
      const sx = cx + Math.cos(at) * rx;
      const sy = SKY_LINE + Math.sin(at) * ry;
      drawGlow(ctx, sx, sy, 190, '255, 209, 102', 0.55);
      drawSun(ctx, sx, sy, 56);
      drawGround(ctx, W, H, 0, 0, '');
      [[cx - rx, '#ffffff'], [cx + rx, '#ffd166']].forEach(([x, colour]) => { ctx.beginPath(); ctx.arc(x, SKY_LINE, 12, 0, Math.PI * 2); ctx.fillStyle = '#0b2138'; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = colour; ctx.stroke(); });
    } else if (style.motif === 'stripes') {
      drawSun(ctx, W - 80, H - 10, 330, H + 10, 'rgba(255, 255, 255, 0.07)');
    } else if (style.motif === 'beams') {
      // Beams spreading from the bottom corner.
      ctx.fillStyle = 'rgba(255, 255, 255, 0.2)';
      for (let i = 0; i < 7; i++) {
        const a = Math.PI + 0.06 + i * 0.235;
        ctx.beginPath(); ctx.moveTo(W + 20, H + 20);
        ctx.lineTo(W + 20 + Math.cos(a) * 1700, H + 20 + Math.sin(a) * 1700);
        ctx.lineTo(W + 20 + Math.cos(a + 0.115) * 1700, H + 20 + Math.sin(a + 0.115) * 1700);
        ctx.closePath(); ctx.fill();
      }
    } else if (style.motif === 'grid') {
      ctx.fillStyle = 'rgba(31, 92, 143, 0.09)';
      for (let x = 40; x < W; x += 40) ctx.fillRect(x, 0, x % 200 === 0 ? 3 : 1, H);
      for (let y = 40; y < H; y += 40) ctx.fillRect(0, y, W, y % 200 === 0 ? 3 : 1);
    }
    ctx.restore();
  }
  // The heading, in a rounded pill. Returns its right-hand edge.
  function drawCardPill(ctx, style, label, x, y, maxWidth) {
    const words = String(label || '').trim();
    if (!words) return x;
    ctx.save();
    ctx.shadowColor = 'transparent';
    let size = 28;
    do { ctx.font = '700 ' + size + 'px ' + FONT; if (ctx.measureText(words).width + 48 <= maxWidth) break; size -= 2; } while (size > 18);
    const w = Math.min(maxWidth, ctx.measureText(words).width + 48);
    roundedRect(ctx, x, y, w, 52, 26);
    ctx.fillStyle = style.pill;
    ctx.fill();
    ctx.fillStyle = style.pillText;
    ctx.textBaseline = 'middle';
    ctx.fillText(words, x + 24, y + 27, w - 48);
    ctx.restore();
    return x + w;
  }

  // --- The news card: for someone else's story. A photo (the article's
  // own picture) fills the left of the card; beside it, the headline,
  // then this site's figure for the product in a box of its own, and the
  // source at the foot. With no photo the words take the whole card.
  // The photo itself is kept here by key (setCardPhoto), so the card's
  // fields stay small enough to compare and to hash: { layout: 'news',
  // photoKey, line (the headline), headline (the figure and what it
  // counts: "1,409 days since the last HomePod update"), source }.
  const cardPhotos = {};
  // cutout: its background has been removed, so it stands on the card by
  // itself, with no frame.
  const cardCutouts = {};
  function setCardPhoto(key, src, cutout) {
    if (!key) return;
    if (src) cardPhotos[key] = src; else delete cardPhotos[key];
    if (src && cutout) cardCutouts[key] = true; else delete cardCutouts[key];
  }
  async function drawNewsCanvas(label, fields) {
    const W = 1200;
    const H = 675;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const style = cardStyle(label, fields);
    const dark = !!style.shadow;
    const src = fields.photoKey ? cardPhotos[fields.photoKey] : '';
    const photo = src ? await loadImage(src, false) : null;
    const headline = stripCardMarks(String(fields.line || '').trim());
    const stat = String(fields.headline || '').replace(/\s+/g, ' ').trim();
    const source = String(fields.source || '').trim();
    fitText.cut = false;

    const bg = ctx.createLinearGradient(0, 0, W, H);
    style.bg.forEach(([stop, colour]) => bg.addColorStop(stop, colour));
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    // Words fill a news card, so it takes the logo's sun, faint, behind them.
    if (style.motif === 'grid' || style.motif === 'beams') drawCardMotif(ctx, style, W, H);
    else drawSun(ctx, W - 60, H + 10, 320, H + 20, dark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(31, 92, 143, 0.08)');

    // The photo: the left of the card, filled edge to edge from the
    // middle of the picture.
    const PW = photo ? 528 : 0;
    if (photo) {
      const iw = photo.naturalWidth || photo.width || 1;
      const ih = photo.naturalHeight || photo.height || 1;
      const scale = Math.max(PW / iw, H / ih);
      const sw = PW / scale;
      const sh = H / scale;
      ctx.drawImage(photo, (iw - sw) / 2, (ih - sh) / 2, sw, sh, 0, 0, PW, H);
      // Whose picture it is, on a soft shadow at its foot.
      const name = source.replace(/^source:\s*/i, '');
      if (name) {
        const fade = ctx.createLinearGradient(0, H - 110, 0, H);
        fade.addColorStop(0, 'rgba(0, 0, 0, 0)');
        fade.addColorStop(1, 'rgba(0, 0, 0, 0.62)');
        ctx.fillStyle = fade;
        ctx.fillRect(0, H - 110, PW, 110);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.font = '600 22px ' + FONT;
        ctx.textBaseline = 'alphabetic';
        ctx.fillText('Image: ' + name, 28, H - 26, PW - 56);
      }
    }

    const PAD = photo ? 52 : 80;
    const tx = PW + PAD;
    const tw = W - tx - (photo ? 56 : 80);
    const shadow = () => { ctx.shadowColor = style.shadow || 'transparent'; ctx.shadowBlur = style.shadow ? 12 : 0; ctx.shadowOffsetY = style.shadow ? 2 : 0; };
    ctx.textBaseline = 'alphabetic';

    drawCardPill(ctx, style, label || 'In the news', tx, 52, tw);
    shadow();

    // The foot: the logo and address, and the source on the right.
    const LOGO = 60;
    const ly = H - 44 - LOGO;
    const footTop = ly - 26;
    // This site's figure, in a box above the foot: the figure large, in
    // the accent colour, and what it counts under it.
    const BOX_H = 118;
    const boxTop = footTop - BOX_H;
    if (stat) {
      ctx.shadowColor = 'transparent';
      roundedRect(ctx, tx, boxTop, tw, BOX_H, 18);
      ctx.fillStyle = dark ? 'rgba(255, 255, 255, 0.13)' : 'rgba(15, 44, 72, 0.09)';
      ctx.fill();
      shadow();
      const parts = /^([$\u00a3\u20ac]?\d[\d,.]*(?:\s?(?:days?|weeks?|months?|years?|%|x))?)\s+(.+)$/i.exec(stat);
      const bx = tx + 30;
      const bw = tw - 54;
      if (parts) {
        ctx.fillStyle = style.accent;
        fitText(ctx, parts[1], bx, boxTop + 14, bw, '800', 54, 34, 1, boxTop + 76);
        ctx.fillStyle = style.text;
        fitText(ctx, parts[2], bx, boxTop + 76, bw, '600', 27, 20, 1, boxTop + BOX_H - 6);
      } else {
        ctx.fillStyle = style.accent;
        fitText(ctx, stat, bx, boxTop + 18, bw, '700', 36, 24, 2, boxTop + BOX_H - 10);
      }
    }

    // The story's headline: as large as fits the room it has.
    shadow();
    ctx.fillStyle = style.text;
    fitText.cut = false;
    const headBottom = (stat ? boxTop : footTop) - 22;
    // With no figure under it, the headline is set larger and sits in
    // the middle of its room, rather than leaving the card half empty.
    const headArgs = [tw, '800', photo ? (stat ? 60 : 66) : (stat ? 78 : 88), photo ? 32 : 40, photo ? 7 : 5, headBottom, 0, 1.14];
    let headTop = 128;
    if (headline && !stat) {
      const probe = document.createElement('canvas').getContext('2d');
      const bottom = fitText(probe, headline, tx, headTop, ...headArgs);
      headTop += Math.max(0, Math.round((headBottom - bottom) / 2) - 12);
      fitText.cut = false;
    }
    if (headline) fitText(ctx, headline, tx, headTop, ...headArgs);
    const lineCut = fitText.cut;

    ctx.shadowColor = 'transparent';
    ctx.fillStyle = dark ? style.soft : 'rgba(15, 44, 72, 0.85)';
    ctx.font = '500 24px ' + FONT;
    const address = 'applesunset.com';
    const ax = tx + LOGO + 16;
    ctx.fillText(address, ax, ly + LOGO / 2 + 8);
    const used = ax + ctx.measureText(address).width - tx;
    if (source) {
      ctx.font = '600 24px ' + FONT;
      ctx.textAlign = 'right';
      ctx.fillText(source, tx + tw, ly + LOGO / 2 + 8, Math.max(80, tw - used - 28));
      ctx.textAlign = 'left';
    }
    footMark(ctx, style, tx, ly + LOGO / 2, LOGO);
    canvas.lineCut = lineCut;
    return canvas;
  }

  // --- The photo card: one to four of the writer's own photos in white
  // frames on the right, the words beside them. { layout: 'photos',
  // photoKeys (see setCardPhoto), headline, line, title, source }.
  // How the photos sit: every way of putting them in rows, or in columns,
  // each photo keeping its own shape, and the one that shows them largest
  // (the smallest counting double, so none ends up a stamp). Only a very
  // tall or very wide one is trimmed. shapes: width / height of each.
  // Returns { w, h, places: [{ x, y, w, h }] } to fit boxW by boxH.
  function photoLayout(shapes, boxW, boxH, gap) {
    const splits = (n) => (n === 0 ? [[]] : Array.from({ length: n }, (_, i) => i + 1).reduce((all, k) => all.concat(splits(n - k).map((rest) => [k].concat(rest))), []));
    let best = null;
    [false, true].forEach((columns) => {
      // Columns are rows laid on their side.
      const a = shapes.map((v) => (columns ? 1 / v : v));
      const W = columns ? boxH : boxW;
      const H = columns ? boxW : boxH;
      splits(a.length).forEach((split) => {
        let at = 0;
        const rows = split.map((k) => { const row = a.slice(at, at + k); at += k; return row; });
        const sum = (row) => row.reduce((t, v) => t + v, 0);
        const slope = rows.reduce((t, row) => t + 1 / sum(row), 0);
        const less = rows.reduce((t, row) => t + gap * (row.length - 1) / sum(row), 0) - gap * (rows.length - 1);
        const w = Math.min(W, (H + less) / slope);
        const places = [];
        let y = 0;
        rows.forEach((row) => {
          const h = (w - gap * (row.length - 1)) / sum(row);
          let x = 0;
          row.forEach((v) => { places.push(columns ? { x: y, y: x, w: h, h: v * h } : { x, y, w: v * h, h }); x += v * h + gap; });
          y += h + gap;
        });
        const areas = places.map((p) => p.w * p.h);
        if (areas.some((v) => !(v > 0))) return;
        const score = areas.reduce((t, v) => t + v, 0) + Math.min(...areas) * areas.length;
        if (!best || score > best.score) best = { score, w: columns ? y - gap : w, h: columns ? w : y - gap, places };
      });
    });
    return best;
  }
  async function drawPhotosCanvas(label, fields) {
    const W = 1200;
    const H = 675;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    const style = cardStyle(label, fields);
    const dark = !!style.shadow;
    const photos = (await Promise.all((fields.photoKeys || []).slice(0, 4).map((k) => (cardPhotos[k] ? loadImage(cardPhotos[k], false).then((img) => { if (img) img.cutout = !!cardCutouts[k]; return img; }) : null)))).filter(Boolean);

    const bg = ctx.createLinearGradient(0, 0, W, H);
    style.bg.forEach(([stop, colour]) => bg.addColorStop(stop, colour));
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    if (style.motif === 'grid' || style.motif === 'beams') drawCardMotif(ctx, style, W, H);

    // The photos, as large as they go on the right of the card, with the
    // sun's light behind them.
    const PAD = 64;
    const EDGE = 44;
    const FRAME = 9;
    const shapes = photos.map((p) => Math.min(1.9, Math.max(0.6, (p.naturalWidth || 1) / (p.naturalHeight || 1))));
    const group = photos.length ? photoLayout(shapes, 620, H - EDGE * 2, 16) : { w: 0, h: 0, places: [] };
    const gx = W - EDGE - group.w;
    const gy = (H - group.h) / 2;
    if (photos.length && dark) drawGlow(ctx, gx + group.w / 2, H / 2, 520, '255, 236, 196', 0.3);
    photos.forEach((photo, i) => {
      const p = group.places[i];
      const x = gx + p.x;
      const y = gy + p.y;
      ctx.save();
      ctx.shadowColor = 'rgba(4, 14, 26, 0.45)';
      ctx.shadowBlur = 26;
      ctx.shadowOffsetY = 10;
      if (photo.cutout) {
        // The whole of it, as large as fits its place, on the card itself.
        const cw = photo.naturalWidth || 1;
        const ch = photo.naturalHeight || 1;
        const fit = Math.min(p.w / cw, p.h / ch);
        ctx.drawImage(photo, x + (p.w - cw * fit) / 2, y + (p.h - ch * fit) / 2, cw * fit, ch * fit);
        ctx.restore();
        return;
      }
      roundedRect(ctx, x, y, p.w, p.h, 20);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
      ctx.save();
      const w = p.w - FRAME * 2;
      const h = p.h - FRAME * 2;
      roundedRect(ctx, x + FRAME, y + FRAME, w, h, 12);
      ctx.clip();
      const iw = photo.naturalWidth || 1;
      const ih = photo.naturalHeight || 1;
      const scale = Math.max(w / iw, h / ih);
      ctx.drawImage(photo, (iw - w / scale) / 2, (ih - h / scale) / 2, w / scale, h / scale, x + FRAME, y + FRAME, w, h);
      ctx.restore();
    });

    // The words: heading at the top, logo and address at the foot, and
    // the rest in the middle of the room between them.
    const tw = (photos.length ? gx - 44 : W - PAD) - PAD;
    ctx.textBaseline = 'alphabetic';
    drawCardPill(ctx, style, label || 'Did you know?', PAD, 56, tw);
    const LOGO = 60;
    const ly = H - 48 - LOGO;
    const top = 126;
    const bottom = ly - 22;
    const title = String(fields.title || '').trim();
    const big = cardHeadline(fields.headline);
    const line = String(fields.line || '').trim();
    const source = String(fields.source || '').trim();
    // A figure and what it counts ("7 years ago", "608 pages") are one
    // headline, in one size: on one line where that reads large enough,
    // else on two, never a huge number with small words under it.
    const figure = /^[$\u00a3\u20ac]?\d/.test(big);
    const words = (c, from) => {
      let y = from;
      let cut = false;
      const end = source ? bottom - 46 : bottom;
      // The room the line needs under the headline, at a size that reads.
      const lineRoom = (() => {
        if (!line) return 0;
        c.font = '700 30px ' + FONT;
        return 20 + Math.min(5, wrapLines(c, stripCardMarks(line), tw).length) * 38;
      })();
      const put = (text, weight, size, min, lines, limit, keep, leading) => {
        fitText.cut = false;
        y = fitText(c, text, PAD, y, tw, weight, size, min, lines, limit, keep, leading);
        cut = cut || fitText.cut;
      };
      if (title) { c.fillStyle = style.text; put(title, '800', 40, 28, 2, end); y += 6; }
      if (big) {
        c.fillStyle = style.accent;
        const limit = Math.max(y + 90, end - lineRoom);
        if (figure && /\s/.test(big)) {
          c.font = '800 84px ' + FONT;
          const oneLine = c.measureText(big).width <= tw;
          put(big, '800', oneLine ? 132 : 108, 40, 2, limit, oneLine ? 84 : 0, 1.04);
        }
        else put(big, '800', /\s/.test(big) ? 66 : 130, 36, 4, limit, 0, 1.08);
      }
      if (line) {
        c.fillStyle = style.text;
        y += big ? 16 : 0;
        fitText.cut = false;
        const size = big ? 36 : 52;
        const rest = [size, 22, big ? 6 : 8, end, 0, 1.24];
        y = hasCardMarks(line) ? fitRichText(c, line, PAD, y, tw, ...rest) : fitText(c, line, PAD, y, tw, '700', ...rest);
        cut = cut || fitText.cut;
      }
      if (source) { y += 10; c.fillStyle = dark ? style.soft : 'rgba(15, 44, 72, 0.85)'; put(source, '600', 23, 18, 1, bottom); }
      return { y, cut };
    };
    const probe = document.createElement('canvas').getContext('2d');
    const down = Math.max(0, Math.round((bottom - words(probe, top).y) / 2));
    ctx.shadowColor = style.shadow || 'transparent';
    ctx.shadowBlur = style.shadow ? 12 : 0;
    ctx.shadowOffsetY = style.shadow ? 2 : 0;
    // (Drawn lower, it keeps the sizes it had: there is the same room.)
    ctx.save();
    ctx.translate(0, down);
    const lineCut = words(ctx, top).cut;
    ctx.restore();

    ctx.shadowColor = 'transparent';
    ctx.fillStyle = dark ? style.soft : 'rgba(15, 44, 72, 0.85)';
    ctx.font = '500 24px ' + FONT;
    ctx.fillText('applesunset.com', PAD + LOGO + 16, ly + LOGO / 2 + 8);
    footMark(ctx, style, PAD, ly + LOGO / 2, LOGO);
    canvas.lineCut = lineCut;
    return canvas;
  }

  async function drawFactCanvas(factText, label, fields) {
    await ensureCardProducts();
    if (fields && fields.layout === 'news') return drawNewsCanvas(label, fields);
    if (fields && fields.layout === 'photos') return drawPhotosCanvas(label, fields);
    // A sky card has less room for words. One with more than it can hold
    // is drawn as a tile card instead, on the light or dark style nearest.
    const wanted = cardStyle(label, fields);
    if (wanted.layout === 'sky') {
      const canvas = await drawSubjectCanvas(factText, label, fields, wanted);
      if (!canvas.lineCut && !canvas.tight) return canvas;
      const other = wanted.shadow ? 'deep' : 'paper';
      return drawSubjectCanvas(factText, label, fields, Object.assign({ id: other }, CARD_STYLES[other]));
    }
    return drawSubjectCanvas(factText, label, fields, wanted);
  }

  async function drawSubjectCanvas(factText, label, fields, style) {
    const sky = style.layout === 'sky';
    const subject = cardSubject(factText);
    const own = !!fields;
    let emoji = '';
    if (own) {
      subject.big = cardHeadline(fields.headline);
      subject.caption = String(fields.line || '').trim();
      // Small text under the line, e.g. "Source: 9to5Mac".
      subject.sub = String(fields.source || '').trim();
      if (fields.title !== undefined) subject.title = String(fields.title || '').trim();
      // The icon: 'auto' (the product's or topic's), a topic icon by
      // name, or anything else typed, drawn as an emoji.
      const icon = String(fields.icon || 'auto').trim();
      if (CARD_ICONS[icon]) { subject.shape = CARD_ICONS[icon]; subject.iconUrl = null; }
      // A family's icon, picked by hand: its own picture, else its shape.
      else if (/^family:/.test(icon)) {
        const family = icon.slice(7);
        subject.shape = iconShapeFor(family) || CATEGORY_ICONS.Other;
        subject.iconUrl = customCategoryIcon(family) || null;
      }
      // An image (an event's artwork); the invitation icon if it won't load.
      else if (/^(https?:)?\/\//i.test(icon) || /^\/[^/]/.test(icon)) { subject.iconUrl = icon; subject.shape = CARD_ICONS.invite; subject.iconFill = true; }
      else if (icon && icon !== 'auto') emoji = icon;
    }
    fitText.cut = false;
    let lineCut = false;
    const W = 1200;
    const H = 675;
    const PAD = 80;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    // The background, in the card's style (CARD_STYLES). A sky's colours
    // run down to its horizon.
    const textShadow = () => {
      ctx.shadowColor = style.shadow || 'transparent';
      ctx.shadowBlur = style.shadow ? 12 : 0;
      ctx.shadowOffsetY = style.shadow ? 2 : 0;
    };
    const bg = sky ? ctx.createLinearGradient(0, 0, 0, SKY_LINE) : ctx.createLinearGradient(0, 0, W, H);
    style.bg.forEach(([stop, colour]) => bg.addColorStop(stop, colour));
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    drawCardMotif(ctx, style, W, H);

    // The heading. With nothing but the logo to show, the big "Did you
    // know?" beside it says it, so the pill would only repeat it.
    ctx.textBaseline = 'alphabetic';
    if (subject.big || subject.shape || subject.iconUrl || emoji || own) drawCardPill(ctx, style, label || 'Did you know?', PAD, 60, sky ? 700 : W - PAD * 2);

    // The icon: the product's own, else its family's line icon, else the
    // Apple Sunset logo, drawn straight onto the card with no box behind it.
    // (On a sky card it is small, up in the sky on the right.)
    const TILE = sky ? 172 : 340;
    const tx = sky ? W - PAD - TILE : PAD;
    const ty = sky ? 60 : 160;
    const ROUND = sky ? 34 : 44;
    let art = emoji ? null : subject.iconUrl ? await loadImage(subject.iconUrl, true) : null;
    if (!art && !emoji && subject.shape) art = await iconImage(subject.shape, style.ink);
    // An event's artwork, or a photo in place of an icon, stays a picture.
    let picture = !!art && !!subject.iconFill && !!subject.iconUrl;
    if (art && !picture) {
      const inked = inkIcon(art, style.ink);
      if (inked) art = inked; else picture = true;
    }
    if (emoji) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = Math.round(TILE * 0.72) + 'px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", ' + FONT;
      ctx.fillStyle = style.ink;
      ctx.fillText(emoji, tx + TILE / 2, ty + TILE / 2 + TILE * 0.03, TILE * 0.86);
      ctx.restore();
    } else if (picture) {
      // It fills a rounded square, trimmed from the middle, where Apple
      // puts the emblem.
      const iw = art.naturalWidth || art.width || 1;
      const ih = art.naturalHeight || art.height || 1;
      const side = Math.min(iw, ih);
      ctx.save();
      roundedRect(ctx, tx, ty, TILE, TILE, ROUND);
      ctx.clip();
      ctx.drawImage(art, (iw - side) / 2, (ih - side) / 2, side, side, tx, ty, TILE, TILE);
      ctx.restore();
    } else if (art) {
      // Fit its place, keeping the icon's own proportions.
      const inner = Math.round(TILE * (sky ? 0.86 : 0.8));
      const ratio = (art.naturalWidth || art.width || 1) / (art.naturalHeight || art.height || 1);
      const dw = ratio >= 1 ? inner : Math.round(inner * ratio);
      const dh = ratio >= 1 ? Math.round(inner / ratio) : inner;
      ctx.drawImage(art, tx + (TILE - dw) / 2, ty + (TILE - dh) / 2, dw, dh);
    } else {
      drawMark(ctx, tx + TILE * 0.05, ty + TILE * 0.27, TILE * 0.9, style.text, style.id === 'sunshine' ? style.text : '');
    }

    // Beside it: the name, one big figure, and what the figure means.
    textShadow();
    // On a sky card they have the left of the sky to themselves.
    const cx = sky ? PAD : tx + TILE + 64;
    const cw = sky ? 780 : W - PAD - cx;
    const top = sky ? 134 : ty - 8;
    // The right-hand column has the card to itself down to here (the
    // logo sits bottom-left, under the tile), so no text can meet it.
    const BOTTOM = sky ? SKY_LINE - 26 : H - 48;
    const LOGO = sky ? 62 : 76;
    const LOGO_Y = sky ? SKY_LINE + Math.round((H - SKY_LINE - LOGO) / 2) : H - 50 - LOGO;
    // A source line ("Source: 9to5Mac") sits under the text with a clear
    // gap, as part of the same block, and keeps its room at the bottom.
    const SUB_SIZE = 28;
    const SUB_GAP = 18;
    const TEXT_BOTTOM = subject.sub ? BOTTOM - SUB_SIZE - SUB_GAP : BOTTOM;
    // Space between the title ("iPhone Duo") and what follows it.
    const TITLE_GAP = 16;
    // The explanation under the headline: a clear gap above it, a little
    // air between its lines, and the size the headline makes room for.
    const CAPTION_GAP = 18;
    const CAPTION_LEADING = 1.26;
    const CAPTION_SIZE = 40;
    // How tall text would be at a size (at most maxLines lines), without
    // drawing it.
    const textHeight = (text, size, leading, maxLines) => {
      ctx.font = '700 ' + size + 'px ' + FONT;
      const n = Math.min(maxLines, wrapLines(ctx, stripCardMarks(text), cw).length);
      return size + (n - 1) * Math.round(size * leading) + Math.round(size * 0.3);
    };
    ctx.fillStyle = style.text;
    // A date ("Tuesday 23 October 2012", on an On this day card) stays
    // on one line, a little smaller, rather than breaking before the year.
    const dateTitle = WEEKDAY_TITLE_RE.test(subject.title || '');
    let y = subject.title ? fitText(ctx, subject.title, cx, top, cw, '800', sky ? 50 : dateTitle ? 52 : 60, dateTitle ? 34 : 38, dateTitle ? 1 : 2, TEXT_BOTTOM) + (sky ? 6 : TITLE_GAP) : top;
    if (subject.big) {
      ctx.fillStyle = style.accent;
      // A figure ("20", "1,000,000") stays one big line; a headline in
      // words ("Limited to 2 per customer") is set smaller and takes up to
      // two lines rather than being cut off or crowding out the line.
      const wordy = /\s/.test(subject.big.trim()) && !/^[$\u00a3\u20ac]?\d/.test(subject.big.trim());
      fitText.cut = false;
      // A figure or date ("221 days", "28 October 2024") shrinks to stay on
      // one line rather than break in two, and the headline leaves the
      // explanation under it room at a comfortable size (CAPTION_SIZE),
      // shrinking itself first, so the line is never squeezed to the edge.
      const room = subject.caption
        ? Math.max(y + 4 + 72, TEXT_BOTTOM - CAPTION_GAP - textHeight(subject.caption, CAPTION_SIZE, CAPTION_LEADING, 4))
        : TEXT_BOTTOM;
      y = fitText(ctx, subject.big, cx, y + 4, cw, '800', wordy ? 84 : 150, 48, 2, room, wordy ? 0 : 64, 1.08);
      lineCut = fitText.cut;
    } else if (!own) {
      // No figure: the label says it all, in big type.
      ctx.fillStyle = style.accent;
      y = fitText(ctx, 'Did you know?', cx, y + 4, cw, '800', 96, 60, 1, TEXT_BOTTOM);
    }
    ctx.fillStyle = style.text;
    if (subject.caption) {
      fitText.cut = false;
      // With no headline, the line takes its space, in larger type.
      const listy = /\n\s*\S/.test(subject.caption);
      // Bold, italic or bullets typed in the composer: drawn as such.
      const draw = own && hasCardMarks(subject.caption)
        ? (t, px, py, w, weight, ...rest) => fitRichText(ctx, t, px, py, w, ...rest)
        : (t, px, py, w, weight, ...rest) => fitText(ctx, t, px, py, w, weight, ...rest);
      y = own && !subject.big
        ? draw(subject.caption, cx, y + 12, cw, '700', listy ? 44 : sky ? 70 : 58, listy ? 26 : 38, listy ? 10 : 5, TEXT_BOTTOM, listy ? 32 : 0, listy ? 0 : CAPTION_LEADING)
        : draw(subject.caption, cx, y + (subject.big ? CAPTION_GAP : 0) + (listy ? 6 : 0), cw, '700', listy ? 40 : CAPTION_SIZE + 2, listy ? 24 : 34, listy ? 9 : 4, TEXT_BOTTOM, listy ? 28 : 0, listy ? 0 : CAPTION_LEADING);
      lineCut = lineCut || fitText.cut;
    }
    if (subject.sub) {
      ctx.fillStyle = style.soft;
      fitText(ctx, subject.sub, cx, y + SUB_GAP, cw, '600', SUB_SIZE, 22, 1, BOTTOM);
    }

    // Logo, small, bottom-left under the icon tile, with the web address
    // beside it. It used to sit bottom-right, where a three-line fact ran
    // into it.
    const size2 = LOGO;
    const lx = PAD;
    const ly = LOGO_Y;
    ctx.fillStyle = style.soft;
    ctx.font = '500 26px ' + FONT;
    ctx.fillText('applesunset.com', lx + size2 + 18, ly + size2 / 2 + 9);

    footMark(ctx, style, lx, ly + size2 / 2, size2, sky);
    ctx.shadowColor = 'transparent';
    canvas.lineCut = lineCut;
    canvas.tight = y > TEXT_BOTTOM + 2;
    return canvas;
  }

  async function generateFactImage(factText, label, fields) {
    return (await drawFactCanvas(factText, label, fields)).toDataURL('image/png');
  }

  // The card as an image plus whether its line had to be shortened.
  async function xCardPreview(factText, label, fields) {
    const canvas = await drawFactCanvas(factText, label, fields);
    return { url: canvas.toDataURL('image/png'), lineCut: !!canvas.lineCut };
  }

  // The same card as a PNG file, for the iPhone share sheet.
  async function factImageFile(factText, label, fields) {
    const canvas = await drawFactCanvas(factText, label, fields);
    return new Promise((resolve) => {
      canvas.toBlob((blob) => {
        resolve(blob ? new File([blob], 'apple-sunset-fact.png', { type: 'image/png' }) : null);
      }, 'image/png');
    });
  }

  function generateFactCandidates(products) {
    const cachedProducts = products || [];
    const facts = [];
    // Only real releases count: a discontinued date stored alongside the
    // release dates, or a date still to come, is not a release.
    const allDates = [];
    cachedProducts.forEach((p) => pastReleases(p).filter((d, i, a) => a.indexOf(d) === i).forEach((d) => allDates.push(d)));

    // Month-of-release pattern, only surfaced with a real sample behind it.
    if (allDates.length >= 5) {
      const monthCounts = {};
      allDates.forEach((d) => {
        const month = new Date(d).toLocaleDateString('en-GB', { month: 'long' });
        monthCounts[month] = (monthCounts[month] || 0) + 1;
      });
      const topMonth = Object.entries(monthCounts).sort((a, b) => b[1] - a[1])[0];
      if (topMonth && topMonth[1] / allDates.length >= 0.3) {
        const pct = Math.round((topMonth[1] / allDates.length) * 100);
        facts.push(pct + '% of the ' + allDates.length + ' product releases tracked by Apple Sunset have happened in ' + topMonth[0] + ' (' + topMonth[1] + ' of ' + allDates.length + ').');
      }
    }

    // Day-of-week pattern.
    if (allDates.length >= 5) {
      const dayCounts = {};
      allDates.forEach((d) => {
        const day = new Date(d).toLocaleDateString('en-GB', { weekday: 'long' });
        dayCounts[day] = (dayCounts[day] || 0) + 1;
      });
      const topDay = Object.entries(dayCounts).sort((a, b) => b[1] - a[1])[0];
      if (topDay && topDay[1] / allDates.length >= 0.3) {
        const pct = Math.round((topDay[1] / allDates.length) * 100);
        facts.push(pct + '% of the ' + allDates.length + ' product releases tracked by Apple Sunset have landed on a ' + topDay[0] + ' (' + topDay[1] + ' of ' + allDates.length + ').');
      }
    }

    // Average refresh cycle per category.
    const categoryCycles = {};
    cachedProducts.forEach((p) => {
      const hist = pastReleases(p);
      if (hist.length < 2) return;
      for (let i = 1; i < hist.length; i++) {
        const days = Math.round((new Date(hist[i]) - new Date(hist[i - 1])) / 86400000);
        if (days <= 0) continue;
        if (!p.category) continue;
        if (!categoryCycles[p.category]) categoryCycles[p.category] = [];
        categoryCycles[p.category].push(days);
      }
    });
    Object.keys(categoryCycles).forEach((cat) => {
      const cycles = categoryCycles[cat];
      if (cycles.length >= 2) {
        const avg = Math.round(cycles.reduce((a, b) => a + b, 0) / cycles.length);
        facts.push(cat + ' products have refreshed roughly every ' + avg + ' days on average, based on ' + cycles.length + ' refresh' + (cycles.length === 1 ? '' : 'es') + ' tracked by Apple Sunset.');
      }
    });

    // Longest and shortest-lived discontinued products.
    const lifespans = cachedProducts
      .filter((p) => p.discontinued && p.discontinued_date)
      .map((p) => {
        const launch = p.original_launch_date || (p.refresh_history || []).slice().sort()[0];
        if (!launch) return null;
        const days = Math.round((new Date(p.discontinued_date) - new Date(launch)) / 86400000);
        const exact = /^\d{4}-\d{2}-\d{2}/.test(launch) && /^\d{4}-\d{2}-\d{2}/.test(p.discontinued_date);
        return days > 0 ? { name: p.name, days: days, exact: exact } : null;
      })
      .filter(Boolean);
    if (lifespans.length >= 2) {
      const longest = lifespans.slice().sort((a, b) => b.days - a.days)[0];
      const longYears = Math.floor(longest.days / 365);
      const longText = longYears >= 1 ? 'about ' + longYears + ' year' + (longYears === 1 ? '' : 's') : longest.exact ? longest.days + ' days' : 'under a year';
      facts.push('The ' + longest.name + ' had the longest run of any discontinued product tracked by Apple Sunset, lasting ' + longText + ' before being replaced.');

      const shortest = lifespans.slice().sort((a, b) => a.days - b.days)[0];
      if (shortest.name !== longest.name) {
        const shortYears = Math.floor(shortest.days / 365);
        const shortText = shortYears >= 1 ? 'about ' + shortYears + ' year' + (shortYears === 1 ? '' : 's') : shortest.exact ? 'just ' + shortest.days + ' days' : 'under a year';
        facts.push('The ' + shortest.name + ' had the shortest run of any discontinued product tracked by Apple Sunset, lasting ' + shortText + '.');
      }
    }

    // Always-available overall stats.
    const categoryCount = new Set(cachedProducts.map((p) => p.category).filter(Boolean)).size;
    facts.push('Apple Sunset is currently tracking ' + cachedProducts.length + ' Apple product' + (cachedProducts.length === 1 ? '' : 's') + ' across ' + categoryCount + ' categor' + (categoryCount === 1 ? 'y' : 'ies') + '.');

    return facts;
  }

  // Facts published before the wording changed from "this site" / "here"
  // to "Apple Sunset" still count as the same fact.
  function normaliseFact(text) {
    return String(text || '').trim().toLowerCase()
      .replace(/tracked (on this site|here|by apple sunset)/g, 'tracked')
      .replace(/^(this site|apple sunset) is/, 'x is');
  }

  function sameFact(a, b) {
    return normaliseFact(a) === normaliseFact(b);
  }

  // --- Each fact's card, saved online for its page's link preview ---
  // A short fingerprint of the wording, so an edited fact gets a new card
  // (and X, which remembers previews, sees a new image). build.js has the
  // same function; keep them in step.
  function factKey(text) {
    const str = String(text || '').trim();
    let hash = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return hash.toString(16).padStart(8, '0');
  }

  const CARD_BUCKET = 'product-images';

  function factCardPath(fact) {
    return 'fact-cards/' + fact.id + '-' + factKey(fact.text) + '.png';
  }

  // ?v= changes with the wording: X remembers a preview per address, so
  // an edited fact needs a new address to show its new card.
  function factPageUrl(fact) {
    return window.location.origin + '/facts/' + fact.id + '/?v=' + factKey(fact.text);
  }

  function factCardPublicUrl(client, fact) {
    return client.storage.from(CARD_BUCKET).getPublicUrl(factCardPath(fact)).data.publicUrl;
  }

  async function factCardExists(client, fact) {
    try {
      const res = await fetch(factCardPublicUrl(client, fact), { method: 'HEAD', cache: 'no-store' });
      return res.ok;
    } catch (err) {
      return false;
    }
  }

  // Makes the card and saves it. Returns true when the card is online.
  async function uploadFactCard(client, fact) {
    const file = await factImageFile(fact.text);
    if (!file) return false;
    const { error } = await client.storage.from(CARD_BUCKET).upload(factCardPath(fact), file, { contentType: 'image/png' });
    if (!error) return true;
    // Already there from an earlier save of the same wording.
    return /exist|duplicate/i.test(error.message || '') || error.statusCode === '409';
  }

  // True once the fact's page is live and points at this wording's card,
  // so X finds the right card when it looks.
  async function factPageLive(fact) {
    try {
      const res = await fetch('/facts/' + fact.id + '/', { cache: 'no-store' });
      if (!res.ok) return false;
      const html = await res.text();
      return html.indexOf(fact.id + '-' + factKey(fact.text) + '.png') !== -1;
    } catch (err) {
      return false;
    }
  }

  // A careful research request for the Claude app (free: no API cost).
  // Shared by the phone app and the admin panel. Lists the most recent
  // published facts so Claude avoids repeats; capped to keep the link short.
  function claudeResearchPrompt(topic, publishedTexts) {
    const published = (publishedTexts || []).slice(0, 25).map((t) => '- ' + t).join('\n');
    return [
      'I run Apple Sunset (applesunset.com), a site tracking how long it has been since each Apple product was refreshed or discontinued. I need a "Did you know?" fact for the site and X.',
      '',
      'Topic: ' + topic,
      '',
      'Please:',
      '1. Search the web and find 3 surprising, little-known, specific facts about this topic.',
      '2. Check every fact against at least two independent, reliable sources (for example Apple Newsroom or press releases, Apple Support pages, major news outlets, well-cited Wikipedia articles). Search again independently to confirm; don\'t rely on one site copying another.',
      '3. Double-check every date, number and name exactly. Drop any fact that isn\'t confirmed by two sources, that sources disagree on, or that relies on rumour.',
      '4. Don\'t repeat or closely resemble any of my published facts (listed below).',
      '5. Write each fact as one or two plain sentences in British English, under 200 characters, in a neutral brand voice (no "I" or "my"). If it mentions this site, say "Apple Sunset".',
      '',
      'Reply with, for each fact: the fact on its own line, then its sources as links, then how confident you are and why.',
      published ? '\nMy published facts:\n' + published : '',
    ].join('\n');
  }

  // What a request to Claude says about a photo album, one line each.
  // album: { title, location, country, date, tags }.
  function albumLines(a) {
    const line = (label, v) => (String(v || '').trim() ? '- ' + label + ': ' + String(v).trim() : '');
    return [
      line('Title', a.title),
      line('Place', [a.location, a.country].map((x) => String(x || '').trim()).filter(Boolean).join(', ')),
      line('Taken', a.date ? longDate(a.date) : ''),
      line('Tags', (a.tags || []).join(', ')),
    ].filter(Boolean);
  }

  // The count under an album's Story box, in both admins. There is no
  // limit: the box used to stop at 300, quietly cutting off a pasted end.
  // Returns what to call after filling or clearing the box from code.
  const STORY_READS_BEST = 600;
  function countStory(box, note) {
    const show = () => {
      const n = box.value.trim().length;
      note.textContent = !n ? '' : n > STORY_READS_BEST ? n + ' characters. It all saves, but under ' + STORY_READS_BEST + ' reads best.' : n + ' characters';
    };
    box.addEventListener('input', show);
    show();
    return show;
  }

  // A request to write up the owner's own rough words as an album's story
  // (album.story holds them). Their point, not a new one.
  function albumRewordPrompt(album) {
    const a = album || {};
    return [
      'I run Apple Sunset (applesunset.com), a site about Apple products and their history. I\u2019m adding an album of my own photos to its gallery. Below are my rough words for the line or two shown with them. Please write them up properly.',
      '',
      'My rough words:',
      '"' + String(a.story || '').trim() + '"',
      '',
      'The album:',
    ].concat(albumLines(a), [
      '',
      'If I attach any of the photos, look at them first and use a detail or two you can actually see.',
      '',
      'Please:',
      '1. Keep my point and my meaning. Tidy the spelling, grammar and flow; don\u2019t turn it into something else.',
      '2. Don\u2019t invent anything: no details I haven\u2019t given you, or that you can\u2019t see in my photos. If you want to add a fact, search the web and check it against two reliable sources first, and tell me which part you added.',
      '3. Write it as one to three plain sentences in British English, under 280 characters, warm but not gushing. It can speak to the reader ("Look at how..."). Only use "I" if my rough words do.',
      '',
      'Reply with 3 versions, each on its own line so I can copy it: one close to my words, one shorter, and one with a bit more character.',
    ]).join('\n');
  }

  // A request for a photo album's story from nothing: a line or two of
  // context about the place or thing in the photos ("Did you know?"),
  // checked the same way as a fact. Shared, like the one above, by the
  // phone app and the admin panel. otherStories: the stories of the other
  // albums, so the same fact isn't used twice.
  function albumStoryPrompt(album, otherStories) {
    const a = album || {};
    const others = (otherStories || []).map((t) => String(t || '').trim()).filter(Boolean).slice(0, 10)
      // Kept short, so the link that opens Claude stays a sensible length.
      .map((t) => '- ' + (t.length > 140 ? t.slice(0, 140).replace(/\s+\S*$/, '') + '\u2026' : t)).join('\n');
    return [
      'I run Apple Sunset (applesunset.com), a site about Apple products and their history. I\u2019m adding an album of my own photos to its gallery and need a line or two of context to show with them.',
      '',
      'The album:',
    ].concat(albumLines(a), [
      '',
      'If I attach any of the photos, look at them first and choose something that can be seen in them.',
      '',
      'Please:',
      '1. Search the web and find 3 surprising, specific things about this place or subject: the building and its design, its history, or the products shown. For example, for the Apple Store in Paris: "Those mirrored pyramids over the courtyard are a solar roof, and the store collects rainwater to feed its trees and green walls."',
      '2. Make sure each is about this exact place or product, not another store or model with a similar name.',
      '3. Check each against at least two independent, reliable sources (for example Apple Newsroom, the architects, major news outlets). Drop anything you can\u2019t confirm, that sources disagree on, or that relies on rumour. If fewer than 3 hold up, give me fewer.',
      '4. If something may have changed since the photos were taken, say so.',
      '5. Write each as one or two plain sentences in British English, under 250 characters, in a friendly, neutral voice (no "I" or "my").',
      others ? '6. Don\u2019t repeat anything from my other albums (listed below).' : '',
      '',
      'Reply with, for each: the text on its own line so I can copy it, then its sources as links, then how confident you are and why.',
      others ? '\nMy other albums say:\n' + others : '',
    ]).filter((l, i, all) => l !== '' || all[i - 1] !== '').join('\n');
  }

  // A request to find a product's video. Apple's own comes first; other
  // people's may be offered, each plainly marked and with its link.
  function productVideoPrompt(name, year) {
    return [
      'I run Apple Sunset (applesunset.com), a site about the history of Apple products. I need one good video to show on the page for the Apple ' + name + (year ? ' (' + year + ')' : '') + '.',
      '',
      'Please:',
      '1. Search the web for a video of this exact product: its advert, its introduction at an Apple keynote, or a clear look at the product itself. It must be on YouTube or Vimeo so it can play on my page.',
      '2. Look first for Apple\u2019s own: a video on Apple\u2019s official YouTube channel, or one plainly made by Apple (an original advert or keynote), even if someone else uploaded it.',
      '3. If there is no good official one, you may suggest a video that isn\u2019t Apple\u2019s (a review, a museum or collector\u2019s walkthrough, a news report from the time). Only suggest ones that show this exact model, look trustworthy and have no misleading title.',
      '4. Check each link opens and is the right product. Leave out anything you can\u2019t confirm.',
      '',
      'Reply with up to 4 videos, best first. For each give:',
      '- the full link on its own line',
      '- the title, who uploaded it, its length and the year it was made if you can tell',
      '- one of these labels in capitals at the start: OFFICIAL (Apple\u2019s own channel), APPLE-MADE, UPLOADED BY SOMEONE ELSE, or NOT OFFICIAL',
      '- one line on why it suits the page, and anything I should check before using it',
      '',
      'If every video you found is NOT OFFICIAL, say so plainly in your first line, so I know to watch them before choosing.',
    ].join('\n');
  }

  function claudeResearchUrl(prompt) {
    return 'https://claude.ai/new?q=' + encodeURIComponent(prompt);
  }

  // One saved place in Claude for post requests, read from its link:
  // claude.ai/chat/<id> (one chat, kept going) or claude.ai/project/<id>
  // (a new chat inside that project each time). Anything else is null.
  function claudeTarget(link) {
    const m = /^https:\/\/claude\.ai\/(chat|project)\/([A-Za-z0-9-]{8,80})\/?(?:[?#].*)?$/.exec(String(link || '').trim());
    return m ? { kind: m[1], id: m[2], url: 'https://claude.ai/' + m[1] + '/' + m[2] } : null;
  }
  // Where a post request opens: { url, pasted, kind }. A link can open a
  // chat but can't put words in it, so with a saved chat the request is
  // copied and pasted there (pasted: true). A saved project gets a new
  // chat with the request filled in (Claude's "project" link parameter,
  // which Anthropic doesn't document: without it this is a plain new chat).
  function claudePostTarget(prompt, link) {
    const t = claudeTarget(link);
    if (t && t.kind === 'chat') return { url: t.url, pasted: true, kind: 'chat' };
    if (t && t.kind === 'project') return { url: 'https://claude.ai/new?project=' + encodeURIComponent(t.id) + '&q=' + encodeURIComponent(prompt), pasted: false, kind: 'project' };
    return { url: claudeResearchUrl(prompt), pasted: false, kind: 'new' };
  }

  // --- One product: facts worked out from its own data, and Claude
  // research requests for its "Did you know?" and its Notes. Shared by
  // the laptop admin and the phone app.

  function spanText(days) {
    const years = days / 365.25;
    if (years >= 1.75) return 'about ' + (Math.round(years * 2) / 2).toString().replace('.5', '½') + ' years';
    if (days >= 60) return 'about ' + Math.round(days / 30.44) + ' months';
    return days + (days === 1 ? ' day' : ' days');
  }
  function daysBetweenIso(a, b) { return Math.round((new Date(b) - new Date(a)) / 86400000); }
  // "9 May 2022", or "May 2022" / "2022" when that is all that's known.
  function longDate(iso) {
    const v = String(iso || '');
    if (/^\d{4}$/.test(v)) return v;
    if (/^\d{4}-\d{2}$/.test(v)) return new Date(Date.UTC(+v.slice(0, 4), +v.slice(5, 7) - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  }
  // The same in a sentence: "on 9 May 2022", "in May 2022", "in 2022".
  function onLongDate(iso) { return (/^\d{4}-\d{2}-\d{2}/.test(String(iso || '')) ? 'on ' : 'in ') + longDate(iso); }
  function parsePrice(text) {
    const m = String(text || '').match(/^([£$€])?\s*([\d,.]+)/);
    return m ? { symbol: m[1] || '', value: parseFloat(m[2].replace(/,/g, '')) } : null;
  }
  // Release dates only: a discontinued date stored alongside them, or a
  // date still to come, is not a release.
  function pastReleases(product) {
    const today = new Date().toISOString().slice(0, 10);
    return (product.refresh_history || []).filter((d) => d !== product.discontinued_date && d <= today).slice().sort();
  }

  function productFactCandidates(product, allProducts) {
    const name = product.name || 'This product';
    const releases = pastReleases(product);
    const latest = releases[releases.length - 1];
    const details = product.generation_details && typeof product.generation_details === 'object' ? product.generation_details : {};
    const info = latest ? (details[latest] || {}) : {};
    const out = [];
    if (latest && info.announced && info.announced < latest) {
      out.push('The ' + name + ' went on sale ' + spanText(daysBetweenIso(info.announced, latest)) + ' after Apple announced it, on ' + longDate(info.announced) + '.');
    }
    if (latest && info.preorder && info.preorder < latest) {
      out.push('Pre-orders for the ' + name + ' opened ' + (function (n) { return n + (n === 1 ? ' day' : ' days'); })(daysBetweenIso(info.preorder, latest)) + ' before it reached customers ' + onLongDate(latest) + '.');
    }
    if (releases.length >= 2) {
      const gaps = releases.slice(1).map((d, i) => daysBetweenIso(releases[i], d)).filter((g) => g > 0);
      if (gaps.length) {
        const avg = Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length);
        out.push('Across ' + releases.length + ' releases since ' + new Date(releases[0]).getFullYear() + ', Apple has updated the ' + name + ' roughly every ' + spanText(avg).replace(/^about /, '') + '.');
        const longest = Math.max.apply(null, gaps);
        if (gaps.length >= 2 && longest > avg * 1.25) out.push('The longest wait between ' + name + ' updates was ' + spanText(longest) + '.');
      }
    }
    if (product.discontinued && product.discontinued_date && releases.length) {
      out.push('The ' + name + ' was on sale for ' + spanText(daysBetweenIso(releases[0], product.discontinued_date)) + ' before Apple discontinued it ' + onLongDate(product.discontinued_date) + '.');
    }
    const prev = product.previous_model ? (allProducts || []).find((p) => p.slug === product.previous_model) : null;
    if (prev && latest) {
      const prevDates = pastReleases(prev);
      const prevLatest = prevDates[prevDates.length - 1];
      if (prevLatest && prevLatest < latest) out.push('The ' + name + ' arrived ' + spanText(daysBetweenIso(prevLatest, latest)) + ' after the ' + prev.name + ' it replaces.');
      const mine = parsePrice(product.price);
      const theirs = parsePrice(prev.price);
      if (mine && theirs && mine.symbol === theirs.symbol && mine.value !== theirs.value) {
        const diff = Math.abs(mine.value - theirs.value);
        out.push('The ' + name + ' launched at ' + mine.symbol + mine.value + ', ' + mine.symbol + diff + (mine.value > theirs.value ? ' more' : ' less') + ' than the ' + prev.name + ' at ' + theirs.symbol + theirs.value + '.');
      }
    }
    if (/^\d{4}-\d{2}-\d{2}/.test(latest || '')) {
      const weekday = new Date(latest).toLocaleDateString('en-GB', { weekday: 'long' });
      out.push('The ' + name + ' was released on a ' + weekday + ', ' + longDate(latest) + '.');
    }
    return out.slice(0, 3);
  }

  // One line about a product still to come, worked out from the dates
  // already in the database: how long since the model before it, since
  // its own last update, or since Apple announced it. For the Coming soon
  // page, where a product has no "Did you know?" of its own yet.
  function comingFact(product, allProducts) {
    const today = new Date().toISOString().slice(0, 10);
    const due = (product.refresh_history || []).slice().sort().pop();
    if (!due || due < today) return '';
    const name = product.name || 'this product';
    const prev = product.previous_model ? (allProducts || []).find((p) => p.slug === product.previous_model) : null;
    const prevLatest = prev ? pastReleases(prev).pop() : null;
    if (prev && prevLatest) {
      return 'Arrives ' + spanText(daysBetweenIso(prevLatest, due)) + ' after the ' + prev.name + ', the model before it.';
    }
    const mine = pastReleases(product).pop();
    if (mine) return 'The first update to the ' + name + ' in ' + spanText(daysBetweenIso(mine, due)) + '.';
    const details = product.generation_details && typeof product.generation_details === 'object' ? product.generation_details : {};
    const announced = (details[due] || {}).announced;
    if (announced && announced < due && /^\d{4}-\d{2}-\d{2}$/.test(announced) && /^\d{4}-\d{2}-\d{2}$/.test(due)) {
      return 'Goes on sale ' + spanText(daysBetweenIso(announced, due)) + ' after Apple announced it, on ' + longDate(announced) + '.';
    }
    if (product.is_new_launch || product.previous_model === '__new__') return 'The first product in a new Apple line.';
    return '';
  }

  // The start of a text as whole sentences: the first sentence always,
  // then each one after it while the total stays within `max` characters.
  // Never cut mid-sentence (the Coming soon tiles' "Did you know?"). A
  // sentence ends at . ! or ? followed by a space and a capital, a digit
  // or an Apple-style name (iPhone, macOS); not at a decimal point, an
  // initial ("U.S.") or a common abbreviation.
  function leadSentences(text, max) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    const limit = max || 170;
    const parts = [];
    const end = /[.!?]+["'\u2019\u201d)\]]*(?=\s+["'\u201c\u2018(\[]?(?:[A-Z0-9]|i[A-Z]|macOS|watchOS|tvOS|visionOS|eSIM))/g;
    let start = 0;
    let m;
    while ((m = end.exec(clean))) {
      const stop = m.index + m[0].length;
      const word = ((clean.slice(start, m.index).match(/(\S+)$/) || [])[1] || '').replace(/^["'\u201c\u2018(\[]+/, '');
      if (/^(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|etc|Inc|Ltd|Co|Corp|No|approx)$/i.test(word) || /(?:^|\.)[A-Za-z]$/.test(word)) continue;
      parts.push(clean.slice(start, stop).trim());
      start = stop;
    }
    const tail = clean.slice(start).trim();
    if (tail) parts.push(tail);
    let out = parts[0] || '';
    for (let i = 1; i < parts.length; i++) {
      if ((out + ' ' + parts[i]).length > limit) break;
      out += ' ' + parts[i];
    }
    return out;
  }

  // Text out of saved HTML: tags dropped, and every character reference
  // turned back into its character (&ldquo; &pound; &#8217; ...), each
  // once, so the text can be shown or escaped again as it stands.
  const ENTITY_CHARS = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: '\u2019', rsquo: '\u2019', lsquo: '\u2018', ldquo: '\u201c', rdquo: '\u201d', mdash: '\u2014', ndash: '\u2013', hellip: '\u2026', pound: '\u00a3', euro: '\u20ac', middot: '\u00b7', times: '\u00d7', frac12: '\u00bd', deg: '\u00b0', trade: '\u2122', reg: '\u00ae', copy: '\u00a9' };
  function plainText(html) {
    return String(html || '').replace(/<\/(p|div|li|h\d)>|<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
      .replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]*);/gi, function (whole, code) {
        if (code === '#39') return '\u2019';
        if (code.charAt(0) === '#') {
          const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
          return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
        }
        const hit = ENTITY_CHARS[code.toLowerCase()];
        return hit === undefined ? whole : hit;
      })
      .replace(/[ \t\u00a0]+/g, ' ').replace(/\n\s*/g, '\n').trim();
  }

  // A "Did you know?" request about one product, avoiding facts already
  // used on any product page or published site-wide.
  function productFactPrompt(name, idea, allProducts, publishedTexts) {
    const topic = (name ? 'the Apple ' + name : '') + (idea ? (name ? ': ' : '') + idea : '');
    const used = (allProducts || []).map((p) => plainText(p.did_you_know).replace(/\s+/g, ' ')).filter(Boolean).concat(publishedTexts || []);
    return claudeResearchPrompt(topic, used);
  }

  // Notes for a product page, researched and cross-checked by Claude.
  function productNotesPrompt(product, idea, allProducts) {
    const releases = pastReleases(product);
    const prev = product.previous_model ? (allProducts || []).find((p) => p.slug === product.previous_model) : null;
    const known = [
      'Product: Apple ' + product.name + (product.category ? ' (' + product.category + ')' : ''),
      releases.length ? 'Release dates on record: ' + releases.map(longDate).join(', ') : '',
      product.discontinued && product.discontinued_date ? 'Discontinued: ' + longDate(product.discontinued_date) : 'Status: still on sale',
      prev ? 'It replaced: the ' + prev.name : '',
      product.rumor_note ? 'My current notes (improve or replace them):\n' + plainText(product.rumor_note) : '',
    ].filter(Boolean).join('\n');
    return [
      'I run Apple Sunset (applesunset.com), a site tracking how long it has been since each Apple product was refreshed or discontinued. Please write the short "Notes" section for this product\'s page.',
      '',
      known,
      idea ? '\nFocus on: ' + idea : '',
      '',
      'Please:',
      '1. Search the web for what matters most about this product: what was new or changed from the model it replaced, anything notable about it, and (if still on sale) what is known about what comes next.',
      '2. Check every statement against at least two independent, reliable sources (for example Apple Newsroom or press releases, Apple Support tech specs, major news outlets). Search again independently to confirm; don\'t rely on one site copying another.',
      '3. Double-check every date, number, price and name exactly. Leave out anything that isn\'t confirmed by two sources or that sources disagree on. Any rumour must be clearly labelled as a rumour, with who reported it and when.',
      '4. Also check the release dates I have on record above and tell me if any look wrong.',
      '5. Write 2 to 4 short paragraphs, under 120 words in total, in British English, plain and neutral (no "I" or "my"), ready to paste onto the page. No headings or bullet points.',
      '',
      'Reply with: the notes, then a list of sources as links, then anything you couldn\'t confirm or that I should double-check, then how confident you are and why.',
    ].join('\n').replace(/\n{3,}/g, '\n\n');
  }

  // --- The public Facts page (/facts/): statistics worked out from every
  // product, then each product's own "Did you know?". The build and the
  // page's live refresh both use this, so they always show the same.
  function escapeHtml(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // A link written the way notes apps and Claude write them,
  // "[iPad Air (M3)](https://applesunset.com/products/ipad-air-m3/)",
  // becomes a real link. Used wherever written text is shown, imported or
  // saved, so the brackets never reach the page. Keep in step with
  // mdLinksJS() in app.js.
  function mdLinks(html) {
    return String(html == null ? '' : html).replace(/\[([^\[\]<>]{1,200})\]\((https?:\/\/[^\s<>\"'()]+(?:\([^\s<>\"'()]*\)[^\s<>\"'()]*)*)\)/g, function (whole, words, url) {
      return '<a href="' + url + '">' + words + '</a>';
    });
  }

  // The Facts page: every fact published to the homepage, newest first.
  // Product "Did you know?" notes stay on their product pages.
  // A published fact is fixed text, so one that states a site statistic
  // ("tracking 19 Apple products") goes out of date as products are added.
  // With the products to hand, such a fact takes the statistic's current
  // wording and numbers (marked live), and two versions of the same
  // statistic show once, the newest. Facts come newest first.
  function liveFacts(facts, products) {
    const list = (facts || []).filter((f) => f && f.id && String(f.text || '').trim());
    if (!products || !products.length) return list;
    const shape = (t) => normaliseFact(t).replace(/[0-9][0-9,.]*/g, '#');
    const current = {};
    generateFactCandidates(products).forEach((text) => { current[shape(text)] = text; });
    const seen = {};
    return list.reduce((out, f) => {
      const s = shape(f.text);
      if (!current[s]) { out.push(f); return out; }
      if (seen[s]) return out;
      seen[s] = true;
      out.push(Object.assign({}, f, { text: current[s], live: true }));
      return out;
    }, []);
  }

  // The Facts page: the facts the homepage "Did you know?" has already
  // shown (from the same pool: product facts, statistics kept up to date
  // and facts published from admin or the phone app). Each is dated by
  // the last day it was there (opts.history, the build's diary of
  // [{ date, key }]) and filed under its month and year, newest first,
  // today's at the top. Facts still waiting for their turn stay off.
  // opts.todayKey: the fact on the homepage today.
  const MONTH_NAMES_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function factsPageHtml(facts, products, opts) {
    const options = opts || {};
    const today = new Date().toISOString().slice(0, 10);
    const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
    const shownOn = {};
    (options.history || []).forEach((h) => {
      if (h && h.key && isDay(h.date) && h.date <= today && (!shownOn[h.key] || h.date > shownOn[h.key])) shownOn[h.key] = h.date;
    });
    const entries = dailyFactPool(products, facts).filter((item) => !(item.pin && item.pin > today)).map((item) => {
      const isToday = !!options.todayKey && item.key === options.todayKey;
      return { item, kind: item.key.charAt(0), shown: shownOn[item.key] || (isToday ? today : ''), today: isToday };
    });
    if (!entries.length) return '';
    const keyOrder = (a, b) => (a.item.key < b.item.key ? -1 : a.item.key > b.item.key ? 1 : 0);
    const dayText = (d) => Number(d.slice(8)) + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][Number(d.slice(5, 7)) - 1] + ' ' + d.slice(0, 4);
    const card = (e) => {
      const item = e.item;
      const productHref = item.slug ? '/products/' + encodeURIComponent(item.slug) + '/' : '';
      // Every card is headed: by its product ("About the Apple III"), or
      // by what kind of fact it is.
      const subject = e.kind === 'p' && item.name
        ? '<p class="fact-card-subject"><span class="fact-card-about">About the</span> <a href="' + productHref + '">' + escapeHtml(item.name) + '</a></p>'
        : '<p class="fact-card-kind">' + (e.kind === 's' ? 'By the numbers' : 'Did you know?') + '</p>';
      const when = '<p class="fact-date">' + dayText(e.shown) + (e.kind === 's' ? ' &middot; Kept up to date' : '') + '</p>';
      const more = e.kind === 'f' ? '<a class="fact-more-link" href="/facts/' + encodeURIComponent(item.key.slice(2)) + '/">Read more &rarr;</a>'
        : e.kind === 'p' && productHref ? '<a class="fact-more-link" href="' + productHref + '">More on the ' + escapeHtml(item.name) + ' &rarr;</a>' : '';
      // Tiles are all one size, so a short fact is set larger and a long
      // one smaller (see .fact-card--short and --long in styles.css).
      const size = item.plain.length <= 130 ? ' fact-card--short' : item.plain.length > 300 ? ' fact-card--long' : '';
      return '<article class="fact-card fact-card--product fact-card--' + (e.kind === 'p' ? 'about-product' : e.kind === 's' ? 'statistic' : 'published') + size + (e.today ? ' fact-card--today' : '') + '" data-fact-key="' + escapeHtml(item.key) + '" data-search="' + escapeHtml((item.name ? item.name + ' ' : '') + item.plain) + '">' +
        (e.today ? '<p class="fact-today">On the homepage today</p>' : '') +
        subject +
        '<p class="fact-text">' + escapeHtml(item.plain) + '</p>' +
        '<div class="fact-card-foot">' + when + more + '</div>' +
        '</article>';
    };

    // Only facts already shown on the homepage: by year, then month, newest first.
    // options.onlyMonth ('2026-10'): that month alone, without the year and
    //   month headings (a month's own page has them as its title).
    // options.recentMonths (2): every month is there, so a search finds any
    //   fact, but those before the latest two carry facts-month--older (and
    //   a year left with only those, facts-year--older), which the page
    //   hides until someone searches.
    let diary = entries.filter((e) => e.shown).sort((a, b) => (b.shown < a.shown ? -1 : b.shown > a.shown ? 1 : 0) || keyOrder(a, b));
    if (options.onlyMonth) {
      diary = diary.filter((e) => e.shown.slice(0, 7) === options.onlyMonth);
      return diary.length ? '<div class="facts-grid">' + diary.map(card).join('') + '</div>' : '';
    }
    const months = Array.from(new Set(diary.map((e) => e.shown.slice(0, 7))));
    // options.showMonth ('2026-10'): a month's own page once the browser has
    //   every fact: that month shows, and the rest wait for a search.
    const recent = options.showMonth ? [options.showMonth] : options.recentMonths ? months.slice(0, options.recentMonths) : months;
    const isOlder = (m) => recent.indexOf(m) === -1;
    let diaryHtml = '';
    let year = '';
    let month = '';
    diary.forEach((e) => {
      const y = e.shown.slice(0, 4);
      const m = e.shown.slice(0, 7);
      if (m !== month) {
        if (month) diaryHtml += '</div></section>';
        if (y !== year) {
          if (year) diaryHtml += '</section>';
          const yearOlder = months.filter((mm) => mm.slice(0, 4) === y).every(isOlder);
          diaryHtml += '<section class="facts-year' + (yearOlder ? ' facts-year--older' : '') + '" data-year="' + y + '"><h2 class="facts-year-title">' + y + '</h2>';
          year = y;
        }
        diaryHtml += '<section class="facts-month' + (isOlder(m) ? ' facts-month--older' : '') + '" data-month="' + m + '"><h3 class="facts-month-title">' + MONTH_NAMES_LONG[Number(m.slice(5, 7)) - 1] + ' <span class="facts-month-year">' + y + '</span></h3><div class="facts-grid">';
        month = m;
      }
      diaryHtml += card(e);
    });
    if (month) diaryHtml += '</div></section></section>';

    return diaryHtml;
  }

  // The months with facts shown on the homepage, newest first:
  // [{ month: '2026-10', count: 31 }]. For the Facts page's archive links
  // and each month's own page.
  function factsDiaryMonths(facts, products, opts) {
    const options = opts || {};
    const today = new Date().toISOString().slice(0, 10);
    const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d);
    const pool = {};
    dailyFactPool(products, facts).forEach((item) => { if (!(item.pin && item.pin > today)) pool[item.key] = true; });
    const shownOn = {};
    (options.history || []).forEach((h) => {
      if (h && h.key && pool[h.key] && isDay(h.date) && h.date <= today && (!shownOn[h.key] || h.date > shownOn[h.key])) shownOn[h.key] = h.date;
    });
    if (options.todayKey && pool[options.todayKey] && !shownOn[options.todayKey]) shownOn[options.todayKey] = today;
    const counts = {};
    Object.keys(shownOn).forEach((k) => { const m = shownOn[k].slice(0, 7); counts[m] = (counts[m] || 0) + 1; });
    return Object.keys(counts).sort().reverse().map((m) => ({ month: m, count: counts[m] }));
  }

  // --- X posts: ideas worked out from the site's own data, the post
  // text, and a request for Claude to write posts. X only: nothing here
  // is saved or shown on the website.

  // The product a post is about: the longest product name it mentions,
  // ignoring spacing and punctuation ("iPod Hi-Fi" matches "iPod HiFi").
  // The product a text is about: the one it names first ("The iPhone 11
  // cost less than the iPhone XR" is about the iPhone 11), and of names
  // starting at the same place the longest ("iPhone 11 Pro" over "iPhone 11").
  function productNamed(text, products) {
    const squash = (str) => String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const hay = squash(text);
    let best = null;
    let bestAt = Infinity;
    (products || []).forEach((p) => {
      const name = squash(p && p.name);
      if (name.length <= 2) return;
      const at = hay.indexOf(name);
      if (at === -1) return;
      if (at < bestAt || (at === bestAt && name.length > squash(best.name).length)) { best = p; bestAt = at; }
    });
    return best;
  }

  // The page of this site a post is about, for the link under it:
  // { path, product } or { path, family }, or null. It is what the words
  // name first. An exact model gets its own page, also when it is named
  // another way ("the original Apple TV", "the 4th-generation iPod
  // nano"); a line named on its own ("older iPhones") gets the page of
  // the whole line, never that of the one model that shares its name.
  // title: the card's title, which says the subject outright.
  const familySlug = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
  function pageNamed(text, products, title) {
    const inText = pageIn(text, products);
    const inTitle = title ? pageIn(title, products) : null;
    if (!inTitle || inTitle.product) return inTitle || inText;
    return inText && inText.product && inText.product.category === inTitle.family ? inText : inTitle;
  }
  function pageIn(text, products) {
    const list = (products || []).filter((p) => p && p.slug && p.name);
    const squash = (str) => String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    // The words run together, and where each one starts and ends in that.
    const words = String(text || '').toLowerCase().replace(/[\u2019']s\b/g, ' ').split(/[^a-z0-9]+/).filter(Boolean);
    const starts = {};
    const ends = {};
    let hay = '';
    words.forEach((w, i) => { starts[hay.length] = i; hay += w; ends[hay.length] = i; });
    const find = (name) => {
      const n = squash(name);
      if (n.length <= 2) return null;
      for (let at = hay.indexOf(n); at !== -1; at = hay.indexOf(n, at + 1)) {
        if (!(at in starts)) continue;
        // (A plural counts: "older iPhones".)
        const end = at + n.length in ends ? at + n.length : hay[at + n.length] === 's' && at + n.length + 1 in ends ? at + n.length + 1 : -1;
        if (end !== -1) return { at, size: n.length, before: words.slice(0, starts[at]), after: words.slice(ends[end] + 1) };
      }
      return null;
    };
    const lines = {};
    list.forEach((p) => { if (p.category && !/\/|^(?:other|accessories|displays)$/i.test(String(p.category).trim())) (lines[p.category] = lines[p.category] || []).push(p); });
    let best = null;
    const offer = (hit, what) => {
      if (hit && (!best || hit.at < best.at || (hit.at === best.at && hit.size > best.size))) best = Object.assign({}, hit, what);
    };
    list.forEach((p) => {
      // A model with its line's own name (the first iPhone is "iPhone").
      const shared = lines[p.category] && lines[p.category].length > 1 && squash(p.name) === squash(p.category);
      if (!shared) offer(find(p.name), { product: p });
    });
    Object.keys(lines).forEach((family) => offer(find(family), { family }));
    if (!best) return null;
    if (best.family) best.product = modelMeant(best, lines[best.family]);
    if (best.product) return { path: '/products/' + best.product.slug + '/', product: best.product };
    return { path: '/categories/' + familySlug(best.family) + '/', family: best.family };
  }
  // The model of a line that the words just before its name pick out.
  function modelMeant(hit, models) {
    const released = (p) => String((p.refresh_history || []).slice().sort()[0] || '9999');
    const oldest = () => models.slice().sort((a, b) => (released(a) < released(b) ? -1 : 1))[0];
    const near = hit.before.slice(-3);
    const last = near[near.length - 1] || '';
    if (last === 'original') return oldest();
    // "The first Apple TV went on sale", not "the first iPod with video".
    if (last === 'first' && !/^(?:to|with|that|of|in|without|whose|made|model|ever)$/.test(hit.after[0] || '') && !/^(?:was|is|as|be)$/.test(near[near.length - 3] || '')) return oldest();
    if (/^(?:generation|gen)$/.test(last)) {
      const nth = near[near.length - 2] || '';
      const n = ORDINALS.indexOf(nth) !== -1 ? ORDINALS.indexOf(nth) + 1 : Number((nth.match(/^(\d+)(?:st|nd|rd|th)$/) || [])[1] || 0);
      if (!n) return null;
      const named = models.filter((p) => new RegExp('\\b' + n + '(?:st|nd|rd|th) gen', 'i').test(p.name));
      // The plainest name of several ("Apple TV", not "Apple TV 4K").
      return named.sort((a, b) => a.name.length - b.name.length)[0] || (n === 1 ? oldest() : null);
    }
    if (/^(?:19|20)\d\d$/.test(last)) {
      const then = models.filter((p) => released(p).slice(0, 4) === last);
      return then.length === 1 ? then[0] : null;
    }
    return null;
  }

  // #Apple plus the product's family, e.g. "#Apple #iPhone" for the
  // iPhone 14 Pro: the broad tags people follow and search, never one
  // made from a model's full name.
  const FAMILY_HASHTAGS = [['vision pro', '#VisionPro'], ['apple tv', '#AppleTV'], ['airtag', '#AirTag'], ['apple pencil', '#ApplePencil'],
    ['airpods', '#AirPods'], ['homepod', '#HomePod'], ['ipod', '#iPod'], ['iphone', '#iPhone'], ['ipad', '#iPad'], ['watch', '#AppleWatch'],
    ['mac', '#Mac'], ['powerbook', '#Mac'], ['ibook', '#Mac'], ['performa', '#Mac'], ['quadra', '#Mac'], ['centris', '#Mac'],
    // Older lines with no tag of their own that people follow.
    ['apple ii', '#RetroComputing'], ['apple i', '#RetroComputing'], ['lisa', '#RetroComputing'], ['newton', '#RetroComputing'],
    ['siri remote', '#AppleTV'], ['studio display', '#Mac'], ['pro display', '#Mac'], ['magsafe', '#iPhone']];
  function familyHashtag(words) {
    const lower = String(words || '').toLowerCase();
    const hit = FAMILY_HASHTAGS.find(([word]) => lower.indexOf(word) !== -1);
    return hit ? hit[1] : null;
  }
  function hashtagsFor(text, products) {
    const tags = ['#Apple'];
    if (/\bapple event\b|\bkeynote\b|\bevent\b/i.test(String(text || ''))) {
      tags.push('#AppleEvent');
      return tags;
    }
    // The product's family first ("Other" says nothing, so its name),
    // then whatever product line the text mentions.
    const product = productNamed(text, products);
    const tag = (product && (familyHashtag(product.category) || familyHashtag(product.name))) || familyHashtag(text);
    // Always two: #Apple and the product line's own tag, or, with no
    // line to name, the widest tag that still fits (old kit or tech).
    const old = product && product.discontinued && String(product.discontinued_date || '') < '2008';
    tags.push(tag || (old ? '#RetroComputing' : '#Tech'));
    return tags;
  }

  // Hashtags inside the sentence rather than in a row at the end: the
  // first "Apple" becomes #Apple, and the first product line named
  // becomes its tag ("the #iPhone 17 Pro", "#MacBookPro", "#AppleWatch
  // Series 3"). The model after the line's name stays as written, so the
  // tag is the one people follow. At most those two.
  // Words after "Apple" that make it part of another name.
  const APPLE_NAMES = 'Watch|TV|Pencil|Vision|Music|Pay|Store|Stores|Sunset|Park|Intelligence|silicon|Newsroom|Card|Arcade|Maps|Fitness|News|Books|One|ID|I|II|III|IIe|IIc|IIGS|Lisa|Support|Podcasts|Wallet|Cash|Studio|Silicon|Computer|Inc|Insider|Sports|Invites|Park|Account|Business|Savings|Care|Camp|Glass|Car|Ring|Home|HomeView|Display';
  const APPLE_ALONE = new RegExp('(?<![#@\\w./\u2019\'-])Apple(?![\\w-])(?!\\s+(?:' + APPLE_NAMES + ')\\b)', '');
  // A product line as a tag: its leading words without figures, joined
  // ("MacBook Pro" -> "MacBookPro", "PowerBook G4" -> "PowerBook",
  // "Macintosh Quadra" -> "Macintosh"). '' when nothing usable is left.
  function lineTagWords(name) {
    const words = String(name || '').trim().split(/\s+/);
    const keep = [];
    for (let i = 0; i < words.length; i++) {
      if (!/^[A-Za-z]+$/.test(words[i]) || /^(?:series|generation|gen|inch)$/i.test(words[i])) break;
      keep.push(words[i]);
      if (/^macintosh$/i.test(words[i])) break;
    }
    return keep;
  }
  function tagLines(products) {
    const names = {};
    (products && products.length ? products : cardProducts || []).forEach((p) => { if (p && p.category && !/\/|^other$|^accessories$|^displays$/i.test(String(p.category).trim())) names[appleName(p.category)] = true; });
    // The lines everyone knows, for a post about one the site doesn't list.
    ['Vision Pro', 'Apple TV', 'AirTag', 'Apple Pencil', 'AirPods', 'AirPods Pro', 'AirPods Max', 'HomePod', 'HomePod mini', 'iPod', 'iPhone', 'iPad', 'iPad mini', 'iPad Air', 'iPad Pro',
      'Apple Watch', 'Apple Watch Ultra', 'MacBook', 'MacBook Pro', 'MacBook Air', 'iMac', 'Mac', 'Mac mini', 'Mac Studio', 'Mac Pro',
      'CarPlay', 'Siri', 'iOS', 'iPadOS', 'macOS', 'watchOS', 'tvOS', 'visionOS'].forEach((n) => { names[n] = true; });
    // "Lisa" alone is as likely a person, so only "Apple Lisa" is the
    // computer; a line that comes down to "Apple" alone ("Apple 1") is
    // no product tag at all.
    if (names.Lisa) { delete names.Lisa; names['Apple Lisa'] = true; }
    return Object.keys(names).map((name) => ({ name, words: lineTagWords(name) })).filter((l) => l.words.length && l.words.join('').length > 2 && !/^apple$/i.test(l.words.join(' ')))
      .sort((a, b) => b.words.join(' ').length - a.words.join(' ').length);
  }
  function xInlineTags(text, products) {
    let out = String(text || '');
    if (!out.trim()) return out;
    // Never inside a link, a handle or a tag already there.
    const safe = (index) => !/(?:https?:\/\/|[@#])\S*$/.test(out.slice(0, index));
    // The product line: the first one named, and the longest name there
    // ("iPad mini" rather than "iPad").
    let hit = null;
    tagLines(products).forEach((line) => {
      const re = new RegExp('(?<![#@\\w./-])' + line.words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+') + '(s?)(?![\\w])(?!\\s+OS\\b)', 'i');
      const m = re.exec(out);
      if (!m || !safe(m.index)) return;
      // "MAC address" is not the Mac. (A plural keeps its s: "#Macs".)
      if (m[0] === m[0].toUpperCase() && line.name !== line.name.toUpperCase()) return;
      if (!hit || m.index < hit.index || (m.index === hit.index && m[0].length > hit.text.length)) hit = { index: m.index, text: m[0], tag: '#' + line.words.join('') + m[1] };
    });
    if (hit) out = out.slice(0, hit.index) + hit.tag + out.slice(hit.index + hit.text.length);
    const apple = APPLE_ALONE.exec(out);
    if (apple && safe(apple.index) && !/^#Apple$/i.test(hit ? hit.tag : '')) out = out.slice(0, apple.index) + '#Apple' + out.slice(apple.index + 5);
    return out;
  }
  // The same post with those tags turned back into words, for the card
  // and for keeping a draft's text plain. A tag that isn't one of these
  // (one the writer typed) is left alone.
  function xUntag(text, products) {
    const lines = {};
    tagLines(products).forEach((l) => { lines[l.words.join('').toLowerCase()] = l.words.join(' '); });
    lines.apple = 'Apple';
    return String(text || '').replace(/(?<![\w&])#([A-Za-z][A-Za-z0-9]*)/g, (whole, tag) => {
      const t = tag.toLowerCase();
      if (lines[t]) return lines[t];
      return /s$/.test(t) && lines[t.slice(0, -1)] ? lines[t.slice(0, -1)] + tag.slice(-1) : whole;
    });
  }

  // A written post shortened, if need be, so that with whatever goes out
  // with it (opts: hashtags, a link in the post) it fits X's 280.
  function xFitText(text, opts) {
    const o = opts || {};
    const fits = (t) => xPostLength(xPostText(t, o)) <= 280;
    // A fact a little too long keeps all it says and loses its "Did you
    // know?" instead, before any sentence is dropped.
    const body = String(text || '').trim();
    const bare = body.replace(/^did you know\?\s*/i, '');
    if (!fits(body) && bare !== body && fits(bare)) return bare;
    return shortenToFit(text, fits);
  }

  // The text that goes to X: the post, with #Apple and the product line
  // as hashtags where the words name them (xInlineTags; opts.hashtags
  // false leaves them out), then a link if wanted. It opens with an
  // emoji picked for it (leadEmoji), unless the writer put one there
  // already or opts.emoji is false.
  function xPostText(text, opts) {
    const o = opts || {};
    const extras = [];
    if (o.link) extras.push(o.link);
    let body = String(text || '').trim();
    const lead = body && o.emoji !== false && !startsWithEmoji(body) ? leadEmoji(body + (o.link ? ' ' + o.link : ''), o.products) + ' ' : '';
    if (o.hashtags !== false) body = xInlineTags(body, o.products);
    return lead + body + (extras.length ? '\n\n' + extras.join('\n') : '');
  }

  // The reply that carries a post's link. The post goes out without one
  // (whether X holds a link against a post is disputed: X says not, the
  // larger studies of small accounts say it does) and this follows under
  // it, saying what the link is.
  function xLinkReply(link, products) {
    const url = String(link || '').trim();
    if (!/^https?:\/\//i.test(url)) return '';
    if (!/^https?:\/\/(?:www\.)?applesunset\.com(?:\/|$)/i.test(url)) return 'Source: ' + url;
    const product = (products || []).find((p) => p && p.slug && url.indexOf('/products/' + p.slug + '/') !== -1);
    if (product) return 'The full timeline of the ' + appleName(product.name) + ': ' + url;
    const line = (url.match(/\/categories\/([a-z0-9-]+)\//) || [])[1];
    const family = line && (products || []).map((p) => p && p.category).find((c) => c && familySlug(c) === line);
    if (family) return 'The full ' + appleName(family) + ' timeline: ' + url;
    if (/\/facts\//.test(url)) return 'More Apple facts and figures: ' + url;
    if (/\/events\//.test(url)) return 'The event in full: ' + url;
    if (/\/gallery\//.test(url)) return 'More photos: ' + url;
    return 'More at Apple Sunset: ' + url;
  }

  // --- The card under an X post. X can't be handed an image, only a
  // link, and it shows that link's preview image. So the card is saved
  // to storage and the post links to /c/<key>/<page>: a tiny page whose
  // preview is the card, which sends people straight on to <page>.
  function xCardKey(text, label, fields, outsideLink) {
    // The writer's own headline and line are part of the address.
    const own = fields ? '\n' + cardHeadline(fields.headline) + '\n' + String(fields.line || '').trim() +
      (fields.title !== undefined || fields.icon ? '\n' + String(fields.title || '').trim() + '\n' + String(fields.icon || 'auto').trim() : '') +
      (String(fields.source || '').trim() ? '\nsource:' + String(fields.source).trim() : '') +
      (fields.layout ? '\nlayout:' + fields.layout + '\nphoto:' + String(fields.photoKey || '') + '\nstat:' + String(fields.headline || '').trim() : '') +
      (fields.photoKeys ? '\nphotos:' + fields.photoKeys.join(',') : '') : '';
    // A card for another site's article forwards there, so the article is
    // part of its address too.
    const away = outsideLink ? '\nlink:' + outsideLink : '';
    // "card7": the blue suite, icons without a box, the plain sun as the
    // logo, a figure and its words together beside photos. Each style has an address of its own, so X
    // shows the new look and never a card kept from the old one.
    const style = cardStyle(label, fields).id;
    return factKey('card7:' + style + '\n' + String(label || '') + '\n' + String(text || '').trim() + own + away);
  }

  // outsideLink: an article on another site the card should open. It is
  // saved beside the image (x-cards/<key>.json), and the card page
  // (netlify/functions/card.mjs) forwards there; only cards made here
  // can, so the card address can't be used to send people anywhere else.
  async function uploadXCard(client, text, label, fields, outsideLink) {
    // Why it failed, in words, for the composer to show
    // (uploadXCard.lastError), rather than just "it didn't save".
    uploadXCard.lastError = '';
    const fail = (why) => { uploadXCard.lastError = why; return null; };
    const key = xCardKey(text, label, fields, outsideLink);
    let file;
    try { file = await factImageFile(String(text || '').trim(), label, fields); } catch (err) { return fail('the card image couldn\u2019t be made: ' + err.message); }
    if (!file) return fail('the card image couldn\u2019t be made');
    const bucket = client.storage.from(CARD_BUCKET);
    const reason = (e) => 'the card didn\u2019t save: ' + (e.message || e.error || ('error ' + (e.statusCode || '')));
    let res;
    try { res = await bucket.upload('x-cards/' + key + '.png', file, { contentType: 'image/png' }); } catch (err) { return fail(reason(err)); }
    const exists = (e) => /exist|duplicate/i.test(e.message || '') || String(e.statusCode) === '409';
    if (res.error && !exists(res.error)) return fail(reason(res.error));
    if (outsideLink) {
      const json = new Blob([JSON.stringify({ link: outsideLink })], { type: 'application/json' });
      const saved = await bucket.upload('x-cards/' + key + '.json', json, { contentType: 'application/json' });
      if (saved.error && !exists(saved.error)) return fail(reason(saved.error));
    }
    return key;
  }

  // The link to post: the card page, forwarding to the chosen page on
  // this site (the homepage when there is none, or it is elsewhere).
  function xCardLink(origin, key, link) {
    let path = '/';
    try {
      const url = new URL(link || '/', origin);
      if (url.origin === new URL(origin).origin) path = url.pathname;
    } catch (err) { /* not a link: use the homepage */ }
    return origin + '/c/' + key + path;
  }

  // Opens a card link the way X will, before it's posted: the card page
  // must load and name this card, and the card image must load.
  async function checkXCardLink(origin, key, outsideLink) {
    try {
      const res = await fetch(origin + '/c/' + key + '/', { cache: 'no-store' });
      if (!res.ok) return { ok: false, reason: 'the card page answered ' + res.status };
      const html = await res.text();
      const m = html.match(/<meta property="og:image" content="([^"]+)"/);
      if (!m || m[1].indexOf('x-cards/' + key) === -1) return { ok: false, reason: 'the card page doesn\u2019t show this card' };
      // For another site's article, the card must open that article.
      if (outsideLink) {
        const c = html.match(/<link rel="canonical" href="([^"]+)"/);
        if (!c || c[1].replace(/&amp;/g, '&') !== outsideLink) return { ok: false, reason: 'the card would open Apple Sunset, not the article' };
      }
      const img = await loadImage(m[1].replace(/&amp;/g, '&') + '?check=' + Date.now(), true);
      if (!img) return { ok: false, reason: 'the card image didn\u2019t load' };
      return { ok: true, reason: '' };
    } catch (err) {
      return { ok: false, reason: 'the card page couldn\u2019t be reached' };
    }
  }

  // How long X counts it: every link counts as 23 characters.
  function xPostLength(full) {
    return String(full || '').replace(/https?:\/\/\S+/g, 'x'.repeat(23)).length;
  }

  // What the counter says after "N / 280 characters": nothing when it
  // fits; when it doesn't, whether dropping the hashtags line would do.
  function xLengthNote(post, hashtagsOn) {
    const len = xPostLength(post);
    if (len <= 280) return '';
    const without = hashtagsOn ? xWithoutHashtags(post) : post;
    return without !== post && /\n\s*#\w/.test(post) && xPostLength(without) <= 280
      ? ' \u2014 too long for X. Without the hashtags it fits'
      : ' \u2014 too long for X, shorten it a little';
  }

  // The post with its line of hashtags taken out.
  function xWithoutHashtags(post) {
    return String(post || '').replace(/\n*(?:#[A-Za-z0-9_]+[ \t]*)+(?=\n|$)/, '');
  }

  // Why the send buttons are off when a post is too long, for the line
  // under it, and whether taking the hashtags out would fix it.
  function xOverNote(post) {
    const len = xPostLength(post);
    if (!post || len <= 280) return null;
    const over = len - 280;
    const without = xWithoutHashtags(post);
    const tagsFix = without !== post && xPostLength(without) <= 280;
    return {
      text: 'This is ' + over + ' character' + (over === 1 ? '' : 's') + ' over X\u2019s 280.' + (tagsFix ? ' Without the hashtags it fits.' : ' Shorten it to send it.'),
      tagsFix,
    };
  }

  function daysBetweenDates(a, b) { return Math.round((new Date(b) - new Date(a)) / 86400000); }

  // Post ideas from the products: on this day, coming soon, the longest
  // waits, each product's "Did you know?", and the site-wide statistics.
  // A product's fact, made to stand alone. On its own page "Only the Pro
  // Max got the 5x zoom" or "this computer" is clear; as a post it says
  // nothing about which product. When the fact doesn't name its product,
  // the name goes in front: "Did you know? iPhone 15 Pro Max: Only the
  // Pro Max got the 5x zoom."
  function namesProduct(text, product) {
    const squash = (str) => String(str || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const hay = squash(text);
    const full = squash(product && product.name);
    // The name without its bracketed part ("MacBook Pro (15-inch, Early
    // 2011)" is named by "the MacBook Pro"), when that is still telling.
    const base = squash(String((product && product.name) || '').replace(/\s*\(.*$/, ''));
    return (full.length > 2 && hay.indexOf(full) !== -1) || (base.length >= 6 && /\d|pro|air|mini|max|plus|ultra|nano|shuffle|touch|classic/.test(base) && hay.indexOf(base) !== -1);
  }
  // A fact written for its product's page often opens "This computer
  // ..." or "This was ...". Away from that page the product's name takes
  // those words' place, so it reads as one plain sentence: "The Macintosh
  // Centris 650 took over from the Quadra 700 ...".
  const THIS_PRODUCT = /^this\s+(?:computer|machine|model|mac|macintosh|laptop|notebook|desktop|phone|tablet|watch|display|monitor|speaker|device|product|one)\b|^this(?=\s+(?:was|is)\b)/i;
  function factWithContext(text, product) {
    const body = String(text || '').trim();
    if (!body || !product || !product.name || namesProduct(body, product)) return body;
    const opener = /^did you know\?\s*/i.exec(body);
    const rest = opener ? body.slice(opener[0].length) : body;
    const name = appleName(product.name);
    const said = THIS_PRODUCT.exec(rest);
    return (opener ? 'Did you know? ' : '') + (said ? 'The ' + name + rest.slice(said[0].length) : name + ': ' + rest);
  }
  // Can someone who has never seen the product's page follow this? Not
  // when it points at something it doesn't name ("that September", "all
  // three", "It was ...").
  const VAGUE_MONTH = '(?:january|february|march|april|may|june|july|august|september|october|november|december)';
  const VAGUE_RE = new RegExp('^(?:it|its|they|their|these|those|both|he|she|neither|that|here|not only)\\b' +
    '|\\bthat\\s+(?:' + VAGUE_MONTH + '|spring|summer|autumn|winter|year|month|week|day|morning|event|time)\\b' +
    '|\\b(?:the same|this)\\s+(?:year|month|week|event|announcement|release)\\b' +
    '|\\ball\\s+(?:two|three|four|five|[2-5])\\b' +
    '|\\bthis\\s+(?:computer|machine|model|version|one|size|generation)\\b', 'i');
  const THIS_ANYWHERE = /\bthis\s+(?:computer|machine|model|mac|macintosh|laptop|notebook|desktop|phone|tablet|watch|display|monitor|speaker|device|product|iphone|ipad|ipod|imac|macbook|powerbook|homepod)\b(?!['\u2019-])/i;
  const TIME_WORDS_RE = /\b((?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[-\s](?:one|two|three|four|five|six|seven|eight|nine))?|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen))(?=\s+(?:years?|months?|weeks?|days?|hours?|minutes?)\b)/gi;
  // A product fact as a post for X that makes sense on its own: the
  // product named in the sentence itself (never "Name: ..."), the year it
  // came out where nothing else dates it, figures for spans of time, and
  // only as many whole sentences as keep it short. '' when the fact can't
  // be made to stand alone that way.
  function factPost(text, product, max) {
    const limit = max || 220;
    let body = String(text || '').replace(/\s+/g, ' ').trim().replace(/^did you know\?\s*/i, '');
    if (!body) return '';
    if (product && product.name) {
      const name = appleName(product.name);
      const year = (/^\d{4}/.exec(pastReleases(product)[0] || '') || [])[0];
      const first = leadSentences(body, 1);
      if (!namesProduct(first, product)) {
        const lead = THIS_PRODUCT.exec(first);
        const said = lead || THIS_ANYWHERE.exec(first);
        if (!said) return '';
        const dated = product.discontinued && year && !/\d{4}|\(/.test(name) && !/\b(?:19|20)\d\d\b/.test(first) ? ' (' + year + ')' : '';
        const at = said.index;
        body = body.slice(0, at) + (at === 0 ? 'The ' : 'the ') + name + dated + body.slice(at + said[0].length);
      }
    }
    body = body.replace(TIME_WORDS_RE, (m) => numbersAsFigures(m));
    const first = leadSentences(body, 1);
    if (VAGUE_RE.test(first)) return '';
    const room = limit - 'Did you know? '.length;
    if (first.length > room) return '';
    // A short opening leaves people asking "how?" or "why?": it takes the
    // sentence that answers it, up to what a post on X can hold.
    const kept = leadSentences(body, room);
    return 'Did you know? ' + (kept.length < 110 ? leadSentences(body, 245) : kept);
  }

  // When a fact won't stand alone, a post from the site's own figures
  // for the product: the most striking of its launch price against the
  // model before it, how briefly (or how long) it was sold, and the wait
  // for it. With the card's headline and line. null when there is nothing
  // worth saying.
  function figurePost(product, allProducts) {
    if (!product || !product.name) return null;
    const list = allProducts || [];
    const name = appleName(product.name);
    const releases = pastReleases(product);
    const first = releases[0];
    if (!first) return null;
    const monthYear = (iso) => (/^\d{4}-\d{2}/.test(iso) ? new Date(iso.slice(0, 7) + '-15').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : iso);
    const full = (iso) => /^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''));
    const prev = product.previous_model ? list.find((p) => p.slug === product.previous_model) : null;
    const next = list.find((p) => p.previous_model === product.slug && pastReleases(p)[0]);
    const out = [];
    const mine = parsePrice(product.price);
    const theirs = prev ? parsePrice(prev.price) : null;
    // iPhone prices before 2017 were often the price with a phone contract,
    // so they can't be compared fairly.
    const contract = /iphone/i.test(name) && (first < '2017' || String(pastReleases(prev || {})[0] || '9') < '2017');
    if (mine && theirs && !contract && mine.symbol === theirs.symbol && theirs.value > 0) {
      const diff = Math.round((mine.value - theirs.value) * 100) / 100;
      const pct = Math.abs(diff) / theirs.value;
      if (pct >= 0.12) {
        const money = (v) => mine.symbol + Math.abs(v).toLocaleString('en-GB');
        out.push({ score: 40 + pct * 100, text: 'Apple launched the ' + name + ' in ' + first.slice(0, 4) + ' at ' + money(mine.value) + ', ' + money(diff) + (diff < 0 ? ' less' : ' more') + ' than the ' + appleName(prev.name) + ' it replaced.',
          headline: money(diff) + (diff < 0 ? ' less' : ' more'), line: 'Launched at ' + money(mine.value) + ' in ' + first.slice(0, 4) + '. The ' + appleName(prev.name) + ' before it was ' + money(theirs.value) + '.' });
      }
    }
    const gone = product.discontinued_date;
    if (product.discontinued && full(gone) && full(first)) {
      const days = daysBetweenIso(first, gone);
      const after = next ? ', when the ' + appleName(next.name) + ' took over' : '';
      const span = spanText(days);
      if (days > 0) {
        const brief = days < 330;
        out.push({ score: brief ? 90 - days / 10 : days > 1460 ? 45 + days / 100 : 20,
          text: 'Apple sold the ' + name + ' for ' + (brief ? 'only ' : '') + span + '. It went on sale in ' + monthYear(first) + ' and was gone by ' + monthYear(gone) + after + '.',
          headline: span.replace(/^about /, ''), line: 'On sale from ' + monthYear(first) + ' to ' + monthYear(gone) + '.' });
      }
    }
    const before = prev ? pastReleases(prev).pop() : null;
    if (before && full(before) && full(first) && before < first) {
      const days = daysBetweenIso(before, first);
      if (days > 900) out.push({ score: 30 + days / 60, text: 'Apple took ' + spanText(days) + ' to follow the ' + appleName(prev.name) + ' with the ' + name + ', which arrived in ' + monthYear(first) + '.',
        headline: spanText(days).replace(/^about /, ''), line: 'The wait between the ' + appleName(prev.name) + ' and the ' + name + '.' });
    }
    const best = out.sort((a, b) => b.score - a.score).find((o) => ('Did you know? ' + o.text).length <= 240);
    return best ? { text: 'Did you know? ' + best.text, title: name, headline: best.headline, line: best.line, striking: best.score >= 40 } : null;
  }

  // The post for a product's "Did you know?": its written fact when that
  // stands alone, else the site's figures. { text, title?, headline?,
  // line?, striking } or null. striking: worth posting unasked; false for
  // an ordinary run on sale, which is only the best there is.
  function factPostFor(text, product, allProducts) {
    const written = factPost(text, product);
    if (written) return { text: written, striking: true };
    return figurePost(product, allProducts);
  }

  // The emoji a post opens with, to catch the eye: by what kind of post
  // it is, else by the product line it is about.
  const FAMILY_EMOJI = [['vision pro', '\ud83e\udd7d'], ['apple tv', '\ud83d\udcfa'], ['siri remote', '\ud83d\udcfa'], ['airtag', '\ud83d\udccd'], ['apple pencil', '\u270f\ufe0f'],
    ['airpods', '\ud83c\udfa7'], ['homepod', '\ud83d\udd0a'], ['ipod', '\ud83c\udfb5'], ['iphone', '\ud83d\udcf1'], ['ipad', '\ud83d\udcf1'], ['watch', '\u231a'],
    ['display', '\ud83d\udda5\ufe0f'], ['imac', '\ud83d\udda5\ufe0f'], ['mac', '\ud83d\udcbb'], ['powerbook', '\ud83d\udcbb'], ['ibook', '\ud83d\udcbb'],
    ['apple ii', '\ud83d\udda5\ufe0f'], ['apple i', '\ud83d\udda5\ufe0f'], ['lisa', '\ud83d\udda5\ufe0f'], ['newton', '\ud83d\udcdf']];
  const startsWithEmoji = (text) => /^\s*(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}])/u.test(String(text || ''));
  function xWithoutLead(text) {
    return String(text || '').replace(/^\s*(?:(?:\p{Extended_Pictographic}|[\u{1F1E6}-\u{1F1FF}])[\ufe0f\u200d]*\s*)+/u, '');
  }
  function leadEmoji(text, products) {
    const s = String(text || '');
    const family = (words) => { const lower = String(words || '').toLowerCase(); const hit = FAMILY_EMOJI.find(([word]) => lower.indexOf(word) !== -1); return hit ? hit[1] : ''; };
    const product = productNamed(s, products);
    const mine = (product && (family(product.category) || family(product.name))) || family(s);
    if (/^on this day\b/i.test(s)) return '\ud83d\udcc5';
    if (/(^|\s)via\s+@?\w/i.test(s) && /https?:\/\//i.test(s)) return '\ud83d\uddde\ufe0f';
    if (/\bapple event\b|\bkeynote\b/i.test(s)) return '\ud83c\udf4e';
    if (/\bit\u2019s been [\d,]+ days? since\b|\bit's been [\d,]+ days? since\b|\bstill waiting\b/i.test(s)) return '\u23f3';
    if (/\bdays? to go\b|\barrives (?:on|in)\b|\bcoming soon\b/i.test(s)) return '\ud83d\ude80';
    if (/(^|\s)via\s+@?\w/i.test(s) && /https?:\/\//i.test(s)) return '\ud83d\uddde\ufe0f';
    if (/^did you know\b/i.test(s)) return mine || '\ud83d\udca1';
    return mine || '\ud83c\udf4e';
  }

  // --- Tagging other accounts in a post ("... @MacRumors"). Only ever
  // a suggestion for the writer to accept: X treats unasked-for mentions
  // sent in bulk or by automation as spam, so a tag has to be a real
  // credit (a source of the post, or someone it names), there are one or
  // two at most, and the same account isn't tagged day after day.
  // Every handle here was checked against the account's own page on X
  // (November 2026). Left out on purpose: @Apple (it never posts or
  // replies) and TidBITS (stopped posting on X in 2025). The order is the
  // order of preference: people and Apple-only sites first, as the ones
  // most likely to notice and share, then the big general tech sites.
  const X_ACCOUNTS = [
    { handle: 'markgurman', name: 'Mark Gurman', hosts: [], names: /\bMark Gurman\b|\bGurman\b/i },
    { handle: 'mingchikuo', name: 'Ming-Chi Kuo', hosts: [], names: /\bMing-?Chi Kuo\b/i },
    { handle: 'gruber', name: 'John Gruber', hosts: ['daringfireball.net'], names: /\bJohn Gruber\b|\bDaring Fireball\b/i },
    { handle: 'jsnell', name: 'Jason Snell', hosts: ['sixcolors.com'], names: /\bJason Snell\b|\bSix Colors\b/i },
    { handle: 'tim_cook', name: 'Tim Cook', hosts: [], names: /\bTim Cook\b/i },
    { handle: 'cultofmac', name: 'Cult of Mac', hosts: ['cultofmac.com'], names: /\bCult of Mac\b/i },
    { handle: 'ComputerHistory', name: 'Computer History Museum', hosts: ['computerhistory.org'], names: /\bComputer History Museum\b/i },
    { handle: 'MacRumors', name: 'MacRumors', hosts: ['macrumors.com'], names: /\bMacRumors\b/i },
    { handle: '9to5mac', name: '9to5Mac', hosts: ['9to5mac.com'], names: /\b9to5Mac\b/i },
    { handle: 'appleinsider', name: 'AppleInsider', hosts: ['appleinsider.com'], names: /\bAppleInsider\b/i },
    { handle: 'macworld', name: 'Macworld', hosts: ['macworld.com'], names: /\bMacworld\b/i },
    { handle: 'macstoriesnet', name: 'MacStories', hosts: ['macstories.net'], names: /\bMacStories\b/i },
    { handle: 'iFixit', name: 'iFixit', hosts: ['ifixit.com'], names: /\biFixit\b/i },
    { handle: 'internetarchive', name: 'Internet Archive', hosts: ['archive.org'], names: /\bInternet Archive\b|\bWayback Machine\b/i },
    { handle: 'technology', name: 'Bloomberg', hosts: ['bloomberg.com'], names: /\bBloomberg\b/i },
    { handle: 'verge', name: 'The Verge', hosts: ['theverge.com'], names: /\bThe Verge\b/i },
    { handle: 'engadget', name: 'Engadget', hosts: ['engadget.com'], names: /\bEngadget\b/i },
    { handle: 'arstechnica', name: 'Ars Technica', hosts: ['arstechnica.com'], names: /\bArs Technica\b/i },
    { handle: 'TechCrunch', name: 'TechCrunch', hosts: ['techcrunch.com'], names: /\bTechCrunch\b/i },
    { handle: 'WIRED', name: 'WIRED', hosts: ['wired.com'], names: /\bWIRED\b|\bWired magazine\b/ },
    { handle: 'CNET', name: 'CNET', hosts: ['cnet.com'], names: /\bCNET\b/ },
    { handle: 'techradar', name: 'TechRadar', hosts: ['techradar.com'], names: /\bTechRadar\b/i },
    { handle: 'TheRegister', name: 'The Register', hosts: ['theregister.com', 'theregister.co.uk'], names: /\bThe Register\b/ },
  ];
  const xAccount = (handle) => X_ACCOUNTS.find((a) => a.handle.toLowerCase() === String(handle || '').replace(/^@/, '').toLowerCase()) || null;
  // Accounts taken off the list in the admin (X posts, People): never
  // suggested, credited or replied to. [handles], set by whoever loads
  // the list.
  let offList = [];
  const xHideAccounts = (handles) => { offList = (handles || []).map((h) => String(h).toLowerCase()); };
  const xListed = () => X_ACCOUNTS.filter((a) => offList.indexOf(a.handle.toLowerCase()) === -1);
  const hostOfUrl = (url) => { try { return new URL(String(url || '')).hostname.toLowerCase().replace(/^www\./, ''); } catch (e) { return ''; } };
  // Who a post could fairly tag: accounts it names, and accounts whose
  // pages are among its sources (or the link it shares). Best first, each
  // with why: [{ handle, name, why: 'named' | 'source' }].
  function xTagSuggestions(post) {
    const o = post || {};
    const words = String(o.text || '');
    const hosts = (o.sources || []).map((s) => hostOfUrl(s && s.url)).concat(hostOfUrl(o.link)).filter(Boolean);
    const titles = (o.sources || []).map((s) => String((s && s.title) || '')).join(' \n ');
    const onHost = (a) => a.hosts.some((h) => hosts.some((x) => x === h || x.slice(-h.length - 1) === '.' + h));
    return xListed().map((a) => {
      const named = a.names.test(words);
      // A person is "a source" when their outlet is and a source's title names them.
      const source = onHost(a) || (!a.hosts.length && a.names.test(titles));
      return named || source ? { handle: a.handle, name: a.name, why: named ? 'named' : 'source' } : null;
    }).filter(Boolean);
  }
  // The handles already in a post, as written.
  function xTagged(text) {
    return (String(text || '').match(/(?<![\w@])@[A-Za-z0-9_]{1,15}\b/g) || []).map((t) => t.slice(1));
  }
  const hasTag = (text, handle) => xTagged(text).some((t) => t.toLowerCase() === String(handle).toLowerCase());
  // A post is its words, then (after a blank line) its hashtags and link.
  // (Only a last block that is nothing but hashtags and a link counts: a
  // post's own words may run to more than one paragraph.)
  const splitPost = (post) => { const s = String(post || ''); const m = /\n\n(?=(?:\s*(?:#\w+|https?:\/\/\S+))+\s*$)/.exec(s); return m ? [s.slice(0, m.index), s.slice(m.index)] : [s, '']; };
  // Tag an account: where the post names it, the name becomes the handle
  // ("MacRumors reports" -> "@MacRumors reports"); otherwise the handle
  // alone goes at the end of the words ("... @MacRumors"), with no "via".
  // Never first thing in the post, where X would read it as a reply.
  function xAddTag(post, handle) {
    const account = xAccount(handle);
    const h = account ? account.handle : String(handle || '').replace(/^@/, '');
    if (!h || hasTag(post, h)) return String(post || '');
    const [words, rest] = splitPost(post);
    if (account) {
      const m = account.names.exec(words);
      const lead = xWithoutLead(words);
      if (m && m.index > words.length - lead.length) return words.slice(0, m.index) + '@' + h + words.slice(m.index + m[0].length) + rest;
    }
    return words.replace(/\s+$/, '') + ' @' + h + rest;
  }
  // Take a tag out again: a handle at the end of the words goes (with the
  // "via" older posts gave it, once no handle is left after it); a handle
  // standing in for a name gets the name back.
  const X_TAG_JOINS = /(?:^|\s)(?:from|by|to|at|with|of|per|on|in|for|and|says|said|the)$/i;
  function xRemoveTag(post, handle) {
    const account = xAccount(handle);
    const h = account ? account.handle : String(handle || '').replace(/^@/, '');
    if (!h) return String(post || '');
    const [words, rest] = splitPost(post);
    const at = new RegExp('(?<![\\w@])@' + h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
    let out = words;
    // The handles the words end on: "... via @A @B" or "... @A @B".
    const end = /((?:\s+via)?)((?:\s+@[A-Za-z0-9_]{1,15})+)\s*$/i.exec(words);
    const before = end ? words.slice(0, end.index) : '';
    const single = end && end[2].trim().indexOf(' ') === -1;
    if (end && at.test(end[2]) && !(account && !end[1] && single && X_TAG_JOINS.test(before))) {
      const left = end[2].replace(at, '').replace(/\s+/g, ' ').replace(/\s+$/, '');
      out = before + (left ? end[1] + left : '');
    } else if (hasTag(out, h)) {
      out = out.replace(at, account ? account.name : '');
    }
    return out.replace(/[ \t]{2,}/g, ' ') + rest;
  }

  // What a release from years ago needs to mean something today: what it
  // cost and how long it lasted. '' when neither is known.
  function onThisDayDetail(p, released) {
    if (pastReleases(p)[0] !== released) return '';
    const price = /^[$\u00a3\u20ac]\s?\d[\d,.]*$/.test(String(p.price || '').trim()) ? String(p.price).trim() : '';
    const gone = p.discontinued && /^\d{4}-\d{2}-\d{2}$/.test(String(p.discontinued_date || '')) && p.discontinued_date > released ? spanText(daysBetweenIso(released, p.discontinued_date)) : '';
    if (price && gone) return ' It cost ' + price + ' and was sold for ' + gone + '.';
    return price ? ' It cost ' + price + '.' : gone ? ' It was sold for ' + gone + '.' : '';
  }
  function xPostIdeas(products, siteOrigin) {
    const list = products || [];
    const origin = siteOrigin || 'https://applesunset.com';
    const today = new Date().toISOString().slice(0, 10);
    const productLink = (p) => origin + '/products/' + p.slug + '/';
    const ideas = [];
    list.forEach((p) => {
      if (!p.slug) return;
      pastReleases(p).forEach((d) => {
        if (d.slice(5) === today.slice(5) && d.slice(0, 4) !== today.slice(0, 4)) {
          const years = Number(today.slice(0, 4)) - Number(d.slice(0, 4));
          ideas.push({ kind: 'On this day', text: 'On this day in ' + d.slice(0, 4) + ', Apple released the ' + p.name + '.' + onThisDayDetail(p, d) + ' That was ' + years + ' year' + (years === 1 ? '' : 's') + ' ago.', link: productLink(p), about: p.name });
        }
      });
      // The day it was discontinued, when the exact day is known.
      const gone = String(p.discontinued_date || '');
      if (p.discontinued && /^\d{4}-\d{2}-\d{2}$/.test(gone) && gone.slice(5) === today.slice(5) && gone.slice(0, 4) !== today.slice(0, 4)) {
        const years = Number(today.slice(0, 4)) - Number(gone.slice(0, 4));
        ideas.push({ kind: 'On this day', text: 'On this day in ' + gone.slice(0, 4) + ', Apple discontinued the ' + p.name + '. That was ' + years + ' year' + (years === 1 ? '' : 's') + ' ago.', link: productLink(p), about: p.name });
      }
      if (!p.discontinued) {
        const next = (p.refresh_history || []).filter((d) => d > today).sort()[0];
        if (next) {
          const days = daysBetweenDates(today, next);
          ideas.push({ kind: 'Coming soon', text: days + ' day' + (days === 1 ? '' : 's') + ' to go until the ' + p.name + ' arrives ' + onLongDate(next) + '.', link: productLink(p), about: p.name });
        }
      }
      const fact = plainText(p.did_you_know).replace(/\s+/g, ' ');
      const post = fact ? factPostFor(fact, p, list) : null;
      if (post) ideas.push({ kind: 'Did you know?', text: post.text, link: productLink(p), about: p.name });
    });
    // The longest waits for an update among products still on sale.
    list.filter((p) => p.slug && !p.discontinued)
      .map((p) => { const r = pastReleases(p); return { p, r, last: r[r.length - 1] }; })
      .filter((x) => x.last)
      .sort((a, b) => (a.last < b.last ? -1 : 1))
      .slice(0, 5)
      .forEach(({ p, r, last }) => {
        const days = daysBetweenDates(last, today);
        let text = 'It’s been ' + days.toLocaleString('en-GB') + (days === 1 ? ' day' : ' days') + ' since Apple last updated the ' + p.name + '.';
        if (r.length >= 2) {
          const gaps = r.slice(1).map((d, i) => daysBetweenDates(r[i], d)).filter((g) => g > 0);
          const avg = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 0;
          if (avg) text += days > avg ? ' Its usual gap between updates is about ' + avg.toLocaleString('en-GB') + ' days.' : ' Its usual gap is about ' + avg.toLocaleString('en-GB') + ' days, so it isn’t due yet.';
        }
        ideas.push({ kind: 'Still waiting', text, link: productLink(p), about: p.name });
      });
    if (list.length) generateFactCandidates(list).forEach((t) => ideas.push({ kind: 'By the numbers', text: t, link: origin + '/facts/' }));
    return ideas;
  }

  // --- Reply ideas: a ready-made reply to someone else's post about an
  // Apple product, saying the one thing this site knows that the story
  // may not: how long the line has gone without a new model, against its
  // own record. No link, no hashtags, nothing asked of anyone.

  // The account behind a story: the handle given, if it is one of the
  // checked ones (X_ACCOUNTS), else the one whose site the article is on.
  function xAccountFor(handle, url) {
    const given = xAccount(handle);
    if (given && xListed().indexOf(given) !== -1) return given;
    const host = hostOfUrl(url);
    return (host && xListed().find((a) => a.hosts.some((h) => host === h || host.slice(-h.length - 1) === '.' + h))) || null;
  }

  // The product line a story is about, from the name it was given ("iPad
  // mini", "HomePod", "iPhone 18 Pro"): a family of the site's by name
  // (a model number after it is fine: "iPad mini 8"), or the family of a
  // product it names in full. Never a looser match: "iPad Pro" is not
  // the iPad. { family, members } or null.
  function xReplyLine(named, products) {
    const squash = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
    const hay = squash(named);
    const list = (products || []).filter((p) => p && p.name && p.category);
    if (hay.length < 3) return null;
    // What may follow a family's name and still mean that family.
    const modelOnly = /^(?:\d+|generation|gen|st|nd|rd|th|m\d+|a\d+|inch)*$/;
    let family = '';
    list.forEach((p) => {
      const c = squash(p.category);
      if (c.length > 2 && hay.indexOf(c) === 0 && modelOnly.test(hay.slice(c.length)) && c.length > squash(family).length) family = p.category;
    });
    if (!family) {
      const product = productNamed(named, list);
      if (product) family = product.category;
    }
    if (!family) return null;
    return { family, members: list.filter((p) => squash(p.category) === squash(family)) };
  }

  // The reply itself, for the line a story names. { text, product (the
  // current model), family } or null when the site has nothing to say
  // (a line it doesn't have, or one no longer sold).
  function xReplyIdea(named, products, today) {
    const line = xReplyLine(named, products);
    if (!line) return null;
    const now = today || new Date().toISOString().slice(0, 10);
    const dates = [];
    line.members.forEach((p) => pastReleases(p).forEach((d) => { if (d <= now && dates.indexOf(d) === -1) dates.push(d); }));
    dates.sort();
    if (!dates.length) return null;
    const last = dates[dates.length - 1];
    const current = line.members.find((p) => !p.discontinued && pastReleases(p).indexOf(last) !== -1);
    if (!current) return null;
    const n = (x) => x.toLocaleString('en-GB');
    const days = daysBetweenDates(last, now);
    const gaps = dates.slice(1).map((d, i) => daysBetweenDates(dates[i], d)).filter((g) => g > 0);
    const longest = gaps.length ? Math.max.apply(null, gaps) : 0;
    const usual = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 0;
    // A family named for sorting, not for saying ("iPhone SE/e",
    // "Displays"), gives way to the model's own name.
    const awkward = /\/|^other$|^accessories$|^displays$/i.test(String(line.family).trim());
    const model = appleName(current.name);
    const name = awkward ? model : appleName(line.family);
    let text;
    if (days <= 21) {
      // Just out: the wait there was for it.
      const wait = gaps[gaps.length - 1];
      text = 'The ' + model + ' came out ' + (days === 0 ? 'today' : days === 1 ? 'yesterday' : n(days) + ' days ago') + '.' +
        (wait ? ' The wait for it was ' + n(wait) + ' days' + (gaps.length > 1 && wait === longest ? ', the longest yet for the ' + name : '') + '.' : '');
    } else if (!gaps.length) {
      text = 'It’s been ' + n(days) + ' days since the ' + model + ' came out, and Apple hasn’t updated it yet.';
    } else {
      text = 'It’s been ' + n(days) + ' days since ' + (awkward ? 'the ' + model + ' came out' : 'Apple last updated the ' + name) + '.' +
        (days > longest ? ' That’s already its longest gap between models (the record was ' + n(longest) + ' days).'
          : gaps.length === 1 ? ' The gap before this model was ' + n(longest) + ' days.'
            : ' The usual gap between models is about ' + n(usual) + ' days, and the longest was ' + n(longest) + '.');
    }
    // The figure by itself, for a card: "1,409 days" and what it counts.
    const figure = n(days) + (days === 1 ? ' day' : ' days');
    const meaning = days <= 21 || !gaps.length || awkward ? 'since the ' + model + ' came out' : 'since the last ' + name + ' update';
    return { text, product: current, family: name, figure, meaning, days };
  }

  // What the site knows about a line, as plain sentences for whoever
  // writes a reply about a particular story (the morning helper), and
  // every number those sentences hold, so a written reply can be checked
  // against them. { family, model, lines, numbers } or null.
  function xReplyFacts(named, products, today) {
    const line = xReplyLine(named, products);
    if (!line) return null;
    const now = today || new Date().toISOString().slice(0, 10);
    const dates = [];
    line.members.forEach((p) => pastReleases(p).forEach((d) => { if (d <= now && dates.indexOf(d) === -1) dates.push(d); }));
    dates.sort();
    if (!dates.length) return null;
    const last = dates[dates.length - 1];
    const current = line.members.find((p) => !p.discontinued && pastReleases(p).indexOf(last) !== -1);
    if (!current) return null;
    const n = (x) => x.toLocaleString('en-GB');
    // "88 days (about 13 weeks, or about 3 months)": the rounder ways of
    // saying a number of days, so they can be used and still be right.
    const span = (d) => {
      const also = [];
      if (d >= 21 && d < 120) also.push('about ' + Math.round(d / 7) + ' weeks');
      if (d >= 45 && d < 700) also.push('about ' + Math.round(d / 30.44) + ' months');
      // Years the way they are said, never "2.6 years": about 2 and a
      // half years, nearly 3 years, just over 2 years.
      if (d >= 330) {
        const y = d / 365.25;
        const whole = Math.floor(y);
        const part = y - whole;
        const yrs = (k) => k + (k === 1 ? ' year' : ' years');
        if (part < 0.13) also.push('about ' + yrs(whole));
        else if (part < 0.38) also.push('just over ' + yrs(whole));
        else if (part < 0.63) also.push('about ' + whole + ' and a half years');
        else if (part < 0.87) also.push('nearly ' + yrs(whole + 1));
        else also.push('about ' + yrs(whole + 1));
      }
      return n(d) + (d === 1 ? ' day' : ' days') + (also.length ? ' (' + also.join(', or ') + ')' : '');
    };
    const days = daysBetweenDates(last, now);
    const gaps = dates.slice(1).map((d, i) => daysBetweenDates(dates[i], d)).filter((g) => g > 0);
    const longest = gaps.length ? Math.max.apply(null, gaps) : 0;
    const usual = gaps.length ? Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length) : 0;
    const awkward = /\/|^other$|^accessories$|^displays$/i.test(String(line.family).trim());
    const model = appleName(current.name);
    const family = awkward ? model : appleName(line.family);
    const lines = ['The current model is the ' + model + ', released ' + onLongDate(last) + ': ' + (days === 0 ? 'today' : span(days) + ' ago') + '.'];
    if (!gaps.length) lines.push('It is the first of its kind: Apple has not updated it yet, so there is no usual gap to compare with.');
    else {
      const wait = gaps[gaps.length - 1];
      lines.push('The gap before the current model (the wait for it) was ' + span(wait) + '.');
      if (gaps.length > 1) {
        lines.push('The usual gap between ' + family + ' models is about ' + span(usual) + '.');
        lines.push('The longest gap between ' + family + ' models was ' + span(longest) + (wait === longest ? ', which was the wait for the current model' : '') + '.');
        if (days > longest) lines.push('The current wait is already the longest between models.');
        else if (days > usual) lines.push('It is ' + span(days - usual) + ' past its usual gap.');
        else if (usual - days >= 14) lines.push('At its usual pace the next model would be about ' + span(usual - days) + ' away.');
      }
    }
    const numbers = [];
    lines.join(' ').replace(/\d[\d,]*(?:\.\d+)?/g, (m) => { const v = m.replace(/,/g, ''); if (numbers.indexOf(v) === -1) numbers.push(v); return m; });
    return { family, model, lines, numbers };
  }

  // Where a reply goes. With the source's own post known, X opens with
  // the reply written under it; without it, a search of that account's
  // latest posts for the product, to find the story and paste the reply.
  function xReplyTarget(reply) {
    const r = reply || {};
    const post = /^https:\/\/x\.com\/[A-Za-z0-9_]{1,15}\/status\/(\d{5,25})$/.exec(String(r.post_url || ''));
    if (post) return { known: true, url: 'https://x.com/intent/post?in_reply_to=' + post[1] + '&text=' + encodeURIComponent(String(r.text || '')) };
    const handle = String(r.handle || '').replace(/^@/, '');
    if (!/^[A-Za-z0-9_]{1,15}$/.test(handle)) return { known: false, url: 'https://x.com/' };
    const about = String(r.family || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    return { known: false, url: about ? 'https://x.com/search?q=' + encodeURIComponent('from:' + handle + ' ' + about) + '&f=live' : 'https://x.com/' + handle };
  }

  // A request for Claude to write X posts, checked against two sources.
  function xPostPrompt(idea) {
    return [
      'I run the X account for Apple Sunset (applesunset.com), a site tracking how long it has been since each Apple product was refreshed or discontinued. I need posts for X only.',
      '',
      'Topic: ' + (idea || 'anything interesting about Apple products, past or present'),
      '',
      'Please:',
      '1. Search the web and write 5 different posts about this topic: surprising facts, anniversaries, comparisons, or a question to get replies.',
      '2. Check every fact against at least two independent, reliable sources (for example Apple Newsroom, Apple Support pages, major news outlets). Double-check every date, number and name. Leave out anything that isn\'t confirmed, or that relies on rumour unless clearly labelled as one.',
      '3. Each post must be 200 characters or fewer, spaces included (shorter posts do best on X). Count every one and rewrite any that are longer. It goes out exactly as written, with an image card and nothing else, so it must make sense on its own. British English, a friendly but neutral brand voice (no "I" or "my"), and no hashtags or links. A question is welcome where it comes naturally, but never ask for replies, likes or reposts.',
      '',
      'Reply with, for each post: the post on its own line, then its sources as links, then how confident you are.',
    ].join('\n');
  }

  // --- The homepage "Did you know?" of the day. The build picks it
  // (pickDailyFact) and writes it with dailyFactBoxHtml; the homepage's
  // live refresh re-renders the same fact, found again by its key, with
  // the same function, so the two always match and the fact never
  // changes while someone is reading.

  // Every product's own "Did you know?", the site-wide statistics and the
  // facts published from admin,
  // in a fixed shuffled order (by a hash of each key, so it isn't A to Z
  // and doesn't reshuffle when one is added).
  function dailyFactPool(products, publishedFacts) {
    const list = products || [];
    const pool = [];
    list.forEach((p) => {
      if (!p || !p.slug) return;
      const plain = plainText(p.did_you_know);
      if (!plain) return;
      // Away from its product page a fact needs its product's name; "post"
      // is the text for X, with the name in front when the fact doesn't
      // already say it (which also lets the card find the product).
      const named = productNamed(plain, [{ name: p.name, slug: p.slug }]);
      pool.push({ key: 'p:' + p.slug, html: String(p.did_you_know), plain, slug: p.slug, name: p.name || '', post: named ? plain : factWithContext(plain, { name: p.name }) });
    });
    generateFactCandidates(list).forEach((text) => {
      // Numbers left out of the key, so a statistic keeps its place in
      // the rotation as the counts behind it change.
      pool.push({ key: 's:' + text.replace(/[0-9][0-9,.]*/g, '#'), html: null, plain: text, slug: null, name: '' });
    });
    // Facts published from admin or the phone app. One that names a
    // product links to it (and is left out while that product is in the
    // big tile); one that repeats a statistic above is skipped.
    const statShape = (t) => normaliseFact(t).replace(/[0-9][0-9,.]*/g, '#');
    const statShapes = pool.filter((i) => !i.slug).map((i) => statShape(i.plain));
    (publishedFacts || []).forEach((f) => {
      const text = String((f && f.text) || '').trim();
      if (!f || f.id == null || !text || statShapes.indexOf(statShape(text)) !== -1) return;
      const named = productNamed(text, list);
      pool.push({ key: 'f:' + f.id, html: null, plain: text, slug: named ? named.slug : null, name: named ? named.name || '' : '', pin: f.homepage_date ? String(f.homepage_date).slice(0, 10) : null });
    });
    const seen = {};
    return pool.filter((item) => (seen[item.key] ? false : (seen[item.key] = true)))
      .sort((a, b) => (factKey(a.key) < factKey(b.key) ? -1 : factKey(a.key) > factKey(b.key) ? 1 : 0));
  }

  // One step through the pool per day (UTC), so everything shows once
  // before anything repeats. Products named in excludeSlugs (those in
  // the big homepage tile) are taken out first.
  // locked: { date, key } of the fact already shown today (saved by the
  // build), so publishing changes during the day doesn't swap it.
  function pickDailyFact(pool, dateStr, excludeSlugs, locked) {
    const skip = excludeSlugs || [];
    const date = String(dateStr).slice(0, 10);
    // A fact you've put on the homepage for this day wins outright (even
    // about a product in the big tile: you chose it). One saved for a
    // later day stays out of the rotation until then, so it isn't seen
    // early; after its day it takes its turn like the rest.
    const pinned = (pool || []).filter((item) => item.pin === date);
    if (pinned.length) return pinned[pinned.length - 1];
    const usable = (pool || []).filter((item) => (!item.slug || skip.indexOf(item.slug) === -1) && !(item.pin && item.pin > date));
    if (!usable.length) return null;
    if (locked && locked.date === date) {
      const kept = usable.find((item) => item.key === locked.key);
      if (kept) return kept;
    }
    const day = Math.floor(Date.parse(String(dateStr).slice(0, 10) + 'T00:00:00Z') / 86400000);
    return usable[((day % usable.length) + usable.length) % usable.length];
  }

  // The box's contents. sanitize is the page's own rich-text cleaner
  // (sanitizeRichText in the build, sanitizeRichTextJS in the browser).
  function dailyFactBoxHtml(item, sanitize) {
    if (!item) return '';
    const href = item.slug ? '/products/' + encodeURIComponent(item.slug) + '/' : '/facts/';
    const body = item.html ? sanitize(item.html) : escapeHtml(item.plain);
    // A product's own fact is headed by its product ("About the Apple
    // III"), since the fact itself often says only "this computer".
    const subject = item.key.charAt(0) === 'p' && item.name
      ? '<p class="fact-subject"><span class="fact-subject-about">About the</span> <a href="' + href + '">' + escapeHtml(item.name) + '</a></p>'
      : '';
    // The links sit together as a row of buttons under the fact (the
    // first is the main one: see .fact-actions in styles.css).
    return '<p class="fact-label">Did you know?</p><p class="fact-kicker">Fact of the day</p>' + subject +
      '<div class="fact-text" data-fact-key="' + escapeHtml(item.key) + '" data-fact-href="' + href + '" data-fact-name="' + escapeHtml(item.name) + '" data-fact-post="' + escapeHtml(item.post || item.plain) + '">' + body + '</div>' +
      '<div class="fact-actions">' +
      (item.slug ? '<a href="' + href + '" class="fact-more-link fact-related-link">More on the ' + escapeHtml(item.name) + ' <span aria-hidden="true">&rarr;</span></a>' : '') +
      '<a href="/facts/" class="fact-more-link">More facts <span aria-hidden="true">&rarr;</span></a>' +
      '<button type="button" class="admin-edit-link tweet-btn fact-tweet-btn" style="display:none;" data-admin-label="Draft a post for X"></button>' +
      '</div>';
  }

  // Publishes a fact, with the day it goes on the homepage if one is
  // chosen. Without the homepage_date column (supabase-schema-update-30.sql)
  // it is saved without the day, and pinSkipped says so.
  async function insertFact(client, text, pinDate) {
    if (pinDate) {
      const res = await client.from('facts').insert({ text, homepage_date: pinDate }).select();
      if (!res.error) return res;
      if (!/homepage_date/.test(res.error.message || '')) return res;
      const plain = await client.from('facts').insert({ text }).select();
      return Object.assign({}, plain, { pinSkipped: true });
    }
    return client.from('facts').insert({ text }).select();
  }

  // An event summary in and out of the admin's and the phone app's
  // formatting editors. Older summaries are plain text, whose lines
  // become paragraphs; an editor holding no words saves as empty.
  function summaryToEditorHtml(summary) {
    const raw = String(summary || '').trim();
    if (!raw) return '';
    if (/<[a-z][^>]*>/i.test(raw)) return raw;
    return raw.split(/\n+/).map((line) => line.trim()).filter(Boolean).map((line) => '<p>' + escapeHtml(line) + '</p>').join('');
  }
  function summaryFromEditor(editor) {
    if (!editor || !String(editor.textContent || '').trim()) return null;
    return editor.innerHTML.trim();
  }
  function summaryLengthNote(editor) {
    // A paragraph break counts as a space, whether or not the editor is
    // on screen (innerText would ignore breaks while it is hidden).
    let n = 0;
    if (editor) {
      const words = document.createElement('div');
      words.innerHTML = String(editor.innerHTML || '').replace(/<\/(p|div)>|<br\s*\/?>/gi, ' ');
      n = String(words.textContent || '').replace(/\s+/g, ' ').trim().length;
    }
    return n ? n + ' characters' + (n > 300 ? ', longer than the 300 or so that reads best' : '') : '';
  }

  // Netlify's Image CDN answered every request with 400 (October 2026), so
  // each image cost a failed request before the original loaded. Off until
  // that's fixed; gallery photos use their own smaller copies instead
  // (sizedPhotoUrl). Same switch as IMAGE_CDN in src/templates.js and app.js.
  const IMAGE_CDN = false;

  // An <img> through Netlify's Image CDN at the size shown, falling back
  // to the original. Same markup as cdnImgHtml() in src/templates.js.
  function cdnImgHtml(url, width, attrs, square) {
    if (!IMAGE_CDN || !/^https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\//.test(String(url || ''))) return '<img src="' + escapeHtml(url) + '"' + (attrs || '') + '>';
    const cdn = '/.netlify/images?url=' + encodeURIComponent(url) + '&w=' + width + '&q=80' + (square ? '&h=' + width + '&fit=cover' : '');
    return '<img src="' + escapeHtml(cdn) + '" data-full="' + escapeHtml(url) + '" onerror="this.onerror=null;this.src=this.dataset.full"' + (attrs || '') + '>';
  }

  // --- Gallery photo sizes ---
  // Each gallery photo is kept three times in Supabase storage: the photo
  // (at most 2560px, location data removed) and smaller copies under
  // sized/800/ and sized/1600/ with the same name. Tiles load the 800px
  // copy and album pages the 1600px one, falling back to the photo itself
  // when a copy is missing. Keep in step with sizedPhotoUrlJS() in app.js.
  const PHOTO_MAX_EDGE = 2560;
  const PHOTO_COPY_WIDTHS = [800, 1600];
  const PHOTO_URL_RE = /^(https:\/\/[^/]+\.supabase\.co\/storage\/v1\/object\/public\/product-images\/)(?!sized\/)([^?#]+)$/;

  function sizedPhotoUrl(url, width) {
    const m = PHOTO_URL_RE.exec(String(url || ''));
    return m ? m[1] + 'sized/' + width + '/' + m[2] : url;
  }

  // Where the build serves a gallery photo's copies from this site (see
  // src/photo-mirror.js), e.g. /photos/800/1789-IMG_1.jpg. Keep in step
  // with localPhotoPathJS() in app.js.
  function localPhotoPath(url, width) {
    const m = PHOTO_URL_RE.exec(String(url || ''));
    return m ? '/photos/' + width + '/' + m[2].replace(/\.[a-z0-9]+$/i, '') + '.jpg' : null;
  }

  // The photo's path inside the product-images bucket.
  function photoStoragePath(url) {
    const m = PHOTO_URL_RE.exec(String(url || ''));
    return m ? decodeURIComponent(m[2]) : null;
  }

  function loadPhoto(blob) {
    const src = URL.createObjectURL(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ img, src });
      img.onerror = () => { URL.revokeObjectURL(src); reject(new Error('Could not read this photo.')); };
      img.src = src;
    });
  }

  // --- iPhone photos (HEIC). Safari opens them; Chrome, Edge and Firefox
  // can't, so there they are turned into JPGs here first (public/heic-to.js,
  // a large file fetched only when such a photo is added). ---
  const isHeicPhoto = (file) => !!file && (/^image\/hei[cf]/i.test(file.type || '') || /\.hei[cf]$/i.test(file.name || ''));
  const isPhotoFile = (file) => !!file && (/^image\//.test(file.type || '') || isHeicPhoto(file));
  let heicReady = null;
  function loadHeic() {
    if (!heicReady) {
      heicReady = new Promise((resolve, reject) => {
        if (window.HeicTo) { resolve(); return; }
        const el = document.createElement('script');
        el.src = '/heic-to.js';
        el.onload = resolve;
        el.onerror = () => { heicReady = null; el.remove(); reject(new Error('the iPhone photo reader didn\u2019t load: check your connection and try again')); };
        document.head.appendChild(el);
      });
    }
    return heicReady;
  }
  const opensHere = (file) => new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    const done = (ok) => { URL.revokeObjectURL(url); resolve(ok); };
    img.onload = () => done(img.naturalWidth > 0);
    img.onerror = () => done(false);
    img.src = url;
  });
  // The photo as this browser can read it: itself, or an iPhone photo made
  // into a JPG. opts.always: a JPG even where this browser opens HEIC, for
  // a file about to go on the site as it is.
  async function readablePhoto(file, opts) {
    if (!isHeicPhoto(file)) return file;
    if (!(opts && opts.always) && await opensHere(file)) return file;
    await loadHeic();
    let blob;
    try { blob = await window.HeicTo({ blob: file, type: 'image/jpeg', quality: 0.92 }); } catch (err) {
      console.error('HEIC photo not converted:', err);
      throw new Error('this iPhone photo couldn\u2019t be opened');
    }
    return new File([blob], String(file.name || 'photo').replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' });
  }

  // JPEG copies of a photo (File or Blob) with their longest side at most
  // each of the given sizes. Redrawing through a canvas also drops the
  // EXIF block, including GPS location. One decode for every size.
  async function photoJpegs(blob, edges, quality) {
    const { img, src } = await loadPhoto(await readablePhoto(blob));
    try {
      const out = {};
      for (const edge of edges) {
        const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        out[edge] = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality(edge)));
        canvas.width = 0;
        canvas.height = 0;
        if (!out[edge]) throw new Error('Could not prepare this photo.');
      }
      return out;
    } finally {
      URL.revokeObjectURL(src);
    }
  }

  const photoQuality = (edge) => (edge <= 800 ? 0.78 : edge <= 1600 ? 0.8 : 0.85);
  // Never-changing names, so browsers and Supabase's CDN can keep them a year.
  const PHOTO_UPLOAD = { contentType: 'image/jpeg', cacheControl: '31536000' };

  async function storePhotoCopies(client, path, jpegs) {
    for (const w of PHOTO_COPY_WIDTHS) {
      const { error } = await client.storage.from('product-images').upload('sized/' + w + '/' + path, jpegs[w], PHOTO_UPLOAD);
      // Already there from an earlier try: that's fine.
      if (error && !/exists|duplicate/i.test(error.message || '')) throw error;
    }
  }

  // Uploads a new gallery photo and its smaller copies; returns the
  // photo's public URL. If only the copies fail, the photo still saves and
  // pages show the photo itself until "Make quick-loading copies" is run.
  async function uploadGalleryPhoto(client, file) {
    const jpegs = await photoJpegs(file, [PHOTO_MAX_EDGE].concat(PHOTO_COPY_WIDTHS), photoQuality);
    const path = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-gallery.jpg';
    const { error } = await client.storage.from('product-images').upload(path, jpegs[PHOTO_MAX_EDGE], PHOTO_UPLOAD);
    if (error) throw error;
    try {
      await storePhotoCopies(client, path, jpegs);
    } catch (err) {
      console.error('Smaller copies of ' + path + ' failed:', err);
    }
    return client.storage.from('product-images').getPublicUrl(path).data.publicUrl;
  }

  // Gallery photo URLs (from the given albums) missing a smaller copy.
  async function photosMissingCopies(albums) {
    const urls = [];
    (albums || []).forEach((a) => {
      const list = a.image_urls && a.image_urls.length ? a.image_urls : a.image_url ? [a.image_url] : [];
      list.forEach((u) => { if (photoStoragePath(u) && urls.indexOf(u) === -1) urls.push(u); });
    });
    const missing = [];
    let next = 0;
    const has = (u) => fetch(u, { method: 'HEAD', cache: 'no-store' }).then((r) => r.ok, () => false);
    async function worker() {
      while (next < urls.length) {
        const url = urls[next++];
        const found = await Promise.all(PHOTO_COPY_WIDTHS.map((w) => has(sizedPhotoUrl(url, w))));
        if (found.indexOf(false) !== -1) missing.push(url);
      }
    }
    await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
    return urls.filter((u) => missing.indexOf(u) !== -1);
  }

  // Makes the smaller copies for a photo that's already uploaded.
  async function makePhotoCopies(client, url) {
    const path = photoStoragePath(url);
    if (!path) return;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error('Couldn’t download ' + path + ' (' + res.status + ').');
    const jpegs = await photoJpegs(await res.blob(), PHOTO_COPY_WIDTHS, photoQuality);
    await storePhotoCopies(client, path, jpegs);
  }

  // --- Apple Events in the homepage hero ---
  // Shared by the build (homePage in src/templates.js) and the page's live
  // refresh (app.js), so both always pick the same event and show it in
  // the same state: counting down, live, then "just announced" for two
  // days, after which the featured products take the tile back.
  const EVENT_ZONES = {
    PT: 'America/Los_Angeles', PST: 'America/Los_Angeles', PDT: 'America/Los_Angeles',
    MT: 'America/Denver', MST: 'America/Denver', MDT: 'America/Denver',
    CT: 'America/Chicago', CST: 'America/Chicago', CDT: 'America/Chicago',
    ET: 'America/New_York', EST: 'America/New_York', EDT: 'America/New_York',
    UK: 'Europe/London', BST: 'Europe/London', GMT: 'UTC', UTC: 'UTC',
    CET: 'Europe/Paris', CEST: 'Europe/Paris',
  };
  const EVENT_LIVE_MS = 2 * 3600000; // "Live now" for the first two hours
  const EVENT_RECAP_MS = 48 * 3600000; // "Just announced" until 48 hours after the start

  function tzOffsetMs(zone, utcMs) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(utcMs));
    const v = {};
    parts.forEach((part) => { v[part.type] = part.value; });
    return Date.UTC(+v.year, +v.month - 1, +v.day, +v.hour % 24, +v.minute, +v.second) - utcMs;
  }
  function zonedToUtc(y, mo, d, h, mi, zone) {
    const guess = Date.UTC(y, mo - 1, d, h, mi);
    try {
      // Twice, in case the day sits on a clock change.
      return guess - tzOffsetMs(zone, guess - tzOffsetMs(zone, guess));
    } catch (err) {
      return guess;
    }
  }
  // "10am PT", "10:00 a.m. PT", "17:00 UTC" and so on.
  function eventTimeParts(timeText) {
    const m = timeText && String(timeText).replace(/\./g, '').match(/(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*([A-Za-z]{2,4})?/i);
    if (!m) return null;
    let hour = +m[1];
    const min = +(m[2] || 0);
    const ampm = (m[3] || '').toLowerCase();
    if (ampm === 'pm' && hour < 12) hour += 12;
    if (ampm === 'am' && hour === 12) hour = 0;
    if (hour > 23 || min > 59) return null;
    return { hour, min, zone: m[4] ? EVENT_ZONES[m[4].toUpperCase()] || null : null };
  }
  // The moment an event starts. With no readable time, or no time zone,
  // Pacific time is assumed (10am when there's no time at all), which is
  // when and where Apple's events almost always begin.
  function eventStartMs(event) {
    const bits = String((event && event.event_date) || '').slice(0, 10).split('-').map(Number);
    if (bits.length < 3 || bits.some((n) => isNaN(n))) return NaN;
    const t = eventTimeParts(event.event_time) || { hour: 10, min: 0, zone: null };
    return zonedToUtc(bits[0], bits[1], bits[2], t.hour, t.min, t.zone || 'America/Los_Angeles');
  }
  function eventHasNews(event) {
    return !!(eventSummaryLead(event && event.summary) || ((event && event.announced_products) || []).length);
  }
  function eventPhase(event, now) {
    const start = eventStartMs(event);
    if (isNaN(start)) return null;
    const t = now == null ? Date.now() : now;
    if (t < start) return 'upcoming';
    // Once what was announced is added (a summary or products), it shows
    // as announced straight away: some events are press releases with
    // nothing to watch.
    if (t < start + EVENT_LIVE_MS) return eventHasNews(event) ? 'recap' : 'live';
    if (t < start + EVENT_RECAP_MS) return 'recap';
    return 'past';
  }
  // The event for the hero: of those not yet two days past their start,
  // a pinned one first, otherwise the soonest.
  function pickHeroEvent(events, now) {
    const t = now == null ? Date.now() : now;
    const live = (events || [])
      .map((event) => ({ event, start: eventStartMs(event) }))
      .filter((x) => !isNaN(x.start) && t < x.start + EVENT_RECAP_MS)
      .sort((a, b) => a.start - b.start);
    const pick = live.find((x) => x.event.featured) || live[0];
    return pick ? pick.event : null;
  }

  function clockText(hour, min) {
    return (hour % 12 || 12) + (min ? ':' + String(min).padStart(2, '0') : '') + (hour < 12 ? 'am' : 'pm');
  }
  // When it is in the UK, for an event timed in another zone, e.g. "6pm UK".
  function eventUkTime(event) {
    const t = eventTimeParts(event && event.event_time);
    if (!t || !t.zone || t.zone === 'Europe/London' || t.zone === 'UTC') return '';
    return ukClockText(event);
  }
  // The moment as a UK clock, "8am UK" (with the day when it falls on
  // another one, "7am Sat UK"), whatever zone it was set in.
  function ukClockText(event) {
    const start = eventStartMs(event);
    if (isNaN(start)) return '';
    const local = new Date(start + tzOffsetMs('Europe/London', start));
    const sameDay = local.toISOString().slice(0, 10) === String(event.event_date).slice(0, 10);
    const day = sameDay ? '' : ' ' + local.toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' });
    return clockText(local.getUTCHours(), local.getUTCMinutes()) + day + ' UK';
  }
  function eventDayText(event) {
    const d = new Date(String(event.event_date).slice(0, 10) + 'T12:00:00Z');
    return isNaN(d) ? '' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '');
  }
  function eventClockUnits(ms) {
    const secs = Math.max(0, Math.floor(ms / 1000));
    const unit = (value, label, cls) => '<span class="countdown-unit' + (cls ? ' ' + cls : '') + '"><span class="countdown-value">' + value + '</span> <span class="countdown-unit-label">' + label + '</span></span>';
    const days = Math.floor(secs / 86400);
    return unit(days, days === 1 ? 'day' : 'days') + unit(Math.floor((secs % 86400) / 3600), 'hours') +
      unit(Math.floor((secs % 3600) / 60), 'mins') + unit(secs % 60, 'secs', 'countdown-unit--secs');
  }

  // The event's page address, e.g. "welcome-home-october-2026". The build
  // (eventSlug in src/templates.js) uses this; app.js keeps a copy.
  function eventSlug(event) {
    const heading = String(event.heading || '').replace(/['\u2019]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/(^-+|-+$)/g, '');
    let datePart = '';
    const d = event.event_date ? new Date(event.event_date) : null;
    if (d && !isNaN(d)) {
      const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
      datePart = months[d.getUTCMonth()] + '-' + d.getUTCFullYear();
    }
    return [heading, datePart].filter(Boolean).join('-') || String(event.id);
  }

  // A ready-made X post about an event, with its card: the event's own
  // artwork in the tile, its name, and how long to go (or that it's live,
  // or what was announced). opts: origin, now.
  function eventPostIdea(event, opts) {
    const o = opts || {};
    const now = o.now == null ? Date.now() : o.now;
    const origin = o.origin || 'https://applesunset.com';
    const phase = eventPhase(event, now) || 'upcoming';
    const start = eventStartMs(event);
    const name = String(event.heading || 'Apple Event').trim();
    const quoted = '\u201c' + name + '\u201d';
    const day = eventDayText(event);
    const longDay = (() => {
      const d = new Date(String(event.event_date).slice(0, 10) + 'T12:00:00Z');
      return isNaN(d) ? day : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).replace(',', '');
    })();
    const uk = eventUkTime(event);
    const time = event.event_time ? ' at ' + event.event_time + (uk ? ' (' + uk + ')' : '') : '';
    const products = (event.announced_products || []).map((p) => (typeof p === 'string' ? { name: p, featured: false } : p)).filter((p) => p && p.name);
    const names = products.filter((p) => p.featured).map((p) => p.name).concat(products.filter((p) => !p.featured).map((p) => p.name));
    const listOf = (list) => (list.length < 2 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]);
    const icon = event.image_url ? (/^https?:\/\//i.test(event.image_url) ? event.image_url : origin + event.image_url) : 'invite';
    const link = origin + '/events/' + eventSlug(event) + '/';
    const whenLine = [day, event.event_time].filter(Boolean).join(' \u00b7 ') + (uk ? ' (' + uk + ')' : '');
    let text;
    let card;
    if (phase === 'upcoming') {
      // Calendar days to go, as it is in the UK: Friday to Tuesday is 4.
      const todayUk = new Date(now + tzOffsetMs('Europe/London', now)).toISOString().slice(0, 10);
      const days = Math.round((Date.parse(String(event.event_date).slice(0, 10)) - Date.parse(todayUk)) / 86400000);
      text = 'It\u2019s official: Apple\u2019s next event, ' + quoted + ', is on ' + longDay + time + '. Follow the countdown, then see everything announced, on Apple Sunset.';
      card = { label: 'Apple Event', title: name, headline: days > 1 ? days + ' days' : days === 1 ? 'Tomorrow' : 'Today', line: whenLine, icon };
    } else if (phase === 'live') {
      // With no watch link there's no stream to point to.
      text = event.event_url
        ? 'Apple\u2019s ' + quoted + ' event is live now. Everything announced will be on Apple Sunset.'
        : 'Apple\u2019s ' + quoted + ' announcements are happening now. Everything announced will be on Apple Sunset.';
      card = { label: 'Apple Event', title: name, headline: event.event_url ? 'Live now' : 'Today', line: whenLine, icon };
    } else {
      let shown = names.slice();
      text = '';
      while (shown.length) {
        text = 'Everything Apple announced at its ' + quoted + ' event: ' + listOf(shown.length < names.length ? shown.concat(['more']) : shown) + '.';
        if (text.length <= 230) break;
        shown = shown.slice(0, -1);
      }
      if (!names.length) text = 'Apple\u2019s ' + quoted + ' event, ' + longDay + '. Everything announced is on Apple Sunset.';
      card = {
        label: phase === 'recap' ? 'Just announced' : 'Apple Event',
        title: name,
        headline: names.length ? names.length + ' new product' + (names.length === 1 ? '' : 's') : day,
        line: names.length ? listOf(names.slice(0, 3).concat(names.length > 3 ? ['more'] : [])) : whenLine,
        icon,
      };
    }
    return { kind: card.label, text, link, card };
  }

  // Post ideas for the events worth posting about now: coming in the next
  // 60 days, live, or held in the last two days. Soonest first.
  function eventPostIdeas(events, origin, now) {
    const t = now == null ? Date.now() : now;
    return (events || [])
      .map((event) => ({ event, start: eventStartMs(event), phase: eventPhase(event, t) }))
      .filter((x) => x.phase && x.phase !== 'past' && !(x.phase === 'upcoming' && x.start - t > 60 * 86400000))
      .sort((a, b) => a.start - b.start)
      .map((x) => eventPostIdea(x.event, { origin, now: t }));
  }

  // Puts an idea's own card (an event's: its artwork, name and countdown)
  // into an X composer's card fields. els: title, headline, line, emoji,
  // select and picker. Returns false when the idea has none.
  function applyIdeaCard(idea, els, onChange) {
    const card = idea && idea.card;
    if (!card) return false;
    els.title.value = card.title || '';
    els.headline.value = card.headline || '';
    els.line.value = card.line || '';
    els.emoji.value = '';
    const icon = String(card.icon || 'auto');
    if (CARD_ICONS[icon] || icon === 'auto') {
      els.select.value = icon;
    } else {
      addIconPickerImage(els.picker, els.select, els.emoji, icon, 'Event artwork', onChange);
      els.select.value = icon;
    }
    if (els.picker && els.picker.markPicked) els.picker.markPicked();
    return true;
  }

  // An image choice in the card icon picker (an event's artwork).
  function addIconPickerImage(box, select, emojiInput, url, label, onChange) {
    if (!box || !select || !url) return;
    if (![...select.options].some((o) => o.value === url)) select.add(new Option(label || 'Image', url));
    if ([...box.children].some((b) => b.dataset.value === url)) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'icon-pick icon-pick--image';
    btn.dataset.value = url;
    btn.title = label || 'Image';
    btn.setAttribute('aria-label', label || 'Image');
    const img = document.createElement('img');
    img.src = url;
    img.alt = '';
    btn.appendChild(img);
    btn.addEventListener('click', () => {
      select.value = url;
      emojiInput.value = '';
      if (box.markPicked) box.markPicked();
      if (onChange) onChange();
    });
    box.insertBefore(btn, box.children[1] || null);
  }

  // "in 24 days", "tomorrow" or "today" until a date, counted in UK
  // calendar days (the homepage's earnings line; app.js keeps it current).
  function daysUntilText(dateStr, now) {
    const t = now == null ? Date.now() : now;
    const todayUk = new Date(t + tzOffsetMs('Europe/London', t)).toISOString().slice(0, 10);
    const days = Math.round((Date.parse(String(dateStr).slice(0, 10)) - Date.parse(todayUk)) / 86400000);
    if (isNaN(days)) return '';
    return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + ' days';
  }

  // The countdown on its own (the event's page), while it is still to come.
  function eventCountdownHtml(event, now) {
    const start = eventStartMs(event);
    const t = now == null ? Date.now() : now;
    if (isNaN(start) || t >= start) return '';
    // The UK time is on the page's time pill, just above.
    return '<div class="event-detail-countdown" data-countdown-box><p class="event-detail-countdown-label">Starts in</p>' +
      '<div class="event-hero-countdown" data-countdown-at="' + start + '" role="timer" aria-label="Time until the event">' + eventClockUnits(start - t) + '</div></div>';
  }

  // The Apple Events page: an event still to come counts down at the foot
  // of its tile, to the second (app.js ticks data-countdown-at), and the
  // strip goes once the event starts (data-countdown-box). href: the
  // event's page. Used by the build and by app.js's live refresh.
  function eventCardCountdownHtml(event, href, now) {
    const start = eventStartMs(event);
    const t = now == null ? Date.now() : now;
    if (isNaN(start) || t >= start) return '';
    return '<a class="event-card-countdown" href="' + escapeHtml(href) + '" data-countdown-box>' +
      '<span class="event-card-countdown-label">Starts in</span>' +
      '<span class="event-card-clock" data-countdown-at="' + start + '" role="timer" aria-label="Time until the event">' + eventClockUnits(start - t) + '</span></a>';
  }

  // The hero tile. opts: href (the event's page on this site), products
  // (every product as { name, slug }, to link what was announced) and now.
  const APPLE_NEWSROOM_URL = 'https://www.apple.com/newsroom/';

  // An event summary's opening sentence as plain text (the summary can be
  // formatted), short enough for the homepage tile.
  function eventSummaryLead(summary, max) {
    const limit = max || 160;
    const text = String(summary || '')
      .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, '')
      .replace(/<\/?(p|div)\b[^>]*>|<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
      .replace(/\s+/g, ' ').trim();
    if (!text) return '';
    const first = text.split(/(?<=[.!?]["\u201d\u2019']?)\s/)[0];
    if (first.length <= limit) return first;
    return first.slice(0, limit).replace(/[\s,;:]+\S*$/, '') + '\u2026';
  }

  // An event's artwork colour (#rrggbb, worked out by the build: see
  // src/event-colours.js) as the colours its homepage tile is drawn in,
  // in place of the standard violet: the frame and kicker a shade darker,
  // the title darker again, a pale wash and outline, and a soft glow.
  function eventTintStyle(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
    if (!m) return '';
    const n = parseInt(m[1], 16);
    const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    const mix = (to, t) => '#' + c.map((v) => Math.round(v + (to - v) * t).toString(16).padStart(2, '0')).join('');
    return '--tint:' + hex.toLowerCase() + ';--event:' + mix(0, 0.18) + ';--event-dark:' + mix(0, 0.35) +
      ';--event-bg:' + mix(255, 0.9) + ';--event-border:' + mix(255, 0.62) + ';--event-glow:rgba(' + c.join(',') + ',0.24)';
  }

  // opts.tint: the artwork's colour, for eventTintStyle.
  function eventHeroHtml(event, opts) {
    const o = opts || {};
    const now = o.now == null ? Date.now() : o.now;
    const start = eventStartMs(event);
    const phase = eventPhase(event, now) || 'upcoming';
    const href = o.href || '/events/';
    const title = escapeHtml(event.heading || 'Apple Event');
    const day = eventDayText(event);
    const uk = eventUkTime(event);
    const watchUrl = event.event_url ? escapeHtml(event.event_url) : '';
    const onApple = /(^|\.)apple\.com$/i.test((String(event.event_url || '').match(/^https?:\/\/([^/]+)/i) || [])[1] || '');
    const until = phase === 'upcoming' ? start : phase === 'live' ? start + EVENT_LIVE_MS : start + EVENT_RECAP_MS;
    const kicker = phase === 'live'
      ? '<span class="event-hero-kicker event-hero-kicker--live">' + (watchUrl ? 'Live now' : 'Happening now') + '</span>'
      : phase === 'recap'
      ? '<span class="event-hero-kicker">Just announced</span>'
      : '<span class="event-hero-kicker">Apple Event</span>';
    // The artwork fills its frame, trimmed from the middle where Apple puts
    // the emblem (as on the X card). No blurred backdrop: iPhone Safari
    // can't reliably blur a large image and flickers.
    // With o.artSpace (the homepage banner), an event with no artwork yet
    // still gets its frame, a soft tint with a keynote mark, so the layout
    // holds until the image is added.
    const art = event.image_url
      ? '<span class="event-hero-art">' + cdnImgHtml(event.image_url, 900, ' class="event-hero-art-img" alt=""') + '</span>'
      : o.artSpace
      ? '<span class="event-hero-art event-hero-art--empty" aria-hidden="true"><svg viewBox="0 0 48 48" width="56" height="56" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="9" width="36" height="24" rx="3"/><path d="M24 33v6M16 41h16"/><path d="M19 17l9 4-9 4z" fill="currentColor"/></svg></span>'
      : '';
    const whenLine = phase === 'recap'
      ? 'Held ' + escapeHtml(day)
      : escapeHtml([day, event.event_time].filter(Boolean).join(' · ')) + (uk ? ' <span class="event-hero-uk">(' + escapeHtml(uk) + ')</span>' : '');
    let middle = '';
    let cta = '';
    if (phase === 'upcoming') {
      middle = '<div class="event-hero-countdown" data-countdown-at="' + start + '" role="timer" aria-label="Time until the event">' + eventClockUnits(start - now) + '</div>';
      cta = watchUrl
        ? '<a class="event-hero-cta" href="' + watchUrl + '" target="_blank" rel="noopener">' + (onApple ? 'Watch on apple.com' : 'Where to watch') + ' <span aria-hidden="true">&#8599;</span></a>'
        : '<a class="event-hero-cta event-hero-cta--quiet" href="' + href + '">Event details <span aria-hidden="true">&rarr;</span></a>';
    } else if (phase === 'live') {
      // A watch link means a stream to watch. Without one (an event done by
      // press release), Apple Newsroom, where the announcements appear.
      if (watchUrl) {
        middle = '<p class="event-hero-note">It&rsquo;s on now. Everything Apple announces will be added here afterwards.</p>';
        cta = '<a class="event-hero-cta" href="' + watchUrl + '" target="_blank" rel="noopener">' + (onApple ? 'Watch live on apple.com' : 'Watch live') + ' <span aria-hidden="true">&#8599;</span></a>';
      } else {
        middle = '<p class="event-hero-note">Apple is announcing it today. Everything announced will be added here.</p>';
        cta = '<a class="event-hero-cta" href="' + APPLE_NEWSROOM_URL + '" target="_blank" rel="noopener">Apple Newsroom <span aria-hidden="true">&#8599;</span></a>';
      }
    } else {
      const named = (event.announced_products || []).map((p) => (typeof p === 'string' ? { name: p, featured: false } : p)).filter((p) => p && p.name);
      const ordered = named.filter((p) => p.featured).sort((a, b) => a.name.localeCompare(b.name))
        .concat(named.filter((p) => !p.featured).sort((a, b) => a.name.localeCompare(b.name)));
      const bySlugName = {};
      (o.products || []).forEach((p) => { if (p && p.name && p.slug) bySlugName[p.name.toLowerCase()] = p.slug; });
      // The headline products make the cut first; the list reads A to Z.
      const shown = ordered.slice(0, 12).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true, sensitivity: 'base' }));
      const more = ordered.length - shown.length;
      // The summary's opening sentence, a line or two on what was announced.
      const lead = eventSummaryLead(event.summary);
      middle = (lead ? '<p class="event-hero-summary">' + escapeHtml(lead) + '</p>' : '') + (ordered.length
        ? '<ul class="event-hero-products' + (shown.length > 4 ? ' event-hero-products--many' : '') + '">' + shown.map((p) => {
            const slug = bySlugName[p.name.toLowerCase()];
            return '<li>' + (slug ? '<a href="/products/' + escapeHtml(slug) + '/">' + escapeHtml(p.name) + '</a>' : escapeHtml(p.name)) + '</li>';
          }).join('') + (more > 0 ? '<li class="event-hero-more">+' + more + ' more</li>' : '') + '</ul>'
        : lead ? '' : '<p class="event-hero-note">What Apple announced is being added now.</p>');
      cta = '<a class="event-hero-cta" href="' + href + '">' + (ordered.length || lead ? 'See everything announced' : 'Go to the event page') + ' <span aria-hidden="true">&rarr;</span></a>';
    }
    const many = phase === 'recap' && (event.announced_products || []).length > 4;
    const tintStyle = eventTintStyle(o.tint);
    return '<article class="card card--featured card--event event-hero event-hero--' + phase + (many ? ' event-hero--many' : '') + (tintStyle ? ' event-hero--tinted' : '') + '"' +
      (tintStyle ? ' style="' + tintStyle + '" data-tint="' + o.tint.toLowerCase() + '" data-tint-for="' + escapeHtml(String(event.id || '')) + '"' : '') +
      ' data-event-hero data-phase-until="' + until + '">' +
      kicker + art +
      '<div class="event-hero-head"><h2 class="event-hero-title"><a class="event-hero-link" href="' + href + '">' + title + '</a></h2>' +
      '<p class="event-hero-when">' + whenLine + '</p></div>' +
      middle + cta +
    '</article>';
  }

  // --- The homepage's three tiles. build.js and app.js's live refresh
  // both use this, so they always agree. Left to right, one product each:
  //  - Most recently updated: the newest release;
  //  - Longest wait: the most days since a release;
  //  - Featured: the products marked "Feature on the homepage" in admin
  //    take turns here, a different one on each visit (the tile carries
  //    them all as `turns`; the page shows one). With none marked, it is
  //    a random pick from any product (on sale or discontinued, nothing
  //    still to come), a new one each day at midnight UTC (daily-build).
  // featuredOrder: the ids of the marked products in their slot order.
  // current: [{ product, status }] on sale now, nothing still to come.
  // everyone: the same plus discontinued products ({ product, status: null }).
  function heroRotationDay(now) {
    // The day by UTC, like the rest of the site, so it turns over with the
    // nightly rebuild.
    return Math.floor((now == null ? Date.now() : now) / 86400000);
  }
  function pickHeroTiles(current, everyone, now, featuredOrder) {
    const day = heroRotationDay(now);
    const used = {};
    const tiles = [];
    const add = (i, kind, label) => {
      if (!i || used[i.product.slug]) return;
      used[i.product.slug] = true;
      tiles.push(Object.assign({}, i, { role: { kind, label } }));
    };
    const byName = (a, b) => String(a.product.name).localeCompare(String(b.product.name));
    const onSale = (current || []).filter((i) => i && i.product && i.status && !i.product.discontinued && i.status.daysSince >= 0);
    add(onSale.slice().sort((a, b) => a.status.daysSince - b.status.daysSince || byName(a, b))[0], 'fresh', 'Most recently updated');
    add(onSale.slice().sort((a, b) => b.status.daysSince - a.status.daysSince || byName(a, b)).filter((i) => !used[i.product.slug])[0], 'wait', 'Longest wait');
    // Any product with something to show: a release to count from, or a
    // discontinued one with its dates. The same order everywhere (by
    // address), so the day's pick is the same in the build and the page.
    const pool = (everyone || []).filter((i) => i && i.product && !used[i.product.slug] && (i.status
      ? i.status.daysSince >= 0
      : i.product.discontinued && i.product.discontinued_date && ((i.product.refresh_history || []).length || i.product.original_launch_date)))
      .sort((a, b) => (a.product.slug < b.product.slug ? -1 : a.product.slug > b.product.slug ? 1 : 0));
    // The marked products, in slot order then by name. One already in
    // another tile (the newest release, say) sits its turn out.
    const order = (featuredOrder || []).map(String);
    const rank = (i) => { const at = order.indexOf(String(i.product.id)); return at === -1 ? order.length : at; };
    const marked = pool.filter((i) => i.product.featured).sort((a, b) => rank(a) - rank(b) || byName(a, b));
    if (marked.length) {
      const turns = marked.map((i) => Object.assign({}, i, { role: { kind: 'featured', label: 'Featured' } }));
      const first = turns[((day % turns.length) + turns.length) % turns.length];
      used[first.product.slug] = true;
      tiles.push(Object.assign({}, first, { turns }));
    } else if (pool.length) {
      // Each product takes its turn: the pool is shuffled afresh for each
      // run through it, so every one comes up once before any repeats.
      const n = pool.length;
      const round = Math.floor(day / n);
      const hash = (str) => {
        let h = 0x811c9dc5;
        for (let c = 0; c < str.length; c++) h = Math.imul(h ^ str.charCodeAt(c), 16777619);
        h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
        return h >>> 0;
      };
      const shuffled = (r) => pool.map((i) => ({ i, h: hash(r + ':' + i.product.slug) }))
        .sort((a, b) => a.h - b.h || (a.i.product.slug < b.i.product.slug ? -1 : 1)).map((x) => x.i);
      const order = shuffled(round);
      // A new run never starts with the product the last one ended on.
      if (n > 2 && order[0] === shuffled(round - 1)[n - 1]) order.splice(0, 2, order[1], order[0]);
      add(order[((day % n) + n) % n], 'featured', 'Featured');
    }
    return tiles;
  }

  // --- Where a product is in its cycle, for the banner ------------------
  // A word or two for a product on sale, from how far it is through its
  // usual refresh cycle (the same thirds the coloured statuses use: see
  // computeStatus() in src/status.js). Mid-cycle says only "On sale
  // now": "Buy now" beside a shop button reads as an affiliate pitch,
  // which these links are not.
  const BUY_VERDICTS = {
    fresh: { kind: 'fresh', label: 'Fresh release' },
    aging: { kind: 'aging', label: 'On sale now' },
    overdue: { kind: 'overdue', label: 'Consider waiting' },
  };
  function buyVerdict(status) { return BUY_VERDICTS[status] || null; }

  // --- The homepage's advertising banner --------------------------------
  // A banner for each product, set in the admin's Banner tab and kept in
  // the site_content row 'banner': { slides: [{ url, title, image, slug,
  // line, cta, ad, pin }] }. A banner's title and picture come from the
  // link dropped into admin; its facts come from the Apple Sunset product
  // it is matched to (slug). The home page shows three at a time
  // (bannerPick): the pinned ones, then others picked afresh on each
  // visit. Nowhere else on the site shows them. The same markup is
  // drawn by the build (homePage in src/templates.js) and admin's preview.
  const BANNER_MAX = 3;
  const BANNER_LIMIT = 80;
  function bannerSlides(banner) {
    const list = banner && Array.isArray(banner.slides) ? banner.slides : [];
    return list.filter((s) => s && typeof s === 'object' && /^https:\/\//i.test(String(s.url || '')) && String(s.title || '').trim()).slice(0, BANNER_LIMIT);
  }
  // The three for the home page: pinned banners first (three at most, in
  // their saved order), then the others: shuffled when rand is given
  // (Math.random) and there are more than three to choose from, else in
  // their saved order. Keep in step with BANNER_PICK_SCRIPT below.
  function bannerPick(views, rand) {
    const list = (views || []).slice();
    const pinned = list.filter((v) => v.pin).slice(0, BANNER_MAX);
    const rest = list.filter((v) => pinned.indexOf(v) === -1);
    if (rand && list.length > BANNER_MAX) {
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const t = rest[i]; rest[i] = rest[j]; rest[j] = t;
      }
    }
    return pinned.concat(rest).slice(0, BANNER_MAX);
  }
  // Runs straight after a banner that has more than three to choose
  // from (bannerHtml's opts.pool), before anything is painted: picks
  // three from the <template> of every banner and puts them in the
  // track, so each visit shows a different three. With scripts off the
  // three the build picked stay.
  const BANNER_PICK_SCRIPT = '<script>(function(){try{var b=document.currentScript.previousElementSibling,t=b.querySelector("template[data-promo-pool]");if(!t||!t.content)return;' +
    'var a=[].slice.call(t.content.querySelectorAll("[data-promo-slide]")),p=a.filter(function(s){return s.hasAttribute("data-promo-pin")}).slice(0,' + BANNER_MAX + '),r=a.filter(function(s){return p.indexOf(s)<0});' +
    'for(var i=r.length-1;i>0;i--){var j=Math.floor(Math.random()*(i+1)),x=r[i];r[i]=r[j];r[j]=x}' +
    'var k=p.concat(r).slice(0,' + BANNER_MAX + '),tr=b.querySelector(".promo-track"),d=b.querySelectorAll("[data-promo-go]");if(k.length<' + BANNER_MAX + ')return;tr.textContent="";' +
    'k.forEach(function(s,n){if(!n){s.classList.add("is-active");var m=s.querySelector("img");if(m)m.removeAttribute("loading")}tr.appendChild(s);var h=s.querySelector(".promo-title");if(d[n]&&h)d[n].setAttribute("aria-label",(n+1)+" of "+k.length+": "+h.textContent)})' +
    '}catch(e){}})();</script>';
  function bannerPrice(price) {
    const t = String(price || '').trim();
    if (!t || /^n\/?a$/i.test(t)) return '';
    return /^[£$€]/.test(t) ? t : '£' + t;
  }
  // What Apple Sunset knows about the product, for the slide: the answer
  // (buyVerdict) and up to three figures. The cycle is the line's own
  // (the models it replaced count too) and is only stated with two or
  // more releases to go on. Keep in step with lineHistory() and
  // computeStatus() in src/status.js.
  function bannerFacts(product, products, nowMs) {
    if (!product) return { verdict: null, facts: [] };
    const now = nowMs || Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    const facts = [];
    const own = (product.refresh_history || []).filter((d) => d && d <= today).sort();
    const last = own[own.length - 1];
    let verdict = null;
    if (last && !product.discontinued) {
      const bySlug = {};
      (products || []).forEach((p) => { bySlug[p.slug] = p; });
      const dates = new Set(own);
      const seen = new Set();
      let prev = product.previous_model;
      while (prev && prev !== '__new__' && bySlug[prev] && !seen.has(prev)) {
        seen.add(prev);
        (bySlug[prev].refresh_history || []).forEach((d) => { if (d && d <= last) dates.add(d); });
        prev = bySlug[prev].previous_model;
      }
      const line = Array.from(dates).sort();
      const days = Math.max(0, Math.floor((now - new Date(last).getTime()) / 86400000));
      facts.push({ value: days.toLocaleString('en-GB'), label: (days === 1 ? 'day' : 'days') + ' since release' });
      if (line.length >= 2) {
        const avg = Math.round((new Date(line[line.length - 1]) - new Date(line[0])) / (line.length - 1) / 86400000);
        if (avg > 0) {
          const ratio = days / avg;
          // The cycle sets the verdict word only: the banner itself shows
          // the days and the price, not how far through the cycle it is.
          verdict = buyVerdict(ratio < 0.5 ? 'fresh' : ratio < 1 ? 'aging' : 'overdue');
        }
      }
    }
    const price = bannerPrice(product.price);
    if (price) facts.push({ value: 'From ' + price, label: 'at launch' });
    return { verdict, facts };
  }
  // Lines Apple Sunset can offer for a slide, best first: each one true of
  // the product today, short enough for the banner (110 characters), and
  // only ever shown on the site once approved in admin. Built from the
  // same figures as bannerFacts().
  function bannerLines(product, products, nowMs) {
    if (!product) return [];
    const now = nowMs || Date.now();
    const today = new Date(now).toISOString().slice(0, 10);
    const DAY = 86400000;
    const num = (n) => Number(n).toLocaleString('en-GB');
    const dayWord = (n) => num(n) + (Number(n) === 1 ? ' day' : ' days');
    const date = (iso) => {
      const m = String(iso || '').match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/);
      if (!m) return '';
      return (m[3] ? Number(m[3]) + ' ' : '') + (m[2] ? MONTH_NAMES_LONG[Number(m[2]) - 1] + ' ' : '') + m[1];
    };
    const monthOf = (ms) => { const d = new Date(ms); return MONTH_NAMES_LONG[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
    const out = [];
    const add = (t) => { if (t && t.length <= 110 && out.indexOf(t) === -1) out.push(t); };
    const price = bannerPrice(product.price);
    const all = (product.refresh_history || []).filter(Boolean).sort();
    const own = all.filter((d) => d <= today);
    const last = own[own.length - 1];
    const bySlug = {};
    (products || []).forEach((p) => { bySlug[p.slug] = p; });
    if (product.discontinued) {
      const end = product.discontinued_date;
      if (end && own[0] && /^\d{4}-\d{2}-\d{2}$/.test(end) && /^\d{4}-\d{2}-\d{2}$/.test(own[0]) && end > own[0]) {
        add('On sale for ' + dayWord(Math.round((new Date(end) - new Date(own[0])) / DAY)) + ', from ' + date(own[0]) + ' to ' + date(end) + '.');
      }
      if (end) add('Discontinued by Apple in ' + String(end).slice(0, 4) + ': a piece of Apple history.');
      if (price && own[0]) add('Launched at ' + price + ' in ' + String(own[0]).slice(0, 4) + '.');
      return out;
    }
    if (!last) {
      if (all[0]) add('Coming ' + (/^\d{4}-\d{2}-\d{2}$/.test(all[0]) ? 'on ' : 'in ') + date(all[0]) + (price ? ', from ' + price : '') + '.');
      return out;
    }
    const exact = /^\d{4}-\d{2}-\d{2}$/.test(last);
    const days = Math.max(0, Math.floor((now - new Date(last).getTime()) / DAY));
    const dates = new Set(own);
    const seen = new Set();
    let prev = product.previous_model;
    while (prev && prev !== '__new__' && bySlug[prev] && !seen.has(prev)) {
      seen.add(prev);
      (bySlug[prev].refresh_history || []).forEach((d) => { if (d && d <= last) dates.add(d); });
      prev = bySlug[prev].previous_model;
    }
    const line = Array.from(dates).sort();
    const avg = line.length >= 2 ? Math.round((new Date(line[line.length - 1]) - new Date(line[0])) / (line.length - 1) / DAY) : 0;
    // Still sold, though the model that replaces it is already out: say
    // so, and say nothing about a refresh being due.
    const next = product.replaced_by && bySlug[product.replaced_by];
    const superseded = !!next && (next.refresh_history || []).some((d) => d && d <= today);
    if (superseded) {
      add('Still on sale alongside the newer ' + next.name + '.');
      if (price && exact) add('Launched ' + date(last) + ' from ' + price + '.');
      return out;
    }
    // Three releases or more give a cycle worth quoting, as elsewhere.
    if (avg > 0 && line.length >= 3) {
      const dueAt = new Date(last).getTime() + avg * DAY;
      const halves = Math.round(avg / 182.6);
      const years = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'][Math.floor(halves / 2)] || Math.floor(halves / 2);
      const every = avg < 600 ? Math.round(avg / 30.44) + ' months' : years + (halves % 2 ? ' and a half' : '') + ' years';
      if (dueAt > now) {
        add('Going by its usual cycle, the next update ' + (days / avg < 0.5 ? 'isn\u2019t expected until around ' : 'is expected around ') + monthOf(dueAt) + '.');
        add('New in ' + monthOf(new Date(last).getTime()) + '. Apple usually waits about ' + every + ' before the next.');
      } else add('Apple usually updates it about every ' + every + '. The last was ' + monthOf(new Date(last).getTime()) + '.');
    }
    if (price && exact) add('Launched ' + date(last) + ' from ' + price + '.');
    return out;
  }
  // Sentences from a product's own "Did you know?" and notes that read
  // well on their own under its name: for a product with no lines written
  // for it (public/banner-lines.js). Those leaning on the sentence before
  // ("It also...") or giving launch arrangements are left out.
  function bannerNoteLines(product) {
    const plain = (html) => String(html || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;/g, '\u2019').replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1').trim();
    const leans = /^(it|its|they|their|these|those|this|that|he|she|and|but|so|also|which|both|each|every|inside|elsewhere|alongside|instead|however|then|there|here|apart|earlier|other|others|read|check|compare|see|one flag|no related|tell me)\b/i;
    const dull = /\b(announced|pre-?orders?|orders opened|released to shops|reached customers|slug|press release|replaced by)\b|https?:|[[\]]/i;
    const out = [];
    [product && product.did_you_know, product && product.rumor_note].forEach((html) => {
      plain(html).split(/(?<=[.!?])\s+(?=[A-Z\u2018\u201C"'])/).forEach((t) => {
        if (t.length >= 25 && t.length <= 110 && /[.!?]$/.test(t) && !leans.test(t) && !dull.test(t) && out.indexOf(t) === -1) out.push(t);
      });
    });
    return out.slice(0, 5);
  }
  // The product a slide follows. Slides are for what is on sale now, so
  // one matched to a model that has been discontinued (when it was set
  // up, or since) moves on to the model that replaced it, down the line
  // to the one still on sale. A line with nothing left on sale: no
  // product, and the slide is a plain link.
  function bannerProduct(slug, bySlug) {
    let p = slug ? bySlug[slug] || null : null;
    const seen = {};
    while (p && p.discontinued) {
      if (seen[p.slug]) return null;
      seen[p.slug] = true;
      p = p.replaced_by ? bySlug[p.replaced_by] || null : null;
    }
    return p;
  }
  // A slide's own line, unless it was one written for a model that is no
  // longer the one the slide follows ("On sale for 628 days, from ...").
  function bannerLineFor(slide, product, bySlug, products, nowMs) {
    const line = String(slide.line || '').trim().slice(0, 110);
    const saved = slide.slug ? bySlug[slide.slug] || null : null;
    // Chosen from the suggestions for a named product: only for that one.
    if (line && slide.lineFor && slide.lineFor !== (product ? product.slug : '')) return '';
    // Saved before that was noted: told by the tracker's own wording.
    if (line && saved && saved !== product && (/^(Going by its usual cycle|New in [A-Z][a-z]+ \d{4}\. Apple usually|Apple usually updates it)/.test(line) || bannerLines(saved, products, nowMs).indexOf(line) !== -1)) return '';
    return line;
  }
  // Each saved slide, ready to draw.
  function bannerViews(banner, products, nowMs, siteHost) {
    const bySlug = {};
    (products || []).forEach((p) => { bySlug[p.slug] = p; });
    return bannerSlides(banner).map((s) => {
      let host = '';
      try { host = new URL(s.url).hostname.replace(/^www\./, ''); } catch (e) { /* not a link */ }
      const own = !!siteHost && host === String(siteHost).replace(/^www\./, '');
      const product = bannerProduct(s.slug, bySlug);
      const info = bannerFacts(product, products, nowMs);
      return {
        url: s.url,
        own,
        host: own ? '' : host,
        title: String(s.title).trim().slice(0, 90),
        image: /^https:\/\//i.test(String(s.image || '')) ? s.image : '',
        // A colour: show the whole picture on a plate of it. None: fill the box.
        plate: /^#[0-9a-f]{6}$/i.test(String(s.plate || '')) ? s.plate : '',
        line: bannerLineFor(s, product, bySlug, products, nowMs),
        // The button says where it goes ("View at Apple"), not "Shop now":
        // these are plain links, and a sales pitch reads as an affiliate one.
        cta: String(s.cta || '').trim().slice(0, 24) || (own ? 'See the tracker'
          : /(^|\.)apple\.com$/.test(host) ? 'View at Apple'
          : host && host.length <= 16 ? 'View at ' + host : 'View in store'),
        // A shop link about a product tracked here also gets a second
        // button, to that product's own page.
        more: !own && product ? '/products/' + product.slug + '/' : '',
        slug: product ? product.slug : '',
        ad: !!s.ad,
        pin: !!s.pin,
        verdict: info.verdict,
        facts: info.facts,
      };
    });
  }
  // opts.label names the banner for screen readers. A slide is a box with one or two links in it, the
  // "View at Apple" button and "More info": only those are clickable.
  // opts.pool: every banner there is, when the three given were picked
  // from more (the home page). They ride along in a <template>, and
  // BANNER_PICK_SCRIPT picks a fresh three from it on each visit.
  function bannerHtml(views, opts) {
    const o = opts || {};
    const list = (views || []).slice(0, BANNER_MAX);
    if (!list.length) return '';
    const slideHtml = (v, i) => {
      const facts = (v.facts || []).map((f) => '<span class="promo-fact"><b>' + escapeHtml(f.value) + '</b> ' + escapeHtml(f.label) + '</span>').join('');
      const eyebrow = (v.verdict ? '<span class="promo-verdict promo-verdict--' + v.verdict.kind + '">' + escapeHtml(v.verdict.label) + '</span>' : '<span class="promo-verdict">On sale now</span>') +
        (v.ad ? '<span class="promo-ad" title="Paid or affiliate link">Ad</span>' : '') +
        (v.host ? '<span class="promo-host">' + escapeHtml(v.host) + '</span>' : '');
      return '<div class="promo-slide' + (i === 0 ? ' is-active' : '') + '" data-promo-slide' + (v.pin ? ' data-promo-pin' : '') + '>' +
        '<span class="promo-art' + (v.image ? (v.plate ? ' promo-art--whole" style="background:' + v.plate : '') : ' promo-art--blank') + '">' + (v.image ? '<img src="' + escapeHtml(v.image) + '" alt="' + escapeHtml(v.title) + '" width="160" height="100"' + (i === 0 ? '' : ' loading="lazy"') + ' decoding="async">' : '') + '</span>' +
        '<span class="promo-body"><span class="promo-eyebrow">' + eyebrow + '</span>' +
        '<strong class="promo-title">' + escapeHtml(v.title) + '</strong>' +
        (v.line ? '<span class="promo-line">' + escapeHtml(v.line) + '</span>' : '') +
        (facts ? '<span class="promo-facts">' + facts + '</span>' : '') + '</span>' +
        '<span class="promo-actions">' +
        (v.more ? '<a class="promo-more" href="' + escapeHtml(v.more) + '">More info</a>' : '') +
        '<a class="promo-cta" data-promo-link href="' + escapeHtml(v.url) + '"' +
        (v.own ? '' : ' target="_blank" rel="' + (v.ad ? 'sponsored ' : '') + 'noopener"') + '>' + escapeHtml(v.cta) + ' <span aria-hidden="true">\u2192</span></a>' +
        '</span>' +
        '</div>';
    };
    const slides = list.map(slideHtml).join('');
    const pool = Array.isArray(o.pool) && o.pool.length > list.length ? o.pool : null;
    const nav = list.length > 1
      ? '<div class="promo-nav" data-promo-nav>' +
        '<button type="button" class="promo-arrow" data-promo-step="-1" aria-label="Previous"><span aria-hidden="true">\u2039</span></button>' +
        list.map((v, i) => '<button type="button" class="promo-dot' + (i === 0 ? ' is-active' : '') + '" data-promo-go="' + i + '" aria-label="' + escapeHtml((i + 1) + ' of ' + list.length + ': ' + v.title) + '"><span></span></button>').join('') +
        '<button type="button" class="promo-arrow" data-promo-step="1" aria-label="Next"><span aria-hidden="true">\u203a</span></button>' +
        '</div>'
      : '';
    return '<section class="promo" data-promo data-count="' + list.length + '"' + (list.length > 1 ? ' aria-roledescription="carousel"' : '') + ' aria-label="' + escapeHtml(o.label || 'Featured on sale now') + '"><div class="promo-track">' + slides + '</div>' + nav +
      (pool ? '<template data-promo-pool>' + pool.map((v) => slideHtml(v, 1)).join('') + '</template>' : '') + '</section>' + (pool ? BANNER_PICK_SCRIPT : '');
  }

  const FactsKit = {
    buyVerdict,
    bannerSlides,
    bannerFacts,
    bannerLines,
    bannerNoteLines,
    bannerProduct,
    bannerLineFor,
    bannerViews,
    bannerPick,
    bannerHtml,
    factsDiaryMonths,
    pickHeroTiles,
    heroRotationDay,
    eventStartMs,
    eventClockUnits,
    eventTintStyle,
    eventPhase,
    pickHeroEvent,
    eventHeroHtml,
    eventCountdownHtml,
    eventCardCountdownHtml,
    eventSlug,
    liveFacts,
    daysUntilText,
    eventPostIdea,
    eventPostIdeas,
    applyIdeaCard,
    eventUkTime,
    ukClockText,
    insertFact,
    appleName,
    CATEGORY_ICONS,
    setCardProducts,
    setCardCategoryIcons,
    setCardProductsLoader,
    ensureCardProducts,
    cardSubject,
    dailyFactPool,
    pickDailyFact,
    dailyFactBoxHtml,
    xPostIdeas,
    xPostText,
    xLinkReply,
    xFitText,
    xPostLength,
    xPostPrompt,
    hashtagsFor,
    productNamed,
    pageNamed,
    xCardKey,
    cardGuess,
    xLengthNote,
    xWithoutHashtags,
    xOverNote,
    summaryToEditorHtml,
    cdnImgHtml,
    sizedPhotoUrl,
    localPhotoPath,
    uploadGalleryPhoto,
    readablePhoto,
    isPhotoFile,
    photosMissingCopies,
    makePhotoCopies,
    summaryFromEditor,
    summaryLengthNote,
    CARD_ICON_NAMES,
    mountIconPicker,
    cardAutoIconName,
    suggestCardIcon,
    cardHeadline,
    xCardPreview,
    uploadXCard,
    xCardLink,
    checkXCardLink,
    factsPageHtml,
    productFactCandidates,
    comingFact,
    productFactPrompt,
    productNotesPrompt,
    plainText,
    leadSentences,
    claudeResearchPrompt,
    countStory, albumStoryPrompt,
    albumRewordPrompt,
    claudeResearchUrl,
    productVideoPrompt,
    numbersAsFigures,
    figureWithUnit,
    shortCardLine,
    factWithContext,
    factPost,
    figurePost,
    factPostFor,
    leadEmoji,
    xWithoutLead,
    drawMark, CARD_STYLES,
    cardStyleFor,
    cardStyle,
    X_ACCOUNTS,
    xHideAccounts,
    xTagSuggestions,
    xAccountFor,
    xReplyIdea,
    xReplyFacts,
    xReplyTarget,
    xTagged,
    xAddTag,
    xRemoveTag,
    VIDEO_KINDS,
    videoKind,
    videoPlain,
    videoWithKind,
    videoLabelHtml,
    linkSite,
    mdLinks,
    pressKind,
    pressRow,
    claudeTarget,
    claudePostTarget,
    factKey,
    factCardPath,
    factPageUrl,
    factCardExists,
    uploadFactCard,
    factPageLive,
    sameFact,
    buildTweetText,
    drawFactCanvas,
    generateFactImage,
    factImageFile,
    generateFactCandidates,
    videoInfo,
    articlePostText,
    articleAngle,
    articleContext,
    headlineFromLink,
    xInlineTags,
    xUntag,
    setCardPhoto,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = FactsKit;
  if (typeof window !== 'undefined') window.FactsKit = FactsKit;
})();

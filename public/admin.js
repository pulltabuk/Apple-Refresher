(function () {
  const client = supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);

  const loginSection = document.getElementById('login-section');
  const dashboard = document.getElementById('dashboard');
  const loginForm = document.getElementById('login-form');
  const loginError = document.getElementById('login-error');
  const logoutBtn = document.getElementById('logout-btn');
  const productListEl = document.getElementById('product-list');
  const productForm = document.getElementById('product-form');
  const aboutForm = document.getElementById('about-form');
  const videoStatusEl = document.getElementById('video-status');

  let editingId = null;
  // The product's countdown tick as it was when opened, so a save that
  // changes it rebuilds the site.
  let loadedInCountdown = false;
  // Its release time ("9am ET") as opened, for the same reason.
  let loadedReleaseTime = null;
  let loadedPreorderTime = null;
  // The Coming soon list (every product with a release date still ahead)
  // in place of the family tiles.
  let comingView = false;
  // Every product, all families together, in one list (/admin/?all=1).
  let allView = false;
  let editingSlug = null;
  let cachedProducts = [];
  // X cards show the product a post is about, so they need the products.
  if (window.FactsKit && window.FactsKit.setCardProductsLoader) {
    window.FactsKit.setCardProductsLoader(async () => {
      const [products, icons] = await Promise.all([
        client.from('products').select('*'),
        client.from('category_icons').select('*'),
      ]);
      const map = {};
      (icons.data || []).forEach((row) => { if (row.icon_url) map[row.category] = row.icon_url; });
      window.FactsKit.setCardCategoryIcons(map);
      return products.data || [];
    });
  }
  let currentRefreshHistory = [];
  let currentOriginalLaunchDate = null;
  let currentGenerationDetails = {};
  let currentDiscontinuedDate = null;
  let currentIconUrl = null;
  let currentVideoUrl = null;

  function slugify(name) {
    return (name || '')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-+|-+$)/g, '');
  }

  // --- Date precision picker: shared by Original launch date, Expected
  // date, Discontinued date, and the "add a refresh date" row. Each one
  // is a set of three radios (day/month/year) named "<prefix>_precision"
  // plus three inputs "<prefix>_day" (date), "<prefix>_month" (month),
  // "<prefix>_year" (number), only one of which shows at a time.

  function formatAdminDate(value) {
    if (!value) return '';
    if (/^\d{4}$/.test(value)) return value;
    if (/^\d{4}-\d{2}$/.test(value)) {
      const [y, m] = value.split('-');
      return new Date(Number(y), Number(m) - 1, 1).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
    }
    return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // Typed-date box that sits in front of the native date picker. Whatever
  // is typed is parsed and written into "<prefix>_day", which stays the
  // source of truth for getDatePrecisionValue and everything else.
  const TYPED_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const TYPED_WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

  function typedMonthIndex(word) {
    const w = word.toLowerCase().replace(/\.$/, '');
    if (w.length < 3) return -1;
    if (w === 'sept') return 8;
    return TYPED_MONTHS.findIndex((m) => m === w || (w.length === 3 && m.startsWith(w)));
  }

  function isoFromParts(y, m, d) {
    if (!(y >= 1000 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return String(y) + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }

  // Returns "YYYY-MM-DD" or null. All-numeric input is read day-first.
  function parseTypedDate(text) {
    let s = (text || '').trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
    if (!s) return null;
    let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return isoFromParts(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/);
    if (m) return isoFromParts(+m[3], +m[2], +m[1]);
    // Drop a leading weekday so the tidied "Friday 19 September 2025" re-parses.
    const words = s.split(' ');
    const first = words[0].toLowerCase().replace(/\.$/, '');
    if (words.length === 4 && TYPED_WEEKDAYS.some((d) => d === first || (first.length === 3 && d.startsWith(first)))) words.shift();
    if (words.length !== 3) return null;
    const dayOf = (w) => (/^\d{1,2}(st|nd|rd|th)?$/i.test(w) ? parseInt(w, 10) : NaN);
    if (!/^\d{4}$/.test(words[2])) return null;
    const year = +words[2];
    let day = dayOf(words[0]);
    let month = typedMonthIndex(words[1]);
    if (isNaN(day) || month < 0) {
      day = dayOf(words[1]);
      month = typedMonthIndex(words[0]);
    }
    if (isNaN(day) || month < 0) return null;
    return isoFromParts(year, month + 1, day);
  }

  function longTypedDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(',', '');
  }

  function setTypedDateEcho(prefix, iso, invalid) {
    const echo = document.getElementById(prefix + '_echo');
    if (!echo) return;
    echo.classList.toggle('date-precision-echo--error', !!invalid);
    echo.textContent = invalid ? 'Not a date I can read. Try 15 Oct 2024 or 15/10/2024.' : (iso ? longTypedDate(iso) : '');
  }

  // Mirror "<prefix>_day" into the text box (after load, calendar, clear).
  function syncTypedDateFromDay(prefix) {
    const textInput = document.getElementById(prefix + '_text');
    const dayInput = document.getElementById(prefix + '_day');
    if (!textInput || !dayInput) return;
    textInput.value = dayInput.value ? longTypedDate(dayInput.value) : '';
    setTypedDateEcho(prefix, dayInput.value || null, false);
  }

  function wireTypedDateInput(prefix) {
    const textInput = document.getElementById(prefix + '_text');
    const dayInput = document.getElementById(prefix + '_day');
    if (!textInput || !dayInput) return;
    textInput.addEventListener('input', () => {
      const raw = textInput.value.trim();
      const iso = parseTypedDate(raw);
      dayInput.value = iso || '';
      setTypedDateEcho(prefix, iso, !!raw && !iso);
    });
    textInput.addEventListener('blur', () => {
      const raw = textInput.value.trim();
      const iso = parseTypedDate(raw);
      if (iso) textInput.value = longTypedDate(iso);
      setTypedDateEcho(prefix, iso, !!raw && !iso);
    });
    textInput.addEventListener('keydown', (e) => {
      // Enter tidies the date instead of submitting the whole form.
      if (e.key === 'Enter') { e.preventDefault(); textInput.blur(); }
    });
    // The date input itself is invisible; the calendar button opens its
    // native picker, and a pick flows back into the text box below.
    const calendarBtn = document.querySelector('.date-precision-calendar[data-prefix="' + prefix + '"]');
    if (calendarBtn) {
      calendarBtn.addEventListener('click', () => {
        try {
          dayInput.showPicker();
        } catch (err) {
          dayInput.focus();
          dayInput.click();
        }
      });
    }
    dayInput.addEventListener('input', () => syncTypedDateFromDay(prefix));
    dayInput.addEventListener('change', () => syncTypedDateFromDay(prefix));
    const form = textInput.form;
    if (form) form.addEventListener('reset', () => setTimeout(() => syncTypedDateFromDay(prefix), 0));
  }

  function updateDatePrecisionVisibility(prefix) {
    const checked = document.querySelector('input[name="' + prefix + '_precision"]:checked');
    const val = checked ? checked.value : 'day';
    const dayInput = document.getElementById(prefix + '_day');
    const monthInput = document.getElementById(prefix + '_month');
    const yearInput = document.getElementById(prefix + '_year');
    if (!dayInput || !monthInput || !yearInput) return;
    const picker = document.getElementById(prefix + '_picker');
    if (picker) picker.style.display = val === 'day' ? '' : 'none';
    const textInput = document.getElementById(prefix + '_text');
    if (textInput) textInput.style.display = val === 'day' ? '' : 'none';
    const echo = document.getElementById(prefix + '_echo');
    if (echo) echo.style.display = val === 'day' ? '' : 'none';
    monthInput.style.display = val === 'month' ? '' : 'none';
    yearInput.style.display = val === 'year' ? '' : 'none';
  }

  function wireDatePrecisionField(prefix) {
    document.querySelectorAll('input[name="' + prefix + '_precision"]').forEach((radio) => {
      radio.addEventListener('change', () => updateDatePrecisionVisibility(prefix));
    });
    wireTypedDateInput(prefix);
    updateDatePrecisionVisibility(prefix);
  }

  function getDatePrecisionValue(prefix) {
    const checked = document.querySelector('input[name="' + prefix + '_precision"]:checked');
    const val = checked ? checked.value : 'day';
    if (val === 'day') return document.getElementById(prefix + '_day').value || null;
    if (val === 'month') return document.getElementById(prefix + '_month').value || null;
    const year = document.getElementById(prefix + '_year').value.trim();
    return year || null;
  }

  function setDatePrecisionValue(prefix, value) {
    const dayInput = document.getElementById(prefix + '_day');
    const monthInput = document.getElementById(prefix + '_month');
    const yearInput = document.getElementById(prefix + '_year');
    dayInput.value = '';
    monthInput.value = '';
    yearInput.value = '';
    let precision = 'day';
    if (value) {
      if (/^\d{4}$/.test(value)) {
        precision = 'year';
        yearInput.value = value;
      } else if (/^\d{4}-\d{2}$/.test(value)) {
        precision = 'month';
        monthInput.value = value;
      } else {
        precision = 'day';
        dayInput.value = value;
      }
    }
    const radio = document.querySelector('input[name="' + prefix + '_precision"][value="' + precision + '"]');
    if (radio) radio.checked = true;
    syncTypedDateFromDay(prefix);
    updateDatePrecisionVisibility(prefix);
  }

  const DATE_FIELD_PREFIXES = ['gallery_date_taken'];

  DATE_FIELD_PREFIXES.forEach(wireDatePrecisionField);

  document.querySelectorAll('.date-precision-clear').forEach((btn) => {
    btn.addEventListener('click', () => {
      setDatePrecisionValue(btn.getAttribute('data-prefix'), null);
    });
  });

  // --- Tabs ---

  let galleryLoaded = false;
  let eventLoaded = false;
  let factsLoaded = false;
  // --- Icon library ---
  //
  // Every icon already uploaded, gathered from the products and families
  // using them, so the same artwork can be reused without uploading it
  // again. Each icon appears once however many products share it.

  function iconLibrary() {
    const byUrl = new Map();
    const add = (url, label) => {
      if (!url) return;
      if (byUrl.has(url)) {
        const entry = byUrl.get(url);
        if (entry.users.length < 3 && !entry.users.includes(label)) entry.users.push(label);
        return;
      }
      byUrl.set(url, { url, users: [label] });
    };
    cachedProducts.forEach((p) => add(p.icon_url, p.name));
    Object.keys(cachedCategoryIcons).forEach((key) => {
      const family = (cachedProducts.find((p) => (p.category || '').toLowerCase() === key) || {}).category || key;
      add(cachedCategoryIcons[key], family + ' (family)');
    });
    return [...byUrl.values()].sort((a, b) => a.users[0].localeCompare(b.users[0]));
  }

  function openIconLibrary(onPick) {
    const icons = iconLibrary();
    const existing = document.querySelector('.icon-library');
    if (existing) existing.remove();

    const overlay = document.createElement('div');
    overlay.className = 'icon-library';
    overlay.innerHTML =
      '<div class="icon-library-card" role="dialog" aria-modal="true" aria-label="Choose an icon">' +
        '<div class="icon-library-head"><h2>Choose an icon</h2>' +
        '<button type="button" class="icon-library-close" aria-label="Close">\u00D7</button></div>' +
        (icons.length
          ? '<div class="icon-library-grid"></div>'
          : '<p class="admin-hint">No icons uploaded yet. Upload one and it will appear here for reuse.</p>') +
      '</div>';
    document.body.appendChild(overlay);

    const grid = overlay.querySelector('.icon-library-grid');
    if (grid) {
      icons.forEach((icon) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'icon-library-item';
        btn.title = 'Used by ' + icon.users.join(', ');
        const img = document.createElement('img');
        img.src = icon.url;
        img.alt = '';
        const cap = document.createElement('span');
        cap.textContent = icon.users[0];
        btn.appendChild(img);
        btn.appendChild(cap);
        btn.addEventListener('click', () => { close(); onPick(icon.url); });
        grid.appendChild(btn);
      });
    }

    function close() {
      overlay.remove();
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    overlay.querySelector('.icon-library-close').addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', onKey);
  }

  document.querySelectorAll('[data-icon-library]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const which = btn.getAttribute('data-icon-library');
      if (which === 'product') {
        openIconLibrary((url) => { currentIconUrl = url; renderProductIconPreview(); });
        return;
      }
      const family = canonicalFamily(document.getElementById('category').value);
      if (!family) { window.alert('Pick a family first.'); return; }
      openIconLibrary(async (url) => {
        const { error } = await client.from('category_icons')
          .upsert({ category: family, icon_url: url, updated_at: new Date().toISOString() });
        if (error) { window.alert('Could not set the family icon: ' + error.message); return; }
        cachedCategoryIcons[family.toLowerCase()] = url;
        updateCategoryIconPreview();
        renderFamilyPicker();
        if (typeof renderFamilyAdminList === 'function') renderFamilyAdminList();
      });
    });
  });

  // A second tap on the button itself to confirm, instead of a browser
  // pop-up: Safari can be set to block a site's pop-ups, and a blocked
  // confirm() quietly answers no, so the button would seem to do nothing.
  // The first tap changes the button's words for a few seconds; a second
  // tap within that time goes ahead.
  function confirmByTap(btn, askText) {
    if (btn.dataset.armed === '1') {
      clearTimeout(btn.armTimer);
      btn.dataset.armed = '';
      btn.textContent = btn.dataset.label;
      return true;
    }
    btn.dataset.label = btn.textContent;
    btn.dataset.armed = '1';
    btn.textContent = askText;
    btn.armTimer = setTimeout(() => { btn.dataset.armed = ''; btn.textContent = btn.dataset.label; }, 5000);
    return false;
  }

  // --- Publish: asks Netlify to rebuild, so admin changes go live.
  // Pages are generated from Supabase at build time, so saving here
  // alone does not update the public site. The bar at the top says what
  // is waiting: every product and album saved since the live site was
  // built (live.json, written by build.js), and anything noted here that
  // leaves no date on a record (a deletion, a pin, a featured tile).

  const publishBtn = document.getElementById('publish-btn');
  const PUBLISH_LIMIT = 8 * 60 * 1000;
  const stored = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } };
  const store = (key, value) => { try { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); } catch (e) { /* private window: this page only */ } };
  let waitingNotes = stored('admin-waiting') || [];
  // When the publish now under way was asked for (ms), or 0.
  let publishAsked = Number(stored('admin-publishing')) || 0;
  let publishTimer = null;
  let publishLook = 0;
  let publishFailed = '';
  let publishWaiting = null;
  function noteWaiting(name) {
    waitingNotes = waitingNotes.concat([{ name: String(name), at: Date.now() }]).slice(-50);
    store('admin-waiting', waitingNotes);
  }
  function drawPublishBar(state, title, line) {
    const bar = document.getElementById('publish-bar');
    if (!bar) return;
    bar.className = 'publish-bar is-' + state;
    document.getElementById('publish-bar-title').textContent = title;
    document.getElementById('publish-bar-line').textContent = line || '';
    if (publishBtn.dataset.armed === '1') { clearTimeout(publishBtn.armTimer); publishBtn.dataset.armed = ''; }
    publishBtn.disabled = state === 'busy';
    publishBtn.textContent = state === 'busy' ? 'Publishing\u2026'
      : state === 'waiting' ? 'Publish ' + publishWaiting + (publishWaiting === 1 ? ' change' : ' changes')
        : state === 'done' ? 'Publish again' : 'Publish changes';
  }
  const clockText = (ms) => {
    const d = new Date(ms);
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const day = (n) => new Date(Date.now() - n * 86400000).toDateString();
    return d.toDateString() === day(0) ? 'today at ' + time : d.toDateString() === day(1) ? 'yesterday at ' + time
      : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + ' at ' + time;
  };
  async function refreshPublishBar() {
    if (!publishBtn) return;
    const look = ++publishLook;
    clearTimeout(publishTimer);
    let live = 0;
    let names = null;
    try {
      const res = await fetch('/live.json?t=' + Date.now(), { cache: 'no-store' });
      live = res.ok ? Date.parse((await res.json()).at) || 0 : 0;
      if (live) {
        const products = await client.from('products').select('name,created_at,updated_at');
        const albums = await client.from('gallery_photos').select('caption,created_at,updated_at');
        // A family's icon and the About page keep their own dates.
        const icons = await client.from('category_icons').select('category,icon_url,updated_at');
        const about = await client.from('site_content').select('id,updated_at').eq('id', 'about');
        if (products.error || albums.error) throw new Error('not read');
        const since = (r) => Math.max(Date.parse(r.updated_at) || 0, Date.parse(r.created_at) || 0) > live;
        waitingNotes = waitingNotes.filter((n) => n && n.at > live);
        store('admin-waiting', waitingNotes.length ? waitingNotes : null);
        names = products.data.filter(since).map((p) => p.name)
          .concat(albums.data.filter(since).map((a) => a.caption || 'A photo album'),
            (icons.data || []).filter((i) => i.icon_url && since(i)).map((i) => i.category + ' icon'),
            (about.data || []).filter(since).map(() => 'About page'), waitingNotes.map((n) => n.name))
          .filter((n, k, all) => all.indexOf(n) === k);
      }
    } catch (err) { names = null; }
    if (look !== publishLook) return;
    if (publishAsked) {
      const finished = live >= publishAsked;
      if (!finished && Date.now() - publishAsked < PUBLISH_LIMIT) {
        drawPublishBar('busy', 'Publishing your changes', 'Usually a minute or two. You can carry on: this will say when they\u2019re live.');
        publishTimer = setTimeout(refreshPublishBar, 8000);
        return;
      }
      publishAsked = 0;
      store('admin-publishing', null);
      if (finished) adminToast('Your changes are live.', true);
      else publishFailed = 'The site hasn\u2019t updated after eight minutes. Try again, or check Netlify.';
    }
    if (names && names.length) {
      publishWaiting = names.length;
      const more = names.length - 3;
      const list = names.slice(0, 3).join(', ') + (more > 0 ? ' and ' + more + ' more' : '');
      drawPublishBar('waiting', publishFailed || 'Ready to go live', publishFailed ? 'Waiting: ' + list + '.' : list + '. Save as many as you like, then publish once.');
    } else if (names) {
      drawPublishBar(publishFailed ? 'unknown' : 'done', publishFailed || 'Your site is up to date', 'Last published ' + clockText(live) + '.');
    } else {
      drawPublishBar('unknown', publishFailed || 'Publish your changes', 'Puts everything you\u2019ve saved on the site in a minute or two.');
    }
  }
  if (publishBtn) {
    publishBtn.addEventListener('click', async () => {
      // With nothing known to be waiting, a second tap makes sure.
      if (!document.getElementById('publish-bar').classList.contains('is-waiting') && !confirmByTap(publishBtn, 'Tap again to publish')) return;
      drawPublishBar('busy', 'Publishing your changes', 'Asking for the site to be updated\u2026');
      const published = await rebuildSite();
      if (!published.ok) { publishFailed = 'Couldn\u2019t publish: ' + published.error; refreshPublishBar(); }
    });
    // Back from another tab or the phone: something else may be waiting.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && document.getElementById('dashboard').style.display !== 'none') refreshPublishBar();
    });
  }

  // --- Earnings: Apple's quarterly results (table: earnings). Saving
  // rebuilds the site so the homepage line and /earnings/ update.
  let earningsRows = [];
  let editingEarningsId = null;
  const earnEl = (id) => document.getElementById(id);
  function showEarningsForm(show) {
    earnEl('earnings-list-view').style.display = show ? 'none' : '';
    earnEl('earnings-form-view').style.display = show ? '' : 'none';
  }
  async function loadEarningsAdmin() {
    const list = earnEl('earnings-list');
    if (!list) return;
    list.textContent = 'Loading…';
    const { data, error } = await client.from('earnings').select('*').order('report_date', { ascending: false });
    if (error) {
      list.textContent = 'Could not load earnings: ' + error.message + ' (has supabase-schema-update-29.sql been run in Supabase?)';
      return;
    }
    earningsRows = data || [];
    list.innerHTML = '';
    if (!earningsRows.length) { list.textContent = 'No quarters yet.'; return; }
    const today = new Date().toISOString().slice(0, 10);
    const table = document.createElement('table');
    table.className = 'admin-table';
    table.innerHTML = '<thead><tr><th>Quarter</th><th>Results</th><th>Headline</th><th>Press release</th><th></th></tr></thead>';
    const tbody = document.createElement('tbody');
    earningsRows.forEach((row) => {
      const tr = document.createElement('tr');
      const cell = (text) => { const td = document.createElement('td'); td.textContent = text; tr.appendChild(td); return td; };
      cell('Q' + row.fiscal_quarter + ' FY' + row.fiscal_year);
      cell((row.report_date || '') + (row.report_date >= today ? ' (upcoming)' : ''));
      cell(row.headline || '—');
      cell(row.press_release_url ? 'Added' : (row.report_date < today ? 'Missing' : '—'));
      const actions = document.createElement('td');
      actions.className = 'admin-row-actions';
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => openEarningsForm(row));
      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = 'Delete';
      del.addEventListener('click', async () => {
        if (!window.confirm('Delete Q' + row.fiscal_quarter + ' FY' + row.fiscal_year + '?')) return;
        const { error: delError } = await client.from('earnings').delete().eq('id', row.id);
        if (delError) { window.alert('Could not delete: ' + delError.message); return; }
        await rebuildSite();
        loadEarningsAdmin();
        loadNextEarnings();
      });
      actions.appendChild(edit);
      actions.appendChild(del);
      tr.appendChild(actions);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    list.appendChild(table);
  }
  function openEarningsForm(row) {
    editingEarningsId = row ? row.id : null;
    // A new quarter follows on from the latest one.
    const latest = earningsRows[0];
    const nextYear = latest ? (latest.fiscal_quarter === 4 ? latest.fiscal_year + 1 : latest.fiscal_year) : new Date().getFullYear();
    const nextQuarter = latest ? (latest.fiscal_quarter % 4) + 1 : 1;
    earnEl('earnings-form-title').textContent = row ? 'Edit Q' + row.fiscal_quarter + ' FY' + row.fiscal_year : 'Add a quarter';
    earnEl('earn_year').value = row ? row.fiscal_year : nextYear;
    earnEl('earn_quarter').value = String(row ? row.fiscal_quarter : nextQuarter);
    earnEl('earn_date').value = row ? row.report_date || '' : '';
    earnEl('earn_time').value = row ? row.report_time || '' : '1:30pm PT';
    earnEl('earn_call').value = row ? row.call_time || '' : '2pm PT';
    earnEl('earn_qend').value = row ? row.quarter_end || '' : '';
    earnEl('earn_url').value = row ? row.press_release_url || '' : '';
    earnEl('earn_headline').value = row ? row.headline || '' : '';
    earnEl('earnings-error').textContent = '';
    earnEl('earnings-status').textContent = '';
    showEarningsForm(true);
  }
  if (earnEl('earnings-form')) {
    earnEl('new-earnings-btn').addEventListener('click', () => openEarningsForm(null));
    earnEl('earnings-back-btn').addEventListener('click', () => showEarningsForm(false));
    earnEl('earnings-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = earnEl('earn_url').value.trim();
      if (url && !/^https:\/\//.test(url)) { earnEl('earnings-error').textContent = 'The press release link should start with https://'; return; }
      const record = {
        fiscal_year: Number(earnEl('earn_year').value),
        fiscal_quarter: Number(earnEl('earn_quarter').value),
        report_date: earnEl('earn_date').value,
        report_time: earnEl('earn_time').value.trim() || null,
        call_time: earnEl('earn_call').value.trim() || null,
        quarter_end: earnEl('earn_qend').value || null,
        press_release_url: url || null,
        headline: earnEl('earn_headline').value.trim() || null,
      };
      if (!record.fiscal_year || !record.report_date) { earnEl('earnings-error').textContent = 'Add the fiscal year and the results date.'; return; }
      const query = editingEarningsId
        ? client.from('earnings').update(record).eq('id', editingEarningsId)
        : client.from('earnings').insert(record);
      const { error } = await query;
      if (error) {
        earnEl('earnings-error').textContent = /duplicate|unique/i.test(error.message)
          ? 'That quarter is already listed: edit it instead.'
          : 'Could not save: ' + error.message;
        return;
      }
      earnEl('earnings-status').textContent = 'Saved. Publishing…';
      const published = await rebuildSite();
      earnEl('earnings-status').textContent = published.ok ? 'Saved. Live on the site in about a minute.' : 'Saved, but publishing failed (' + published.error + '). Press Publish changes.';
      await loadEarningsAdmin();
      loadNextEarnings();
      setTimeout(() => showEarningsForm(false), 1200);
    });
  }

  // Loads the X tab's drafts to review; set up inside xPosts() below.
  let xDraftsLoader = null;

  // --- X posts: for the X account only, nothing is saved or published
  // on the site.
  (function xPosts() {
    const $x = (id) => document.getElementById(id);
    const origin = window.location.origin;
    let ideas = [];
    let shown = 0;
    let cardUrl = null;
    // The writer's own photos, laid out on the card or going out in place
    // of it: { file, preview, url, small, key } (see makePhoto).
    let xPhotos = [];
    let photosOnCard = true;
    // Which picture goes out: 'card' (drawn from the words), 'photos'
    // (the writer's own), 'made' (from a description, see film-kit.js),
    // 'claude' (the one a draft of Claude's came with) or 'none'.
    let picMode = 'card';
    // (A shared article's card has a photo place of its own.)
    const photoCard = () => picMode === 'photos' && xPhotos.length > 0 && photosOnCard && !newsCard;
    const withPhotos = (fields, photos) => Object.assign({}, fields, { layout: 'photos', photoKeys: photos.map((p) => p.key) });
    let cardTimer = null;

    // The card rides along as the link's preview (see xCardLink in
    // facts-kit.js), so it is saved to storage as soon as the wording
    // settles; Post to X waits until it is.
    let cardKey = null;
    let cardFor = '';
    let uploadTimer = null;
    // The card's headline and line: guessed from the post until the writer
    // types in either, then exactly what they typed.
    let cardFieldsOwn = false;
    // The card's heading ("On this day", "Launch day"): picked from the
    // post until the writer types one or an idea brings its own.
    let cardLabelOwn = false;
    // Whether this post has gone to X or Buffer, so Done can start a new
    // one without asking.
    let sentThisPost = false;
    // Whether the post in the composer came from the drafts list (Edit in
    // composer): the composer then shows just that post, its card and the
    // send buttons, and Done goes back to the drafts still to review.
    let fromDraft = false;
    let draftEdited = false;
    function setEditing(on) {
      fromDraft = on;
      draftEdited = false;
      $x('x-compose').classList.toggle('is-editing', on);
      $x('x-editing').hidden = !on;
      paintNext();
    }
    // What the button after sending does next, in words.
    function paintNext() {
      const next = fromDraft ? 'Done: back to drafts' : nextTile() ? 'Done: next post' : 'Done: start a new post';
      $x('x-sent-next').textContent = next;
      $x('x-another-btn').textContent = next;
    }
    // A shared article's card is the news card: the article's photo
    // beside its headline (see drawNewsCanvas in facts-kit.js). The photo
    // itself is held by FactsKit under its address; the fields carry only
    // that address, and nothing when the photo is switched off.
    let newsCard = false;
    let cardPhoto = null; // { key (its address), src }
    function setNewsCard(on) {
      newsCard = on;
      if (!on) cardPhoto = null;
      $x('x-card-fields').classList.toggle('is-news', on);
      $x('x-card-news-hint').hidden = !on;
      paintCardPhoto();
      renderPhotos();
    }
    // The photo row shows for every news card: with the article's photo
    // (or one put in by hand) and a tick box, or, with none, how to add
    // one. A site that turns the fetch away leaves it to the writer.
    function paintCardPhoto() {
      $x('x-card-photo').hidden = !newsCard || picMode !== 'card';
      $x('x-card-photo-thumb').hidden = !cardPhoto;
      $x('x-card-photo-on-label').hidden = !cardPhoto;
      if (cardPhoto) $x('x-card-photo-thumb').src = cardPhoto.src;
      else $x('x-card-photo-thumb').removeAttribute('src');
      $x('x-card-photo-pick').textContent = cardPhoto ? 'Change photo' : 'Choose a photo';
      $x('x-card-photo-note').textContent = cardPhoto
        ? (cardPhoto.own ? 'Your photo.' : 'From the article.')
        : 'No photo yet: copy the article\u2019s picture and paste it on this page, or choose one.';
    }
    // A photo put in by hand: chosen, pasted or dropped.
    async function useOwnCardPhoto(file) {
      if (!window.FactsKit.isPhotoFile(file)) return;
      try {
        const photoFile = await window.FactsKit.readablePhoto(file);
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('the file couldn\u2019t be read'));
          reader.readAsDataURL(photoFile);
        });
        const photo = await smallerPhoto(data);
        if (!newsCard) return;
        const key = 'own:' + Date.now();
        window.FactsKit.setCardPhoto(key, photo.src);
        cardPhoto = { key, src: photo.src, own: true };
        $x('x-card-photo-on').checked = true;
        setPic('card');
      } catch (err) {
        $x('x-card-photo-note').textContent = 'That picture couldn\u2019t be used (' + err.message + ').';
      }
    }
    const imageIn = (list) => Array.from(list || []).map((i) => (i.kind === 'file' && i.getAsFile ? i.getAsFile() : i)).filter((f) => window.FactsKit.isPhotoFile(f))[0] || null;
    $x('x-card-photo-pick').addEventListener('click', () => $x('x-card-photo-file').click());
    $x('x-card-photo-file').addEventListener('change', () => {
      useOwnCardPhoto($x('x-card-photo-file').files[0]);
      $x('x-card-photo-file').value = '';
    });
    // A picture pasted anywhere on this screen, or dropped on the one
    // showing: onto the news card when that is what is being made,
    // otherwise in among the writer's own photos. (Words pasted are left
    // to go where they go.)
    const takePicture = (files) => {
      const pics = files.filter((f) => window.FactsKit.isPhotoFile(f));
      if (!pics.length) return false;
      if (newsCard && picMode === 'card') useOwnCardPhoto(pics[0]);
      else { setPic('photos'); addPhotos(pics); }
      return true;
    };
    document.addEventListener('paste', (e) => {
      const file = imageIn(e.clipboardData && e.clipboardData.items);
      // Pasted while typing an idea, or before there is a post to put it
      // on: it goes with the idea.
      if (file && !$x('x-ask-photos').hidden && $x('x-ask-photos').offsetParent !== null && (e.target === $x('x-topic') || $x('x-pic-stage').offsetParent === null)) {
        e.preventDefault();
        addAskPhotos([file]);
        return;
      }
      if ($x('x-pic-stage').offsetParent === null) return;
      if (file && takePicture([file])) e.preventDefault();
    });
    $x('x-pic-stage').addEventListener('dragover', (e) => e.preventDefault());
    $x('x-pic-stage').addEventListener('drop', (e) => {
      e.preventDefault();
      takePicture(Array.from((e.dataTransfer && e.dataTransfer.files) || []));
    });
    // --- The draft in the composer: one of Claude's posts from the row
    // above, or one from Review drafts. Its item (see draftItem) keeps
    // what is typed here, so moving between posts loses nothing.
    let composerItem = null;
    let ownInstead = false; // "Start again" was pressed: Claude's posts wait
    let claudePic = ''; // the picture Claude designed for this draft
    let picPicked = false; // a picture was chosen by hand for this post
    const tiles = () => Array.from($x('x-ask-results').children);
    const nextTile = () => tiles().find((t) => t.item !== composerItem && !t.classList.contains('is-done')) || null;
    function paintTiles() {
      tiles().forEach((t) => {
        const on = !!composerItem && t.item === composerItem;
        t.classList.toggle('is-on', on);
        t.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    // A post Claude wrote, as a small button: its picture and its words.
    function postTile(item) {
      const t = document.createElement('button');
      t.type = 'button';
      t.className = 'x-tile';
      t.item = item;
      t.innerHTML = '<img alt=""><span class="x-tile-text"></span>';
      item.post.onChange = () => {
        const src = item.post.picture();
        t.firstChild.hidden = !src;
        if (src) t.firstChild.src = src;
        t.lastChild.textContent = item.post.text();
        // Claude's picture can arrive after its words.
        if (composerItem === item && item.post.claudePic() !== claudePic) {
          claudePic = item.post.claudePic();
          if (art && !art.words) closeArt();
          setPic(!picPicked && claudePic ? 'claude' : picMode === 'claude' && !claudePic ? 'card' : picMode);
        }
      };
      item.post.onChange();
      t.addEventListener('click', () => {
        if (composerItem === item) return;
        if (!composerItem && $x('x-text').value.trim() && !sentThisPost && !window.confirm('Replace the post you are writing with this one?')) return;
        openDraft(item, false);
        $x('x-preview').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      return t;
    }
    // Puts a draft in the composer: words, link, card and pictures.
    function openDraft(item, editing) {
      const d = item.post.draft();
      clearPost(true);
      composerItem = item;
      composerDraft = d.id;
      composerSources = d.sources;
      $x('x-link').value = d.link;
      $x('x-link-where').value = d.reply ? 'reply' : 'none';
      $x('x-preview').value = d.text;
      previewOwn = true;
      $x('x-text').value = wordsOf(d.text);
      $x('x-card-label').value = d.label;
      cardLabelOwn = true;
      ['headline', 'line', 'title', 'source'].forEach((k) => { $x('x-card-' + k).value = d.fields[k] || ''; });
      $x('x-card-style').value = d.fields.style || 'auto';
      cardFieldsOwn = true;
      if (d.photos.length) {
        xPhotos = d.photos.map((p) => copyPhoto(p));
        photosOnCard = d.show !== 'alone';
      }
      paintAskHint();
      claudePic = d.picture;
      setEditing(editing);
      setPic(d.show ? 'photos' : d.usePicture ? 'claude' : 'card');
      picPicked = !!d.show;
      paintTiles();
      paintNext();
    }
    // The next of Claude's posts, when nothing else is being written.
    function takeNext() {
      if (composerItem || ownInstead || fromDraft || $x('x-text').value.trim()) return;
      const next = nextTile();
      if (next) openDraft(next.item, false);
    }
    const cardFields = () => Object.assign({
      headline: $x('x-card-headline').value,
      line: $x('x-card-line').value,
      title: $x('x-card-title').value,
      icon: $x('x-card-emoji').value.trim() || $x('x-card-icon').value,
      source: $x('x-card-source').value,
      style: $x('x-card-style').value,
    }, newsCard && picMode === 'card' ? { layout: 'news', photoKey: cardPhoto && $x('x-card-photo-on').checked ? cardPhoto.key : '' } : photoCard() ? withPhotos({}, xPhotos) : {});

    // --- Tags: accounts a post could fairly credit ("... @MacRumors"),
    // offered as buttons. Nothing is tagged unless a button is pressed,
    // or, in the drafts list, left pressed. One or two at most, and an
    // account tagged in the last week is offered but not pre-pressed
    // (see X_ACCOUNTS in facts-kit.js for why).
    let recentTags = {};
    // The sources of the draft being edited in the composer, so its
    // suggested tags come with it from the drafts list.
    let composerSources = [];
    // box: where the buttons go. post(): the post as it stands.
    // setPost(text): put it back changed. context(): { text, sources,
    // link } to find suggestions from. Returns a function that redraws.
    // The row is always there: the accounts suggested for this post
    // first (its sources, and anyone it names), then every other account
    // on the list behind "More accounts". openWhenEmpty(): true to show
    // them all straight away when nothing is suggested (the composer,
    // once there is a post to tag).
    // The writer's changes to the list of accounts (X_ACCOUNTS), made
    // under People or with "Find someone on X": [{ handle, name, off }],
    // kept in site_content ('x-accounts') so the phone and the computer
    // share them. An entry for an account of ours renames it, or with
    // off takes it off the list; any other entry is someone added.
    let accountChanges = [];
    let extraAccounts = [];
    let tagDrawers = [];
    let drawPeople = () => {};
    const redrawTags = () => {
      tagDrawers = tagDrawers.filter((d) => d.box.isConnected);
      tagDrawers.forEach((d) => d.draw());
    };
    const sameHandle = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();
    const builtIn = (handle) => (window.FactsKit.X_ACCOUNTS || []).find((a) => sameHandle(a.handle, handle));
    const changeTo = (handle) => accountChanges.find((a) => sameHandle(a.handle, handle));
    // Everyone on the list now: [{ handle, name }], ours in their order.
    const ourAccounts = () => (window.FactsKit.X_ACCOUNTS || []).filter((a) => !(changeTo(a.handle) || {}).off)
      .map((a) => ({ handle: a.handle, name: (changeTo(a.handle) || a).name }));
    const allAccounts = () => extraAccounts.concat(ourAccounts());
    const knownAccount = (handle) => allAccounts().find((a) => sameHandle(a.handle, handle));
    async function readAccounts() {
      const { data, error } = await client.from('site_content').select('body').eq('id', 'x-accounts').maybeSingle();
      if (error) throw new Error(error.message);
      const list = JSON.parse((data && data.body) || '[]');
      return (Array.isArray(list) ? list : []).filter((a) => a && /^[A-Za-z0-9_]{1,15}$/.test(a.handle || ''))
        .map((a) => Object.assign({ handle: a.handle, name: String(a.name || a.handle).slice(0, 60) }, a.off ? { off: true } : {}));
    }
    function useAccounts(list) {
      accountChanges = list;
      extraAccounts = list.filter((a) => !a.off && !builtIn(a.handle));
      window.FactsKit.xHideAccounts(list.filter((a) => a.off).map((a) => a.handle));
      redrawTags();
      drawPeople();
    }
    async function loadExtraAccounts() {
      try { useAccounts(await readAccounts()); } catch (err) { /* offline: the checked list alone */ }
    }
    // Change one account's entry: entry replaces it, null takes it out.
    // Read afresh first, so a change made on the phone meanwhile (or a
    // list that hadn't loaded) is never overwritten.
    async function changeAccount(handle, entry) {
      const list = (await readAccounts()).filter((a) => !sameHandle(a.handle, handle)).concat(entry ? [entry] : []);
      const result = await client.from('site_content').upsert({ id: 'x-accounts', body: JSON.stringify(list) });
      if (result.error) throw new Error(result.error.message);
      useAccounts(list);
    }
    // One of ours that was removed comes back as it was.
    async function addAccount(handle, name) {
      const ours = builtIn(handle);
      await changeAccount(handle, ours ? null : { handle, name: name || handle });
      return ours ? ours.handle : handle;
    }
    async function removeAccount(handle) {
      const ours = builtIn(handle);
      await changeAccount(handle, ours ? { handle: ours.handle, name: (knownAccount(handle) || ours).name, off: true } : null);
    }
    const searchOnX = (words) => window.open('https://x.com/search?q=' + encodeURIComponent(words) + '&f=user', '_blank', 'noopener');
    // What was typed, as a handle: "@name", "name", or the address of
    // their page on X. '' when it isn't one (a name with spaces, say).
    const typedHandle = (value) => {
      const v = String(value || '').trim();
      const fromLink = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/@?([A-Za-z0-9_]{1,15})(?:[/?#].*)?$/i.exec(v);
      const plain = /^@?([A-Za-z0-9_]{1,15})$/.exec(v);
      return fromLink ? fromLink[1] : plain ? plain[1] : '';
    };

    function tagButtons(box, post, setPost, context, openWhenEmpty) {
      let lastKey = null;
      let open = null;
      // "Find someone on X": whether its row is open, what is typed in
      // it, and what it last said.
      let finding = false;
      let findValue = '';
      let findNote = '';
      const draw = function draw() {
        const isOn = (handle, tagged) => tagged.some((t) => t.toLowerCase() === handle.toLowerCase());
        const tagged = window.FactsKit.xTagged(post());
        const suggested = window.FactsKit.xTagSuggestions(context());
        // The writer's own additions come first among the others.
        const rest = extraAccounts.map((a) => ({ handle: a.handle, name: a.name, why: 'added' }))
          .concat(ourAccounts().map((a) => ({ handle: a.handle, name: a.name, why: 'other' })))
          .filter((a, i, all) => !suggested.some((f) => f.handle.toLowerCase() === a.handle.toLowerCase()) && all.findIndex((b) => b.handle.toLowerCase() === a.handle.toLowerCase()) === i);
        // One already in the post stays in view, to switch off again.
        const found = suggested.concat(rest.filter((a) => isOn(a.handle, tagged)));
        const others = rest.filter((a) => !isOn(a.handle, tagged));
        const showAll = open == null ? !!(openWhenEmpty && openWhenEmpty()) && !suggested.length : open;
        const key = found.map((f) => f.handle).join(',') + '|' + tagged.join(',').toLowerCase() + '|' + showAll + '|' + allAccounts().map((a) => a.handle + a.name).join(',') + '|' + finding + '|' + findNote;
        if (key === lastKey) return;
        lastKey = key;
        box.innerHTML = '';
        box.hidden = false;
        const lead = document.createElement('span');
        lead.className = 'x-tag-lead';
        lead.textContent = suggested.length ? 'Suggested tags:' : 'Tag:';
        box.appendChild(lead);
        const more = document.createElement('button');
        more.type = 'button';
        more.className = 'x-tag-more';
        more.setAttribute('aria-expanded', showAll ? 'true' : 'false');
        more.textContent = showAll ? 'Show fewer' : found.length ? 'More accounts (' + others.length + ')' : 'Choose accounts (' + others.length + ')';
        more.addEventListener('click', () => { open = !showAll; lastKey = null; draw(); });
        found.concat(showAll ? others : []).forEach((f, i) => {
          if (i === found.length) {
            if (found.length) {
              const gap = document.createElement('span');
              gap.className = 'x-tag-break';
              box.appendChild(gap);
              const all = document.createElement('span');
              all.className = 'x-tag-lead';
              all.textContent = 'Others:';
              box.appendChild(all);
            }
          }
          const on = isOn(f.handle, tagged);
          const chip = document.createElement('span');
          chip.className = 'x-tag-chip' + (on ? ' is-on' : '') + (f.why === 'other' || f.why === 'added' ? ' x-tag-chip--other' : '');
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'x-tag-btn';
          btn.setAttribute('aria-pressed', on ? 'true' : 'false');
          btn.textContent = (on ? '\u2713 ' : '+ ') + '@' + f.handle;
          const days = recentTags[f.handle.toLowerCase()];
          btn.title = f.name + (f.why === 'named' ? ', named in the post' : f.why === 'added' ? ', added by you' : f.why === 'other' ? ', not a source of this post' : ', one of its sources') + (days != null ? '. Tagged ' + (days === 0 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago') : '');
          btn.addEventListener('click', () => {
            setPost(on ? window.FactsKit.xRemoveTag(post(), f.handle) : window.FactsKit.xAddTag(post(), f.handle));
            lastKey = null;
            draw();
          });
          const see = document.createElement('a');
          see.className = 'x-tag-see';
          see.href = 'https://x.com/' + f.handle;
          see.target = '_blank';
          see.rel = 'noopener';
          see.textContent = '\u2197';
          see.title = 'Open @' + f.handle + ' on X to check it';
          see.setAttribute('aria-label', 'Open @' + f.handle + ' on X');
          chip.appendChild(btn);
          chip.appendChild(see);
          // One of the writer's own additions can be taken off the list.
          if (f.why === 'added' && showAll) {
            const drop = document.createElement('button');
            drop.type = 'button';
            drop.className = 'x-tag-drop';
            drop.textContent = '\u00d7';
            drop.title = 'Take @' + f.handle + ' off your list';
            drop.setAttribute('aria-label', 'Take @' + f.handle + ' off your list');
            drop.addEventListener('click', async () => {
              try { await removeAccount(f.handle); } catch (err) { findNote = 'Not saved: ' + err.message; }
              draw();
            });
            chip.appendChild(drop);
          }
          box.appendChild(chip);
        });
        if (others.length) box.appendChild(more);
        // Someone not on the list: search X for them, then add their handle.
        const find = document.createElement('button');
        find.type = 'button';
        find.className = 'x-tag-more x-tag-find';
        find.setAttribute('aria-expanded', finding ? 'true' : 'false');
        find.textContent = finding ? 'Close' : '+ Find someone on X';
        find.addEventListener('click', () => { finding = !finding; findNote = ''; draw(); if (finding) box.querySelector('.x-tag-find-input').focus(); });
        box.appendChild(find);
        if (finding) {
          const row = document.createElement('div');
          row.className = 'x-tag-find-row';
          const input = document.createElement('input');
          input.type = 'text';
          input.className = 'x-tag-find-input';
          input.placeholder = 'Name or @handle';
          input.autocomplete = 'off';
          input.autocapitalize = 'off';
          input.spellcheck = false;
          input.setAttribute('aria-label', 'Name or @handle to find on X');
          input.value = findValue;
          const searchBtn = document.createElement('button');
          searchBtn.type = 'button';
          searchBtn.className = 'admin-btn admin-btn--small';
          searchBtn.textContent = 'Search X';
          const addBtn = document.createElement('button');
          addBtn.type = 'button';
          addBtn.className = 'admin-btn admin-btn--small admin-btn--primary';
          addBtn.textContent = 'Add';
          const said = document.createElement('p');
          said.className = 'x-tag-find-note';
          said.setAttribute('aria-live', 'polite');
          said.textContent = findNote || 'Type a name and press Search X to find their handle. Then type the @handle here and press Add: it tags this post and stays on your list.';
          // Typing here is not a change to the post.
          ['input', 'change'].forEach((type) => input.addEventListener(type, (e) => { e.stopPropagation(); findValue = input.value; }));
          searchBtn.addEventListener('click', () => {
            const q = input.value.trim().replace(/^@/, '');
            if (!q) { input.focus(); return; }
            searchOnX(q);
          });
          const add = async () => {
            const handle = typedHandle(input.value);
            if (!handle) {
              findNote = input.value.trim() ? 'That looks like a name, not a handle. Press Search X to find them, then type their @handle here.' : 'Type their @handle first.';
              draw();
              return;
            }
            const known = knownAccount(handle);
            addBtn.disabled = true;
            try {
              const h = known ? known.handle : await addAccount(handle);
              setPost(window.FactsKit.xAddTag(post(), h));
              findValue = '';
              findNote = '@' + h + (known ? ' is tagged.' : ' is tagged and added to your list. Tap its arrow to check it is the right account.');
            } catch (err) {
              findNote = 'Not added: ' + err.message;
            }
            lastKey = null;
            draw();
          };
          addBtn.addEventListener('click', add);
          input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
          row.appendChild(input);
          row.appendChild(searchBtn);
          row.appendChild(addBtn);
          row.appendChild(said);
          box.appendChild(row);
        }
        const count = window.FactsKit.xTagged(post()).length;
        const note = document.createElement('span');
        note.className = 'x-tag-note' + (count > 2 ? ' is-over' : '');
        note.textContent = count > 2 ? 'More than two tags can look like spam to X.' : 'Press an account to tag it, press again to take it out. One or two at most.';
        box.appendChild(note);
      };
      tagDrawers.push({ box, draw });
      return draw;
    }
    // --- People: everyone on the list, to search, add, rename or remove.
    (function people() {
      const input = $x('x-people-input');
      const note = $x('x-people-note');
      const list = $x('x-people-list');
      const addBtn = $x('x-people-add');
      let editing = '';
      // The last name searched for on X, offered for whoever is added next.
      let lookedFor = '';
      const say = (words, action, run) => {
        note.textContent = words;
        if (!action) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'x-link-btn';
        btn.textContent = action;
        btn.addEventListener('click', run);
        note.appendChild(document.createTextNode(' '));
        note.appendChild(btn);
      };
      const button = (words, kind, run) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'admin-btn admin-btn--small' + (kind ? ' ' + kind : '');
        btn.textContent = words;
        btn.addEventListener('click', run);
        return btn;
      };
      const rowOf = (handle) => Array.from(list.children).find((li) => sameHandle(li.getAttribute('data-handle'), handle));
      const edit = (handle) => {
        editing = handle;
        drawPeople();
        const field = list.querySelector('.x-person-name-input');
        if (field) { field.focus(); field.select(); }
      };
      const done = (handle) => {
        editing = '';
        drawPeople();
        const row = rowOf(handle);
        if (row) row.querySelector('.x-person-edit').focus();
      };
      // Runs a save with the row's buttons off, and says what went wrong.
      const saving = async (row, work) => {
        row.querySelectorAll('button').forEach((b) => { b.disabled = true; });
        try { await work(); } catch (err) {
          row.querySelectorAll('button').forEach((b) => { b.disabled = false; });
          say('Not saved: ' + err.message);
        }
      };
      function personRow(a) {
        const li = document.createElement('li');
        li.className = 'x-person';
        li.setAttribute('data-handle', a.handle);
        const see = document.createElement('a');
        see.className = 'x-person-handle';
        see.href = 'https://x.com/' + a.handle;
        see.target = '_blank';
        see.rel = 'noopener';
        see.textContent = '@' + a.handle + ' \u2197';
        see.setAttribute('aria-label', 'Open @' + a.handle + ' on X');
        if (!sameHandle(editing, a.handle)) {
          const who = document.createElement('div');
          who.className = 'x-person-who';
          const name = document.createElement('span');
          name.className = 'x-person-name';
          name.textContent = a.name;
          who.appendChild(name);
          who.appendChild(see);
          li.appendChild(who);
          const btn = button('Edit', 'x-person-edit', () => edit(a.handle));
          btn.setAttribute('aria-label', 'Edit ' + a.name);
          li.appendChild(btn);
          return li;
        }
        li.classList.add('is-editing');
        const field = document.createElement('input');
        field.type = 'text';
        field.className = 'x-person-name-input';
        field.maxLength = 60;
        field.value = a.name;
        field.setAttribute('aria-label', 'Name for @' + a.handle);
        const save = () => saving(li, async () => {
          const name = field.value.trim() || a.handle;
          const ours = builtIn(a.handle);
          if (name !== a.name) await changeAccount(a.handle, ours && ours.name === name ? null : { handle: a.handle, name });
          say(name !== a.name ? 'Saved.' : '');
          done(a.handle);
        });
        field.addEventListener('keydown', (e) => {
          if (e.key === 'Enter') { e.preventDefault(); save(); }
          if (e.key === 'Escape') { e.preventDefault(); done(a.handle); }
        });
        const buttons = document.createElement('div');
        buttons.className = 'x-person-buttons';
        buttons.appendChild(button('Save', 'admin-btn--primary', save));
        buttons.appendChild(button('Cancel', '', () => done(a.handle)));
        buttons.appendChild(button('Remove', 'x-person-remove', () => saving(li, async () => {
          const was = changeTo(a.handle) || null;
          await removeAccount(a.handle);
          editing = '';
          drawPeople();
          say('Removed @' + a.handle + '.', 'Undo', () => saving(note, async () => {
            await changeAccount(a.handle, was);
            say('@' + a.handle + ' is back on your list.');
          }));
          input.focus();
        })));
        li.appendChild(see);
        li.appendChild(field);
        li.appendChild(buttons);
        return li;
      }
      drawPeople = () => {
        const everyone = allAccounts().sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
        $x('x-view-people-sub').textContent = everyone.length + (everyone.length === 1 ? ' account' : ' accounts') + ' you can tag';
        const typedIn = input.value.trim();
        const words = (typedHandle(typedIn) || typedIn).toLowerCase();
        const shown = everyone.filter((a) => !words || a.name.toLowerCase().indexOf(words) !== -1 || a.handle.toLowerCase().indexOf(words) !== -1 || sameHandle(a.handle, editing));
        // A list redrawn behind the writer keeps what they were typing.
        const field = list.querySelector('.x-person-name-input');
        const kept = field && document.activeElement === field ? { of: field.closest('li').getAttribute('data-handle'), value: field.value } : null;
        list.innerHTML = '';
        shown.forEach((a) => list.appendChild(personRow(a)));
        const now = kept && sameHandle(kept.of, editing) && list.querySelector('.x-person-name-input');
        if (now) { now.value = kept.value; now.focus(); }
        return shown.length;
      };
      const search = () => {
        const typedIn = input.value.trim();
        const shown = drawPeople();
        if (!typedIn || shown) { say(''); return; }
        const handle = typedHandle(typedIn);
        say(handle ? '@' + handle + ' isn\u2019t on your list. If that\u2019s their handle, press Add. If it\u2019s a name, press Search X to find them.'
          : 'Nobody called \u201c' + typedIn + '\u201d on your list. Press Search X to find their @handle, then type it here and press Add.');
      };
      const add = async () => {
        const handle = typedHandle(input.value);
        if (!handle) {
          say(input.value.trim() ? 'That looks like a name. Press Search X to find their @handle, then type it here.' : 'Type their @handle first.');
          input.focus();
          return;
        }
        const known = knownAccount(handle);
        if (known) { drawPeople(); say('@' + known.handle + ' is already on your list.'); return; }
        addBtn.disabled = true;
        try {
          const h = await addAccount(handle, lookedFor);
          lookedFor = '';
          input.value = '';
          edit(h);
          say('@' + h + ' added. Check the name, and press the handle to see it\u2019s the right account.');
          const row = rowOf(h);
          if (row) row.scrollIntoView({ block: 'nearest' });
        } catch (err) {
          say('Not added: ' + err.message);
        }
        addBtn.disabled = false;
      };
      input.addEventListener('input', search);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      addBtn.addEventListener('click', add);
      $x('x-people-search').addEventListener('click', () => {
        const words = input.value.trim().replace(/^@/, '');
        if (!words) { say('Type a name first.'); input.focus(); return; }
        lookedFor = /^@|\/|_/.test(input.value.trim()) ? '' : words.slice(0, 60);
        searchOnX(words);
        say('Found them on X? Type their @handle here and press Add.');
      });
      drawPeople();
    }());
    const accountsLoaded = loadExtraAccounts();
    // Where the post's link goes: 'reply' (a second post under it, the
    // usual way: the post itself then carries no link), 'post', or
    // 'none'. With no link, always 'none'.
    const linkValue = () => $x('x-link').value.trim();
    const linkWhere = () => (linkValue() ? $x('x-link-where').value : 'none');
    const linkInPost = () => (linkWhere() === 'post' ? linkValue() : '');
    // One column (a phone, or the phone app): the long list of accounts
    // to tag starts closed.
    const phoneWide = window.matchMedia('(max-width: 979px)');
    const replyText = () => (linkWhere() === 'reply' ? window.FactsKit.xLinkReply(linkValue(), cachedProducts) : '');
    const tagContext = () => ({ text: $x('x-text').value, link: linkWhere() === 'none' ? '' : linkValue(), sources: composerSources });
    const drawComposerTags = tagButtons($x('x-tag-row'), () => $x('x-preview').value, (t) => { $x('x-preview').value = t; typed(); }, tagContext, () => !phoneWide.matches);
    // The post's link when it is in the post and goes to another site (an
    // article being shared): the card then forwards there instead of to
    // this site.
    const outsideLink = () => {
      const link = linkInPost();
      try { return link && new URL(link).origin !== origin && /^https:/i.test(link) ? link : ''; } catch (e) { return ''; }
    };
    function guessCardFields() {
      // "Automatic" says which icon it will use.
      const text = $x('x-text').value.trim();
      $x('x-card-icon-auto').textContent = text ? 'Auto uses: ' + window.FactsKit.cardAutoIconName(text) : '';
      if (cardFieldsOwn && cardLabelOwn) return;
      // A post linking to a product's page is about that product: its
      // name is the card's title when the words don't give one.
      const linkNow = linkValue();
      const linkedTo = linkNow ? cachedProducts.find((p) => p.slug && linkNow.indexOf('/products/' + p.slug + '/') !== -1) : null;
      const guess = window.FactsKit.cardGuess(text, { about: linkedTo ? linkedTo.name : '' });
      if (!cardLabelOwn) $x('x-card-label').value = text ? guess.label : 'Did you know?';
      if (cardFieldsOwn) return;
      $x('x-card-headline').value = guess.headline;
      $x('x-card-line').value = guess.line;
      $x('x-card-title').value = guess.title;
    }
    // The post's box is what goes out, word for word. An idea or an
    // article fills it (with its emoji, hashtags and link); from the
    // first key typed in it, it is the writer's (previewOwn). The words
    // alone, for the card and the tags, are kept in x-text.
    let previewOwn = false;
    let placedLink = ''; // the link as it stands in the box, if it does
    const postText = () => $x('x-preview').value.trim();
    const wordsOf = (post) => window.FactsKit.xUntag(window.FactsKit.xWithoutLead(window.FactsKit.xWithoutHashtags(String(post || '').replace(/https?:\/\/\S+/gi, '').trim())), cachedProducts).trim();
    function withoutLink(post) {
      const at = placedLink ? post.lastIndexOf(placedLink) : -1;
      return at === -1 ? post : (post.slice(0, at) + post.slice(at + placedLink.length)).trim();
    }
    // The box was typed in, or changed by one of its buttons.
    function typed() {
      const post = $x('x-preview').value;
      previewOwn = !!post.trim();
      $x('x-text').value = wordsOf(post);
      if (previewOwn) $x('x-tags').checked = /(^|\s)#[A-Za-z]/.test(post);
      if (composerItem) composerItem.post.setText(withoutLink(post));
      refresh();
    }
    // The link, or where it goes, changed: it is put in the box, or
    // taken out of it, and the words stay as they were typed.
    function linkChanged() {
      if (previewOwn) {
        const words = withoutLink($x('x-preview').value);
        placedLink = linkInPost();
        $x('x-preview').value = words + (placedLink ? '\n\n' + placedLink : '');
      }
      refresh();
    }
    function tagsChanged() {
      if (previewOwn) {
        const post = $x('x-preview').value;
        $x('x-preview').value = $x('x-tags').checked ? window.FactsKit.xInlineTags(post, cachedProducts) : window.FactsKit.xUntag(window.FactsKit.xWithoutHashtags(post), cachedProducts);
        const on = $x('x-tags').checked;
        typed();
        $x('x-tags').checked = on;
      } else refresh();
    }

    const cardSig = () => ($x('x-card-label').value.trim() || 'Did you know?') + '\n' + $x('x-text').value.trim() + '\n' + JSON.stringify(cardFields()) + '\n' + outsideLink();
    const cardOn = () => picMode === 'card' || photoCard();
    const wantsCard = () => cardOn() && !!$x('x-text').value.trim();
    const cardReady = () => !wantsCard() || (cardKey && cardFor === cardSig());
    // Whether the saved card's link opened properly when checked; if not,
    // the post carries the plain link.
    let cardLinkOk = false;

    const fullText = () => window.FactsKit.xPostText($x('x-text').value, { hashtags: $x('x-tags').checked, products: cachedProducts, link: linkInPost() });
    // The post for "Open in X", which carries words alone: the card link
    // (its preview on X is the card) stands in for the post's own link.
    function textForX() {
      const post = postText();
      const link = linkInPost();
      return link && placedLink && wantsCard() && cardReady() && cardLinkOk ? post.replace(placedLink, window.FactsKit.xCardLink(origin, cardKey, link)) : post;
    }

    function prepareCard() {
      clearTimeout(uploadTimer);
      if (!linkInPost() || !wantsCard() || cardReady()) return;
      const sig = cardSig();
      uploadTimer = setTimeout(async () => {
        const label = $x('x-card-label').value.trim() || 'Did you know?';
        const away = outsideLink();
        const key = await window.FactsKit.uploadXCard(client, $x('x-text').value.trim(), label, cardFields(), away || undefined);
        if (sig !== cardSig()) return;
        const check = key ? await window.FactsKit.checkXCardLink(origin, key, away || undefined)
          : { ok: false, reason: window.FactsKit.uploadXCard.lastError || 'the card didn\u2019t save' };
        if (sig !== cardSig()) return;
        cardKey = key || 'none';
        cardFor = sig;
        cardLinkOk = check.ok;
        const note = $x('x-link-note');
        note.hidden = check.ok;
        if (!check.ok) note.textContent = 'The card link isn\u2019t working (' + check.reason + '), so \u201cOpen in X\u201d uses the plain link. The other buttons send the card itself.';
        refresh();
      }, 900);
    }

    // Takes the hashtags out, when the post is over X's limit with them.
    $x('x-over-tags').addEventListener('click', () => {
      $x('x-tags').checked = false;
      tagsChanged();
    });

    const POST_LABEL = 'Open in X (words only)';
    function updateCount() {
      const post = postText();
      const len = window.FactsKit.xPostLength(post);
      $x('x-count').textContent = post ? len + ' / 280' : '';
      $x('x-count').classList.toggle('is-over', len > 280);
      const reply = replyText();
      $x('x-reply-note').hidden = !post || !reply;
      $x('x-reply-text').textContent = reply;
      const overNote = window.FactsKit.xOverNote(post);
      $x('x-over').hidden = !overNote;
      if (overNote) {
        $x('x-over-text').textContent = overNote.text;
        $x('x-over-tags').hidden = !overNote.tagsFix;
      }
      const ok = !!post && len <= 280;
      if (!bufferSending) ['x-share-btn', 'x-buffer-now-btn', 'x-buffer-queue-btn', 'x-buffer-schedule-btn'].forEach((id) => { $x(id).disabled = !ok; });
      // (The card only has to be saved first when its link is in the post.)
      const cardWait = !!linkInPost() && !cardReady();
      $x('x-post-btn').disabled = !ok || cardWait;
      $x('x-post-btn').textContent = post && cardWait ? 'Preparing card\u2026' : hasPicture() ? POST_LABEL : 'Open in X';
      ['x-post-btn', 'x-copy-btn'].forEach((id) => { $x(id).hidden = !post; });
      $x('x-reject-btn').hidden = !composerDraft;
      $x('x-done-btn').hidden = fromDraft || !(post || xPhotos.length || made);
      // What the closed buttons under the box hold.
      const tagged = window.FactsKit.xTagged(post).length;
      const offers = post && !tagged ? window.FactsKit.xTagSuggestions(tagContext()).length : 0;
      toolText('x-tag-box', offers ? 'Tag (' + offers + ' suggested)' : 'Tag', tagged > 0);
      toolText('x-link-row', 'Link', linkWhere() !== 'none');
    }
    function toolText(id, text, on) {
      const b = document.querySelector('.x-tool[data-x-tool="' + id + '"]');
      b.textContent = text;
      b.classList.toggle('is-set', !!on);
    }
    // Emoji, Tag and Link open one at a time under the post.
    const tools = Array.from(document.querySelectorAll('.x-tool'));
    function openTool(id) {
      tools.forEach((b) => {
        const on = b.getAttribute('data-x-tool') === id;
        b.setAttribute('aria-expanded', on ? 'true' : 'false');
        $x(b.getAttribute('data-x-tool')).hidden = !on;
      });
    }
    tools.forEach((b) => b.addEventListener('click', () => {
      const id = b.getAttribute('data-x-tool');
      openTool($x(id).hidden ? id : '');
      if (id === 'x-link-row' && !$x(id).hidden) $x('x-link').focus();
    }));

    function refresh() {
      const text = $x('x-text').value.trim();
      guessCardFields();
      // What Automatic gives this heading, said beside the menu.
      const autoStyle = window.FactsKit.CARD_STYLES[window.FactsKit.cardStyleFor($x('x-card-label').value, cardFields())];
      $x('x-card-style-auto').textContent = $x('x-card-style').value === 'auto' ? 'automatic gives this card ' + autoStyle.name : 'each kind of post has its own look';
      if (!previewOwn) {
        $x('x-preview').value = text ? fullText() : '';
        placedLink = text ? linkInPost() : '';
      }
      drawComposerTags();
      if (!linkInPost() || !wantsCard() || !cardReady()) $x('x-link-note').hidden = true;
      prepareCard();
      updateCount();
      paintPic();
      // The card follows the text, redrawn a moment after typing stops.
      clearTimeout(cardTimer);
      if (!wantsCard()) { $x('x-card-note').hidden = true; return; }
      cardTimer = setTimeout(async () => {
        const sig = cardSig();
        const card = await window.FactsKit.xCardPreview(text, $x('x-card-label').value.trim() || 'Did you know?', cardFields());
        // The wording changed (or the post was cleared) while it drew.
        if (sig !== cardSig() || !wantsCard()) return;
        cardUrl = card.url;
        $x('x-card').src = cardUrl;
        paintPic();
        $x('x-card-note').hidden = !card.lineCut;
        $x('x-card-note').textContent = card.lineCut ? 'The card\u2019s text is too long, so it is cut short (\u2026). Shorten the headline or the line to show it all.' : '';
      }, 300);
    }

    // --- The picture: one at a time, chosen by the buttons under it.
    function hasPicture() {
      return picMode === 'claude' ? !!claudePic : picMode === 'made' ? !!made : picMode === 'photos' ? xPhotos.length > 0 : wantsCard();
    }
    function paintPic() {
      $x('x-pic-kinds').querySelectorAll('[data-pic]').forEach((b) => {
        const kind = b.getAttribute('data-pic');
        const on = kind === picMode;
        if (kind === 'claude') b.hidden = !claudePic;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
      const src = picMode === 'claude' ? claudePic : wantsCard() ? cardUrl : '';
      paintArt();
      $x('x-card').hidden = !src || (!$x('x-art').hidden && !!art.kit);
      if (src && $x('x-card').getAttribute('src') !== src) $x('x-card').src = src;
      $x('x-made').hidden = !(picMode === 'made' && made);
      const alone = picMode === 'photos' && xPhotos.length > 0 && !photoCard();
      if (!alone !== $x('x-photo-preview').hidden || alone) photoGrid($x('x-photo-preview'), alone ? xPhotos : []);
      const empty = picMode === 'none' ? 'No picture on this one.'
        : picMode === 'made' ? (made ? '' : 'Describe it below and Claude draws it.')
        : picMode === 'photos' && !xPhotos.length ? 'Add up to four photos.'
        : src || alone ? '' : 'The card appears here as you write.';
      $x('x-pic-empty').hidden = !empty;
      $x('x-pic-empty').textContent = empty;
      $x('x-make').hidden = picMode !== 'made';
      $x('x-photos').hidden = picMode !== 'photos';
      $x('x-card-photo').hidden = !newsCard || picMode !== 'card';
      $x('x-card-edit').hidden = !wantsCard();
      $x('x-card-fields').classList.toggle('has-photos', photoCard());
      $x('x-card-btn').hidden = !(src || (picMode === 'made' && made));
      $x('x-card-btn').textContent = picMode === 'made' && made && made.moving ? 'Download video' : 'Download picture';
    }
    function setPic(kind) {
      picMode = kind;
      paintCardPhoto();
      if (picMode === 'made') paintBefore();
      renderPhotos();
      refresh();
    }
    $x('x-pic-kinds').addEventListener('click', (e) => {
      const b = e.target.closest('[data-pic]');
      if (!b) return;
      const kind = b.getAttribute('data-pic');
      picPicked = true;
      setPic(kind);
      if (kind === 'photos' && !xPhotos.length) $x('x-photos-input').click();
      if (kind === 'made' && !made) $x('x-make-words').focus();
    });

    // --- The words on Claude's picture. It comes with the drawing it was
    // made from (card.art), which words-kit.js shows here with the words
    // as they are typed. Leaving a box saves the new picture, so it is
    // the draft's own wherever it is sent from.
    let art = null; // { item, kit, words, dirty, saving }
    const artOf = (item) => (item ? item.post.draft().art : '');
    function closeArt() {
      art = null;
      $x('x-art-edit').open = false;
      $x('x-art').hidden = true;
      $x('x-art').innerHTML = '';
      $x('x-art-lines').innerHTML = '';
      artNote('');
    }
    function artNote(text, bad) {
      $x('x-art-note').hidden = !text;
      $x('x-art-note').textContent = text;
      $x('x-art-note').classList.toggle('is-bad', !!bad);
    }
    function paintArt() {
      const on = picMode === 'claude' && !!claudePic;
      const can = on && !!artOf(composerItem);
      $x('x-art-edit').hidden = !can;
      $x('x-art-none').hidden = !on || can;
      $x('x-art').hidden = !(can && art && ($x('x-art-edit').open || art.dirty));
    }
    async function openArt() {
      const item = composerItem;
      if (!item || (art && art.item === item)) { paintPic(); return; }
      const mine = { item, kit: null, words: null, dirty: false, saving: null };
      art = mine;
      artNote('Opening the picture\u2026');
      try {
        // It has to be showing to be measured.
        $x('x-art').hidden = false;
        const kit = await window.WordsKit.open(artOf(item), $x('x-art'));
        if (art !== mine) return;
        if (!kit) throw new Error('this picture has no words that can be changed');
        // What was changed before, on top of what Claude wrote.
        const before = item.post.draft().words || [];
        const now = kit.lines.map((l, i) => (typeof before[i] === 'string' ? before[i] : l));
        now.forEach((w, i) => { if (w !== kit.lines[i]) kit.set(i, w); });
        mine.kit = kit;
        mine.words = now;
        artNote('');
        now.forEach((w, i) => {
          const t = document.createElement('textarea');
          t.value = w;
          t.maxLength = 200;
          t.rows = Math.max(1, w.split('\n').length);
          t.setAttribute('aria-label', 'Words ' + (i + 1) + ' on the picture');
          t.addEventListener('input', () => {
            t.rows = Math.max(1, t.value.split('\n').length);
            mine.words[i] = t.value;
            mine.dirty = true;
            kit.set(i, t.value);
            artNote('');
          });
          t.addEventListener('change', () => { saveArt(mine).catch(() => {}); });
          $x('x-art-lines').appendChild(t);
        });
      } catch (err) {
        if (art !== mine) return;
        art = null;
        artNote('That didn\u2019t open: ' + err.message + '.', true);
      }
      paintPic();
    }
    $x('x-art-edit').addEventListener('toggle', () => { if ($x('x-art-edit').open) openArt(); else paintPic(); });
    // The picture with its new words, saved as the draft's own. One at a
    // time, and always the latest words.
    function saveArt(which) {
      const a = which || art;
      if (!a || (!a.dirty && !a.saving)) return Promise.resolve();
      a.saving = (a.saving || Promise.resolve()).catch(() => {}).then(async () => {
        if (!a.dirty) return;
        a.dirty = false;
        const words = a.words.slice();
        try {
          const file = await window.WordsKit.toPng(a.kit.svg(), 4 / 3);
          const path = 'x-made/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.png';
          const { error } = await client.storage.from('product-images').upload(path, file, { contentType: 'image/png' });
          if (error) throw new Error(error.message || 'storage error');
          const url = client.storage.from('product-images').getPublicUrl(path).data.publicUrl;
          await a.item.post.saveWords(words, url);
          // (The same draft may also be in Review drafts, as another copy.)
          document.querySelectorAll('[data-draft-id="' + a.item.post.draft().id + '"]').forEach((el) => { if (el !== a.item && el.post) el.post.tookWords(words, url); });
          if (composerItem === a.item) { claudePic = url; artNote(''); paintPic(); }
        } catch (err) {
          a.dirty = true;
          // (A moment later: it may be the press on a send button that
          // left the box, and the note would move the button from under it.)
          setTimeout(() => { if (art === a && a.dirty && !a.saving) artNote('The new words didn\u2019t save: ' + err.message + '. Change them again to retry.', true); }, 400);
          throw new Error('the picture\u2019s new words didn\u2019t save (' + err.message + ')');
        }
      });
      const mine = a.saving;
      const over = () => { if (a.saving === mine) a.saving = null; };
      mine.then(over, over);
      return mine;
    }

    // --- "Describe one": Claude draws a poster picture, or a ten-second
    // moving one, from a few words (netlify/functions/x-draw.mjs). What
    // comes back is shapes; film-kit.js draws them here, and makes the
    // PNG or MP4 when the post is sent or the file is downloaded.
    let made = null; // { art, moving, words, title, film, file, fileFor, url }
    let stopFilm = null;
    let making = false;
    const MADE_KEY = 'as-x-made';
    const MADE_KEEP = 12;
    const madeBefore = () => { try { const l = JSON.parse(localStorage.getItem(MADE_KEY) || '[]'); return Array.isArray(l) ? l.filter((m) => m && m.art) : []; } catch (e) { return []; } };
    function keepMade() {
      if (!made) return;
      const mine = { art: made.art, moving: made.moving, words: made.words, title: made.title };
      try { localStorage.setItem(MADE_KEY, JSON.stringify([mine].concat(madeBefore().filter((m) => m.art !== made.art)).slice(0, MADE_KEEP))); } catch (e) { /* private window: not kept */ }
    }
    function showMade(m) {
      if (stopFilm) { stopFilm(); stopFilm = null; }
      const film = m && window.FilmKit.make(m.art, m.moving);
      made = film ? { art: film.art, moving: film.moving, words: m.words || '', title: m.title || '', film } : null;
      $x('x-make-title').hidden = !made;
      $x('x-make-title').value = made ? made.title : '';
      if (made) {
        $x('x-make-words').value = made.words;
        $x('x-made').setAttribute('aria-label', (made.moving ? 'Moving picture: ' : 'Picture: ') + (made.words || 'made by Claude'));
        stopFilm = window.FilmKit.play($x('x-made'), film, () => made && made.title);
      }
    }
    // Ones made before, to use again.
    let beforeFor = '';
    function paintBefore() {
      const list = madeBefore();
      const box = $x('x-make-before');
      const key = list.map((m) => m.art.length + ':' + (m.title || '') + ':' + (m.words || '')).join('|');
      box.hidden = !list.length;
      if (key === beforeFor) return;
      beforeFor = key;
      box.innerHTML = '';
      list.forEach((m) => {
        const film = window.FilmKit.make(m.art, m.moving);
        if (!film) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'x-before';
        b.title = m.words || 'Made before';
        b.setAttribute('aria-label', 'Use again: ' + (m.words || 'one made before') + (m.moving ? ' (video)' : ''));
        window.FilmKit.still(film, m.title, 240).then((c) => { b.prepend(c); }).catch(() => {});
        if (m.moving) { const tag = document.createElement('span'); tag.className = 'x-before-film'; tag.textContent = 'Video'; b.appendChild(tag); }
        b.addEventListener('click', () => { showMade(m); makeNote(''); refresh(); });
        box.appendChild(b);
      });
    }
    function makeNote(text, bad) {
      $x('x-make-note').hidden = !text;
      $x('x-make-note').textContent = text;
      $x('x-make-note').classList.toggle('is-bad', !!bad);
    }
    async function makeOne(moving) {
      if (making) return;
      const said = $x('x-make-words').value.trim();
      const post = $x('x-text').value.trim();
      const words = said || (post ? 'something that suits this post: \u201c' + post + '\u201d' : '');
      if (!words) { makeNote('Describe it first, or write your post and Claude will pick something for it.', true); $x('x-make-words').focus(); return; }
      making = true;
      const buttons = [$x('x-make-still'), $x('x-make-film')];
      buttons.forEach((b) => { b.disabled = true; });
      const began = Date.now();
      const say = () => makeNote((moving ? 'Claude is making your video\u2026 ' : 'Claude is drawing your picture\u2026 ') + Math.floor((Date.now() - began) / 1000) + 's (about 15 seconds)');
      say();
      const tick = setInterval(say, 1000);
      const forItem = composerItem;
      try {
        if (moving && !(await window.FilmKit.videoCodec())) throw new Error('This browser can\u2019t make videos. Use an up-to-date Chrome, Edge or Safari, or make a picture instead.');
        const token = await ownerToken();
        if (!token) throw new Error('You\u2019re signed out. Log in again.');
        const res = await fetch('/api/x-draw', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify({ words, moving }) });
        const body = await res.json().catch(() => ({}));
        if (!body.ok) throw new Error(body.error || 'That took too long or didn\u2019t work (' + res.status + '). Try again, or describe something simpler.');
        const title = $x('x-make-title').hidden ? '' : $x('x-make-title').value.trim();
        // (Another post may have been opened meanwhile: then it waits
        // among the ones made before.)
        if (forItem === composerItem) {
          showMade({ art: body.art, moving, words: said, title });
          keepMade();
        } else {
          try { localStorage.setItem(MADE_KEY, JSON.stringify([{ art: body.art, moving, words: said, title: '' }].concat(madeBefore()).slice(0, MADE_KEEP))); } catch (e) { /* not kept */ }
        }
        makeNote('');
      } catch (err) {
        makeNote(err.message, true);
      }
      clearInterval(tick);
      making = false;
      buttons.forEach((b) => { b.disabled = false; });
      paintBefore();
      refresh();
    }
    $x('x-make-still').addEventListener('click', () => makeOne(false));
    $x('x-make-film').addEventListener('click', () => makeOne(true));
    $x('x-make-title').addEventListener('input', () => {
      if (!made) return;
      made.title = $x('x-make-title').value;
      // (A moving one picks it up by itself.)
      if (!made.moving) window.FilmKit.play($x('x-made'), made.film, made.title);
    });
    $x('x-make-title').addEventListener('change', () => { keepMade(); paintBefore(); });
    // The PNG or MP4 of it, made once for each title.
    async function madeFile(onProgress) {
      const m = made;
      const title = m.title.trim();
      if (!m.file || m.fileFor !== title) {
        m.file = m.moving ? await window.FilmKit.toMp4(m.film, title, onProgress) : await window.FilmKit.toPng(m.film, title);
        m.fileFor = title;
        m.url = '';
      }
      return m.file;
    }
    // Saved to storage, as a public address for Buffer.
    async function madeUrl(onProgress) {
      const m = made;
      const file = await madeFile(onProgress);
      if (!m.url) {
        const path = 'x-made/' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + (m.moving ? '.mp4' : '.png');
        const { error } = await client.storage.from('product-images').upload(path, file, { contentType: file.type });
        if (error) throw new Error('the ' + (m.moving ? 'video' : 'picture') + ' didn\u2019t upload (' + (error.message || 'storage error') + ')');
        m.url = client.storage.from('product-images').getPublicUrl(path).data.publicUrl;
      }
      return m.url;
    }

    // The page is three views, chosen at the top: the drafts to review,
    // the composer, and what is scheduled. One shows at a time. It opens
    // on the drafts, or on the composer when there are none (unless a
    // view has been picked by then).
    let xViewPicked = false;
    let xViewOpened = false;
    function showXView(name, picked) {
      if (picked) xViewPicked = true;
      document.querySelectorAll('#tab-x [data-x-panel]').forEach((el) => { el.hidden = el.getAttribute('data-x-panel') !== name; });
      document.querySelectorAll('#tab-x .x-view-btn').forEach((b) => {
        const on = b.getAttribute('data-x-view') === name;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }
    document.querySelectorAll('#tab-x .x-view-btn').forEach((b) => b.addEventListener('click', () => {
      showXView(b.getAttribute('data-x-view'), true);
      // Back on the drafts: any sent or rejected since they were listed go.
      if (b.getAttribute('data-x-view') === 'drafts') checkDrafts();
      if (b.getAttribute('data-x-view') === 'replies') loadReplies();
      if (b.getAttribute('data-x-view') === 'people') loadExtraAccounts();
    }));

    // Other tabs (Facts) hand a fact over to post: switch here and fill it in.
    window.AdminX = {
      // From Results: an idea to write about, ready in Create a post.
      idea(topic) {
        const tabBtn = document.querySelector('.admin-tab-btn[data-tab="x"]');
        if (tabBtn) tabBtn.click();
        showXView('compose', true);
        $x('x-topic').value = topic;
        paintBegin();
        window.scrollTo({ top: 0 });
        $x('x-topic').focus();
      },
      use(idea) {
        const tabBtn = document.querySelector('.admin-tab-btn[data-tab="x"]');
        if (tabBtn) tabBtn.click();
        showXView('compose', true);
        useIdea(idea);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      },
      // From the "Tweet this" bookmark: { url, title, site, via,
      // description, image } read off the article itself. A bookmark
      // saved before it sent the last two has them looked up here.
      async shareArticle(info) {
        const tabBtn = document.querySelector('.admin-tab-btn[data-tab="x"]');
        if (tabBtn) tabBtn.click();
        showXView('compose', true);
        window.scrollTo({ top: 0 });
        if (!info.title) { shareLink(info.url); return; }
        if (info.description === undefined || info.image === undefined) {
          $x('x-article-note').textContent = 'Reading the article\u2026';
          try {
            const more = await articleInfo({ url: info.url });
            info = Object.assign({}, info, { description: info.description || more.description || '', image: info.image || more.image || '' });
          } catch (err) { info = Object.assign({ description: '', image: '' }, info); }
        }
        useArticle(info);
      },
    };

    // Someone else's story: its headline and the article's own link. With
    // a card, the card opens the article (see outsideLink), and its source
    // line names the site.
    function useArticle(info) {
      // Someone taken off the People list isn't credited by their own article.
      if (info.via && (changeTo(info.via) || {}).off) info = Object.assign({}, info, { via: '' });
      // The headline and credit alone, then with this site's own figure
      // for the product the story is about, where it has one and it fits.
      const plain = window.FactsKit.articlePostText(info);
      const headline = plain.replace(/\s+via\s+@?\S+$/i, '');
      const angle = window.FactsKit.articleAngle(headline, cachedProducts);
      const fits = (t) => window.FactsKit.xPostLength(window.FactsKit.xPostText(t, { products: cachedProducts, link: info.url, hashtags: $x('x-tags').checked })) <= 280;
      const post = window.FactsKit.articlePostText(info, { angle, context: info.description, fits });
      const added = post !== plain;
      if (!useIdea({ text: post, link: info.url, kind: 'News', linkInPost: true })) return false;
      const site = String(info.site || '').trim();
      // The news card: the headline beside the article's photo, with the
      // figure in a box of its own. Every field can still be changed.
      setNewsCard(true);
      $x('x-card-label').value = 'In the news';
      cardLabelOwn = true;
      $x('x-card-source').value = site ? 'Source: ' + site.charAt(0).toUpperCase() + site.slice(1) : '';
      $x('x-card-title').value = '';
      $x('x-card-headline').value = angle ? angle.figure + ' ' + angle.meaning : '';
      $x('x-card-line').value = headline;
      cardFieldsOwn = true;
      $x('x-topic').value = '';
      paintBegin();
      $x('x-article-note').textContent = 'Ready below.' +
        (angle && added ? '' : added ? ' The line under the headline is from the article\u2019s own summary: reword it as you like.' : '');
      refresh();
      loadArticlePhoto(info);
      return true;
    }

    // The article's own picture, for the card. Its address comes with the
    // headline (or is asked for now, for the "Tweet this" bookmark, which
    // doesn't send one); the picture is fetched through the site, as a
    // browser can't read another site's picture into a card, and made
    // small enough to draw quickly.
    async function articleInfo(body) {
      const token = await ownerToken();
      const res = await fetch('/.netlify/functions/article-info', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(data.error || 'the site answered ' + res.status), { blocked: !!data.blocked });
      return data;
    }
    function smallerPhoto(dataUrl, cutout) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
          const c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.naturalWidth * scale));
          c.height = Math.max(1, Math.round(img.naturalHeight * scale));
          const ctx = c.getContext('2d');
          ctx.imageSmoothingQuality = 'high';
          if (!cutout) {
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, c.width, c.height);
          }
          ctx.drawImage(img, 0, 0, c.width, c.height);
          resolve({ src: cutout ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.88), width: c.width, height: c.height });
        };
        img.onerror = () => reject(new Error('the picture couldn\u2019t be opened'));
        img.src = dataUrl;
      });
    }
    async function loadArticlePhoto(info) {
      const forLink = info.url;
      const still = () => newsCard && linkValue() === forLink;
      try {
        let image = info.image;
        if (image === undefined) image = (await articleInfo({ url: info.url })).image;
        if (!image || !still()) return;
        const got = await articleInfo({ image });
        const photo = await smallerPhoto('data:' + got.type + ';base64,' + got.data);
        // (A photo put in by hand meanwhile stays.)
        if (!still() || cardPhoto) return;
        // Too small a picture (a logo, an icon) would only blur.
        if (photo.width < 300 || photo.height < 200) return;
        window.FactsKit.setCardPhoto(image, photo.src);
        cardPhoto = { key: image, src: photo.src };
        $x('x-card-photo-on').checked = true;
        paintCardPhoto();
        refresh();
      } catch (err) {
        if (still() && !cardPhoto) $x('x-article-note').textContent += ' The article\u2019s photo couldn\u2019t be fetched (' + (err.blocked ? 'the site turns away automated readers' : err.message) + '): paste or choose it beside the post.';
      }
    }

    // The one box to start from takes an idea (Claude writes the posts)
    // or an article's link (its headline, summary and photo are used).
    const looksLikeLink = (v) => /^(?:https?:\/\/\S+|(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?)$/i.test(String(v || '').trim());
    let askWorking = false;
    let articleWorking = false;
    function paintBegin() {
      const link = looksLikeLink($x('x-topic').value);
      $x('x-ask-count').hidden = link;
      $x('x-ask-photos').hidden = link;
      $x('x-ask-btn').textContent = articleWorking ? 'Reading\u2026' : link ? 'Share it' : askWorking ? 'Writing\u2026' : 'Write it';
      $x('x-ask-btn').disabled = articleWorking || (askWorking && !link);
    }
    $x('x-topic').addEventListener('input', () => { paintBegin(); paintAskHint(); });
    $x('x-begin-more-btn').addEventListener('click', () => {
      const box = $x('x-begin-extra');
      box.hidden = !box.hidden;
      $x('x-begin-more-btn').setAttribute('aria-expanded', box.hidden ? 'false' : 'true');
      $x('x-begin-more-btn').textContent = box.hidden ? 'More' : 'Less';
    });
    async function shareLink(raw) {
      const typedIn = String(raw || '').trim();
      const url = /^https?:\/\//i.test(typedIn) ? typedIn : typedIn ? 'https://' + typedIn : '';
      if (!url) { $x('x-topic').focus(); return; }
      articleWorking = true;
      paintBegin();
      $x('x-article-note').textContent = 'Reading the article\u2019s headline\u2026';
      try {
        const { data } = await client.auth.getSession();
        const token = data && data.session ? data.session.access_token : null;
        const res = await fetch('/.netlify/functions/article-info', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify({ url }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok || !body.title) throw Object.assign(new Error(body.error || 'no headline found'), { blocked: !!body.blocked });
        useArticle({ url: body.url || url, title: body.title, site: body.site, via: body.via, image: body.image || '', description: body.description || '' });
      } catch (err) {
        // A site that can't be read (some turn every automated reader
        // away): the headline is worked out from the link's own words,
        // to be checked, and the site and its X account from its address.
        const guess = window.FactsKit.headlineFromLink(url, cachedProducts);
        const site = window.FactsKit.linkSite(url);
        const account = window.FactsKit.xAccountFor('', url);
        if (guess && useArticle({ url, title: guess, site, via: account ? account.handle : '', image: '', description: '' })) {
          $x('x-article-note').textContent = (err.blocked ? site + ' turns away automated readers' : 'The article couldn\u2019t be read (' + err.message + ')') +
            ', so this headline is worked out from the link: check it against the article. No photo or summary could be fetched. ' +
            'The Tweet this button (under More), clicked while you are on the article, gets the headline and summary.';
          return;
        }
        // Still useful without the headline: the link is in, type the rest.
        useIdea({ text: '', link: url, kind: 'News' });
        try { $x('x-card-source').value = 'Source: ' + new URL(url).hostname.replace(/^www\./, ''); } catch (e) { /* not a link */ }
        refresh();
        $x('x-article-note').textContent = 'Couldn\u2019t read the headline (' + err.message + '). The link is in: type what you want to say above it.';
      } finally {
        articleWorking = false;
        paintBegin();
      }
    }

    // The "Tweet this" bookmark: run on an article, it reads the headline,
    // site name, X account, summary and picture from the page's own tags
    // and opens this page with them (handled in showDashboard).
    const bookmarklet = "javascript:(function(){var m=function(s){var e=document.querySelector(s);return e&&e.content?e.content:''};" +
      "var t=m('meta[property=\"og:title\"]')||m('meta[name=\"twitter:title\"]')||document.title;" +
      "var u=m('meta[property=\"og:url\"]')||location.href;if(!/^https:/.test(u))u=location.href;" +
      "window.open('" + origin + "/admin/?share='+encodeURIComponent(u)+'&title='+encodeURIComponent(t)+'&site='+encodeURIComponent(m('meta[property=\"og:site_name\"]')||location.hostname.replace(/^www\\./,''))+'&via='+encodeURIComponent(m('meta[name=\"twitter:site\"]')||m('meta[property=\"twitter:site\"]'))" +
      "+'&desc='+encodeURIComponent((m('meta[property=\"og:description\"]')||m('meta[name=\"description\"]')).slice(0,400))+'&image='+encodeURIComponent(m('meta[property=\"og:image\"]')||m('meta[name=\"twitter:image\"]')),'_blank');})();";
    $x('x-bookmarklet').setAttribute('href', bookmarklet);
    $x('x-bookmarklet').addEventListener('click', (e) => {
      e.preventDefault();
      window.alert('Drag this button up to your bookmarks bar. To show the bar: in Chrome press Ctrl+Shift+B (Cmd+Shift+B on a Mac); in Safari, View > Show Favorites Bar. Then click it while reading any article.');
    });

    function useIdea(idea) {
      // (A post already sent is finished with: nothing to ask about.)
      if (!composerItem && $x('x-text').value.trim() && !sentThisPost && !window.confirm('Replace the post you are writing with this idea?')) return false;
      // Whatever draft the composer held goes with the post it replaces.
      leaveDraft();
      setNewsCard(false);
      setEditing(false);
      $x('x-sent-done').hidden = true;
      $x('x-done-row').hidden = false;
      // Pictures that went out with the last post don't join this one.
      if (sentThisPost) { dropPhotos(); showMade(null); }
      sentThisPost = false;
      $x('x-tags').checked = true;
      // A fact arrives whole, exactly as written (the count under the
      // post says if it is over X's 280). Other ideas are shortened if
      // need be, so they never arrive over it.
      // Its link follows as a reply; someone else's article (linkInPost)
      // keeps its link in the post, where the card opens it.
      $x('x-text').value = idea.kind === 'Did you know?' ? String(idea.text || '').trim()
        : window.FactsKit.xFitText(idea.text, { products: cachedProducts, hashtags: $x('x-tags').checked, link: idea.linkInPost ? idea.link : '' });
      $x('x-link').value = idea.link || '';
      $x('x-link-where').value = idea.linkInPost ? 'post' : 'reply';
      composerSources = Array.isArray(idea.sources) ? idea.sources : [];
      $x('x-card-label').value = idea.kind || 'Did you know?';
      cardLabelOwn = !!idea.kind;
      $x('x-card-source').value = '';
      cardFieldsOwn = false;
      previewOwn = false;
      $x('x-card-emoji').value = '';
      $x('x-card-icon').value = 'auto';
      $x('x-card-style').value = 'auto';
      markIcon();
      // An event's idea brings its own card: artwork, name and countdown.
      if (window.FactsKit.applyIdeaCard(idea, {
        title: $x('x-card-title'), headline: $x('x-card-headline'), line: $x('x-card-line'),
        emoji: $x('x-card-emoji'), select: $x('x-card-icon'), picker: $x('x-card-icon-picker'),
      }, refresh)) {
        cardFieldsOwn = true;
      }
      setPic('card');
      $x('x-preview').focus({ preventScroll: true });
      $x('x-ideas').innerHTML = '';
      $x('x-ideas-btn').textContent = 'Ideas from my data';
      return true;
    }

    function showIdeas() {
      const box = $x('x-ideas');
      box.innerHTML = '';
      if (!ideas.length) {
        box.textContent = 'No ideas yet: add some products and dates first.';
        return;
      }
      for (let i = 0; i < Math.min(6, ideas.length); i++) {
        const idea = ideas[(shown + i) % ideas.length];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fact-suggestion';
        const kind = document.createElement('span');
        kind.className = 'x-idea-kind';
        kind.textContent = idea.kind;
        btn.appendChild(kind);
        btn.appendChild(document.createTextNode(idea.text));
        btn.addEventListener('click', () => { if (useIdea(idea)) $x('x-preview').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
        box.appendChild(btn);
      }
      shown = (shown + 6) % ideas.length;
      $x('x-ideas-btn').textContent = ideas.length > 6 ? 'More ideas' : 'Ideas from my data';
    }

    let eventIdeaCount = 0;
    $x('x-ideas-btn').addEventListener('click', async () => {
      if (!ideas.length) {
        ideas = window.FactsKit.xPostIdeas(cachedProducts, origin);
        // Mixed up, so each batch has a bit of everything.
        for (let i = ideas.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [ideas[i], ideas[j]] = [ideas[j], ideas[i]];
        }
        shown = 0;
        eventIdeaCount = 0;
      }
      // A coming, live or just-held Apple Event goes first, read afresh
      // each time so it has the latest announced products.
      const { data: events } = await client.from('apple_events').select('*');
      const eventIdeas = window.FactsKit.eventPostIdeas(events || [], origin);
      ideas = eventIdeas.concat(ideas.slice(eventIdeaCount));
      eventIdeaCount = eventIdeas.length;
      showIdeas();
    });

    // --- One Claude chat for every post request ("Social Media Posts").
    // Its link is kept in site_content ('claude-chat'), so the phone app
    // uses the same one. A link can open a chat but can't put words in
    // it, so the request is copied and pasted there.
    let claudeChatLink = '';
    function paintClaudeChat() {
      const t = window.FactsKit.claudeTarget(claudeChatLink);
      $x('x-chat-status').textContent = !t ? 'Opens a new Claude chat each time.'
        : t.kind === 'chat' ? 'Opens your \u201cSocial Media Posts\u201d chat, with the request copied ready to paste.'
          : 'Opens a new chat in your \u201cSocial Media Posts\u201d project.';
      $x('x-chat-edit').textContent = t ? 'Change' : 'Use one chat';
      $x('x-chat-clear').hidden = !t;
      if (document.activeElement !== $x('x-chat-link')) $x('x-chat-link').value = t ? t.url : '';
    }
    async function loadClaudeChat() {
      try {
        const { data, error } = await client.from('site_content').select('body').eq('id', 'claude-chat').maybeSingle();
        if (error) return;
        claudeChatLink = (data && data.body) || '';
        paintClaudeChat();
      } catch (err) { /* offline: a new chat each time, as before */ }
    }
    async function saveClaudeChat(link) {
      const errEl = $x('x-chat-error');
      errEl.textContent = '';
      const t = link ? window.FactsKit.claudeTarget(link) : null;
      if (link && !t) {
        errEl.textContent = 'That isn\u2019t a Claude chat link. Open the chat in Claude and copy the address from the top of the browser: it starts https://claude.ai/chat/';
        return;
      }
      const result = await client.from('site_content').upsert({ id: 'claude-chat', body: t ? t.url : '' });
      if (result.error) {
        errEl.textContent = 'Not saved: ' + result.error.message;
        return;
      }
      claudeChatLink = t ? t.url : '';
      $x('x-chat-form').hidden = true;
      $x('x-chat-edit').setAttribute('aria-expanded', 'false');
      paintClaudeChat();
      adminToast(t ? 'Saved. Post requests now go to that ' + t.kind + '.' : 'Cleared. Post requests open a new chat each time.', true);
    }
    $x('x-chat-edit').addEventListener('click', () => {
      const form = $x('x-chat-form');
      form.hidden = !form.hidden;
      $x('x-chat-edit').setAttribute('aria-expanded', form.hidden ? 'false' : 'true');
      $x('x-chat-error').textContent = '';
      if (!form.hidden) $x('x-chat-link').focus();
    });
    $x('x-chat-save').addEventListener('click', () => saveClaudeChat($x('x-chat-link').value.trim()));
    $x('x-chat-clear').addEventListener('click', () => { $x('x-chat-link').value = ''; saveClaudeChat(''); });
    $x('x-chat-link').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); $x('x-chat-save').click(); }
    });
    loadClaudeChat();

    $x('x-claude-btn').addEventListener('click', () => {
      $x('x-chat').hidden = false;
      const prompt = window.FactsKit.xPostPrompt($x('x-topic').value.trim());
      const target = window.FactsKit.claudePostTarget(prompt, claudeChatLink);
      const box = $x('x-claude-request');
      box.hidden = true;
      const copied = navigator.clipboard && navigator.clipboard.writeText
        ? navigator.clipboard.writeText(prompt)
        : Promise.reject(new Error('No clipboard'));
      copied.catch(() => {
        // With a saved chat the copy is the only way the request gets
        // there, so when it fails the request is shown to copy by hand.
        if (!target.pasted) return;
        box.value = prompt;
        box.hidden = false;
        $x('x-claude-note').textContent = 'Your chat opened in a new tab, but the request couldn\u2019t be copied for you. Copy it from the box below and paste it into the chat.';
      });
      $x('x-claude-note').textContent = target.pasted
        ? 'Your \u201cSocial Media Posts\u201d chat opened in a new tab. The request is copied: paste it into the chat and press Enter. Check its sources, then copy the post you like into the box below.'
        : 'Claude opened in a new tab (the request is also copied, in case it opens empty). Check its sources, then copy the post you like into the box below.';
      window.open(target.url, '_blank', 'noopener');
    });
    $x('x-topic').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); $x('x-ask-btn').click(); }
    });

    // --- Write with Claude, on this page (netlify/functions/x-ask.js).
    // Write starts a Claude run on the owner's own Claude plan: it
    // researches the idea, writes the posts and designs a picture for
    // each. They arrive below as drafts (and in Review drafts), each with
    // its own send buttons: no Claude app, no download, no upload.
    const ASK_URL = '/.netlify/functions/x-ask';
    const ASK_SLOW_MS = 20 * 60000;
    let askId = null;
    let askStarted = 0;
    let askPoll = null;
    let askTick = null;
    let askNote = '';
    let askOver = false;
    let askWaitingTopic = '';
    const askItems = {};
    async function askCall(payload) {
      const token = await ownerToken();
      if (!token) return { ok: false, error: 'You\u2019re signed out. Log in again.' };
      try {
        const res = await fetch(ASK_URL, { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
        const body = await res.json().catch(() => ({}));
        if (!res.ok && !body.error) body.error = 'The site answered ' + res.status + '. Try again in a minute.';
        return body;
      } catch (err) {
        return { ok: false, error: 'Couldn\u2019t reach the site: ' + err.message };
      }
    }
    const askClock = () => {
      const secs = Math.max(0, Math.floor((Date.now() - askStarted) / 1000));
      return Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
    };
    function askStatus(text, state) {
      const box = $x('x-ask-status');
      box.hidden = !text;
      box.classList.toggle('is-working', state === 'working');
      box.classList.toggle('is-error', state === 'error');
      box.classList.toggle('is-done', state === 'done');
      $x('x-ask-status-text').textContent = text || '';
      if (state !== 'working') $x('x-ask-watch').hidden = true;
      $x('x-ask-new').hidden = state !== 'done';
    }
    function askBusy(on) {
      askWorking = on;
      paintBegin();
    }
    function askConnectShow(on) {
      $x('x-ask-connect').hidden = !on;
      if (on) $x('x-ask-connect-error').textContent = '';
    }
    function askStop() {
      clearInterval(askPoll);
      clearInterval(askTick);
      askPoll = null;
      askTick = null;
      askBusy(false);
    }
    function askShowWorking() {
      if (askOver) return;
      const slow = Date.now() - askStarted > ASK_SLOW_MS;
      askStatus((askNote || 'Claude is starting up\u2026') + ' (' + askClock() + ')' + (slow ? ' This is taking longer than usual: anything Claude finishes will also be in Review drafts.' : ''), 'working');
    }
    async function askCheck() {
      if (!askId) return;
      const id = askId;
      const [req, drafts] = await Promise.all([
        client.from('x_requests').select('*').eq('id', id).maybeSingle(),
        client.from('x_drafts').select('*').eq('request_id', id).order('created_at', { ascending: true }),
      ]);
      // A post with the owner's own photos opens with them on its card.
      await draftPhotosReady((drafts.data || []).filter((d) => !askItems[d.id]));
      if (id !== askId || askOver) return;
      let fresh = false;
      (drafts.data || []).forEach((d) => {
        const card = d.card || {};
        if (!askItems[d.id]) {
          // Still waiting to be sent: drawn with its buttons. One sent or
          // rejected already (a run picked up again later) is not shown.
          if (d.status !== 'new') { askItems[d.id] = { gone: true }; return; }
          const item = draftItem(d);
          askItems[d.id] = { item };
          $x('x-ask-results').appendChild(postTile(item));
          fresh = true;
        } else if (askItems[d.id].item) {
          if (card.image) askItems[d.id].item.setPicture(card.image, card.image_alt, card.art);
          if (!card.image_pending) askItems[d.id].item.pictureDone();
        }
      });
      if (fresh) { takeNext(); paintNext(); paintAskHint(); loadDrafts(); }
      const r = req.data;
      if (!r) return;
      askNote = r.note ? 'Claude: ' + r.note : '';
      if (/^https:\/\/claude\.ai\//.test(r.session_url || '')) { $x('x-ask-watch').href = r.session_url; $x('x-ask-watch').hidden = false; }
      const count = Object.keys(askItems).filter((k) => askItems[k].item).length;
      if (r.status === 'done' || r.status === 'failed') {
        askOver = true;
        askStop();
        Object.keys(askItems).forEach((k) => { if (askItems[k].item) askItems[k].item.pictureDone(); });
        if (r.status === 'done' && count && askRestored) askStatus('Your last idea: ' + count + (count === 1 ? ' post' : ' posts') + ' not sent yet. ' + (r.note || ''), 'done');
        else if (r.status === 'done' && count) askStatus('Done in ' + askClock() + ': ' + count + (count === 1 ? ' post' : ' posts') + '. Tap one to use it; the rest stay in Review drafts. ' + (r.note || ''), 'done');
        else askStatus((r.status === 'failed' ? 'Claude couldn\u2019t do this one: ' : 'Claude finished without any posts: ') + (r.note || 'no reason given') + ' Try wording the idea differently.', 'error');
        loadDrafts();
        return;
      }
      if (Date.now() - askStarted > 45 * 60000) {
        askOver = true;
        askStop();
        askStatus('Claude didn\u2019t finish this one in 45 minutes. Anything it wrote is below and in Review drafts; press Write it to try again.', 'error');
        return;
      }
      askShowWorking();
    }
    function askFollow(id, startedAt, topic, sessionUrl) {
      askStop();
      askId = id;
      askStarted = startedAt;
      askNote = '';
      askOver = false;
      askRestored = false;
      Object.keys(askItems).forEach((k) => { delete askItems[k]; });
      ownInstead = false;
      $x('x-ask-results').innerHTML = '';
      $x('x-ask-watch').hidden = !/^https:\/\/claude\.ai\//.test(sessionUrl || '');
      if (sessionUrl) $x('x-ask-watch').href = sessionUrl;
      if (topic && !$x('x-topic').value.trim()) { $x('x-topic').value = topic; paintBegin(); }
      askBusy(true);
      askShowWorking();
      askTick = setInterval(askShowWorking, 1000);
      askPoll = setInterval(() => { askCheck().catch(() => {}); }, 5000);
      askCheck().catch(() => {});
    }
    // --- The owner's photos, added with the idea: Claude looks at them
    // before it writes, and the posts come back with them on the card.
    let askPhotos = [];
    let askPhotosBusy = false;
    function paintAskPhotos() {
      const n = askPhotos.length;
      photoThumbs($x('x-ask-photos-list'), askPhotos, (photos, change) => {
        askPhotos = photos;
        $x('x-ask-photos-error').textContent = '';
        paintAskPhotos();
        askPhotosToPosts(change);
      });
      paintAskHint();
      $x('x-ask-photos-btn').textContent = askPhotosBusy ? 'Adding\u2026' : morePhotosText(n, 'Add photos');
      $x('x-ask-photos-btn').disabled = askPhotosBusy || n >= MAX_X_PHOTOS;
    }
    // The posts Claude wrote from this idea, and not sent yet. They are
    // the idea's for as long as its words are still in the box.
    let askedTopic = null;
    function askedPosts() {
      if (askedTopic === null || $x('x-topic').value.trim() !== askedTopic) return [];
      const items = tiles().filter((t) => !t.classList.contains('is-done')).map((t) => t.item);
      // (One of them opened from Review drafts is its own item.)
      if (composerItem && !sentThisPost && askItems[composerDraft] && !items.includes(composerItem)) items.push(composerItem);
      return items;
    }
    function paintAskHint() {
      $x('x-ask-photos-hint').textContent = !askedPosts().length ? 'Claude looks at them before writing.'
        : 'Changes here also change ' + (new Set(askedPosts().map((i) => i.post.draft().id)).size === 1 ? 'your post.' : 'your posts.');
    }
    // What was done to the idea's photos is done to its posts' as well.
    // { type: 'add', photos } or as photoThumbs gives it.
    function askPhotosToPosts(change) {
      const place = (p) => { const at = askPhotos.findIndex((x) => x.id === p.id); return at === -1 ? 99 : at; };
      const apply = (photos) => {
        if (change.type === 'remove') return photos.filter((p) => p.id !== change.id);
        if (change.type === 'edit') return photos.map((p) => (p.id === change.id ? change.photo : p));
        if (change.type === 'move') return photos.slice().sort((a, b) => place(a) - place(b));
        return photos.concat(change.photos.filter((p) => !photos.some((x) => x.id === p.id))).slice(0, MAX_X_PHOTOS);
      };
      askedPosts().forEach((item) => {
        const open = item === composerItem;
        if (!open) {
          const now = item.post.draft();
          // (A post Claude chose to give no photos keeps its own picture.)
          if (now.show) item.post.setPhotos(apply(now.photos), now.show);
          return;
        }
        const was = xPhotos;
        const next = apply(was);
        if (next.length === was.length && next.every((p, i) => p === was[i])) return;
        xPhotos = next.map((p) => (was.includes(p) ? p : copyPhoto(p)));
        was.filter((p) => !xPhotos.includes(p)).forEach(forgetPhoto);
        if (change.type === 'add' && picMode !== 'photos') { picPicked = true; setPic('photos'); }
        photosChanged();
      });
    }
    // And the other way about: a photo edited on one of its posts is
    // edited beside the idea too, so the two never disagree.
    function photoEdited(change) {
      if (change.type !== 'edit' || !askPhotos.some((p) => p.id === change.id && p.sent !== change.photo.sent)) return;
      askPhotos = askPhotos.map((p) => {
        if (p.id !== change.id) return p;
        forgetPhoto(p);
        return copyPhoto(change.photo);
      });
      paintAskPhotos();
    }
    // A draft is shown in up to three places: the composer, its tile and
    // Review drafts. They share its photos (see draftPhotos), so when
    // those change in one place, the others are drawn again.
    function draftPhotosChanged(id, from) {
      const kept = draftPhotos[id];
      if (!kept) return;
      [askItems[id] && askItems[id].item, kept.listed].forEach((item) => { if (item && item !== from) item.post.repaint(); });
      if (composerDraft !== id || from === composerItem || !kept.photos.length) return;
      xPhotos.forEach(forgetPhoto);
      xPhotos = kept.photos.map((p) => copyPhoto(p));
      photosOnCard = kept.show !== 'alone';
      renderPhotos();
      if (kept.show && picMode !== 'photos') { picPicked = true; setPic('photos'); }
      refresh();
    }
    async function addAskPhotos(files) {
      const picked = Array.from(files || []);
      if (!picked.length || askPhotosBusy) return;
      askPhotosBusy = true;
      paintAskPhotos();
      const added = [];
      const problem = await takePhotos(added, picked, askPhotos.length);
      askPhotos = askPhotos.concat(added);
      askPhotosBusy = false;
      $x('x-ask-photos-error').textContent = problem;
      paintAskPhotos();
      if (added.length) askPhotosToPosts({ type: 'add', photos: added });
    }
    function dropAskPhotos() {
      askPhotos.forEach(forgetPhoto);
      askPhotos = [];
      $x('x-ask-photos-error').textContent = '';
      paintAskPhotos();
    }
    $x('x-ask-photos-btn').addEventListener('click', () => $x('x-ask-photos-input').click());
    $x('x-ask-photos-input').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      // Emptied, so picking the same photo again still counts as a change.
      e.target.value = '';
      addAskPhotos(files);
    });
    $x('x-step-start').addEventListener('dragover', (e) => e.preventDefault());
    $x('x-step-start').addEventListener('drop', (e) => {
      const pics = Array.from((e.dataTransfer && e.dataTransfer.files) || []).filter((f) => window.FactsKit.isPhotoFile(f));
      if (!pics.length) return;
      e.preventDefault();
      if (!$x('x-ask-photos').hidden) addAskPhotos(pics);
    });

    async function askStart() {
      const topic = $x('x-topic').value.trim();
      if (looksLikeLink(topic)) { shareLink(topic); return; }
      if (askPhotosBusy) { askStatus('Your photos are still being added: press Write it again in a moment.', 'error'); return; }
      if (!topic && !askPhotos.length) { askStatus('Type an idea first, e.g. \u201cChristmas\u201d or \u201cthe first iPod\u201d.', 'error'); $x('x-topic').focus(); return; }
      askBusy(true);
      askStarted = Date.now();
      askOver = false;
      let photos = [];
      if (askPhotos.length) {
        askStatus(askPhotos.length === 1 ? 'Sending your photo\u2026' : 'Sending your ' + askPhotos.length + ' photos\u2026', 'working');
        try { photos = await photoUrls(askPhotos); } catch (err) { askBusy(false); askStatus('Not started: ' + err.message + '. Press Write it to try again.', 'error'); return; }
      }
      askStatus('Starting Claude\u2026', 'working');
      const body = await askCall({ action: 'ask', topic, count: Number($x('x-ask-count').value) || 3, photos });
      if (body.setup) {
        askBusy(false);
        askWaitingTopic = topic || 'photos';
        askStatus('', '');
        askConnectShow(true);
        $x('x-ask-connected').hidden = true;
        $x('x-ask-token').focus();
        return;
      }
      if (!body.ok) { askBusy(false); askStatus(body.error || 'Claude couldn\u2019t be started.', 'error'); return; }
      askedTopic = topic;
      askFollow(body.id, askStarted, topic, body.session_url);
    }
    $x('x-ask-btn').addEventListener('click', askStart);
    $x('x-ask-connect-btn').addEventListener('click', async () => {
      const pasted = $x('x-ask-token').value.trim();
      const err = $x('x-ask-connect-error');
      if (!pasted) { err.textContent = 'Paste the token first.'; return; }
      $x('x-ask-connect-btn').disabled = true;
      err.textContent = '';
      const body = await askCall({ action: 'connect', token: pasted });
      $x('x-ask-connect-btn').disabled = false;
      if (!body.ok) { err.textContent = body.error || 'The token didn\u2019t save.'; return; }
      $x('x-ask-token').value = '';
      askConnectShow(false);
      $x('x-ask-connected').hidden = false;
      // The idea typed before connecting is written now.
      if (askWaitingTopic && ($x('x-topic').value.trim() || askPhotos.length)) { askWaitingTopic = ''; askStart(); }
    });
    $x('x-ask-token').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); $x('x-ask-connect-btn').click(); }
    });
    $x('x-ask-reconnect').addEventListener('click', () => { askConnectShow($x('x-ask-connect').hidden); if (!$x('x-ask-connect').hidden) $x('x-ask-token').focus(); });
    // The last idea, back after the page is closed or refreshed, as long
    // as one of its posts is still waiting: its words, its photos (as
    // they are on the posts now) and the posts, linked as before.
    const IDEA_OVER_KEY = 'as-x-idea-over'; // "Start a new idea" was pressed for it
    async function askRestore() {
      const since = new Date(Date.now() - 24 * 3600000).toISOString();
      const { data } = await client.from('x_requests').select('*').eq('status', 'done').gte('created_at', since).order('created_at', { ascending: false }).limit(1);
      const r = data && data[0];
      let over = '';
      try { over = localStorage.getItem(IDEA_OVER_KEY) || ''; } catch (e) { /* private window */ }
      if (!r || over === r.id) return;
      const found = await client.from('x_drafts').select('*').eq('request_id', r.id).eq('status', 'new').order('created_at', { ascending: true });
      const drafts = found.data || [];
      if (!drafts.length) return;
      await draftPhotosReady(drafts);
      const photos = [];
      drafts.flatMap(photosSent).forEach((u) => { const p = savedPhotos[u] && savedPhotos[u].photo; if (p && !photos.some((x) => x.id === p.id)) photos.push(p); });
      // Only onto a page nothing has been started on meanwhile.
      if (askId || askWorking || askPhotosBusy || askPhotos.length || composerItem || $x('x-topic').value.trim() || $x('x-text').value.trim()) return;
      askPhotos = photos.slice(0, MAX_X_PHOTOS).map((p) => copyPhoto(p));
      $x('x-topic').value = r.topic || '';
      askedTopic = $x('x-topic').value.trim();
      askId = r.id;
      askOver = false;
      askRestored = true;
      paintBegin();
      paintAskPhotos();
      await askCheck();
    }
    let askRestored = false;
    $x('x-ask-new').addEventListener('click', () => {
      try { localStorage.setItem(IDEA_OVER_KEY, askId || ''); } catch (e) { /* private window */ }
      const mine = !!composerItem;
      askStop();
      askId = null;
      askedTopic = null;
      Object.keys(askItems).forEach((k) => { delete askItems[k]; });
      $x('x-ask-results').innerHTML = '';
      askStatus('', '');
      if (mine) clearPost();
      else { $x('x-topic').value = ''; dropAskPhotos(); paintBegin(); }
      paintNext();
      $x('x-topic').focus();
    });
    // When the tab opens: is Claude connected, and is a run still going
    // (started here, or on another device)? Asked once.
    let askLoaded = false;
    async function askLoad() {
      if (askLoaded) return;
      askLoaded = true;
      askCall({ action: 'check' }).then((body) => {
        if (!body || !body.ok) return;
        $x('x-ask-connected').hidden = !body.connected;
        if (!body.connected) askConnectShow(true);
      });
      try {
        const since = new Date(Date.now() - 25 * 60000).toISOString();
        const { data } = await client.from('x_requests').select('id,topic,created_at,status').in('status', ['asked', 'working']).gte('created_at', since).order('created_at', { ascending: false }).limit(1);
        if (data && data[0] && !askId) askFollow(data[0].id, Date.parse(data[0].created_at), data[0].topic, '');
        else if (!askId) await askRestore();
      } catch (e) { /* the table isn't there yet: nothing to pick up */ }
    }

    $x('x-link').addEventListener('input', linkChanged);
    $x('x-link-where').addEventListener('change', linkChanged);
    $x('x-tags').addEventListener('change', tagsChanged);
    $x('x-card-label').addEventListener('input', () => { cardLabelOwn = true; refresh(); });
    ['x-card-headline', 'x-card-line', 'x-card-title', 'x-card-emoji'].forEach((id) => $x(id).addEventListener('input', () => { cardFieldsOwn = true; refresh(); }));
    // The source isn't guessed from the post, so typing it leaves the
    // other card fields following the text.
    $x('x-card-source').addEventListener('input', refresh);
    $x('x-card-style').addEventListener('change', refresh);
    window.FactsKit.mountIconPicker($x('x-card-icon-picker'), $x('x-card-icon'), $x('x-card-emoji'), refresh);
    const markIcon = () => { if ($x('x-card-icon-picker').markPicked) $x('x-card-icon-picker').markPicked(); };
    $x('x-preview').addEventListener('input', typed);
    $x('x-card-photo-on').addEventListener('change', refresh);

    // The writing fields, always editable when the page is in view (a
    // phone coming back from X can leave them looking stuck).
    const xFields = ['x-link', 'x-card-label', 'x-card-headline', 'x-card-line', 'x-card-title', 'x-card-source', 'x-card-icon', 'x-card-emoji', 'x-preview', 'x-topic', 'x-tags', 'x-link-where', 'x-make-words', 'x-make-title'];
    function unlockFields() {
      xFields.forEach((id) => { const el = $x(id); if (el) { el.disabled = false; el.readOnly = false; } });
    }
    window.addEventListener('pageshow', unlockFields);
    window.addEventListener('focus', unlockFields);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) unlockFields(); });

    // Everything that belongs to one post, beyond its text: hand edits
    // to the X box and the card, the saved card, and the drawn image.
    function forgetPostState() {
      setNewsCard(false);
      cardFieldsOwn = false;
      cardLabelOwn = false;
      previewOwn = false;
      $x('x-card-headline').value = '';
      $x('x-card-line').value = '';
      $x('x-card-title').value = '';
      $x('x-card-source').value = '';
      $x('x-card-emoji').value = '';
      $x('x-card-icon').value = 'auto';
      $x('x-card-style').value = 'auto';
      markIcon();
      clearTimeout(cardTimer);
      clearTimeout(uploadTimer);
      cardKey = null;
      cardFor = '';
      cardUrl = null;
      $x('x-card').removeAttribute('src');
      $x('x-preview').value = '';
      placedLink = '';
      $x('x-link-note').hidden = true;
    }

    // Whatever draft the composer held stays in its list as it is.
    function leaveDraft() {
      composerDraft = null;
      composerItem = null;
      composerSources = [];
      claudePic = '';
      closeArt();
      picPicked = false;
      if (picMode === 'claude') picMode = 'card';
      paintTiles();
    }
    // keepStart: what was typed to start from stays (a post of Claude's
    // is being opened).
    function clearPost(keepStart) {
      // Hand edits are forgotten first, so nothing below can leave the
      // last post's wording stuck in the box or on the card.
      forgetPostState();
      leaveDraft();
      $x('x-text').value = '';
      $x('x-link').value = '';
      $x('x-link-where').value = 'reply';
      // Back to the defaults.
      $x('x-tags').checked = true;
      $x('x-card-label').value = 'Did you know?';
      if (keepStart !== true) {
        $x('x-topic').value = '';
        $x('x-ideas').innerHTML = '';
        $x('x-article-note').textContent = '';
        dropAskPhotos();
        paintBegin();
      }
      $x('x-after').hidden = true;
      setEditing(false);
      $x('x-buffer-note').hidden = true;
      $x('x-sent-done').hidden = true;
      $x('x-done-row').hidden = false;
      $x('x-buffer-when').hidden = true;
      $x('x-card-edit').open = false;
      openTool('');
      dropPhotos();
      photosOnCard = true;
      showMade(null);
      $x('x-make-words').value = '';
      makeNote('');
      sentThisPost = false;
      unlockFields();
      setPic('card');
    }

    // Pasting words into an empty post box, or over the whole of it, is a
    // new post: the card follows the new words, whatever was edited by
    // hand for the last one.
    $x('x-preview').addEventListener('paste', (e) => {
      if (e.defaultPrevented || !(e.clipboardData && e.clipboardData.getData('text'))) return;
      const box = $x('x-preview');
      const whole = !box.value.trim() || (box.selectionStart === 0 && box.selectionEnd === box.value.length);
      if (whole) forgetPostState();
      // Photos that went out with the last post don't join the next one.
      if (whole && sentThisPost) { dropPhotos(); showMade(null); sentThisPost = false; }
    });

    // In the phone web app: the share sheet takes the card image and the
    // words into the X app together (Post to X can only carry the words).
    if (navigator.share && document.documentElement.classList.contains('admin-embed')) {
      $x('x-share-btn').hidden = false;
      $x('x-share-btn').addEventListener('click', async () => {
        const text = postText();
        if (!text) return;
        const note = $x('x-buffer-note');
        const say = (words) => { note.hidden = !words; note.textContent = words; };
        note.classList.remove('x-card-note');
        // Copied first, in case the app picked from the share sheet drops it.
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(() => {});
        // A video takes a few seconds to make, and a phone only opens its
        // share sheet straight after a tap: so it is made on the first
        // tap and shared on the second.
        if (picMode === 'made' && made && !(made.file && made.fileFor === made.title.trim())) {
          const slow = made.moving;
          $x('x-share-btn').disabled = true;
          try { await madeFile((done) => say('Making the video\u2026 ' + Math.round(done * 100) + '%')); say(slow ? 'Ready: tap Share to X again.' : ''); } catch (err) { say(err.message); }
          $x('x-share-btn').disabled = false;
          if (slow) return;
        }
        let file = null;
        try {
          if (wantsCard()) file = await window.FactsKit.factImageFile($x('x-text').value.trim(), $x('x-card-label').value.trim() || 'Did you know?', cardFields());
          else if (picMode === 'made' && made) file = await madeFile();
          else if (picMode === 'claude' && claudePic && await saveArt().then(() => true)) file = new File([await (await fetch(claudePic)).blob()], 'apple-sunset-post.png', { type: 'image/png' });
        } catch (err) { file = null; }
        const files = picMode === 'photos' && !photoCard() ? await Promise.all(xPhotos.map(photoAlone)) : file ? [file] : [];
        const withFiles = files.length && navigator.canShare && navigator.canShare({ files });
        try {
          await navigator.share(withFiles ? { text, files } : { text });
          sentThisPost = true;
          draftPosted();
          showSent('\u2713 Shared', '');
        } catch (err) {
          if (err && err.name === 'AbortError') return;
          $x('x-buffer-note').hidden = false;
          $x('x-buffer-note').textContent = 'Copied: open X and paste it in.';
        }
      });
    }
    $x('x-post-btn').addEventListener('click', () => {
      sentThisPost = true;
      window.open('https://x.com/intent/post?text=' + encodeURIComponent(textForX()), '_blank', 'noopener');
      draftPosted();
      paintNext();
      $x('x-after-pic').hidden = !hasPicture() || (!!linkInPost() && wantsCard());
      $x('x-after-reply').hidden = !replyText();
      $x('x-after').hidden = false;
      $x('x-after').scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    // Emoji buttons: added where you were last typing (the post or a card
    // field), at the cursor; at the end of the post if nothing has been
    // clicked into yet.
    const EMOJI_TARGETS = ['x-preview', 'x-card-label', 'x-card-title', 'x-card-headline', 'x-card-line', 'x-card-source'];
    let emojiTarget = 'x-preview';
    const carets = {};
    EMOJI_TARGETS.forEach((id) => ['focus', 'select', 'keyup', 'click', 'input'].forEach((ev) => $x(id).addEventListener(ev, () => {
      const box = $x(id);
      emojiTarget = id;
      carets[id] = [box.selectionStart, box.selectionEnd];
    })));
    document.querySelectorAll('#x-emoji-row .x-emoji').forEach((btn) => btn.addEventListener('click', () => {
      const id = emojiTarget;
      const box = $x(id);
      const [start, end] = carets[id] || [box.value.length, box.value.length];
      box.setRangeText(btn.dataset.emoji, start, end, 'end');
      carets[id] = [box.selectionStart, box.selectionEnd];
      emojiTarget = id;
      box.dispatchEvent(new Event('input', { bubbles: true }));
      box.focus();
    }));

    // The card's main text: B and I wrap the selected words in ** or _
    // (the card draws them bold or italic), and again takes them off;
    // with nothing selected they go in a pair, the cursor between.
    // "• List" starts each selected line with a bullet, or takes the
    // bullets off when every line already has one.
    document.querySelectorAll('.x-format-btn').forEach((btn) => {
      // Keeps the selection in the box on a computer.
      btn.addEventListener('mousedown', (e) => e.preventDefault());
      btn.addEventListener('click', () => {
        const box = $x('x-card-line');
        const v = box.value;
        let a = box.selectionStart;
        let b = box.selectionEnd;
        if (btn.dataset.format === 'bullet') {
          const from = v.lastIndexOf('\n', a - 1) + 1;
          let to = v.indexOf('\n', b > a && v[b - 1] === '\n' ? b - 1 : b);
          if (to === -1) to = v.length;
          const lines = v.slice(from, to).split('\n');
          const all = lines.every((l) => !l.trim() || /^\s*\u2022\s/.test(l));
          const next = lines.map((l) => (!l.trim() ? l : all ? l.replace(/^\s*\u2022\s+/, '') : '\u2022 ' + l.replace(/^\s*[\u2022\-\u2013]\s+/, ''))).join('\n');
          box.setRangeText(next, from, to, 'select');
        } else {
          const mark = btn.dataset.format === 'bold' ? '**' : '_';
          // Spaces stay outside the marks ("**word** ", not "**word **").
          while (a < b && /\s/.test(v[a])) a += 1;
          while (b > a && /\s/.test(v[b - 1])) b -= 1;
          const sel = v.slice(a, b);
          const n = mark.length;
          if (sel.length > n * 2 && sel.startsWith(mark) && sel.endsWith(mark)) {
            box.setRangeText(sel.slice(n, sel.length - n), a, b, 'select');
          } else if (sel && v.slice(a - n, a) === mark && v.slice(b, b + n) === mark) {
            box.setRangeText(sel, a - n, b + n, 'select');
          } else if (sel) {
            box.setRangeText(mark + sel + mark, a, b, 'select');
          } else {
            box.setRangeText(mark + mark, a, b, 'end');
            box.setSelectionRange(a + n, a + n);
          }
        }
        box.focus();
        box.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });

    // Finished with this post: a fresh, empty composer, or, for a post
    // that came from the drafts, back to the drafts still to review.
    // Either way at the top of the page (in the phone app too, where the
    // screen around this page is what scrolls).
    function startNewPost() {
      const back = fromDraft;
      // One of Claude's that has gone out is finished with.
      if (sentThisPost) tiles().filter((t) => t.classList.contains('is-done')).forEach((t) => t.remove());
      if (sentThisPost && !tiles().length && !askWorking) askStatus('', '');
      clearPost(tiles().length > 0);
      if (back) {
        showXView('drafts', true);
        checkDrafts();
      } else takeNext();
      $x('tab-x').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    // Start again. A post that hasn't gone out yet is checked first, so a
    // stray tap doesn't lose it (one of Claude's stays where it was).
    $x('x-done-btn').addEventListener('click', () => {
      if (!composerItem && $x('x-text').value.trim() && !sentThisPost && !confirmByTap($x('x-done-btn'), 'Not sent yet: tap again to clear it')) return;
      ownInstead = true;
      startNewPost();
      $x('x-preview').focus({ preventScroll: true });
    });
    $x('x-reject-btn').addEventListener('click', async () => {
      if (!composerDraft || !confirmByTap($x('x-reject-btn'), 'Tap again to delete it')) return;
      const id = composerDraft;
      const tile = tiles().find((t) => t.item === composerItem);
      if (tile) tile.remove();
      await markDraft(id, { status: 'rejected' });
      loadDrafts();
      startNewPost();
    });
    $x('x-another-btn').addEventListener('click', startNewPost);
    $x('x-sent-done').addEventListener('click', startNewPost);
    // Back to drafts from a draft being edited: the draft stays in the
    // list as it was, so changes made here are checked before they go.
    $x('x-compose').addEventListener('input', () => { draftEdited = true; });
    $x('x-editing-back').addEventListener('click', () => {
      if (draftEdited && !sentThisPost && !confirmByTap($x('x-editing-back'), 'Changes not sent: tap again to leave them')) return;
      startNewPost();
    });
    // The link, to paste as a reply under a post made with Post to X.
    $x('x-reply-copy').addEventListener('click', () => {
      const btn = $x('x-reply-copy');
      navigator.clipboard.writeText(replyText()).then(() => {
        btn.textContent = 'Copied';
        setTimeout(() => { btn.textContent = 'Copy the reply'; }, 1600);
      }).catch(() => { btn.textContent = 'Couldn\u2019t copy'; });
    });
    $x('x-edit-btn').addEventListener('click', () => {
      $x('x-after').hidden = true;
      unlockFields();
      $x('x-preview').focus();
    });
    $x('x-copy-btn').addEventListener('click', () => {
      const text = postText();
      const btn = $x('x-copy-btn');
      navigator.clipboard.writeText(text).then(() => {
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = 'Copy text'; }, 1500);
      }).catch(() => window.prompt('Copy this:', text));
    });
    $x('x-card-btn').addEventListener('click', async () => {
      const link = document.createElement('a');
      if (picMode === 'made') {
        if (!made) return;
        const btn = $x('x-card-btn');
        btn.disabled = true;
        try {
          const file = await madeFile((done) => { btn.textContent = 'Making the video\u2026 ' + Math.round(done * 100) + '%'; });
          link.href = URL.createObjectURL(file);
          link.download = file.name;
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 60000);
        } catch (err) { makeNote('Not downloaded: ' + err.message, true); }
        btn.disabled = false;
        paintPic();
        return;
      }
      if (picMode === 'claude') { try { await saveArt(); } catch (err) { return; } }
      const cardUrl = $x('x-card').getAttribute('src');
      if (!cardUrl) return;
      // (Claude's picture is kept elsewhere, and only a copy can be saved.)
      if (/^https:/.test(cardUrl)) {
        try { link.href = URL.createObjectURL(await (await fetch(cardUrl)).blob()); } catch (err) { window.open(cardUrl, '_blank', 'noopener'); return; }
      } else link.href = cardUrl;
      link.download = 'apple-sunset-post.png';
      link.click();
    });

    // --- Own photos: up to four, laid out on the card (drawPhotosCanvas
    // in facts-kit.js), or by themselves in its place (four is X's limit),
    // attached to the post by the Buffer buttons. X's "Post to X" link
    // can't carry pictures, so there they are added by hand in X.
    const MAX_X_PHOTOS = 4;
    const PHOTO_MAX_BYTES = 4.5 * 1024 * 1024; // X takes pictures up to 5MB
    const PHOTO_MAX_SIDE = 4096;
    // A photo as X will take it: as it is when it's a PNG, WebP or GIF of
    // a sensible size; otherwise (too big, an iPhone's HEIC, or any JPG,
    // which can say where it was taken) redrawn as a plain JPG. Throws when it isn't a picture the
    // browser can read.
    async function readyPhoto(picked) {
      const file = await window.FactsKit.readablePhoto(picked);
      const url = URL.createObjectURL(file);
      try {
        const img = await new Promise((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('not a picture'));
          el.src = url;
        });
        const w = img.naturalWidth;
        const h = img.naturalHeight;
        if (!w || !h) throw new Error('not a picture');
        const plain = /^image\/(png|webp|gif)$/.test(file.type);
        if (plain && file.size <= PHOTO_MAX_BYTES && Math.max(w, h) <= PHOTO_MAX_SIDE) return file;
        const scale = Math.min(1, 2400 / Math.max(w, h));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(w * scale));
        canvas.height = Math.max(1, Math.round(h * scale));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
        if (!blob) throw new Error('not a picture');
        return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' });
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    // A picked file, ready to go out and with a copy for the card.
    // id: the same photo, wherever it is (with the idea, on a post).
    // original and edits: what it was, and what was done to it in the
    // photo editor (photo-kit.js), so that can be changed or undone.
    // cutout: it has a see-through background.
    // sent: where it is saved (url, and flatUrl on white), the same for
    // every copy, so it is only ever uploaded once.
    const photoId = () => Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    async function makePhoto(file, isCutout) {
      const ready = await readyPhoto(file);
      const cutout = isCutout || await window.PhotoKit.seeThrough(ready);
      const preview = URL.createObjectURL(ready);
      return copyPhoto({ id: photoId(), file: ready, original: ready, edits: null, cutout, small: (await smallerPhoto(preview, cutout)).src }, preview);
    }
    function copyPhoto(p, preview) {
      const key = 'own:' + photoId();
      window.FactsKit.setCardPhoto(key, p.small, p.cutout);
      return { id: p.id, file: p.file, original: p.original, edits: p.edits, cutout: p.cutout, small: p.small, sent: p.sent || {}, preview: preview || URL.createObjectURL(p.file), key };
    }
    // The photo as it goes out by itself: X would put its own colour
    // behind a see-through one, so that goes on white.
    const photoAlone = (p) => (p.cutout ? window.PhotoKit.onWhite(p.file) : p.file);
    // The photo editor. Resolves to the changed photo, or null.
    async function editPhoto(p) {
      const made = await window.PhotoKit.edit(p.original, p.edits);
      if (!made) return null;
      const preview = URL.createObjectURL(made.file);
      return copyPhoto({ id: p.id, file: made.file, original: p.original, edits: made.settings, cutout: made.cutout, small: (await smallerPhoto(preview, made.cutout)).src }, preview);
    }
    function forgetPhoto(p) {
      URL.revokeObjectURL(p.preview);
      window.FactsKit.setCardPhoto(p.key, null);
    }
    // Picked files added to a list of photos, as many as there is room
    // for. Returns what went wrong, in words ('' when nothing did).
    // already: how many the post has besides these.
    async function takePhotos(list, files, already) {
      const problems = [];
      const room = Math.max(0, MAX_X_PHOTOS - list.length - (already || 0));
      if (files.length > room) {
        const over = files.length - room;
        problems.push('A post takes ' + MAX_X_PHOTOS + ' photos at most, so ' + (over === 1 ? 'the last one was' : 'the last ' + over + ' were') + ' left out.');
      }
      for (const file of files.slice(0, room)) {
        try {
          list.push(await makePhoto(file));
        } catch (err) {
          console.error('Photo not added:', err);
          problems.push('\u201c' + file.name + '\u201d couldn\u2019t be added' + (/iPhone photo/.test(err.message || '') ? ': ' + err.message + '.' : ' as a picture: use a JPG or PNG.'));
        }
      }
      return problems.join(' ');
    }
    // The small pictures, in order: each can be moved (its arrows, or
    // dragged), edited and removed. onChange(photos, change) is given the
    // new list and what happened: { type: 'move' | 'edit' | 'remove', id,
    // photo } (photo: the changed one).
    let draggedPhoto = null; // { list, from }
    function photoThumbs(list, photos, onChange) {
      const move = (from, to, focus) => {
        if (from === to || to < 0 || to >= photos.length) return;
        const next = photos.slice();
        next.splice(to, 0, next.splice(from, 1)[0]);
        onChange(next, { type: 'move', id: photos[from].id });
        // The keyboard stays on the same photo, to walk it along.
        const moved = focus && list.children[to];
        const btn = moved && (moved.querySelector('[data-move="' + focus + '"]:enabled') || moved.querySelector('[data-move]:enabled'));
        if (btn) btn.focus();
      };
      list.innerHTML = '';
      photos.forEach((p, i) => {
        const li = document.createElement('li');
        li.className = 'x-photo' + (p.cutout ? ' is-cutout' : '');
        const shot = document.createElement('div');
        shot.className = 'x-photo-shot';
        const img = document.createElement('img');
        img.src = p.preview;
        img.alt = 'Photo ' + (i + 1);
        img.draggable = false;
        shot.appendChild(img);
        if (photos.length > 1) {
          [['back', '\u2190', i - 1, 'earlier'], ['on', '\u2192', i + 1, 'later']].forEach(([way, arrow, to, word]) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'x-photo-move';
            b.setAttribute('data-move', way);
            b.setAttribute('aria-label', 'Move photo ' + (i + 1) + ' ' + word);
            b.textContent = arrow;
            b.disabled = to < 0 || to >= photos.length;
            b.addEventListener('click', () => move(i, to, way));
            shot.appendChild(b);
          });
          li.draggable = true;
          li.addEventListener('dragstart', (e) => {
            draggedPhoto = { list, from: i };
            li.classList.add('is-dragged');
            if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(i + 1)); } catch (err) { /* ignore */ } }
          });
          li.addEventListener('dragend', () => { draggedPhoto = null; li.classList.remove('is-dragged'); });
          li.addEventListener('dragover', (e) => { if (draggedPhoto && draggedPhoto.list === list) { e.preventDefault(); if (draggedPhoto.from !== i) li.classList.add('is-over'); } });
          li.addEventListener('dragleave', () => li.classList.remove('is-over'));
          li.addEventListener('drop', (e) => {
            if (!draggedPhoto || draggedPhoto.list !== list) return;
            e.preventDefault();
            const from = draggedPhoto.from;
            draggedPhoto = null;
            move(from, i);
          });
        }
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'x-photo-remove x-photo-edit';
        edit.textContent = 'Edit';
        edit.setAttribute('aria-label', 'Edit photo ' + (i + 1) + ': straighten, turn or remove the background');
        edit.addEventListener('click', async () => {
          const changed = await editPhoto(p);
          if (!changed) { edit.focus(); return; }
          onChange(photos.map((x) => (x === p ? changed : x)), { type: 'edit', id: p.id, photo: changed });
          forgetPhoto(p);
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'x-photo-remove x-photo-off';
        remove.textContent = 'Remove';
        remove.setAttribute('aria-label', 'Remove photo ' + (i + 1));
        remove.addEventListener('click', () => {
          onChange(photos.filter((x) => x !== p), { type: 'remove', id: p.id });
          forgetPhoto(p);
        });
        li.appendChild(shot);
        li.appendChild(edit);
        li.appendChild(remove);
        list.appendChild(li);
      });
      list.hidden = !photos.length;
    }
    // The photos by themselves, as X shows them.
    function photoGrid(box, photos) {
      box.innerHTML = '';
      photos.forEach((p, i) => {
        const shown = document.createElement('img');
        shown.src = p.preview;
        shown.alt = 'Photo ' + (i + 1) + ' on the post';
        box.appendChild(shown);
      });
      box.dataset.count = String(photos.length);
      box.hidden = !photos.length;
    }
    const morePhotosText = (n, none) => (!n ? none : n < MAX_X_PHOTOS ? 'Add another photo' : 'All ' + MAX_X_PHOTOS + ' photos added');
    function renderPhotos() {
      photoThumbs($x('x-photos-list'), xPhotos, (photos, change) => {
        xPhotos = photos;
        $x('x-photos-error').textContent = '';
        photosChanged();
        photoEdited(change);
      });
      const n = xPhotos.length;
      $x('x-photos-btn').textContent = morePhotosText(n, 'Add photos');
      $x('x-photos-btn').disabled = n >= MAX_X_PHOTOS;
      $x('x-photos-how').hidden = !n || newsCard;
      $x('x-photos-how').querySelectorAll('[data-how]').forEach((b) => {
        const on = (b.getAttribute('data-how') === 'card') === photosOnCard;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    $x('x-photos-how').addEventListener('click', (e) => {
      const b = e.target.closest('[data-how]');
      if (!b) return;
      photosOnCard = b.getAttribute('data-how') === 'card';
      photosChanged();
    });
    function photosChanged() {
      renderPhotos();
      $x('x-buffer-note').hidden = true;
      // (The draft in its list keeps them too.)
      if (composerItem) composerItem.post.setPhotos(xPhotos, picMode === 'photos' ? (photosOnCard ? 'card' : 'alone') : null);
      refresh();
    }
    // A new post starts without the last one's photos.
    function dropPhotos() {
      if (!xPhotos.length && !$x('x-photos-error').textContent) return;
      xPhotos.forEach(forgetPhoto);
      xPhotos = [];
      $x('x-photos-error').textContent = '';
      renderPhotos();
    }
    async function addPhotos(files) {
      const picked = Array.from(files || []);
      if (!picked.length) return;
      const btn = $x('x-photos-btn');
      btn.disabled = true;
      btn.textContent = 'Adding\u2026';
      $x('x-photos-error').textContent = await takePhotos(xPhotos, picked);
      photosChanged();
    }
    $x('x-photos-btn').addEventListener('click', () => $x('x-photos-input').click());
    $x('x-photos-input').addEventListener('change', (e) => {
      const files = Array.from(e.target.files || []);
      // Emptied, so picking the same photo again still counts as a change.
      e.target.value = '';
      addPhotos(files);
    });
    // The photos saved to storage, as public addresses for Buffer. Each
    // is uploaded once, however many times the post is sent.
    // alone: they are going out by themselves, not on a card.
    async function photoUrls(photos, alone) {
      const urls = [];
      for (const p of photos.slice()) {
        const slot = alone && p.cutout ? 'flatUrl' : 'url';
        if (p.sent[slot + 'Wait']) await p.sent[slot + 'Wait'];
        if (!p.sent[slot]) p.sent[slot + 'Wait'] = (async () => {
          const file = slot === 'flatUrl' ? await photoAlone(p) : p.file;
          const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[file.type] || 'jpg';
          const path = 'x-photos/' + Date.now() + '-' + (p.cutout && slot === 'url' ? 'cut' : '') + Math.random().toString(36).slice(2, 8) + '.' + ext;
          const { error } = await client.storage.from('product-images').upload(path, file, { contentType: file.type || 'image/jpeg' });
          if (error) throw new Error('a photo didn\u2019t upload (' + (error.message || 'storage error') + ')');
          p.sent[slot] = client.storage.from('product-images').getPublicUrl(path).data.publicUrl;
        })().finally(() => { p.sent[slot + 'Wait'] = null; });
        if (p.sent[slot + 'Wait']) await p.sent[slot + 'Wait'];
        urls.push(p.sent[slot]);
      }
      return urls;
    }

    // --- Buffer: posts go to Buffer, which publishes them to X, added to
    // its queue (the next free slot) or for a set time, with the card
    // attached as an image. The Buffer key stays on Netlify; the browser
    // only ever talks to the site's own (owner-only) function.
    async function ownerToken() {
      const { data } = await client.auth.getSession();
      return data && data.session ? data.session.access_token : null;
    }
    // The card saved to storage, as a public image address for Buffer.
    async function cardImageUrl(text, label, fields) {
      const key = await window.FactsKit.uploadXCard(client, text, label, fields);
      if (!key) throw new Error(window.FactsKit.uploadXCard.lastError || 'the card didn\u2019t save');
      const { data } = client.storage.from('product-images').getPublicUrl('x-cards/' + key + '.png');
      return data.publicUrl;
    }
    // Buffer allows only so many requests a day, so the server tells this
    // page which request forms Buffer accepted, the page keeps them, and
    // sends them back next time: the server then doesn't spend requests
    // finding out again. Shape numbers only, nothing secret.
    const BUFFER_HINTS_KEY = 'as-buffer-hints';
    function bufferHints() {
      try { return JSON.parse(localStorage.getItem(BUFFER_HINTS_KEY) || 'null') || undefined; } catch (e) { return undefined; }
    }
    function keepBufferHints(body) {
      if (!body || !body.hints || typeof body.hints !== 'object') return;
      try { localStorage.setItem(BUFFER_HINTS_KEY, JSON.stringify(body.hints)); } catch (e) { /* private window: asked afresh next time */ }
    }
    async function sendToBuffer(post, mode, dueAt) {
      const token = await ownerToken();
      if (!token) throw new Error('You\u2019re signed out. Log in again.');
      const res = await fetch('/.netlify/functions/buffer', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'send', text: post.text, imageUrl: post.imageUrl || '', imageUrls: post.imageUrls || [], videoUrl: post.videoUrl || '', reply: post.reply || '', mode, dueAt: dueAt || null, hints: bufferHints() }),
      });
      const body = await res.json().catch(() => ({}));
      keepBufferHints(body);
      if (!res.ok || !body.ok) throw new Error(body.error || 'Buffer send failed (' + res.status + ')');
      return body;
    }
    const whenText = (iso) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    // What Buffer did with the reply (the link), said after a send: it
    // went with the post, or Buffer wouldn't take it and the post went
    // out by itself.
    const replyNote = (sent) => (sent.reply ? ' The link follows as a reply.'
      : sent.replyDropped ? ' The link\u2019s reply was left off, as Buffer wouldn\u2019t take it (' + String(sent.replyDropped).replace(/[.\s]+$/, '') + '): the post goes out without it.' : '');
    // A time picker's local "2026-10-24T09:00" as a real moment.
    const pickedTime = (value) => (value ? new Date(value).toISOString() : '');
    // A moment as a time picker wants it: local "2026-10-24T09:00".
    function pickStamp(t) {
      const pad = (n) => String(n).padStart(2, '0');
      return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()) + 'T' + pad(t.getHours()) + ':' + pad(t.getMinutes());
    }
    function defaultPickTime() {
      const t = new Date(Date.now() + 2 * 3600000);
      t.setMinutes(0, 0, 0);
      return pickStamp(t);
    }
    // "Post now on Buffer": Buffer sends at a set time, so now means today,
    // ten minutes from now, with the time filled in ready to press Schedule.
    const SOON_MS = 10 * 60000;
    const soonTime = () => new Date(Math.ceil((Date.now() + SOON_MS) / 60000) * 60000);
    // The row with the time box and its Schedule button. soon() opens it
    // set to ten minutes from now; pick(value) opens it for choosing a
    // time (or closes it, if that is what it is showing). A "soon" time
    // left untouched is worked out again when Schedule is pressed, so it
    // is never in the past by then.
    function whenRow(row, onSchedule) {
      const input = row.querySelector('input');
      const go = row.querySelector('button');
      const hint = row.querySelector('.x-buffer-when-note');
      const set = (value, soon) => {
        row.hidden = false;
        input.value = value;
        if (soon) input.dataset.soon = '1'; else delete input.dataset.soon;
        if (hint) hint.textContent = soon ? 'Today, about 10 minutes from now. Press Schedule to send it.' : '';
      };
      input.addEventListener('input', () => { delete input.dataset.soon; if (hint) hint.textContent = ''; });
      go.addEventListener('click', () => {
        const at = input.dataset.soon ? soonTime().toISOString() : pickedTime(input.value);
        if (!at) { input.focus(); return; }
        row.hidden = true;
        onSchedule(at);
      });
      return {
        soon() { set(pickStamp(soonTime()), true); go.focus(); },
        pick(value) {
          if (!row.hidden && !input.dataset.soon) { row.hidden = true; return; }
          set(input.value && !input.dataset.soon ? input.value : value, false);
        },
      };
    }

    // The draft (from the list below) being finished in the composer, so
    // sending it from there marks it done.
    let composerDraft = null;
    async function markDraft(id, fields) {
      if (!id) return;
      const { error } = await client.from('x_drafts').update(Object.assign({ decided_at: new Date().toISOString() }, fields)).eq('id', id);
      if (error) console.error('Could not update the draft:', error);
    }
    // The composer's draft went straight to X (Post to X, or the phone's
    // share sheet) rather than through Buffer: it is done all the same,
    // so it leaves the drafts.
    // The same post among Claude's above, once sent from the composer.
    function askSent(id) {
      const tile = tiles().find((t) => t.item.post.draft().id === id);
      if (tile) { tile.classList.add('is-done'); tile.disabled = true; paintAskHint(); }
    }
    async function draftPosted() {
      if (!composerDraft) return;
      const id = composerDraft;
      composerDraft = null;
      askSent(id);
      await markDraft(id, { status: 'posted', text: $x('x-text').value.trim() });
      loadDrafts();
    }

    // The composer's own Buffer buttons: the post as written above, with
    // the card attached as an image (so the post carries the plain link,
    // not the card link that X would otherwise preview).
    let bufferSending = false;
    // Sent: a green Done button says when it goes out, and the note under
    // the buttons says what happened to the reply.
    function showSent(what, note) {
      $x('x-sent-what').textContent = what;
      $x('x-sent-done').hidden = false;
      $x('x-done-row').hidden = true;
      $x('x-buffer-note').textContent = note;
      $x('x-buffer-note').hidden = !note;
      paintNext();
      $x('x-sent-done').scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    // The picture showing, saved where Buffer can fetch it.
    async function pictureForBuffer(say) {
      if (picMode === 'claude' && claudePic) { await saveArt(); return { imageUrl: claudePic }; }
      if (picMode === 'made' && made) {
        const url = await madeUrl((done) => say('Making the video\u2026 ' + Math.round(done * 100) + '%'));
        return made.moving ? { videoUrl: url } : { imageUrl: url };
      }
      if (picMode === 'photos' && xPhotos.length && !photoCard()) return { imageUrls: await photoUrls(xPhotos, true) };
      if (wantsCard()) return { imageUrl: await cardImageUrl($x('x-text').value.trim(), $x('x-card-label').value.trim() || 'Did you know?', cardFields()) };
      return {};
    }
    async function sendComposer(mode, dueAt) {
      const note = $x('x-buffer-note');
      const say = (words) => { note.hidden = !words; note.textContent = words; };
      note.classList.remove('x-card-note');
      const text = postText();
      if (!text) { say('Write a post first.'); return; }
      if (bufferSending) return;
      bufferSending = true;
      const sendButtons = ['x-share-btn', 'x-buffer-now-btn', 'x-buffer-queue-btn', 'x-buffer-schedule-btn'];
      sendButtons.forEach((id) => { $x(id).disabled = true; });
      const body = $x('x-text').value.trim();
      const reply = replyText();
      say('Sending to Buffer\u2026');
      try {
        const picture = await pictureForBuffer(say);
        say('Sending to Buffer\u2026');
        const sent = await sendToBuffer(Object.assign({ text, reply }, picture), mode, dueAt);
        sentThisPost = true;
        const goesOut = sent.dueAt || dueAt;
        const id = composerDraft;
        if (id) askSent(id);
        showSent('\u2713 ' + (mode === 'schedule' ? 'Scheduled for ' + whenText(goesOut)
          : goesOut ? 'In your Buffer queue, going out ' + whenText(goesOut) : 'Added to your Buffer queue'), replyNote(sent).trim());
        if (sent.replyDropped) note.classList.add('x-card-note');
        setTimeout(reloadScheduled, 1500);
        if (composerDraft) {
          composerDraft = null;
          await markDraft(id, { status: mode === 'schedule' ? 'scheduled' : 'queued', buffer_post_id: sent.id || null, scheduled_for: sent.dueAt || dueAt || null, text: body });
          loadDrafts();
        }
      } catch (err) {
        note.classList.add('x-card-note');
        say('Not sent: ' + err.message);
      }
      bufferSending = false;
      updateCount();
    }
    // A Buffer message ("Not sent: ...", "Added to your queue") is about the
    // post as it was when sent: once the post or its options change, it
    // goes, so it never looks like a verdict on the new wording.
    function forgetBufferNote(e) {
      if (bufferSending || e.target.closest('#x-buffer-when, #x-drafts, #x-step-start')) return;
      $x('x-buffer-note').hidden = true;
      $x('x-sent-done').hidden = true;
      $x('x-done-row').hidden = false;
    }
    ['input', 'change'].forEach((type) => $x('tab-x').addEventListener(type, forgetBufferNote));
    ['x-card-icon-picker', 'x-emoji-row', 'x-over-tags', 'x-pic-kinds'].forEach((id) => $x(id).addEventListener('click', forgetBufferNote));
    $x('x-buffer-queue-btn').addEventListener('click', () => sendComposer('queue'));
    const composerWhen = whenRow($x('x-buffer-when'), (at) => sendComposer('schedule', at));
    $x('x-buffer-now-btn').addEventListener('click', () => composerWhen.soon());
    $x('x-buffer-schedule-btn').addEventListener('click', () => composerWhen.pick(defaultPickTime()));

    // --- Scheduled on X: what's waiting in Buffer to go out, read live from
    // Buffer (so posts scheduled in Buffer itself show too), by day, with
    // any that failed and the last few sent. Each can be moved to a new
    // time or deleted from here.
    const escX = (str) => String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const clockText = (iso) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const dayKey = (d) => d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
    function dayName(iso) {
      const d = new Date(iso);
      const today = new Date();
      const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
      const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
      if (dayKey(d) === dayKey(today)) return 'Today';
      if (dayKey(d) === dayKey(tomorrow)) return 'Tomorrow';
      if (dayKey(d) === dayKey(yesterday)) return 'Yesterday';
      return d.toLocaleDateString('en-GB', { weekday: 'long' });
    }
    const dateText = (iso) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
    // "in 2h 15m", "in 3 days", "5m ago".
    function relText(iso) {
      const ms = Date.parse(iso) - Date.now();
      const mins = Math.round(Math.abs(ms) / 60000);
      let t;
      if (mins < 1) return ms >= 0 ? 'any moment' : 'just now';
      if (mins < 60) t = mins + 'm';
      else if (mins < 48 * 60) { const h = Math.floor(mins / 60); const m = mins % 60; t = h + 'h' + (m && h < 10 ? ' ' + m + 'm' : ''); }
      else t = Math.round(mins / 1440) + ' days';
      return ms >= 0 ? 'in ' + t : t + ' ago';
    }
    function schedItem(post, opts) {
      const at = post.dueAt || post.sentAt;
      const li = document.createElement('li');
      li.className = 'x-sched-item' + (opts.next ? ' is-next' : '') + (opts.kind === 'failed' ? ' is-failed' : '') + (opts.kind === 'sent' ? ' is-sent' : '');
      const tag = opts.kind === 'failed' ? '<span class="x-sched-tag x-sched-tag--failed">Didn\u2019t go out</span>'
        : opts.kind === 'sent' ? '<span class="x-sched-tag x-sched-tag--sent">Sent</span>'
        : opts.next ? '<span class="x-sched-tag x-sched-tag--next">Next</span>'
        : post.custom === true ? '<span class="x-sched-tag" title="Scheduled for this date and time">Scheduled</span>'
        : post.custom === false ? '<span class="x-sched-tag" title="In a Buffer queue slot">Queue</span>' : '';
      // The date beside every time, so each post reads in full on its own.
      const when = at ? '<span class="x-sched-date">' + escX(dateText(at)) + '</span>' : '';
      li.innerHTML =
        '<details class="x-sched-post">' +
          '<summary>' +
            '<time class="x-sched-time"' + (at ? ' datetime="' + escX(at) + '"' : '') + '>' + escX(at ? clockText(at) : '\u2014') + '</time>' +
            '<span class="x-sched-main">' +
              '<span class="x-sched-text"></span>' +
              '<span class="x-sched-meta">' + tag + (at ? '<span class="x-sched-at">' + when + '<span class="x-sched-rel" data-at="' + escX(at) + '">' + escX(relText(at)) + '</span></span>' : '') + '</span>' +
            '</span>' +
            (post.image ? '<img class="x-sched-thumb" alt="The card" loading="lazy">' : '<span class="x-sched-thumb x-sched-thumb--none">No card</span>') +
          '</summary>' +
          '<div class="x-sched-full"><p class="x-sched-full-text"></p>' +
            (post.replies && post.replies.length ? '<p class="x-sched-reply"></p>' : '') +
            (post.error ? '<p class="x-sched-error"></p>' : '') +
            '<p class="x-sched-when"></p>' +
            (post.image ? '<a class="x-sched-card-link" target="_blank" rel="noopener">Open the card full size <span aria-hidden="true">\u2197</span></a>' : '') +
            (opts.kind !== 'sent' && post.id
              ? '<div class="x-sched-actions">' +
                  '<button type="button" class="x-sched-act" data-act="move">' + (opts.kind === 'failed' ? 'Edit and try again\u2026' : 'Edit or move\u2026') + '</button>' +
                  '<button type="button" class="x-sched-act x-sched-act--delete" data-act="delete">Delete</button>' +
                '</div>' +
                '<div class="x-sched-move" hidden>' +
                  '<label class="x-sched-edit"><span>The words</span><textarea rows="6" aria-label="The words of this post"></textarea></label>' +
                  '<p class="admin-hint x-count x-sched-edit-count"></p>' +
                  '<div class="x-sched-send">' +
                    '<button type="button" class="admin-btn admin-btn--primary admin-btn--small" data-act="send-queue">Add to Buffer queue</button>' +
                    '<button type="button" class="admin-btn admin-btn--small" data-act="send-now">Post now on Buffer</button>' +
                  '</div>' +
                  '<span class="x-sched-move-label">Or at a time</span>' +
                  '<input type="datetime-local" aria-label="New time for this post">' +
                  '<div class="x-sched-quick">' +
                    '<button type="button" class="x-sched-chip" data-shift="60">+1 hour</button>' +
                    '<button type="button" class="x-sched-chip" data-shift="1440">+1 day</button>' +
                    '<button type="button" class="x-sched-chip" data-shift="10080">+1 week</button>' +
                  '</div>' +
                  '<div class="x-sched-move-btns">' +
                    '<button type="button" class="admin-btn admin-btn--small" data-act="move-go">Schedule</button>' +
                    '<button type="button" class="admin-btn admin-btn--small" data-act="move-cancel">Cancel</button>' +
                  '</div>' +
                '</div>' +
                '<p class="x-sched-act-note" hidden></p>'
              : '') +
          '</div>' +
        '</details>';
      li.querySelector('.x-sched-text').textContent = post.text.replace(/\s+/g, ' ').trim() || '(No text)';
      li.querySelector('.x-sched-full-text').textContent = post.text || '(No text)';
      if (post.replies && post.replies.length) li.querySelector('.x-sched-reply').textContent = 'Then, as a reply under it: ' + post.replies.join(' \u2022 ');
      if (post.error) li.querySelector('.x-sched-error').textContent = 'Buffer says: ' + post.error;
      li.querySelector('.x-sched-when').textContent = at ? (opts.kind === 'sent' ? 'Sent ' : opts.kind === 'failed' ? 'Was due ' : 'Goes out ') + whenText(at) : 'In Buffer, without a time yet';
      if (post.image) {
        li.querySelector('img.x-sched-thumb').src = post.image;
        li.querySelector('.x-sched-card-link').href = post.image;
      }
      if (li.querySelector('.x-sched-actions')) wireSchedActions(li, post, at);
      return li;
    }
    // A moment as a time picker's local "2026-11-09T18:00".
    function pickerValue(ms) {
      const t = new Date(ms);
      const pad = (n) => String(n).padStart(2, '0');
      return t.getFullYear() + '-' + pad(t.getMonth() + 1) + '-' + pad(t.getDate()) + 'T' + pad(t.getHours()) + ':' + pad(t.getMinutes());
    }
    async function bufferRequest(payload) {
      const token = await ownerToken();
      if (!token) throw new Error('You\u2019re signed out. Log in again.');
      const res = await fetch('/.netlify/functions/buffer', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ hints: bufferHints() }, payload)),
      });
      const data = await res.json().catch(() => ({}));
      keepBufferHints(data);
      if (!res.ok || !data.ok) throw new Error(data.error || 'Buffer didn\u2019t answer (' + res.status + ')');
      return data;
    }
    // Edit the words, move (a new time, quick +1 hour / day / week) and
    // Delete (tap twice), inside an opened post.
    function wireSchedActions(li, post, at) {
      const moveBox = li.querySelector('.x-sched-move');
      const picker = moveBox.querySelector('input');
      const words = moveBox.querySelector('textarea');
      const count = moveBox.querySelector('.x-sched-edit-count');
      const showCount = () => {
        const len = window.FactsKit.xPostLength(words.value.trim());
        count.textContent = len + ' / 280 characters';
        count.classList.toggle('is-over', len > 280);
      };
      words.addEventListener('input', showCount);
      const note = li.querySelector('.x-sched-act-note');
      const moveBtn = li.querySelector('[data-act="move"]');
      const delBtn = li.querySelector('[data-act="delete"]');
      const goBtn = li.querySelector('[data-act="move-go"]');
      const say = (text, bad) => { note.hidden = !text; note.textContent = text || ''; note.classList.toggle('is-error', !!bad); };
      const busy = (on) => li.querySelectorAll('button').forEach((b) => { b.disabled = on; });
      // The post's own time (or an hour from now, for one already past).
      const base = () => Math.max(at ? Date.parse(at) : 0, Date.now() + 3600000);
      moveBtn.addEventListener('click', () => {
        moveBox.hidden = !moveBox.hidden;
        say('');
        if (!moveBox.hidden) {
          picker.min = pickerValue(Date.now() + 120000);
          if (!picker.value) picker.value = pickerValue(base());
          if (!words.dataset.set) { words.value = post.text || ''; words.dataset.set = '1'; }
          showCount();
          words.focus();
        }
      });
      moveBox.querySelectorAll('[data-shift]').forEach((chip) => chip.addEventListener('click', () => {
        const from = picker.value ? new Date(picker.value).getTime() : base();
        picker.value = pickerValue(from + Number(chip.getAttribute('data-shift')) * 60000);
      }));
      li.querySelector('[data-act="move-cancel"]').addEventListener('click', () => { moveBox.hidden = true; picker.value = ''; delete words.dataset.set; say(''); });
      // The words as edited here (left alone when they haven't changed),
      // sent on one of the usual ways: the next queue slot, now (about
      // ten minutes off, as Buffer needs a moment), or a chosen time.
      async function save(mode, when) {
        const edited = words.value.trim();
        const changed = edited !== String(post.text || '').trim();
        if (changed && !edited && !post.image) { say('A post needs some words.', true); words.focus(); return; }
        if (changed && window.FactsKit.xPostLength(edited) > 280) { say('That is over 280 characters. Shorten it first.', true); words.focus(); return; }
        busy(true);
        say('Saving\u2026');
        try {
          // The text and card go with it: Buffer wants the whole post again.
          const done = await bufferRequest(Object.assign({ action: 'move', id: post.id, mode, dueAt: when ? when.toISOString() : null, text: post.text || '', imageUrl: post.image || '' }, changed ? { newText: edited } : {}));
          const where = mode === 'queue'
            ? 'Added to your Buffer queue' + (done.dueAt ? ', for ' + whenText(done.dueAt) : '')
            : mode === 'now' ? 'Goes out at about ' + clockText(done.dueAt || when.toISOString())
            : 'Scheduled for ' + whenText(done.dueAt || when.toISOString());
          say(where + (changed ? ', with the new words.' : '.') +
            (done.imageLost ? ' Buffer dropped the card image: add it back in Buffer.' : '') +
            (done.replyLost ? ' Its reply (the link) may not have moved with it: check it in Buffer.' : '') +
            (done.oldLeft ? ' The old copy couldn\u2019t be removed: delete it here.' : ''), !!done.imageLost || !!done.replyLost || !!done.oldLeft);
          li.classList.add('is-changed');
          setTimeout(reloadScheduled, done.imageLost || done.replyLost || done.oldLeft ? 6000 : 1500);
        } catch (err) {
          busy(false);
          say('Not saved: ' + err.message, true);
        }
      }
      goBtn.addEventListener('click', () => {
        const when = picker.value ? new Date(picker.value) : null;
        if (!when || isNaN(when)) { picker.focus(); return; }
        if (when.getTime() < Date.now() + 60000) { say('That time has passed. Pick a time in the future.', true); return; }
        save('schedule', when);
      });
      li.querySelector('[data-act="send-queue"]').addEventListener('click', () => save('queue', null));
      li.querySelector('[data-act="send-now"]').addEventListener('click', () => save('now', soonTime()));
      delBtn.addEventListener('click', async () => {
        if (!confirmByTap(delBtn, 'Tap again to delete')) return;
        busy(true);
        say('Deleting\u2026');
        try {
          await bufferRequest({ action: 'delete', id: post.id });
          li.classList.add('is-removed');
          setTimeout(reloadScheduled, 700);
        } catch (err) {
          busy(false);
          say('Not deleted: ' + err.message, true);
        }
      });
    }
    function renderScheduled(data) {
      const stats = $x('x-sched-stats');
      const body = $x('x-sched-body');
      const up = data.upcoming || [];
      const failed = data.failed || [];
      const sent = data.sent || [];
      const next = up.find((p) => p.dueAt);
      const last = up.slice().reverse().find((p) => p.dueAt);
      const stat = (big, small, cls) => '<div class="x-sched-stat' + (cls ? ' ' + cls : '') + '"><strong>' + big + '</strong><span>' + small + '</span></div>';
      stats.innerHTML = up.length
        ? stat(String(up.length), up.length === 1 ? 'post scheduled' : 'posts scheduled') +
          (next ? stat('<span class="x-sched-rel" data-at="' + escX(next.dueAt) + '" data-bare="1">' + escX(relText(next.dueAt).replace(/^in /, '')) + '</span>', 'until the next, ' + escX(dayName(next.dueAt).toLowerCase() === 'today' ? 'today' : dateText(next.dueAt)) + ' at ' + escX(clockText(next.dueAt))) : '') +
          (last && up.length > 1 ? stat(escX(dayName(last.dueAt) === 'Today' || dayName(last.dueAt) === 'Tomorrow' ? dayName(last.dueAt) : dateText(last.dueAt)), 'last one goes out, ' + escX(clockText(last.dueAt))) : '')
        : '<p class="x-sched-msg">Nothing scheduled right now. Posts you queue or schedule in Buffer show up here.</p>';
      if (failed.length) stats.insertAdjacentHTML('beforeend', stat(String(failed.length), 'didn\u2019t go out', 'x-sched-stat--failed'));
      $x('x-view-sched-sub').textContent = (up.length ? up.length + (up.length === 1 ? ' post' : ' posts') + ' waiting to go out' : 'Nothing scheduled') +
        (failed.length ? ', ' + failed.length + ' didn\u2019t go out' : '');
      body.innerHTML = '';
      if (failed.length) {
        const box = document.createElement('div');
        box.className = 'x-sched-group x-sched-group--failed';
        box.innerHTML = '<h4 class="x-sched-day"><span>Didn\u2019t go out</span><small>Open one to edit its words or pick a new time</small></h4><ol class="x-sched-items"></ol>';
        failed.forEach((p) => box.lastChild.appendChild(schedItem(p, { kind: 'failed' })));
        body.appendChild(box);
      }
      // Upcoming, a group per day.
      let group = null;
      let groupKey = '';
      up.forEach((p) => {
        const key = p.dueAt ? dayKey(new Date(p.dueAt)) : 'none';
        if (key !== groupKey) {
          groupKey = key;
          const count = up.filter((q) => (q.dueAt ? dayKey(new Date(q.dueAt)) : 'none') === key).length;
          group = document.createElement('div');
          group.className = 'x-sched-group';
          group.innerHTML = '<h4 class="x-sched-day"><span></span><small></small></h4><ol class="x-sched-items"></ol>';
          group.querySelector('.x-sched-day span').textContent = p.dueAt ? dayName(p.dueAt) : 'No time yet';
          group.querySelector('.x-sched-day small').textContent = (p.dueAt ? new Date(p.dueAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + ' \u00b7 ' : '') + count + (count === 1 ? ' post' : ' posts');
          body.appendChild(group);
        }
        group.lastChild.appendChild(schedItem(p, { kind: 'upcoming', next: p === next }));
      });
      if (sent.length) {
        const box = document.createElement('details');
        box.className = 'x-sched-group x-sched-group--sent';
        box.innerHTML = '<summary class="x-sched-day"><span>Recently sent</span><small>The last ' + sent.length + '</small></summary><ol class="x-sched-items"></ol>';
        sent.forEach((p) => box.lastChild.appendChild(schedItem(p, { kind: 'sent' })));
        body.appendChild(box);
      }
      const stamp = document.createElement('p');
      stamp.className = 'x-sched-stamp';
      stamp.textContent = 'From Buffer at ' + clockText(data.at || new Date().toISOString()) + '. Tap a post to read it in full, move it or delete it.';
      body.appendChild(stamp);
    }
    let schedLoading = false;
    // When the list last came from Buffer. Opening the X posts tab again
    // within five minutes shows the list already here instead of asking
    // Buffer again (it allows only so many requests a day). Refresh, and
    // anything that changes the list (a send, a move, a delete), always asks.
    let schedLoadedAt = 0;
    const SCHED_FRESH_MS = 5 * 60 * 1000;
    function reloadScheduled() { return loadScheduled(true); }
    async function loadScheduled(force) {
      if (schedLoading) return;
      if (force !== true && schedLoadedAt && Date.now() - schedLoadedAt < SCHED_FRESH_MS) return;
      schedLoading = true;
      const stats = $x('x-sched-stats');
      const btn = $x('x-sched-refresh');
      btn.classList.add('is-loading');
      if (!stats.querySelector('.x-sched-stat')) stats.innerHTML = '<p class="x-sched-msg">Checking Buffer\u2026</p>';
      try {
        renderScheduled(await bufferRequest({ action: 'list' }));
        schedLoadedAt = Date.now();
      } catch (err) {
        stats.innerHTML = '<p class="x-sched-msg x-sched-msg--error"></p>';
        stats.firstChild.textContent = 'Couldn\u2019t load the list from Buffer: ' + err.message;
      }
      btn.classList.remove('is-loading');
      schedLoading = false;
    }
    $x('x-sched-refresh').addEventListener('click', reloadScheduled);
    // Keeps "in 2h 15m" current while the page is open.
    setInterval(() => {
      document.querySelectorAll('#x-sched .x-sched-rel[data-at]').forEach((el) => {
        const t = relText(el.getAttribute('data-at'));
        el.textContent = el.hasAttribute('data-bare') ? t.replace(/^in /, '') : t;
      });
    }, 60000);

    // --- Drafts to review: written each morning (x-drafts-background on
    // Netlify) from the site's data and, with an Anthropic key, researched
    // by Claude. Each can be queued or scheduled in Buffer, finished in the
    // composer, or rejected. Nothing goes out without a click here.
    let pollTimer = null;
    async function loadRunNote() {
      const { data } = await client.from('site_content').select('body').eq('id', 'x-drafts-run').maybeSingle();
      let run = null;
      try { run = data && data.body ? JSON.parse(data.body) : null; } catch (e) { run = null; }
      if (!run) return '';
      const made = run.site + run.researched;
      return 'Last made ' + whenText(run.at) + ': ' + (made ? (run.site ? run.site + ' from your data' : '') + (run.site && run.researched ? ', ' : '') + (run.researched ? run.researched + ' researched by Claude' : '') : 'nothing new') + '.' +
        (run.notes && run.notes.length ? ' ' + run.notes.join(' ') : '');
    }
    // Only the newest load draws: one begun before a draft was sent must
    // not put that draft back when it finishes late.
    let draftsLoad = 0;
    async function loadDrafts() {
      const load = ++draftsLoad;
      const list = $x('x-drafts-list');
      const status = $x('x-drafts-status');
      // (Reply ideas live in the same table, with a view of their own.)
      const { data, error } = await client.from('x_drafts').select('*').eq('status', 'new').neq('kind', 'Reply').order('created_at', { ascending: false }).limit(30);
      // Who has been tagged in the last week, so nobody is tagged daily.
      try {
        const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
        const sent = await client.from('x_drafts').select('text,decided_at').in('status', ['queued', 'scheduled', 'posted']).gte('decided_at', weekAgo).limit(100);
        recentTags = {};
        (sent.data || []).forEach((r) => window.FactsKit.xTagged(r.text).forEach((h) => {
          const days = Math.max(0, Math.floor((Date.now() - Date.parse(r.decided_at)) / 86400000));
          const k = h.toLowerCase();
          if (recentTags[k] == null || days < recentTags[k]) recentTags[k] = days;
        }));
      } catch (e) { recentTags = {}; }
      if (error) {
        list.innerHTML = '';
        status.textContent = /x_drafts|relation|schema cache/i.test(error.message)
          ? 'Drafts aren\u2019t switched on yet: run supabase-schema-update-35.sql in the Supabase SQL editor.'
          : 'Couldn\u2019t load drafts: ' + error.message;
        return;
      }
      const note = await loadRunNote().catch(() => '');
      await accountsLoaded;
      if (load !== draftsLoad) return;
      status.textContent = (data.length ? data.length + ' draft' + (data.length === 1 ? '' : 's') + ' waiting. ' : 'No drafts waiting. ') + note;
      $x('x-view-drafts-sub').textContent = data.length ? data.length + (data.length === 1 ? ' draft' : ' drafts') + ' waiting for you' : 'None waiting';
      // Nothing to review when the page opens: open on the composer
      // instead. Only then: the view never changes by itself later (when
      // the last draft is sent, say).
      if (!xViewPicked && !xViewOpened && !data.length) showXView('compose');
      xViewOpened = true;
      list.innerHTML = '';
      data.forEach((d) => {
        if (d.card && d.card.layout === 'news') { list.appendChild(newsDraftItem(d)); return; }
        const item = draftItem(d);
        draftPhotos[d.id].listed = item;
        list.appendChild(item);
      });
    }
    // Is the list still what is waiting? If a draft was sent or rejected
    // since (here, or on the phone), or new ones arrived, list them again.
    async function checkDrafts() {
      const { data, error } = await client.from('x_drafts').select('id').eq('status', 'new').neq('kind', 'Reply').order('created_at', { ascending: false }).limit(30);
      if (error || !data) return;
      const shown = Array.from($x('x-drafts-list').children).map((el) => el.getAttribute('data-draft-id')).sort().join(',');
      if (data.map((r) => String(r.id)).sort().join(',') !== shown) loadDrafts();
    }
    xDraftsLoader = () => { loadDrafts(); loadScheduled(); loadClaudeChat(); loadReplies(); askLoad(); };

    // --- Reply ideas: news stories from the morning brief about products
    // on the site, each with a reply made from the site's own figures
    // (x-drafts-submit.js). Nothing is sent from here: a button opens X
    // with the reply written under the source's post (or copied, with X
    // open on that account's posts to find it), and the owner posts it.
    // An idea lasts a day and a half: a reply to old news is no use.
    const REPLY_STANDING = 'Each morning: news stories about products on the site, each with a reply made from your own figures. Nothing is sent from here: you post each reply yourself on X.';
    function showReplyCount() {
      const n = document.querySelectorAll('#x-replies-list > .x-reply:not(.is-done)').length;
      $x('x-view-replies-sub').textContent = n ? n + (n === 1 ? ' reply' : ' replies') + ' ready' : 'None waiting';
      $x('x-replies-status').textContent = (n ? '' : 'No reply ideas waiting. ') + REPLY_STANDING;
    }
    let repliesLoad = 0;
    async function loadReplies() {
      const load = ++repliesLoad;
      const since = new Date(Date.now() - 36 * 3600000).toISOString();
      const { data, error } = await client.from('x_drafts').select('*').eq('status', 'new').eq('kind', 'Reply').gte('created_at', since).order('created_at', { ascending: false }).limit(20);
      if (load !== repliesLoad) return;
      if (error) { $x('x-replies-status').textContent = 'Couldn\u2019t load the reply ideas: ' + error.message; return; }
      const list = $x('x-replies-list');
      list.innerHTML = '';
      (data || []).filter((d) => d.card && d.card.reply && d.card.reply.handle).forEach((d) => list.appendChild(replyItem(d)));
      showReplyCount();
    }
    function replyItem(d) {
      const r = d.card.reply;
      const item = document.createElement('article');
      item.className = 'x-draft x-reply';
      item.setAttribute('data-draft-id', d.id);
      item.innerHTML =
        '<div class="x-draft-meta"><span class="x-idea-kind"></span><span class="x-draft-date"></span></div>' +
        '<p class="x-reply-story"><span class="x-reply-lead">Their story:</span> <a target="_blank" rel="noopener"></a></p>' +
        '<textarea class="x-draft-text" rows="3" aria-label="Your reply"></textarea>' +
        '<p class="admin-hint x-count x-draft-count"></p>' +
        '<div class="x-actions x-draft-actions">' +
          '<button type="button" class="admin-btn admin-btn--primary" data-act="reply"></button>' +
          '<button type="button" class="admin-btn" data-act="copy">Copy reply</button>' +
          '<button type="button" class="admin-btn admin-btn--ghost" data-act="dismiss">Dismiss</button>' +
        '</div>' +
        '<p class="admin-hint x-draft-note"></p>';
      item.querySelector('.x-idea-kind').textContent = 'Reply to ' + (r.name || '@' + r.handle) + ' \u00b7 @' + r.handle;
      item.querySelector('.x-draft-date').textContent = 'Found ' + whenText(d.created_at);
      const story = item.querySelector('.x-reply-story a');
      story.textContent = r.headline || 'The story';
      if (/^https:\/\//i.test(String(r.article_url || ''))) story.href = r.article_url;
      const text = item.querySelector('textarea');
      text.value = d.text || '';
      const count = item.querySelector('.x-draft-count');
      const note = item.querySelector('.x-draft-note');
      const showCount = () => {
        const len = window.FactsKit.xPostLength(text.value.trim());
        count.textContent = len + ' / 280 characters';
        count.classList.toggle('is-over', len > 280);
      };
      text.addEventListener('input', showCount);
      showCount();
      const target = () => window.FactsKit.xReplyTarget({ text: text.value.trim(), post_url: r.post_url, handle: r.handle, family: r.family });
      const replyBtn = item.querySelector('[data-act="reply"]');
      replyBtn.textContent = target().known ? 'Reply on X' : 'Copy and find their post on X';
      const copy = () => (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text.value.trim()).then(() => true, () => false) : Promise.resolve(false));
      const say = (words, bad) => { note.textContent = words; note.classList.toggle('x-card-note', !!bad); };
      replyBtn.addEventListener('click', async () => {
        const words = text.value.trim();
        if (!words) { say('The reply is empty.', true); return; }
        if (window.FactsKit.xPostLength(words) > 280) { say('It is over X\u2019s 280 characters: shorten it a little.', true); return; }
        const where = target();
        // Opened first, while the click still counts as one (a browser
        // blocks a window opened after waiting on something else).
        // Copied too (begun before X takes the screen, so it isn't refused).
        const copying = copy();
        window.open(where.url, '_blank', 'noopener');
        const copied = await copying;
        say(where.known
          ? 'X is open with your reply written under their post: press Reply there.' + (copied ? ' (It is copied too, in case X opens without it.)' : '')
          : (copied ? 'Reply copied. ' : '') + 'X is open on @' + r.handle + '\u2019s latest posts about the ' + (r.family || 'product') + ': open the story\u2019s post and paste your reply under it.' + (copied ? '' : ' (Use Copy reply first.)'));
        item.classList.add('is-done');
        showReplyCount();
        await markDraft(d.id, { status: 'replied', text: words });
      });
      const copyBtn = item.querySelector('[data-act="copy"]');
      copyBtn.addEventListener('click', async () => {
        const ok = await copy();
        copyBtn.textContent = ok ? 'Copied' : 'Couldn\u2019t copy';
        setTimeout(() => { copyBtn.textContent = 'Copy reply'; }, 1600);
      });
      item.querySelector('[data-act="dismiss"]').addEventListener('click', async () => {
        item.remove();
        showReplyCount();
        await markDraft(d.id, { status: 'rejected' });
      });
      return item;
    }

    // A story from the morning brief, to share as an article post: the
    // headline, a line of context and the credit, with the article's
    // link in the post and the news card (the article's photo beside the
    // headline). The photo is fetched once per article, however often
    // the list is drawn.
    const newsPhotos = {};
    function newsPhoto(link) {
      if (!newsPhotos[link]) {
        newsPhotos[link] = (async () => {
          const info = await articleInfo({ url: link });
          if (!info.image) throw new Error('the article offers no photo');
          const got = await articleInfo({ image: info.image });
          const photo = await smallerPhoto('data:' + got.type + ';base64,' + got.data);
          if (photo.width < 300 || photo.height < 200) throw new Error('its photo is too small');
          window.FactsKit.setCardPhoto(info.image, photo.src);
          return { key: info.image, src: photo.src };
        })();
      }
      return newsPhotos[link];
    }
    function newsDraftItem(d) {
      const card = d.card || {};
      const link = d.link || '';
      const label = card.label || 'In the news';
      const fields = { layout: 'news', photoKey: '', headline: card.headline || '', line: card.line || '', title: '', icon: 'auto', source: card.source || '', style: card.style || 'auto' };
      const item = document.createElement('article');
      item.className = 'x-draft x-draft--news';
      item.setAttribute('data-draft-id', d.id);
      const meta = document.createElement('div');
      meta.className = 'x-draft-meta';
      meta.innerHTML = '<span class="x-idea-kind"></span><span class="x-draft-origin is-claude"></span><span class="x-draft-date"></span>';
      meta.children[0].textContent = d.kind || 'In the news';
      meta.children[1].textContent = 'From your morning brief';
      meta.children[2].textContent = whenText(d.created_at);
      const body = document.createElement('div');
      body.className = 'x-draft-body';
      const img = document.createElement('img');
      img.className = 'x-draft-card';
      img.alt = 'The card for this post';
      const main = document.createElement('div');
      main.className = 'x-draft-main';
      // What is in this box is exactly what is sent: the words, then the
      // article's own link.
      const text = document.createElement('textarea');
      text.className = 'x-draft-text';
      text.rows = 9;
      text.value = window.FactsKit.xPostText(d.text, { products: cachedProducts, link });
      text.setAttribute('aria-label', 'The post as it will go out');
      main.appendChild(text);
      const count = document.createElement('p');
      count.className = 'admin-hint x-count x-draft-count';
      const showCount = () => {
        const len = window.FactsKit.xPostLength(text.value.trim());
        count.textContent = len + ' / 280 characters';
        count.classList.toggle('is-over', len > 280);
      };
      text.addEventListener('input', showCount);
      showCount();
      main.appendChild(count);
      // The story itself, to read before it is shared.
      const src = document.createElement('p');
      src.className = 'x-draft-sources';
      src.appendChild(document.createTextNode('Read it first: '));
      const a = document.createElement('a');
      a.href = link;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = (card.line || 'the article') + (card.source ? ' (' + String(card.source).replace(/^source:\s*/i, '') + ')' : '');
      src.appendChild(a);
      main.appendChild(src);
      const photoNote = document.createElement('p');
      photoNote.className = 'admin-hint x-draft-photo-note';
      photoNote.textContent = 'Fetching the article\u2019s photo for the card\u2026';
      main.appendChild(photoNote);
      const wordsOnly = () => window.FactsKit.xUntag(window.FactsKit.xWithoutLead(link ? text.value.split(link).join('') : text.value), cachedProducts).trim();
      const actions = document.createElement('div');
      actions.className = 'x-actions x-draft-actions';
      const btn = (labelText, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'admin-btn' + (cls ? ' ' + cls : ''); b.textContent = labelText; actions.appendChild(b); return b; };
      const queueBtn = btn('Add to Buffer queue', 'admin-btn--primary');
      const nowBtn = btn('Post now on Buffer');
      const schedBtn = btn('Schedule\u2026');
      const editBtn = btn('Edit in composer');
      const rejectBtn = btn('Reject', 'admin-btn--ghost');
      [queueBtn, nowBtn, schedBtn].forEach((b) => b.classList.add('x-draft-send'));
      main.appendChild(actions);
      const when = document.createElement('div');
      when.className = 'x-buffer-when';
      when.hidden = true;
      when.innerHTML = '<input type="datetime-local" aria-label="When to post"> <button type="button" class="admin-btn admin-btn--primary">Schedule</button> <span class="admin-hint x-buffer-when-note" aria-live="polite"></span>';
      main.appendChild(when);
      const note = document.createElement('p');
      note.className = 'admin-hint x-draft-note';
      main.appendChild(note);
      body.appendChild(img);
      body.appendChild(main);
      item.appendChild(meta);
      item.appendChild(body);

      // The card: words alone at once, then with the photo when it comes.
      const draw = () => window.FactsKit.xCardPreview(d.text, label, fields).then((p) => { img.src = p.url; }).catch(() => { img.hidden = true; });
      draw();
      let photo = null;
      const photoDone = newsPhoto(link).then((got) => {
        photo = got;
        fields.photoKey = got.key;
        photoNote.textContent = 'The card has the article\u2019s photo.';
        return draw();
      }).catch((err) => {
        photoNote.textContent = 'No photo on the card (' + (err.blocked ? 'the site turns away automated readers' : err.message) + '). To add one, press Edit in composer and paste it in.';
      });

      const busy = (on) => { [queueBtn, nowBtn, schedBtn, editBtn, rejectBtn].forEach((b) => { b.disabled = on; }); };
      async function send(mode, dueAt) {
        busy(true);
        note.classList.remove('x-card-note');
        note.textContent = 'Sending to Buffer\u2026';
        try {
          const postBody = text.value.trim();
          const words = wordsOnly();
          if (!postBody) throw new Error('the post is empty');
          if (window.FactsKit.xPostLength(postBody) > 280) throw new Error('it is over X\u2019s 280 characters: shorten it a little');
          await photoDone;
          const imageUrl = await cardImageUrl(words, label, fields);
          const sent = await sendToBuffer({ text: postBody, imageUrl, reply: '' }, mode, dueAt);
          await markDraft(d.id, { status: mode === 'schedule' ? 'scheduled' : 'queued', buffer_post_id: sent.id || null, scheduled_for: sent.dueAt || dueAt || null, text: words });
          item.classList.add('is-done', 'is-sent');
          note.classList.add('x-sent-note');
          note.textContent = '\u2713 ' + (mode === 'schedule' ? 'Scheduled in Buffer for ' + whenText(sent.dueAt || dueAt) + '.' : 'Added to your Buffer queue' + (sent.dueAt ? ', going out ' + whenText(sent.dueAt) : '') + '.');
          setTimeout(loadDrafts, 2500);
          setTimeout(reloadScheduled, 1500);
        } catch (err) {
          note.classList.add('x-card-note');
          note.textContent = 'Not sent: ' + err.message;
          busy(false);
        }
      }
      queueBtn.addEventListener('click', () => send('queue'));
      const draftWhen = whenRow(when, (at) => send('schedule', at));
      nowBtn.addEventListener('click', () => draftWhen.soon());
      schedBtn.addEventListener('click', () => draftWhen.pick(defaultPickTime()));
      editBtn.addEventListener('click', () => {
        showXView('compose', true);
        // (Not taken if the post already being written was kept.)
        if (!useIdea({ kind: 'News', text: wordsOnly(), link, linkInPost: true, sources: d.sources || [] })) return;
        // Its news card comes with it, photo and all, to change there.
        setNewsCard(true);
        $x('x-card-label').value = label;
        cardLabelOwn = true;
        $x('x-card-headline').value = fields.headline;
        $x('x-card-line').value = fields.line;
        $x('x-card-title').value = '';
        $x('x-card-source').value = fields.source;
        $x('x-card-style').value = fields.style || 'auto';
        if (photo) { cardPhoto = { key: photo.key, src: photo.src }; $x('x-card-photo-on').checked = true; paintCardPhoto(); }
        cardFieldsOwn = true;
        composerDraft = d.id;
        setEditing(true);
        refresh();
        $x('tab-x').scrollIntoView({ block: 'start' });
      });
      rejectBtn.addEventListener('click', async () => {
        busy(true);
        await markDraft(d.id, { status: 'rejected' });
        item.remove();
        loadDrafts();
      });
      return item;
    }

    // Photos added to a draft, by its id, so they stay when the list is
    // drawn again: { photos, show: 'card' (on the card), 'alone' (in its
    // place) or '' (kept, but the draft's own picture goes out) }.
    const draftPhotos = {};
    // Photos the owner sent with the idea (card.photos, their addresses in
    // storage), fetched once each so they can be drawn on the card.
    const savedPhotos = {}; // address -> { photo } once here, or { failed }
    const photosSent = (d) => (d.card && Array.isArray(d.card.photos) ? d.card.photos : []).filter((u) => typeof u === 'string' && u.indexOf(String(window.SUPABASE_URL || '').replace(/\/+$/, '') + '/storage/v1/object/public/product-images/x-photos/') === 0).slice(0, MAX_X_PHOTOS);
    function savedPhoto(url) {
      if (savedPhotos[url]) return savedPhotos[url].wait;
      const kept = savedPhotos[url] = {};
      kept.wait = (async () => {
        const mine = askPhotos.find((p) => p.sent.url === url);
        if (mine) { kept.photo = copyPhoto(mine); return; }
        const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
        if (!res.ok) throw new Error('answered ' + res.status);
        const blob = await res.blob();
        const type = /^image\//.test(blob.type) ? blob.type : 'image/jpeg';
        kept.photo = await makePhoto(new File([blob], url.split('/').pop(), { type }), /-cut[a-z0-9]+\.png$/.test(url));
        kept.photo.sent.url = url;
      })().catch((err) => { delete savedPhotos[url]; console.error('A photo sent with an idea couldn\u2019t be fetched:', err); });
      return kept.wait;
    }
    // Every photo of these drafts, here (or given up on).
    const draftPhotosReady = (drafts) => Promise.all(drafts.flatMap(photosSent).map(savedPhoto));
    function draftItem(d) {
      const card = d.card || {};
      // The kind of post names the card's heading (and so its style)
      // unless the card was given a heading of its own.
      const label = card.label && card.label !== 'Did you know?' ? card.label : d.kind || card.label || 'Did you know?';
      const fields = { headline: card.headline || '', line: card.line || '', title: card.title || '', icon: card.icon || 'auto', source: card.source || '', style: card.style || 'auto' };
      // An anniversary found ahead of its day says which day it is for.
      const postOn = /^\d{4}-\d{2}-\d{2}$/.test(card.post_on || '') ? card.post_on : '';
      const todayIso = new Date().toLocaleDateString('en-CA');
      // The card as drafts are drawn now, whenever this one was written:
      // its headline's numbers as figures, and as little text as will do.
      // It also says whose figure it is: the product the draft links to is
      // its title when it had none, and a bare "5x" takes its word ("5x zoom").
      const linked = cachedProducts.find((p) => p.slug && String(d.link || '').indexOf('/products/' + p.slug + '/') !== -1);
      if (!fields.title && linked) fields.title = window.FactsKit.appleName(linked.name);
      fields.headline = window.FactsKit.figureWithUnit(window.FactsKit.numbersAsFigures(fields.headline), d.text);
      fields.line = window.FactsKit.shortCardLine(fields.line, fields.headline);
      const item = document.createElement('article');
      item.className = 'x-draft';
      item.setAttribute('data-draft-id', d.id);
      const meta = document.createElement('div');
      meta.className = 'x-draft-meta';
      meta.innerHTML = '<span class="x-idea-kind"></span><span class="x-draft-origin"></span><span class="x-draft-date"></span>';
      meta.children[0].textContent = d.kind || 'Post';
      meta.children[1].textContent = d.origin === 'brief' ? 'From your morning brief' : d.origin === 'claude' ? (card.topic ? 'Written by Claude: \u201c' + card.topic + '\u201d' : 'Researched by Claude') : 'From your data';
      meta.children[1].classList.toggle('is-claude', d.origin === 'claude' || d.origin === 'brief');
      meta.children[2].textContent = whenText(d.created_at);
      if (postOn) {
        const forDay = document.createElement('span');
        forDay.className = 'x-draft-for' + (postOn < todayIso ? ' is-past' : '');
        const dayText = new Date(postOn + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
        forDay.textContent = postOn === todayIso ? 'For today' : postOn < todayIso ? 'Was for ' + dayText : 'For ' + dayText;
        meta.appendChild(forDay);
      }
      const body = document.createElement('div');
      body.className = 'x-draft-body';
      const img = document.createElement('img');
      img.className = 'x-draft-card';
      img.alt = 'The card for this post';
      // A draft Claude wrote on request comes with a picture Claude
      // designed for it (card.image, saved by x-ask.js). It goes out in
      // place of the standard card unless the owner switches back.
      const pic = document.createElement('div');
      pic.className = 'x-draft-pic';
      const picNote = document.createElement('p');
      picNote.className = 'admin-hint x-draft-pic-note';
      picNote.hidden = true;
      const picToggle = document.createElement('button');
      picToggle.type = 'button';
      picToggle.className = 'x-chat-toggle x-draft-pic-toggle';
      picToggle.hidden = true;
      pic.appendChild(img);
      pic.appendChild(picNote);
      pic.appendChild(picToggle);
      // The owner's own photos: on the card, or by themselves.
      const own = draftPhotos[d.id] || (draftPhotos[d.id] = { photos: [], show: '' });
      // The ones sent with the idea are on it from the start, on the card.
      const sentPhotos = own.taken ? [] : photosSent(d);
      const takeSent = () => {
        if (own.taken || own.photos.length) return false;
        const here = sentPhotos.map((u) => savedPhotos[u] && savedPhotos[u].photo).filter(Boolean);
        if (!here.length) return false;
        own.taken = true;
        own.photos = here.map((p) => copyPhoto(p));
        own.show = 'card';
        return true;
      };
      if (sentPhotos.length && !(sentPhotos.every((u) => savedPhotos[u] && savedPhotos[u].photo) && takeSent())) {
        draftPhotosReady([d]).then(() => { if (takeSent()) showPicture(); });
      }
      const grid = document.createElement('div');
      grid.className = 'x-photo-preview x-draft-grid';
      pic.insertBefore(grid, img);
      const ownBox = document.createElement('div');
      ownBox.className = 'x-photos x-draft-photos';
      ownBox.innerHTML = '<div class="x-pic-choices" role="group" aria-label="The picture on this post"></div><ul class="x-photos-list"></ul>' +
        '<div class="x-photos-row"><button type="button" class="admin-btn admin-btn--small x-draft-photos-btn"></button><span class="admin-hint"></span><input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/heic,image/heif" multiple hidden></div><p class="form-error"></p>';
      const [ownChoices, ownList, ownRow, ownError] = ownBox.children;
      const [ownBtn, ownHint, ownInput] = ownRow.children;
      pic.appendChild(ownBox);
      let picture = /^https:\/\//.test(card.image || '') ? card.image : '';
      let usePicture = !!picture;
      const main = document.createElement('div');
      main.className = 'x-draft-main';
      // Tells its tile above the composer, when it has one.
      const changed = () => { if (item.post && item.post.onChange) item.post.onChange(); };
      const text = document.createElement('textarea');
      text.className = 'x-draft-text';
      text.rows = 4;
      // The whole post as it will go out: the words alone, with no
      // hashtags and no link.
      // What is in this box is exactly what is sent; the link follows as
      // a reply under it.
      const link = d.link || '';
      // A fact that doesn't say which product it is about gets the name
      // in front (the product is the one its link goes to).
      const about = cachedProducts.find((p) => p.slug && link.indexOf('/products/' + p.slug + '/') !== -1);
      const draftWords = d.kind === 'Did you know?' && d.origin === 'site' && about ? window.FactsKit.factWithContext(d.text, about) : d.text;
      text.value = window.FactsKit.xPostText(window.FactsKit.xFitText(draftWords, { products: cachedProducts }), { products: cachedProducts });
      text.setAttribute('aria-label', 'The post as it will go out');
      main.appendChild(text);
      const count = document.createElement('p');
      count.className = 'admin-hint x-count x-draft-count';
      const showCount = () => {
        const len = window.FactsKit.xPostLength(text.value.trim());
        count.textContent = len + ' / 280 characters';
        count.classList.toggle('is-over', len > 280);
        changed();
      };
      // Accounts this post could credit. The best one starts pressed
      // when it is a source and hasn't been tagged in the last week.
      const tagBox = document.createElement('div');
      tagBox.className = 'x-tag-row';
      const drawTags = tagButtons(tagBox, () => text.value, (t) => { text.value = t; showCount(); },
        () => ({ text: draftWords, sources: d.sources || [], link: /applesunset\.com/i.test(link) ? '' : link }));
      const best = window.FactsKit.xTagSuggestions({ text: draftWords, sources: d.sources || [] })[0];
      if (best && recentTags[best.handle.toLowerCase()] == null) {
        const withTag = window.FactsKit.xAddTag(text.value, best.handle);
        if (window.FactsKit.xPostLength(withTag) <= 280) text.value = withTag;
      }
      text.addEventListener('input', () => { showCount(); drawTags(); });
      showCount();
      main.appendChild(count);
      drawTags();
      main.appendChild(tagBox);
      // The link, as a reply under the post (untick to leave it out).
      const replyWords = window.FactsKit.xLinkReply(link, cachedProducts);
      const replyRow = document.createElement('label');
      replyRow.className = 'checkbox-label x-draft-reply';
      replyRow.innerHTML = '<input type="checkbox" checked> <span><span class="x-reply-lead">Then, as a reply under it:</span> <span class="x-draft-reply-text"></span></span>';
      replyRow.querySelector('.x-draft-reply-text').textContent = replyWords;
      const replyOn = replyRow.querySelector('input');
      replyOn.addEventListener('change', changed);
      if (replyWords) main.appendChild(replyRow);
      // The words alone (no hashtags, no link), for the card and the composer.
      const wordsOnly = () => window.FactsKit.xUntag(window.FactsKit.xWithoutLead(window.FactsKit.xWithoutHashtags(link ? text.value.split(link).join('') : text.value)), cachedProducts).trim();
      const draftReply = () => (replyWords && replyOn.checked ? replyWords : '');
      if (Array.isArray(d.sources) && d.sources.length) {
        const src = document.createElement('p');
        src.className = 'x-draft-sources';
        src.appendChild(document.createTextNode('Sources: '));
        d.sources.forEach((s, i) => {
          const a = document.createElement('a');
          a.href = s.url;
          a.target = '_blank';
          a.rel = 'noopener';
          a.textContent = s.title || s.url;
          if (i) src.appendChild(document.createTextNode(' \u00b7 '));
          src.appendChild(a);
        });
        main.appendChild(src);
      }
      if (card.confidence) {
        const sure = document.createElement('p');
        sure.className = 'x-draft-sources x-draft-confidence';
        sure.textContent = 'Claude\u2019s confidence: ' + card.confidence;
        main.appendChild(sure);
      }
      const actions = document.createElement('div');
      actions.className = 'x-actions x-draft-actions';
      const btn = (labelText, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'admin-btn' + (cls ? ' ' + cls : ''); b.textContent = labelText; actions.appendChild(b); return b; };
      const queueBtn = btn('Add to Buffer queue', 'admin-btn--primary');
      const nowBtn = btn('Post now on Buffer');
      const schedBtn = btn('Schedule\u2026');
      const editBtn = btn('Edit in composer');
      const rejectBtn = btn('Reject', 'admin-btn--ghost');
      [queueBtn, nowBtn, schedBtn].forEach((b) => b.classList.add('x-draft-send'));
      main.appendChild(actions);
      const when = document.createElement('div');
      when.className = 'x-buffer-when';
      when.hidden = true;
      when.innerHTML = '<input type="datetime-local" aria-label="When to post"> <button type="button" class="admin-btn admin-btn--primary">Schedule</button> <span class="admin-hint x-buffer-when-note" aria-live="polite"></span>';
      main.appendChild(when);
      const note = document.createElement('p');
      note.className = 'admin-hint x-draft-note';
      main.appendChild(note);
      body.appendChild(pic);
      body.appendChild(main);
      item.appendChild(meta);
      item.appendChild(body);

      // The picture as it will go out: Claude's, or the standard card
      // drawn here.
      const showsPicture = () => usePicture && !own.show;
      const cardNow = () => (own.show === 'card' ? withPhotos(fields, own.photos) : fields);
      let drawn = 0;
      const drawCard = () => {
        const mine = ++drawn;
        const still = () => mine === drawn && !showsPicture() && own.show !== 'alone';
        return window.FactsKit.xCardPreview(draftWords, label, cardNow()).then((p) => { if (still()) { img.hidden = false; img.src = p.url; changed(); } }).catch(() => { if (still()) { img.hidden = true; changed(); } });
      };
      // The photos, and a button for each picture this post could have.
      function paintPhotos() {
        const n = own.photos.length;
        photoThumbs(ownList, own.photos, (photos, change) => {
          own.photos = photos;
          if (!own.photos.length) own.show = '';
          ownError.textContent = '';
          showPicture();
          keepPhotos();
          photoEdited(change);
          draftPhotosChanged(d.id, item);
        });
        photoGrid(grid, own.show === 'alone' ? own.photos : []);
        ownBtn.textContent = morePhotosText(n, 'Add photos to the card');
        ownBtn.disabled = n >= MAX_X_PHOTOS;
        ownHint.textContent = n ? '' : 'Up to ' + MAX_X_PHOTOS + ' of your own.';
        ownChoices.hidden = !n;
        ownChoices.innerHTML = '';
        const choice = (text, on, pick) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'x-pic-choice' + (on ? ' is-on' : '');
          b.setAttribute('aria-pressed', on ? 'true' : 'false');
          b.textContent = text;
          b.addEventListener('click', () => { pick(); showPicture(); });
          ownChoices.appendChild(b);
        };
        if (!n) return;
        choice('Photo card', own.show === 'card', () => { own.show = 'card'; });
        choice('Photos only', own.show === 'alone', () => { own.show = 'alone'; });
        if (picture) choice('Claude\u2019s picture', showsPicture(), () => { own.show = ''; usePicture = true; });
        choice('Standard card', !own.show && !usePicture, () => { own.show = ''; usePicture = false; });
      }
      ownBtn.addEventListener('click', () => ownInput.click());
      ownInput.addEventListener('change', async () => {
        const files = Array.from(ownInput.files || []);
        // Emptied, so picking the same photo again still counts as a change.
        ownInput.value = '';
        if (!files.length) return;
        ownBtn.disabled = true;
        ownBtn.textContent = 'Adding\u2026';
        const first = !own.photos.length;
        const problem = await takePhotos(own.photos, files);
        if (first && own.photos.length) own.show = 'card';
        ownError.textContent = problem;
        showPicture();
        keepPhotos();
        draftPhotosChanged(d.id, item);
      });
      // The draft remembers its photos, as changed, for another day.
      let keepTimer = null;
      function keepPhotos() {
        own.taken = true;
        clearTimeout(keepTimer);
        keepTimer = setTimeout(async () => {
          try {
            const photos = await photoUrls(own.photos);
            const { data } = await client.from('x_drafts').select('card').eq('id', d.id).maybeSingle();
            const { error } = await client.from('x_drafts').update({ card: Object.assign({}, (data && data.card) || card, { photos }) }).eq('id', d.id);
            if (error) throw error;
            card.photos = photos;
          } catch (err) { console.error('The draft\u2019s photos were not kept:', err); }
        }, 1500);
      }
      function showPicture() {
        img.onerror = null;
        paintPhotos();
        if (own.show === 'alone') {
          drawn++;
          img.hidden = true;
        } else if (showsPicture()) {
          drawn++;
          // (If Claude's picture won't load, the standard card stands in.)
          img.onerror = () => { img.onerror = null; usePicture = false; showPicture(); };
          img.hidden = false;
          img.alt = card.image_alt || 'The picture Claude designed for this post';
          img.src = picture;
        } else {
          img.alt = 'The card for this post';
          drawCard();
        }
        picToggle.hidden = !picture || own.photos.length > 0;
        picToggle.textContent = usePicture ? 'Use the standard card instead' : 'Use Claude\u2019s picture';
        picNote.hidden = !(card.image_pending && !picture) || !!own.show;
        picNote.textContent = 'Claude is designing a picture for this one\u2026 The standard card is shown until it arrives.';
        changed();
      }
      picToggle.addEventListener('click', () => { usePicture = !usePicture; showPicture(); });
      // Claude's picture arrived (or was replaced) after the draft was drawn.
      item.setPicture = (url, alt, drawing) => {
        if (drawing) card.art = drawing;
        if (!/^https:\/\//.test(url || '') || url === picture) return;
        picture = url;
        card.image_alt = alt || card.image_alt || '';
        usePicture = true;
        showPicture();
      };
      item.pictureDone = () => { card.image_pending = false; picNote.hidden = true; };
      showPicture();

      // This post for the composer (see openDraft) and its tile.
      item.post = {
        onChange: null,
        text: () => text.value,
        setText: (t) => { text.value = t; showCount(); drawTags(); },
        claudePic: () => picture,
        picture: () => (img.hidden ? '' : img.getAttribute('src') || ''),
        // Its photos, as changed in the composer or beside the idea.
        setPhotos: (photos, show) => {
          const was = own.photos;
          own.photos = photos.map((p) => copyPhoto(p));
          was.forEach(forgetPhoto);
          own.show = !own.photos.length ? '' : show || own.show;
          showPicture();
          keepPhotos();
          if (composerItem === item) draftPhotosChanged(d.id, item);
        },
        repaint: () => showPicture(),
        // New words on Claude's picture (see saveArt): the picture with
        // them on, and the words, to change again another day.
        tookWords: (words, url) => { card.words = words; card.image = url; item.setPicture(url); },
        saveWords: async (words, url) => {
          item.post.tookWords(words, url);
          const { error } = await client.from('x_drafts').update({ card: Object.assign({}, card) }).eq('id', d.id);
          if (error) console.error('Could not keep the picture\u2019s new words:', error);
        },
        draft: () => ({ id: d.id, art: card.art || '', words: card.words || null, text: text.value, label, fields, link, reply: !!draftReply(), sources: Array.isArray(d.sources) ? d.sources : [], picture, usePicture: showsPicture(), photos: own.show ? own.photos : [], show: own.show }),
      };

      const busy = (on) => { [queueBtn, nowBtn, schedBtn, editBtn, rejectBtn].forEach((b) => { b.disabled = on; }); };
      async function send(mode, dueAt) {
        busy(true);
        note.classList.remove('x-card-note');
        note.textContent = 'Sending to Buffer\u2026';
        try {
          const postBody = text.value.trim();
          const words = wordsOnly();
          if (!postBody) throw new Error('the post is empty');
          if (window.FactsKit.xPostLength(postBody) > 280) throw new Error('it is over X\u2019s 280 characters: shorten it a little');
          const imageUrls = own.show === 'alone' ? await photoUrls(own.photos, true) : [];
          const imageUrl = imageUrls.length ? '' : showsPicture() ? picture : await cardImageUrl(words, label, cardNow());
          const sent = await sendToBuffer({ text: postBody, imageUrl, imageUrls, reply: draftReply() }, mode, dueAt);
          await markDraft(d.id, { status: mode === 'schedule' ? 'scheduled' : 'queued', buffer_post_id: sent.id || null, scheduled_for: sent.dueAt || dueAt || null, text: words });
          item.classList.add('is-done', 'is-sent');
          note.classList.add('x-sent-note');
          note.textContent = '\u2713 ' + (mode === 'schedule' ? 'Scheduled in Buffer for ' + whenText(sent.dueAt || dueAt) + '.' : 'Added to your Buffer queue' + (sent.dueAt ? ', going out ' + whenText(sent.dueAt) : '') + '.') + replyNote(sent);
          setTimeout(loadDrafts, 2500);
          setTimeout(reloadScheduled, 1500);
          return sent;
        } catch (err) {
          note.classList.add('x-card-note');
          note.textContent = 'Not sent: ' + err.message;
          busy(false);
          return null;
        }
      }
      queueBtn.addEventListener('click', () => send('queue'));
      // Written for a later day: it should go out then, not in the next
      // free slot, so Schedule is the main button.
      if (postOn && postOn > todayIso) {
        queueBtn.classList.remove('admin-btn--primary');
        schedBtn.classList.add('admin-btn--primary');
        schedBtn.textContent = 'Schedule for ' + new Date(postOn + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + '\u2026';
      }
      const draftWhen = whenRow(when, (at) => send('schedule', at));
      nowBtn.addEventListener('click', () => draftWhen.soon());
      // A draft written for a day still to come opens on that day, at
      // nine in the morning.
      schedBtn.addEventListener('click', () => draftWhen.pick(postOn && postOn > todayIso ? postOn + 'T09:00' : defaultPickTime()));
      editBtn.addEventListener('click', () => {
        // (The post already being written is only replaced once agreed.)
        if (!composerItem && $x('x-text').value.trim() && !sentThisPost && !window.confirm('Replace the post you are writing with this one?')) return;
        showXView('compose', true);
        openDraft(item, true);
        $x('tab-x').scrollIntoView({ block: 'start' });
      });
      rejectBtn.addEventListener('click', async () => {
        busy(true);
        await markDraft(d.id, { status: 'rejected' });
        item.remove();
        loadDrafts();
      });
      return item;
    }

    $x('x-drafts-make').addEventListener('click', async () => {
      const status = $x('x-drafts-status');
      const token = await ownerToken();
      if (!token) { status.textContent = 'You\u2019re signed out. Log in again.'; return; }
      $x('x-drafts-make').disabled = true;
      status.textContent = 'Making drafts\u2026 They\u2019ll appear here in a minute or two (researched ones take longest).';
      try {
        await fetch('/.netlify/functions/x-drafts-background', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
      } catch (err) {
        status.textContent = 'Couldn\u2019t start the drafts: ' + err.message;
        $x('x-drafts-make').disabled = false;
        return;
      }
      // Check back every 20 seconds for five minutes.
      let tries = 0;
      clearInterval(pollTimer);
      pollTimer = setInterval(() => {
        tries += 1;
        loadDrafts();
        if (tries >= 15) { clearInterval(pollTimer); $x('x-drafts-make').disabled = false; }
      }, 20000);
    });

    refresh();
  })();

  // Starts a rebuild of the live site (the same as Publish changes,
  // without asking first).
  // A note at the foot of the screen, wherever the page is scrolled to,
  // for a change that rebuilds the site (the status line by Publish
  // changes is out of sight lower down the page).
  let toastTimer = null;
  function adminToast(text, ok) {
    let el = document.getElementById('admin-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'admin-toast';
      el.className = 'admin-toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.toggle('is-error', !ok);
    el.classList.add('is-shown');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('is-shown'), ok ? 7000 : 14000);
  }

  // A newer admin goes live while this page is open: a banner says so,
  // and this older copy can't save (its out-of-date code could undo a
  // fix). Checked when the tab comes back into view, every few minutes,
  // and before each save.
  const VERSIONED = ['admin.js', 'facts-kit.js'];
  const versionIn = (text, name) => {
    const m = new RegExp('/' + name.replace('.', '\\.') + '\\?v=([\\w-]+)').exec(text || '');
    return m ? m[1] : '';
  };
  const pageScripts = Array.from(document.scripts).map((el) => el.getAttribute('src') || '').join(' ');
  const loadedVersions = VERSIONED.map((name) => versionIn(pageScripts, name));
  let adminOutdated = false;
  let versionCheckedAt = 0;
  function showOutdatedBanner() {
    if (document.getElementById('admin-outdated')) return;
    const bar = document.createElement('div');
    bar.id = 'admin-outdated';
    bar.className = 'admin-outdated';
    bar.setAttribute('role', 'alert');
    bar.innerHTML = '<span><strong>New version, please reload.</strong> The admin was updated while this page was open. Reload before saving.</span>';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'admin-btn admin-btn--small';
    btn.textContent = 'Reload';
    btn.addEventListener('click', () => window.location.reload());
    bar.appendChild(btn);
    document.body.prepend(bar);
  }
  // True if a newer admin is live. A failed check (offline) lets saves on.
  async function adminIsOutdated() {
    if (adminOutdated) return true;
    if (loadedVersions.some((v) => !v || v === 'dev')) return false;
    try {
      const res = await fetch('/admin/?check=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return false;
      const html = await res.text();
      versionCheckedAt = Date.now();
      adminOutdated = VERSIONED.some((name, i) => {
        const live = versionIn(html, name);
        return !!live && live !== loadedVersions[i];
      });
    } catch (err) {
      return false;
    }
    if (adminOutdated) showOutdatedBanner();
    return adminOutdated;
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') adminIsOutdated(); });
  window.addEventListener('focus', () => { adminIsOutdated(); });
  setInterval(() => { if (document.visibilityState === 'visible') adminIsOutdated(); }, 5 * 60 * 1000);
  // Every save waits for the check (skipped if one ran in the last 30
  // seconds), then goes ahead, or stops if this page is out of date.
  let submitCleared = null;
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (form === loginForm) return;
    if (submitCleared === form) { submitCleared = null; return; }
    if (!adminOutdated && Date.now() - versionCheckedAt < 30000) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const submitter = e.submitter && e.submitter.form === form ? e.submitter : null;
    adminIsOutdated().then((outdated) => {
      if (outdated) {
        adminToast('Not saved: this admin page is out of date. Reload it, then save again.', false);
        return;
      }
      submitCleared = form;
      if (form.requestSubmit) form.requestSubmit(submitter || undefined);
      else form.dispatchEvent(new Event('submit', { cancelable: true, bubbles: true }));
    });
  }, true);

  async function rebuildSite() {
    const asked = Date.now();
    try {
      const { data } = await client.auth.getSession();
      const token = data && data.session ? data.session.access_token : null;
      if (!token) return { ok: false, error: 'signed out' };
      const res = await fetch('/.netlify/functions/publish', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) return { ok: false, error: body.error || 'status ' + res.status };
      publishAsked = asked;
      publishFailed = '';
      store('admin-publishing', asked);
      refreshPublishBar();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  // After a save that doesn't rebuild the site by itself: when it shows.
  // name: what changed, when its record doesn't carry the date itself.
  function savedForLater(what, name) {
    if (name) noteWaiting(name);
    publishFailed = '';
    refreshPublishBar();
    adminToast(what + ' It goes live when you press Publish at the top, or overnight.', true);
  }

  // The Results tab (public/results.js): the login it asks with, and what
  // its buttons open here.
  function openResults() {
    if (!window.ResultsPage) return;
    window.ResultsPage.open(document.getElementById('results-root'), {
      token: async () => { const { data } = await client.auth.getSession(); return data && data.session ? data.session.access_token : ''; },
      editProduct(slug) { document.querySelector('.admin-tab-btn[data-tab="products"]').click(); editProduct(slug); },
      writePost(topic) { window.AdminX.idea(topic); },
    });
  }

  document.querySelectorAll('.admin-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.admin-tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      // On a phone the tabs are one long row: keep this one in sight.
      const row = btn.parentNode;
      if (row.scrollWidth > row.clientWidth) row.scrollLeft = btn.offsetLeft - row.offsetLeft - (row.clientWidth - btn.offsetWidth) / 2;
      const tab = btn.getAttribute('data-tab');
      // The tab goes in the address (#facts), so a refresh comes back to it.
      // The product being edited (?edit=) stays in the address only while
      // its form is on screen: otherwise a refresh on another tab would
      // reopen that product instead of the tab.
      if (window.history && window.history.replaceState) {
        const params = new URLSearchParams(window.location.search);
        const formView = document.getElementById('product-form-view');
        let search = '';
        if (tab === 'products' && formView && formView.style.display !== 'none') {
          search = editingId ? '?edit=' + encodeURIComponent(editingId) : (params.get('new') ? '?new=1' : '');
        } else if (tab === 'products') {
          search = productsListSearch();
        } else if (tab === 'event' && eventFormView.style.display !== 'none' && (params.get('editEvent') || params.get('newEvent'))) {
          search = params.get('editEvent') ? '?editEvent=' + encodeURIComponent(params.get('editEvent')) : '?newEvent=1';
        } else if (tab === 'gallery' && params.get('editPhoto')) {
          search = '?editPhoto=' + encodeURIComponent(params.get('editPhoto'));
        }
        window.history.replaceState(window.history.state, '', window.location.pathname + search + (tab === 'products' ? '' : '#' + tab));
      }
      document.getElementById('tab-products').style.display = tab === 'products' ? 'block' : 'none';
      document.getElementById('tab-families').style.display = tab === 'families' ? 'block' : 'none';
      document.getElementById('tab-gallery').style.display = tab === 'gallery' ? 'block' : 'none';
      document.getElementById('tab-event').style.display = tab === 'event' ? 'block' : 'none';
      document.getElementById('tab-earnings').style.display = tab === 'earnings' ? 'block' : 'none';
      document.getElementById('tab-facts').style.display = tab === 'facts' ? 'block' : 'none';
      document.getElementById('tab-x').style.display = tab === 'x' ? 'block' : 'none';
      document.getElementById('tab-results').style.display = tab === 'results' ? 'block' : 'none';
      document.getElementById('tab-pagetext').style.display = tab === 'pagetext' ? 'block' : 'none';
      document.getElementById('tab-about').style.display = tab === 'about' ? 'block' : 'none';
      document.getElementById('tab-banner').style.display = tab === 'banner' ? 'block' : 'none';
      if (tab === 'banner') loadBannerAdmin();
      if (tab === 'families') renderFamilyAdminList();
      if (tab === 'gallery' && !galleryLoaded) {
        galleryLoaded = true;
        loadGalleryPhotos();
      }
      if (tab === 'event' && !eventLoaded) {
        eventLoaded = true;
        loadEvents();
      }
      if (tab === 'earnings') loadEarningsAdmin();
      if (tab === 'x' && xDraftsLoader) xDraftsLoader();
      if (tab === 'results') openResults();
      if (tab === 'facts') loadFactRotation();
      if (tab === 'facts' && !factsLoaded) {
        factsLoaded = true;
        loadPublishedFacts();
      }
    });
  });

  const productListView = document.getElementById('product-list-view');
  const productFormView = document.getElementById('product-form-view');

  function showProductList() {
    productListView.style.display = 'block';
    productFormView.style.display = 'none';
  }

  let productFormDirty = false;

  function showProductForm() {
    productListView.style.display = 'none';
    productFormView.style.display = 'block';
    productFormDirty = false;
    window.scrollTo(0, 0);
  }

  // Any change to the product form, so opening another product from the
  // search can ask before throwing unsaved changes away.
  productForm.addEventListener('input', () => { productFormDirty = true; });
  productForm.addEventListener('change', () => { productFormDirty = true; });
  productForm.addEventListener('click', (e) => { if (e.target.closest('button')) productFormDirty = true; });

  async function showDashboard() {
    refreshPublishBar();
    // A chat's product link opened in a new tab: give the product to an
    // admin tab that is already open, and let this one go.
    if (importInAddress() && !importStaysHere() && await handImportToOpenTab(importInAddress())) return;
    loginSection.style.display = 'none';
    dashboard.style.display = 'block';
    await loadProducts();
    loadAbout();
    loadCategoryIcons();
    loadPageContent();
    const params = new URLSearchParams(window.location.search);
    const editId = params.get('edit');
    const editPhotoId = params.get('editPhoto');
    const shareUrl = params.get('share');
    if (importInAddress()) {
      // From a chat's product card: the New product form, filled in.
      productsUrlReady = true;
      showProductList();
      try { importProduct(importInAddress()); } catch (e) { adminToast(e.message, false); }
    } else if (shareUrl && /^https?:\/\//i.test(shareUrl)) {
      // From the "Tweet this" bookmark on an article.
      showProductList();
      if (window.history && window.history.replaceState) window.history.replaceState({}, '', '/admin/#x');
      const shared = { url: shareUrl, title: params.get('title') || '', site: params.get('site') || '', via: params.get('via') || '' };
      // Only a bookmark that sends them (an older one doesn't) settles
      // the summary and picture; otherwise they are looked up.
      if (params.has('desc')) shared.description = params.get('desc') || '';
      if (params.has('image')) shared.image = /^https:\/\//i.test(params.get('image') || '') ? params.get('image') : '';
      window.AdminX.shareArticle(shared);
    } else if (editId) {
      editProduct(editId);
    } else if (params.get('new')) {
      startNewProduct();
    } else if (editPhotoId) {
      document.querySelector('.admin-tab-btn[data-tab="gallery"]').click();
      galleryLoaded = true;
      await loadGalleryPhotos();
      editGalleryPhoto(editPhotoId);
    } else if (params.get('editEvent') || params.get('newEvent')) {
      // An event's form, open when the page was refreshed.
      showProductList();
      const eventId = params.get('editEvent');
      eventLoaded = true;
      document.querySelector('.admin-tab-btn[data-tab="event"]').click();
      await loadEvents();
      if (eventId && cachedEvents.some((ev) => String(ev.id) === eventId)) editEvent(cachedEvents.find((ev) => String(ev.id) === eventId).id);
      else if (!eventId) startNewEvent();
    } else {
      // A family's list or the Coming soon list, as the address says.
      if (params.get('coming')) comingView = true;
      else if (params.get('all')) allView = true;
      else if (params.get('family')) selectedFamily = params.get('family');
      productsUrlReady = true;
      showProductList();
      if (comingView || allView || selectedFamily) renderProductList();
      // Back to the tab in the address, e.g. /admin/#facts after a refresh.
      const hashTab = window.location.hash.slice(1);
      const hashBtn = hashTab && document.querySelector('.admin-tab-btn[data-tab="' + hashTab.replace(/[^a-z]/g, '') + '"]');
      if (hashBtn) hashBtn.click();
    }
    productsUrlReady = true;
  }

  function showLogin() {
    loginSection.style.display = 'block';
    dashboard.style.display = 'none';
  }

  async function checkSession() {
    const { data } = await client.auth.getSession();
    if (data.session) showDashboard();
    else showLogin();
  }

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.textContent = '';
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) {
      loginError.textContent = 'Login failed: ' + error.message;
      return;
    }
    showDashboard();
  });

  logoutBtn.addEventListener('click', async () => {
    await client.auth.signOut();
    showLogin();
  });

  // --- Products ---
  //
  // The products tab works in three visual steps: pick a family (the
  // category), pick a product line (a product row), then add a
  // generation (a date in refresh_history, with an optional name and
  // announced date kept in generation_details, keyed by that date).

  const DEFAULT_CATEGORIES = ['iPhone', 'Mac', 'iPad', 'Apple Watch', 'AirPods', 'Vision Pro', 'Apple TV', 'AirTag', 'Apple Pencil', 'Other'];

  // Same built-in shapes as the public site, so admin tiles match it.
  const CATEGORY_ICON_SHAPES = {
    iPhone: '<rect x="13" y="4" width="14" height="32" rx="3"/><line x1="17" y1="31" x2="23" y2="31"/>',
    Mac: '<rect x="8" y="9" width="24" height="16" rx="1.5"/><path d="M5 30h30l-2.5-3h-25z"/>',
    iPad: '<rect x="7" y="8" width="26" height="24" rx="3"/><line x1="19" y1="27" x2="21" y2="27"/>',
    'Apple Watch': '<rect x="10.5" y="11" width="18" height="18" rx="5.5"/><path d="M14.5 11l1.2-6.5h7.6l1.2 6.5M14.5 29l1.2 6.5h7.6l1.2-6.5"/><rect x="28.5" y="17" width="2.8" height="6" rx="1"/>',
    AirPods: '<path d="M18 13V31a2.25 2.25 0 0 1-4.5 0V19.2A6.5 6.5 0 1 1 18 13Z"/><path d="M22 13V31a2.25 2.25 0 0 0 4.5 0V19.2A6.5 6.5 0 1 0 22 13Z"/>',
    'Vision Pro': '<path d="M6 18c0-4 3-6 14-6s14 2 14 6-3 6-14 6S6 22 6 18z"/><circle cx="15" cy="18" r="2.5"/><circle cx="25" cy="18" r="2.5"/>',
    'Apple TV': '<rect x="9" y="9" width="22" height="22" rx="4"/><text x="20" y="24" font-size="9" font-weight="700" text-anchor="middle" fill="currentColor" stroke="none">TV</text>',
    AirTag: '<circle cx="20" cy="20" r="14"/><circle cx="20" cy="20" r="10.5"/>',
    'Apple Pencil': '<path d="M17 6c0-1.5 1.3-2.5 3-2.5s3 1 3 2.5v22l-3 8-3-8V6z"/><line x1="20" y1="9" x2="20" y2="14"/>',
    HomePod: '<path d="M9 17c0-6.5 5-10 11-10s11 3.5 11 10v5c0 7-5 11-11 11S9 29 9 22z"/><ellipse cx="20" cy="12" rx="6" ry="2"/>',
    iPod: '<rect x="11" y="4" width="18" height="32" rx="3"/><rect x="14" y="7.5" width="12" height="10" rx="1.2"/><circle cx="20" cy="26.5" r="5"/><circle cx="20" cy="26.5" r="1.5"/>',
    Other: '<rect x="8" y="8" width="24" height="24" rx="4"/>',
    All: '<rect x="7" y="7" width="11" height="11" rx="2"/><rect x="22" y="7" width="11" height="11" rx="2"/><rect x="7" y="22" width="11" height="11" rx="2"/><rect x="22" y="22" width="11" height="11" rx="2"/>',
  };

  let cachedCategoryIcons = {};
  // Families with a row of their own (made on the Families tab, or given
  // an icon), by lower-case name: they exist before any product does.
  let cachedFamilyRows = {};
  let selectedFamily = null; // null = All, on the list view
  // True while the product form holds an import whose family isn't on
  // the site yet (set by importProduct, cleared when the form is opened
  // afresh). The note at the top of step 1 follows it.
  let importedNewFamily = false;

  function escapeAttr(str) {
    return String(str == null ? '' : str).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function iconHtml(category, iconUrl, size) {
    const s = size || 32;
    const custom = iconUrl || cachedCategoryIcons[String(category || '').toLowerCase()];
    if (custom) return '<img class="admin-icon" src="' + escapeAttr(custom) + '" alt="" width="' + s + '" height="' + s + '">';
    const key = Object.keys(CATEGORY_ICON_SHAPES).find((k) => k.toLowerCase() === String(category || '').toLowerCase());
    const shape = (key && CATEGORY_ICON_SHAPES[key]) || CATEGORY_ICON_SHAPES.Other;
    return '<svg class="admin-icon" viewBox="0 0 40 40" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + shape + '</svg>';
  }

  function ordinal(n) {
    const suffixes = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
  }

  // Matches autoGenerationName in src/templates.js, so the suggestion
  // shown here is exactly what the public site shows for a blank name.
  function autoGenerationName(productName, index, total) {
    const name = productName || 'This product';
    if (total <= 1) return name;
    return name + ' (' + ordinal(index + 1) + ' generation)';
  }

  function allFamilyNames() {
    const names = new Map();
    // The starter names are only for a site with nothing in it yet.
    if (!cachedProducts.length) DEFAULT_CATEGORIES.forEach((c) => names.set(c.toLowerCase(), c));
    cachedProducts.forEach((p) => { if (p.category && !names.has(p.category.trim().toLowerCase())) names.set(p.category.trim().toLowerCase(), p.category.trim()); });
    Object.keys(cachedFamilyRows).forEach((key) => { if (!names.has(key)) names.set(key, cachedFamilyRows[key]); });
    return Array.from(names.values()).sort((a, b) => a.localeCompare(b));
  }

  function canonicalFamily(typed) {
    const t = (typed || '').trim();
    if (!t) return '';
    return allFamilyNames().find((n) => n.toLowerCase() === t.toLowerCase()) || t;
  }

  // An import that brings a family the site doesn't have fills it in as a
  // new family (the "+ New family" tile and its name box, which sit below
  // every other tile and are easy to miss). This note, at the top of the
  // step, says so. It follows the box: gone once the name is cleared or
  // an existing family is picked instead, since no new family is then
  // made. Nothing is created until Save product is pressed.
  function paintFamilyImportNote() {
    const el = document.getElementById('family-import-note');
    if (!el) return;
    const typed = document.getElementById('category').value.replace(/\s+/g, ' ').trim();
    const isNew = importedNewFamily && !!typed && !allFamilyNames().some((n) => n.toLowerCase() === typed.toLowerCase());
    el.hidden = !isNew;
    el.textContent = isNew ? 'New family: ' + typed + '. It will be created when you press Save.' : '';
  }

  // --- Step 1: family picker (tiles). #category stays the one source
  // of truth; tiles just set it, "+ New family" reveals it for typing.

  function renderFamilyPicker() {
    const picker = document.getElementById('family-picker');
    const categoryEl = document.getElementById('category');
    const current = categoryEl.value.trim().toLowerCase();
    const newWrap = document.getElementById('new-family-wrap');
    const families = allFamilyNames();
    const isExisting = families.some((f) => f.toLowerCase() === current);
    picker.innerHTML = '';
    families.forEach((family) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'family-tile family-tile--small' + (family.toLowerCase() === current ? ' is-selected' : '');
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', family.toLowerCase() === current ? 'true' : 'false');
      btn.innerHTML = iconHtml(family, null, 28) + '<span>' + escapeAttr(family) + '</span>';
      btn.addEventListener('click', () => {
        categoryEl.value = family;
        newWrap.style.display = 'none';
        document.getElementById('family-error').textContent = '';
        onFamilyChanged();
      });
      picker.appendChild(btn);
    });
    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    const newSelected = newWrap.style.display !== 'none' || (current && !isExisting);
    newBtn.className = 'family-tile family-tile--small family-tile--new' + (newSelected ? ' is-selected' : '');
    newBtn.innerHTML = '<span class="family-tile-plus">+</span><span>New family</span>';
    newBtn.addEventListener('click', () => {
      if (isExisting) categoryEl.value = '';
      newWrap.style.display = '';
      categoryEl.focus();
      onFamilyChanged();
    });
    picker.appendChild(newBtn);
    if (current && !isExisting) newWrap.style.display = '';
    paintFamilyImportNote();
  }

  function onFamilyChanged() {
    renderFamilyPicker();
    updateProductOptionsByCategory();
    updateCategoryIconPreview();
    renderProductIconPreview();
  }

  document.getElementById('category').addEventListener('input', () => {
    updateProductOptionsByCategory();
    updateCategoryIconPreview();
    renderProductIconPreview();
    paintFamilyImportNote();
  });

  // --- "Replaced by" / "Previous model" dropdowns: products in the same
  // family, saved as the product's slug. A saved value that no longer
  // matches a product is kept as its own option so nothing is lost.

  // Same family first, then every other product, as one product can
  // be replaced by another from a different line (iPhone 8 by the iPhone
  // SE 2nd generation, say).
  // The product's own family only. "Show other families…" at the end of
  // the list opens it up for the odd cross-family replacement (iPhone 8 by
  // the iPhone SE 2nd generation, say). A saved choice from another
  // family is always kept in the list, named with its family.
  // "This product replaces": the product picked, or null (also for "Not
  // set" and "Nothing: it's an all-new product").
  const NEW_LINE = '__new__';
  function previousModelSlug() {
    const v = document.getElementById('previous_model').value;
    return v && v !== NEW_LINE && v !== '__all__' ? v : null;
  }
  function fillProductSelect(selectEl, keepValue) {
    const currentCategory = (document.getElementById('category').value || '').trim().toLowerCase();
    if (keepValue !== undefined) delete selectEl.dataset.allFamilies;
    const value = keepValue !== undefined ? keepValue : selectEl.value === '__all__' ? (selectEl.dataset.prev || '') : selectEl.value;
    const showAll = selectEl.dataset.allFamilies === '1';
    selectEl.innerHTML = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = selectEl.id === 'previous_model' ? 'Not set' : 'None';
    selectEl.appendChild(none);
    // What a product replaces can be nothing at all: an all-new product
    // (saved as is_new_launch, shown as "Release type" on its page).
    if (selectEl.id === 'previous_model') {
      const fresh = document.createElement('option');
      fresh.value = NEW_LINE;
      fresh.textContent = 'Nothing: it\u2019s an all-new product';
      selectEl.appendChild(fresh);
    }
    const others = cachedProducts.filter((p) => p.id !== editingId).sort((a, b) => a.name.localeCompare(b.name));
    const same = others.filter((p) => (p.category || '').trim().toLowerCase() === currentCategory);
    const rest = others.filter((p) => (p.category || '').trim().toLowerCase() !== currentCategory);
    const optionFor = (p, withCategory) => {
      const opt = document.createElement('option');
      opt.value = p.slug;
      opt.textContent = p.name + (withCategory && p.category ? ' (' + p.category + ')' : '') + (p.discontinued ? ' (discontinued)' : '');
      return opt;
    };
    const addGroup = (label, list, withCategory) => {
      if (!list.length) return;
      const group = document.createElement('optgroup');
      group.label = label;
      list.forEach((p) => group.appendChild(optionFor(p, withCategory)));
      selectEl.appendChild(group);
    };
    if (showAll) {
      addGroup(currentCategory ? 'Same family' : 'Products', same, false);
      addGroup(same.length ? 'Other families' : 'All products', rest, true);
    } else {
      same.forEach((p) => selectEl.appendChild(optionFor(p, false)));
      const saved = value && rest.find((p) => p.slug === value);
      if (saved) selectEl.appendChild(optionFor(saved, true));
    }
    if (value && value !== NEW_LINE && !others.some((p) => p.slug === value)) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = value;
      selectEl.appendChild(opt);
    }
    if (!showAll && rest.length) {
      const more = document.createElement('option');
      more.value = '__all__';
      more.textContent = 'Show other families\u2026';
      selectEl.appendChild(more);
    }
    selectEl.value = value || '';
    selectEl.dataset.prev = selectEl.value;
    if (selectEl.pickerSync) selectEl.pickerSync();
  }
  // Picking "Show other families…" refills that list with every product,
  // keeping the choice it had; nothing else sees the pick.
  productForm.addEventListener('change', (e) => {
    const el = e.target;
    if (!el || (el.id !== 'replaced_by' && el.id !== 'previous_model')) return;
    if (el.value === '__all__') {
      e.stopPropagation();
      el.dataset.allFamilies = '1';
      fillProductSelect(el);
      return;
    }
    el.dataset.prev = el.value;
  }, true);

  // --- Product pickers. "This product replaces" and "Replaced by" are
  // search boxes over every product in every family: type any part of
  // a name ("ci" finds the Macintosh IIci) and pick from the list. The
  // menu underneath stays as the field the rest of the form reads; the
  // picker only sets it, then says it changed.
  function productPicker(selectEl) {
    const noneText = selectEl.id === 'previous_model' ? 'Not set' : 'None';
    const newText = 'Nothing: it\u2019s an all-new product';
    selectEl.classList.add('product-picker-native');
    const wrap = document.createElement('div');
    wrap.className = 'product-picker';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'product-picker-input';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.placeholder = noneText + '. Type any part of a name to search';
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-autocomplete', 'list');
    input.setAttribute('aria-expanded', 'false');
    input.setAttribute('aria-label', selectEl.id === 'previous_model' ? 'This product replaces' : 'Replaced by');
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'product-picker-clear';
    clear.textContent = '\u00d7';
    clear.setAttribute('aria-label', 'Clear this choice');
    clear.hidden = true;
    const list = document.createElement('div');
    list.className = 'product-picker-list';
    list.id = selectEl.id + '-picker-list';
    list.setAttribute('role', 'listbox');
    list.hidden = true;
    input.setAttribute('aria-controls', list.id);
    wrap.appendChild(input);
    wrap.appendChild(clear);
    wrap.appendChild(list);
    selectEl.insertAdjacentElement('afterend', wrap);

    let active = -1;
    const options = () => Array.prototype.slice.call(list.querySelectorAll('.product-picker-option'));
    const labelOf = (value) => {
      if (!value || value === '__all__') return '';
      if (value === NEW_LINE) return newText;
      const p = cachedProducts.find((q) => q.slug === value);
      return p ? p.name : value;
    };
    const sync = () => {
      if (document.activeElement !== input || list.hidden) input.value = labelOf(selectEl.value);
      clear.hidden = !selectEl.value || selectEl.value === '__all__';
    };
    selectEl.pickerSync = sync;
    const close = () => {
      list.hidden = true;
      active = -1;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    };
    const choose = (value) => {
      close();
      if (value !== selectEl.value) {
        fillProductSelect(selectEl, value);
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      sync();
    };
    const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    // Every word typed has to be somewhere in the name or family. Best
    // first: a name that starts with it, then names where each typed
    // word starts or ends a word ("ci" ends "IIci"), then anywhere; the
    // product's own family ahead of others. When some names match at the
    // start or end of a word, the ones that only have it buried inside a
    // word ("ci" in every "Macintosh") are left out.
    const find = (typed) => {
      const family = (document.getElementById('category').value || '').trim().toLowerCase();
      const words = norm(typed).split(' ').filter(Boolean);
      const whole = words.join(' ');
      const out = [];
      cachedProducts.forEach((p) => {
        if (p.id === editingId || !p.slug) return;
        const name = norm(p.name);
        const hay = name + ' ' + norm(p.category);
        const squashed = hay.replace(/ /g, '');
        if (!words.every((w) => hay.indexOf(w) !== -1 || squashed.indexOf(w) !== -1)) return;
        const same = (p.category || '').trim().toLowerCase() === family;
        let score = 3;
        if (words.length) {
          const parts = hay.split(' ');
          if (name === whole) score = 0;
          else if (name.indexOf(whole) === 0) score = 1;
          else if (words.every((w) => parts.some((t) => t.indexOf(w) === 0 || t.slice(-w.length) === w))) score = 2;
        }
        out.push({ p, same, score });
      });
      if (out.some((x) => x.score < 3)) return sorted(out.filter((x) => x.score < 3));
      return sorted(out);
    };
    const sorted = (out) => {
      out.sort((a, b) => a.score - b.score || (b.same ? 1 : 0) - (a.same ? 1 : 0) || a.p.name.localeCompare(b.p.name, undefined, { numeric: true }));
      return out;
    };
    const row = (value, nameText, metaText, typed) => {
      const opt = document.createElement('div');
      opt.className = 'product-picker-option' + (value === (selectEl.value || '') ? ' is-current' : '');
      opt.setAttribute('role', 'option');
      opt.id = list.id + '-' + options().length;
      opt.dataset.value = value;
      const name = document.createElement('span');
      name.className = 'product-picker-name';
      // Each word typed, in bold where it sits in the name: at the start
      // or end of a word if it is there, otherwise wherever it first is.
      const lower = nameText.toLowerCase();
      const spans = [];
      norm(typed).split(' ').filter(Boolean).forEach((w) => {
        let at = -1;
        const re = /[a-z0-9]+/g;
        let m;
        while (at === -1 && (m = re.exec(lower))) {
          if (m[0].indexOf(w) === 0) at = m.index;
          else if (m[0].slice(-w.length) === w) at = m.index + m[0].length - w.length;
        }
        if (at === -1) at = lower.indexOf(w);
        if (at !== -1 && !spans.some((x) => at < x[1] && at + w.length > x[0])) spans.push([at, at + w.length]);
      });
      spans.sort((a, b) => a[0] - b[0]);
      let from = 0;
      spans.forEach((x) => {
        name.appendChild(document.createTextNode(nameText.slice(from, x[0])));
        const hit = document.createElement('strong');
        hit.textContent = nameText.slice(x[0], x[1]);
        name.appendChild(hit);
        from = x[1];
      });
      name.appendChild(document.createTextNode(nameText.slice(from)));
      opt.appendChild(name);
      if (metaText) {
        const meta = document.createElement('span');
        meta.className = 'product-picker-meta';
        meta.textContent = metaText;
        opt.appendChild(meta);
      }
      list.appendChild(opt);
    };
    const note = (text) => {
      const n = document.createElement('div');
      n.className = 'product-picker-note';
      n.textContent = text;
      list.appendChild(n);
    };
    const setActive = (i) => {
      const all = options();
      active = all.length ? Math.max(0, Math.min(i, all.length - 1)) : -1;
      all.forEach((o, n) => { o.classList.toggle('is-active', n === active); o.setAttribute('aria-selected', n === active ? 'true' : 'false'); });
      if (active === -1) { input.removeAttribute('aria-activedescendant'); return; }
      input.setAttribute('aria-activedescendant', all[active].id);
      all[active].scrollIntoView({ block: 'nearest' });
    };
    const draw = (typed) => {
      list.innerHTML = '';
      const found = find(typed);
      const metaOf = (x) => [x.p.category || '', x.p.discontinued ? 'Discontinued' : 'On sale'].filter(Boolean).join(' \u00b7 ');
      if (!norm(typed)) {
        // Nothing typed: the two plain answers, then this family.
        row('', noneText, '', '');
        if (selectEl.id === 'previous_model') row(NEW_LINE, newText, '', '');
        const mine = found.filter((x) => x.same);
        mine.forEach((x) => row(x.p.slug, x.p.name, metaOf(x), ''));
        note(mine.length ? 'Showing this product\u2019s family. Type to search every family.' : 'Type any part of a name to search every product.');
        setActive(-1);
      } else {
        found.slice(0, 40).forEach((x) => row(x.p.slug, x.p.name, metaOf(x), typed));
        if (!found.length) note('No product has \u201c' + typed.trim() + '\u201d in its name.');
        else if (found.length > 40) note('Showing the first 40 of ' + found.length + '. Type a little more to narrow it.');
        setActive(found.length ? 0 : -1);
      }
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
    };
    input.addEventListener('focus', () => { input.select(); draw(''); });
    input.addEventListener('input', () => draw(input.value));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        // Never the whole form: Enter picks the highlighted product.
        e.preventDefault();
        const all = options();
        if (!list.hidden && all.length && active > -1) choose(all[active].dataset.value);
        return;
      }
      if (e.key === 'Escape') { if (!list.hidden) { e.stopPropagation(); close(); sync(); } return; }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      if (list.hidden) { draw(''); return; }
      setActive(active + (e.key === 'ArrowDown' ? 1 : -1));
    });
    input.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement !== input) { close(); sync(); } }, 120); });
    // Pressing a row must not take the cursor out of the box first.
    list.addEventListener('mousedown', (e) => e.preventDefault());
    list.addEventListener('click', (e) => {
      const opt = e.target.closest('.product-picker-option');
      if (opt) { choose(opt.dataset.value); input.blur(); }
    });
    clear.addEventListener('click', () => { choose(''); input.focus(); });
    // Inside a label: a click here is for the picker, not the hidden menu.
    wrap.addEventListener('click', (e) => e.preventDefault());
    selectEl.addEventListener('change', sync);
    sync();
  }
  productPicker(document.getElementById('previous_model'));
  productPicker(document.getElementById('replaced_by'));

  function updateProductOptionsByCategory() {
    fillProductSelect(document.getElementById('replaced_by'));
    fillProductSelect(document.getElementById('previous_model'));
    updatePreviousModelChoice();
  }

  // A new product doesn't always end the old one: both can be on sale
  // together, so discontinuing the older one is an explicit choice.
  // Mirror of updatePreviousModelChoice: when you name the product that
  // replaced this one, offer to retire this one on that product's release
  // date, so backfilling older models does not mean editing dates by hand.
  function updateReplacedByChoice() {
    const picked = document.getElementById('replaced_by').value;
    const wrap = document.getElementById('replaced-by-choice');
    if (!wrap) return;
    const next = cachedProducts.find((p) => p.slug === picked);
    const announced = next ? successorRetireDate(next) : null;
    const when = announced || (next ? successorReleaseDate(next) : null);
    const show = !!picked && !currentDiscontinuedDate && !!when;
    wrap.style.display = show ? '' : 'none';
    if (!show) {
      const keep = document.querySelector('input[name="replaced_by_action"][value="keep"]');
      if (keep) keep.checked = true;
      return;
    }
    const hint = document.getElementById('replaced-by-choice-hint');
    if (hint) hint.textContent = announced
      ? 'Retiring it sets its discontinued date to ' + formatAdminDate(announced) +
        ', the day ' + next.name + ' was announced.'
      : 'Retiring it sets its discontinued date to ' + formatAdminDate(when) +
        ', the day ' + next.name + ' reached shops. No announced date is recorded for ' +
        next.name + ', and Apple usually drops the old model on announcement day, so check this by hand.';
  }

  function successorReleaseDate(product) {
    const dates = (product.refresh_history || []).slice().sort();
    return product.original_launch_date || dates[0] || null;
  }

  // The day the old model actually left the price list. Apple normally
  // pulls it when the successor is announced, not when the successor
  // reaches shops, so the announced date wins wherever one has been
  // recorded against that release. Returns null when none has been, so
  // the caller can say so rather than quietly use the release date.
  function successorRetireDate(product) {
    const release = successorReleaseDate(product);
    const details = product.generation_details;
    if (!release || !details || typeof details !== 'object') return null;
    const info = details[release];
    return (info && info.announced) || null;
  }

  function updatePreviousModelChoice() {
    const picked = document.getElementById('previous_model').value;
    const wrap = document.getElementById('previous-model-choice');
    const prev = cachedProducts.find((p) => p.slug === picked);
    wrap.style.display = picked && prev && !prev.discontinued ? '' : 'none';
    if (!picked) document.querySelector('input[name="previous_model_action"][value="keep"]').checked = true;
  }

  document.getElementById('previous_model').addEventListener('change', updatePreviousModelChoice);
  document.getElementById('replaced_by').addEventListener('change', updateReplacedByChoice);

  // --- A product's release history is its family's: every product in
  // the family on one timeline. (There used to be a choice of "this
  // product only", which cut products off from their family.) The one
  // exception is a group shared with products of another family, which
  // is rare, is kept as it was found, and can be dropped here.
  let sharedGroupName = null;

  function getTimelineName() {
    return sharedGroupName || null;
  }

  function setTimelineName(value) {
    const ownName = document.getElementById('name').value.trim().toLowerCase();
    const note = document.getElementById('timeline-group-note');
    sharedGroupName = null;
    note.style.display = 'none';
    note.textContent = '';
    // No group, or one named after the product itself (the old "this
    // product only"): the family's history, and saving clears it.
    if (!value || !String(value).trim() || (ownName && String(value).trim().toLowerCase() === ownName)) return;
    sharedGroupName = value;
    note.style.display = '';
    note.textContent = 'Release history: this product shares a timeline with the group "' + value + '" instead of its family. ';
    const stop = document.createElement('button');
    stop.type = 'button';
    stop.className = 'admin-linkish';
    stop.textContent = 'Use its family instead';
    stop.addEventListener('click', () => {
      sharedGroupName = null;
      note.style.display = 'none';
      note.textContent = '';
    });
    note.appendChild(stop);
  }

  // --- Icons: one per family (category_icons table), and optionally
  // one per product line (products.icon_url).

  async function loadCategoryIcons() {
    const { data, error } = await client.from('category_icons').select('*');
    if (error) return;
    cachedCategoryIcons = {};
    cachedFamilyRows = {};
    data.forEach((row) => {
      cachedFamilyRows[row.category.trim().toLowerCase()] = row.category;
      if (row.icon_url) cachedCategoryIcons[row.category.toLowerCase()] = row.icon_url;
    });
    updateCategoryIconPreview();
    renderProductList();
    if (productFormView.style.display !== 'none') renderFamilyPicker();
    renderFamilyAdminList();
  }

  function updateCategoryIconPreview() {
    const thumbEl = document.getElementById('category-icon-thumb');
    if (!thumbEl) return;
    const currentCategory = (document.getElementById('category').value || '').trim().toLowerCase();
    const url = cachedCategoryIcons[currentCategory];
    thumbEl.innerHTML = '';
    const bgBtn = document.getElementById('category-icon-removebg');
    if (bgBtn) bgBtn.style.display = url ? '' : 'none';
    if (!url) {
      thumbEl.textContent = currentCategory ? 'No custom icon for this family yet, the built-in shape is used.' : 'Pick a family above first.';
      return;
    }
    const wrap = document.createElement('div');
    wrap.className = 'admin-thumb';
    const img = document.createElement('img');
    img.src = url;
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.textContent = '\u00d7';
    removeBtn.setAttribute('aria-label', 'Remove family icon');
    removeBtn.addEventListener('click', async () => {
      if (!window.confirm('Remove this icon and go back to the built-in shape for this family?')) return;
      const { error } = await client.from('category_icons').delete().ilike('category', document.getElementById('category').value.trim());
      if (error) {
        window.alert('Failed to remove: ' + error.message);
        return;
      }
      delete cachedCategoryIcons[currentCategory];
      updateCategoryIconPreview();
      renderFamilyPicker();
      renderProductIconPreview();
    });
    wrap.appendChild(img);
    wrap.appendChild(removeBtn);
    thumbEl.appendChild(wrap);
  }

  // --- Families tab: every family in one place, with its icon. New ones
  // are made here, and ones with no products can be deleted.

  function familyCount(family) {
    const key = family.trim().toLowerCase();
    return cachedProducts.filter((p) => (p.category || '').trim().toLowerCase() === key).length;
  }

  function openProductsTab() {
    document.querySelector('.admin-tab-btn[data-tab="products"]').click();
  }

  // What is wrong with a new family's name, or ''. Two names that differ
  // only in capitals or punctuation would share one page address.
  function familyNameProblem(name) {
    if (!name) return 'Give the family a name.';
    const slug = slugify(name);
    if (!slug) return 'Use some letters or numbers in the name.';
    const taken = allFamilyNames().find((f) => slugify(f) === slug);
    return taken ? 'There is already a family called ' + taken + '.' : '';
  }

  function toggleNewFamilyForm(open) {
    const form = document.getElementById('new-family-form');
    form.hidden = !open;
    document.getElementById('new-family-btn').setAttribute('aria-expanded', open ? 'true' : 'false');
    document.getElementById('new-family-error').textContent = '';
    form.reset();
    if (open) document.getElementById('new-family-name').focus();
  }
  document.getElementById('new-family-btn').addEventListener('click', () => toggleNewFamilyForm(document.getElementById('new-family-form').hidden));
  document.getElementById('new-family-cancel').addEventListener('click', () => toggleNewFamilyForm(false));
  document.getElementById('new-family-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = document.getElementById('new-family-error');
    const save = document.getElementById('new-family-save');
    const name = document.getElementById('new-family-name').value.replace(/\s+/g, ' ').trim();
    errorEl.textContent = familyNameProblem(name);
    if (errorEl.textContent || save.disabled) return;
    save.disabled = true;
    save.textContent = 'Creating...';
    try {
      const file = document.getElementById('new-family-icon').files[0];
      const url = file ? await uploadFile(autoRemoveBgOn() ? await fileWithoutBackground(file) : file) : '';
      const { error } = await client.from('category_icons').insert({ category: name, icon_url: url, updated_at: new Date().toISOString() });
      if (error) throw error;
      cachedFamilyRows[name.toLowerCase()] = name;
      if (url) cachedCategoryIcons[name.toLowerCase()] = url;
      toggleNewFamilyForm(false);
      refreshAfterFamilyIconChange();
      adminToast(name + ' created. Add its first product and it shows on the site.', true);
    } catch (err) {
      errorEl.textContent = 'Could not create the family: ' + err.message;
    }
    save.disabled = false;
    save.textContent = 'Create family';
  });

  async function deleteEmptyFamily(family) {
    if (!window.confirm('Delete the ' + family + ' family? It has no products. Its icon goes too.')) return;
    const key = family.trim().toLowerCase();
    // Looked up afresh: a product may have been added on another device.
    const { data: rows, error: readError } = await client.from('products').select('id, category');
    if (readError) { window.alert('Could not check for products: ' + readError.message); return; }
    if ((rows || []).some((p) => (p.category || '').trim().toLowerCase() === key)) {
      window.alert(family + ' now has a product in it, so it was not deleted.');
      loadProducts().then(renderFamilyAdminList);
      return;
    }
    const { error } = await client.from('category_icons').delete().eq('category', cachedFamilyRows[key]);
    if (error) { window.alert('Could not delete the family: ' + error.message); return; }
    delete cachedFamilyRows[key];
    delete cachedCategoryIcons[key];
    refreshAfterFamilyIconChange();
    adminToast(family + ' deleted.', true);
  }

  function renderFamilyAdminList() {
    const wrap = document.getElementById('family-admin-list');
    if (!wrap) return;
    // Empty ones first: they are new, or were made by mistake.
    const all = allFamilyNames();
    const families = all.filter((f) => !familyCount(f)).concat(all.filter((f) => familyCount(f)));
    wrap.innerHTML = '';
    if (!families.length) {
      wrap.textContent = 'No families yet. Press New family to make one.';
      return;
    }
    families.forEach((family) => {
      const key = family.toLowerCase();
      const url = cachedCategoryIcons[key];
      const count = familyCount(family);

      const row = document.createElement('div');
      row.className = 'family-admin-row' + (count ? '' : ' family-admin-row--empty');

      const thumb = document.createElement('div');
      thumb.className = 'family-admin-thumb';
      thumb.innerHTML = url ? '' : iconHtml(family, null, 32);
      if (url) {
        const img = document.createElement('img');
        img.src = url;
        img.alt = family + ' icon';
        thumb.appendChild(img);
      }

      const meta = document.createElement('div');
      meta.className = 'family-admin-meta';
      const nameEl = document.createElement('strong');
      nameEl.textContent = family;
      const countEl = document.createElement('span');
      countEl.className = 'admin-hint';
      countEl.textContent = (count ? count + (count === 1 ? ' product' : ' products') : 'No products yet, so not on the site') + (url ? '' : ' - using the built-in shape');
      meta.appendChild(nameEl);
      meta.appendChild(countEl);

      const actions = document.createElement('div');
      actions.className = 'family-admin-actions';

      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/*';
      fileInput.className = 'admin-file-input';
      fileInput.id = 'family-icon-upload-' + key.replace(/[^a-z0-9]+/g, '-');

      const uploadLabel = document.createElement('label');
      uploadLabel.className = 'admin-btn admin-btn--small admin-btn--primary';
      uploadLabel.setAttribute('for', fileInput.id);
      uploadLabel.textContent = url ? 'Replace icon' : 'Upload icon';

      fileInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        try {
          const toUpload = autoRemoveBgOn() ? await fileWithoutBackground(file) : file;
          const newUrl = await uploadFile(toUpload);
          await saveFamilyIcon(family, newUrl);
        } catch (err) {
          window.alert('Upload failed: ' + err.message);
        }
        e.target.value = '';
      });

      if (!count) {
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'admin-btn admin-btn--small admin-btn--primary';
        addBtn.textContent = 'Add a product';
        addBtn.addEventListener('click', () => { if (!okToLeaveForm()) return; openProductsTab(); startNewProduct({ category: family }); });
        actions.appendChild(addBtn);
      }
      actions.appendChild(uploadLabel);
      actions.appendChild(fileInput);

      if (url) {
        const bgBtn = document.createElement('button');
        bgBtn.type = 'button';
        bgBtn.className = 'admin-btn admin-btn--small admin-btn--ghost';
        bgBtn.textContent = 'Remove background';
        bgBtn.addEventListener('click', async () => {
          bgBtn.disabled = true;
          const label = bgBtn.textContent;
          bgBtn.textContent = 'Removing...';
          try {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            await new Promise((resolve, reject) => {
              img.onload = resolve;
              img.onerror = () => reject(new Error('could not load the current icon'));
              img.src = url + (url.includes('?') ? '&' : '?') + 'cb=' + Date.now();
            });
            const result = stripIconBackground(img, 24);
            if (!result.changed) { window.alert(backgroundResultMessage(result.reason)); throw new Error('__handled__'); }
            const blob = await new Promise((resolve) => result.canvas.toBlob(resolve, 'image/png'));
            if (!blob) throw new Error('could not process the image');
            const newUrl = await uploadFile(new File([blob], 'family-icon-nobg.png', { type: 'image/png' }));
            await saveFamilyIcon(family, newUrl);
          } catch (err) {
            window.alert('Could not remove the background: ' + err.message);
            bgBtn.disabled = false;
            bgBtn.textContent = label;
          }
        });
        actions.appendChild(bgBtn);

        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'admin-btn admin-btn--small admin-btn--ghost';
        delBtn.textContent = 'Remove icon';
        delBtn.addEventListener('click', async () => {
          if (!window.confirm('Remove this icon and go back to the built-in shape for ' + family + '?')) return;
          // A family with no products is only its row, so the row stays.
          const { error } = count
            ? await client.from('category_icons').delete().ilike('category', family)
            : await client.from('category_icons').update({ icon_url: '', updated_at: new Date().toISOString() }).eq('category', cachedFamilyRows[key]);
          if (error) {
            window.alert('Failed to remove: ' + error.message);
            return;
          }
          delete cachedCategoryIcons[key];
          if (count) delete cachedFamilyRows[key];
          refreshAfterFamilyIconChange();
          savedForLater('Icon removed.', family + ' icon (removed)');
        });
        actions.appendChild(delBtn);
      }

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'admin-btn admin-btn--small admin-btn--danger';
      deleteBtn.textContent = 'Delete';
      deleteBtn.setAttribute('aria-label', 'Delete the ' + family + ' family');
      const note = document.createElement('p');
      note.className = 'family-admin-note';
      note.hidden = true;
      deleteBtn.addEventListener('click', async () => {
        if (!count) {
          deleteBtn.disabled = true;
          await deleteEmptyFamily(family);
          deleteBtn.disabled = false;
          return;
        }
        // Its products would be left with nowhere to live.
        note.hidden = !note.hidden;
        if (note.childNodes.length) return;
        note.appendChild(document.createTextNode(family + ' has ' + count + (count === 1 ? ' product' : ' products') + '. Open ' + (count === 1 ? 'it' : 'each one') + ' and pick another family (or delete it) first, then you can delete ' + family + ' here. '));
        const see = document.createElement('button');
        see.type = 'button';
        see.className = 'admin-btn admin-btn--small admin-btn--ghost';
        see.textContent = count === 1 ? 'Show the product' : 'Show its products';
        see.addEventListener('click', () => {
          if (!okToLeaveForm()) return;
          editingId = null;
          editingSlug = null;
          openProductsTab();
          showProductList();
          selectedFamily = family;
          comingView = false;
          allView = false;
          if (productSearchInputEl) productSearchInputEl.value = '';
          renderProductList();
          window.scrollTo({ top: 0 });
        });
        note.appendChild(see);
      });
      actions.appendChild(deleteBtn);

      row.appendChild(thumb);
      row.appendChild(meta);
      row.appendChild(actions);
      row.appendChild(note);
      wrap.appendChild(row);
    });
  }

  async function saveFamilyIcon(family, url) {
    const { error } = await client.from('category_icons').upsert({ category: canonicalFamily(family), icon_url: url, updated_at: new Date().toISOString() });
    if (error) {
      window.alert('Failed to save the icon: ' + error.message);
      return;
    }
    cachedCategoryIcons[family.toLowerCase()] = url;
    cachedFamilyRows[family.trim().toLowerCase()] = canonicalFamily(family);
    refreshAfterFamilyIconChange();
    savedForLater('Icon saved.');
  }

  function refreshAfterFamilyIconChange() {
    renderFamilyAdminList();
    updateCategoryIconPreview();
    renderFamilyPicker();
    renderProductIconPreview();
    renderProductList();
  }

  // Strip the background from the family icon already in place.
  document.getElementById('category-icon-removebg').addEventListener('click', async () => {
    const btn = document.getElementById('category-icon-removebg');
    const currentCategory = canonicalFamily(document.getElementById('category').value);
    const url = cachedCategoryIcons[(currentCategory || '').toLowerCase()];
    if (!currentCategory || !url) return;
    const label = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Removing...';
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('could not load the current icon'));
        img.src = url + (url.includes('?') ? '&' : '?') + 'cb=' + Date.now();
      });
      const result = stripIconBackground(img, 24);
      if (!result.changed) { window.alert(backgroundResultMessage(result.reason)); throw new Error('__handled__'); }
      const blob = await new Promise((resolve) => result.canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('could not process the image');
      const newUrl = await uploadFile(new File([blob], 'family-icon-nobg.png', { type: 'image/png' }));
      const { error } = await client.from('category_icons').upsert({ category: currentCategory, icon_url: newUrl, updated_at: new Date().toISOString() });
      if (error) throw new Error(error.message);
      cachedCategoryIcons[currentCategory.toLowerCase()] = newUrl;
      savedForLater('Icon saved.');
      updateCategoryIconPreview();
      renderFamilyPicker();
      if (typeof renderFamilyAdminList === 'function') renderFamilyAdminList();
    } catch (err) {
      if (err.message !== '__handled__') window.alert('Could not remove the background: ' + err.message);
    }
    btn.disabled = false;
    btn.textContent = label;
  });

  document.getElementById('category-icon-upload').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const currentCategory = canonicalFamily(document.getElementById('category').value);
    if (!currentCategory) {
      window.alert('Pick a family first.');
      e.target.value = '';
      return;
    }
    try {
      const toUpload = autoRemoveBgOn() ? await fileWithoutBackground(file) : file;
      const url = await uploadFile(toUpload);
      const { error } = await client.from('category_icons').upsert({ category: currentCategory, icon_url: url, updated_at: new Date().toISOString() });
      if (error) {
        window.alert('Failed to save the icon: ' + error.message);
        return;
      }
      cachedCategoryIcons[currentCategory.toLowerCase()] = url;
      savedForLater('Icon saved.');
      updateCategoryIconPreview();
      renderFamilyPicker();
      renderProductIconPreview();
    } catch (err) {
      window.alert('Upload failed: ' + err.message);
    }
    e.target.value = '';
  });

  function renderProductIconPreview() {
    const thumbEl = document.getElementById('product-icon-thumb');
    if (!thumbEl) return;
    thumbEl.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'admin-thumb admin-thumb--icon' + (currentIconUrl ? '' : ' admin-thumb--fallback');
    wrap.innerHTML = iconHtml(document.getElementById('category').value, currentIconUrl, 40);
    if (currentIconUrl) {
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.textContent = '\u00d7';
      removeBtn.setAttribute('aria-label', 'Remove product icon');
      removeBtn.addEventListener('click', () => {
        currentIconUrl = null;
        renderProductIconPreview();
      });
      wrap.appendChild(removeBtn);
    }
    thumbEl.appendChild(wrap);
    const bgBtn = document.getElementById('product-icon-removebg');
    if (bgBtn) bgBtn.style.display = currentIconUrl ? '' : 'none';
  }

  // Remembered between visits, so the choice sticks until changed.
  const AUTO_BG_KEY = 'apple-sunset-auto-removebg';
  function autoRemoveBgOn() {
    const box = document.getElementById('icon-auto-removebg');
    return !!(box && box.checked);
  }
  (function initAutoBg() {
    const box = document.getElementById('icon-auto-removebg');
    if (!box) return;
    try { box.checked = window.localStorage.getItem(AUTO_BG_KEY) === '1'; } catch (e) { /* storage blocked */ }
    box.addEventListener('change', () => {
      try { window.localStorage.setItem(AUTO_BG_KEY, box.checked ? '1' : '0'); } catch (e) { /* storage blocked */ }
    });
  })();

  // Runs the uploaded file through the same background removal used by
  // the button, before it is stored.
  async function fileWithoutBackground(picked) {
    const file = await window.FactsKit.readablePhoto(picked, { always: true });
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(new Error('could not read the file'));
      r.readAsDataURL(file);
    });
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('could not open the image'));
      img.src = dataUrl;
    });
    const result = stripIconBackground(img, 24);
    // Nothing to strip: upload the original untouched rather than fail.
    if (!result.changed) return file;
    const blob = await new Promise((resolve) => result.canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('could not process the image');
    return new File([blob], (file.name || 'icon').replace(/\.[^.]+$/, '') + '-nobg.png', { type: 'image/png' });
  }

  document.getElementById('product-icon-upload').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const toUpload = autoRemoveBgOn() ? await fileWithoutBackground(file) : file;
      currentIconUrl = await uploadFile(toUpload);
      renderProductIconPreview();
    } catch (err) {
      window.alert('Upload failed: ' + err.message);
    }
    e.target.value = '';
  });

  // Makes a flat backdrop transparent by sampling the four corners and
  // clearing every pixel close to that colour. Works well for the pale
  // grey/white boxes product icons often arrive with; it is deliberately
  // conservative so it won't eat the icon itself.
  // Makes a flat backdrop transparent by sampling the four corners and
  // clearing pixels close to that colour. Three safeguards, learned the
  // hard way: an already-transparent corner is not a colour to match (or
  // dark line art on a transparent background gets erased entirely);
  // pixels that are already transparent are left alone; and if the result
  // would wipe out most of the image, nothing is changed at all.
  // Explains why an icon was left alone, rather than silently doing nothing.
  function backgroundResultMessage(reason) {
    if (reason === 'transparent') return 'This icon already has a transparent background, so there was nothing to remove.';
    if (reason === 'all') return 'The background could not be told apart from the icon itself, so it has been left unchanged. This usually means the icon is already transparent, or the artwork reaches the edges.';
    if (reason === 'none') return 'No background colour was found around the edges, so the icon has been left unchanged.';
    return '';
  }

  function stripIconBackground(img, tolerance) {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = imageData.data;
    const w = canvas.width, h = canvas.height;

    const cornerAt = (x, y) => {
      const i = (y * w + x) * 4;
      return { r: d[i], g: d[i + 1], b: d[i + 2], a: d[i + 3] };
    };
    // Only corners that are actually opaque describe a background.
    const corners = [cornerAt(0, 0), cornerAt(w - 1, 0), cornerAt(0, h - 1), cornerAt(w - 1, h - 1)]
      .filter((c) => c.a > 200);
    if (!corners.length) return { canvas, changed: false, reason: 'transparent' };

    const bg = ['r', 'g', 'b'].map((k) => Math.round(corners.reduce((sum, c) => sum + c[k], 0) / corners.length));

    let opaque = 0;
    let wouldClear = 0;
    const hits = [];
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      opaque++;
      if (Math.abs(d[i] - bg[0]) <= tolerance &&
          Math.abs(d[i + 1] - bg[1]) <= tolerance &&
          Math.abs(d[i + 2] - bg[2]) <= tolerance) {
        wouldClear++;
        hits.push(i);
      }
    }
    // Nothing recognisable left means the sample was the artwork, not a
    // backdrop, so leave the image exactly as it was.
    if (opaque && wouldClear / opaque > 0.9) return { canvas, changed: false, reason: 'all' };

    hits.forEach((i) => { d[i + 3] = 0; });
    ctx.putImageData(imageData, 0, 0);
    return { canvas, changed: wouldClear > 0, reason: wouldClear ? 'ok' : 'none' };
  }


  document.getElementById('product-icon-removebg').addEventListener('click', async () => {
    if (!currentIconUrl) return;
    const btn = document.getElementById('product-icon-removebg');
    const originalLabel = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Removing...';
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('could not load the current icon'));
        img.src = currentIconUrl + (currentIconUrl.includes('?') ? '&' : '?') + 'cb=' + Date.now();
      });
      const result = stripIconBackground(img, 24);
      if (!result.changed) { window.alert(backgroundResultMessage(result.reason)); throw new Error('__handled__'); }
      const blob = await new Promise((resolve) => result.canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('could not process the image');
      currentIconUrl = await uploadFile(new File([blob], 'icon-nobg.png', { type: 'image/png' }));
      renderProductIconPreview();
    } catch (err) {
      if (err.message !== '__handled__') window.alert('Could not remove the background: ' + err.message);
    }
    btn.disabled = false;
    btn.textContent = originalLabel;
  });

  function updateCategoryOptions() {
    updateProductOptionsByCategory();
    updateCategoryIconPreview();
  }

  async function loadProducts() {
    const { data, error } = await client.from('products').select('*').order('name');
    if (error) {
      productListEl.innerHTML = '';
      productListEl.textContent = 'Could not load products: ' + error.message;
      return;
    }
    cachedProducts = data;
    if (window.FactsKit && window.FactsKit.setCardProducts) window.FactsKit.setCardProducts(data);
    // The phone web app, which shows the X posts page in a frame, waits
    // for this before handing a post over.
    document.documentElement.setAttribute('data-admin-ready', '1');
    await loadFeaturedOrder();
    await loadNextEarnings();
    updateCategoryOptions();
    renderProductList();
  }

  // --- List view: family tiles, then product line cards.

  function productLastDate(p) {
    const h = (p.refresh_history || []).slice().sort();
    return h.length ? h[h.length - 1] : null;
  }

  function daysSinceText(dateStr) {
    if (!dateStr) return '';
    const days = Math.floor((Date.now() - new Date(dateStr).getTime()) / 86400000);
    return days >= 0 ? days + ' days since last generation' : 'Coming ' + formatAdminDate(dateStr);
  }

  function renderFamilyTiles() {
    const tilesEl = document.getElementById('family-tiles');
    if (!tilesEl) return;
    const counts = {};
    cachedProducts.forEach((p) => {
      const key = (p.category || 'Other').trim();
      const canonical = Object.keys(counts).find((k) => k.toLowerCase() === key.toLowerCase()) || key;
      counts[canonical] = (counts[canonical] || 0) + 1;
    });
    // Families made ahead of their first product.
    allFamilyNames().forEach((f) => { if (cachedProducts.length && !Object.keys(counts).some((k) => k.toLowerCase() === f.toLowerCase())) counts[f] = 0; });
    const families = Object.keys(counts).sort((a, b) => a.localeCompare(b));
    if (selectedFamily && !families.some((f) => f.toLowerCase() === selectedFamily.toLowerCase())) selectedFamily = null;
    tilesEl.innerHTML = '';
    const makeTile = (label, count, familyValue) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const active = (familyValue === null && selectedFamily === null) || (familyValue && selectedFamily && familyValue.toLowerCase() === selectedFamily.toLowerCase());
      btn.className = 'family-tile' + (active ? ' is-selected' : '');
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.innerHTML = iconHtml(familyValue === null ? 'All' : familyValue, null, 32) + '<span class="family-tile-name">' + escapeAttr(label) + '</span><span class="family-tile-count">' + count + '</span>';
      btn.addEventListener('click', () => {
        selectedFamily = familyValue;
        comingView = false;
        allView = false;
        if (productSearchInputEl) productSearchInputEl.value = '';
        renderProductList();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
      tilesEl.appendChild(btn);
    };
    // Every product, as one list.
    const allTile = document.createElement('button');
    allTile.type = 'button';
    allTile.className = 'family-tile family-tile--all';
    allTile.innerHTML = '<span class="family-tile-plus" aria-hidden="true">\u2630</span><span class="family-tile-name">All products</span><span class="family-tile-count">' + cachedProducts.length + '</span>';
    allTile.title = 'Every product, all families together';
    allTile.addEventListener('click', openAllList);
    tilesEl.appendChild(allTile);
    // Every product with a release date still ahead, as one list.
    const comingCount = comingProducts().length;
    if (comingCount) {
      const comingTile = document.createElement('button');
      comingTile.type = 'button';
      comingTile.className = 'family-tile family-tile--coming';
      comingTile.innerHTML = '<span class="family-tile-plus" aria-hidden="true">\u23f1</span><span class="family-tile-name">Coming soon</span><span class="family-tile-count">' + comingCount + '</span>';
      comingTile.title = 'Every product with a release date still ahead';
      comingTile.addEventListener('click', openComingList);
      tilesEl.appendChild(comingTile);
    }
    families.forEach((f) => makeTile(f, counts[f], f));
    const newFamily = document.createElement('button');
    newFamily.type = 'button';
    newFamily.className = 'family-tile family-tile--new';
    newFamily.innerHTML = '<span class="family-tile-plus">+</span><span class="family-tile-name">New family</span>';
    newFamily.title = 'Start a product in a family that does not exist yet';
    newFamily.addEventListener('click', () => startNewProduct({ newFamily: true }));
    tilesEl.appendChild(newFamily);
  }

  function showFamilyScreen() {
    document.getElementById('family-screen').style.display = '';
    document.getElementById('products-screen').style.display = 'none';
    document.getElementById('search-screen').style.display = 'none';
  }

  function productCard(p, showFamilyName, showAdded) {
    const card = document.createElement('div');
    card.className = 'line-card' + (p.discontinued ? ' line-card--discontinued' : '') + (p.featured ? ' line-card--featured' : '');
    const main = document.createElement('button');
    main.type = 'button';
    main.className = 'line-card-main';
    const dates = (p.refresh_history || []).length;
    const last = productLastDate(p);
    const meta = p.discontinued
      ? 'Discontinued' + (p.discontinued_date ? ' ' + formatAdminDate(p.discontinued_date) : ', date missing')
      : daysSinceText(last) || 'No dates yet';
    main.innerHTML =
      '<span class="line-card-icon">' + iconHtml(p.category, p.icon_url, 36) + '</span>' +
      '<span class="line-card-text">' +
        '<span class="line-card-name">' + escapeAttr(p.name) + (p.featured ? ' <span class="line-card-star" title="Featured on homepage">\u2605</span>' : '') + '</span>' +
        (showFamilyName ? '<span class="line-card-meta">' + escapeAttr(p.category || 'Other') + '</span>' : '') +
        '<span class="line-card-meta">' + escapeAttr([lifespanText(p), dates + ' date' + (dates === 1 ? '' : 's')].filter(Boolean).join(' \u00b7 ')) + '</span>' +
        (showAdded && p.created_at ? '<span class="line-card-meta">Added ' + escapeAttr(formatAdminDate(String(p.created_at).slice(0, 10))) + '</span>' : '') +
        '<span class="line-card-status' + (p.discontinued ? ' line-card-status--discontinued' : (!last ? ' line-card-status--empty' : '')) + '">' + escapeAttr(meta) + '</span>' +
        (p.discontinued && p.last_in_line ? '<span class="line-card-last">Last of the line</span>' : '') +
      '</span>';
    main.addEventListener('click', () => openProduct(p.id));

    const actions = document.createElement('div');
    actions.className = 'line-card-actions';
    const addDateBtn = document.createElement('button');
    addDateBtn.type = 'button';
    addDateBtn.className = 'admin-btn admin-btn--small admin-btn--primary';
    addDateBtn.textContent = '+ Date';
    addDateBtn.addEventListener('click', () => openProduct(p.id, { focusGeneration: true }));
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'admin-btn admin-btn--small admin-btn--ghost';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => openProduct(p.id));
    actions.appendChild(addDateBtn);
    actions.appendChild(editBtn);
    // Lit up while the product is on the homepage; tapping it again
    // takes it off. Discontinued products can be featured too.
    {
      const featureBtn = document.createElement('button');
      featureBtn.type = 'button';
      featureBtn.setAttribute('aria-pressed', p.featured ? 'true' : 'false');
      if (p.featured) {
        featureBtn.className = 'admin-btn admin-btn--small admin-btn--featured';
        featureBtn.textContent = '\u2605 Featured';
        featureBtn.title = 'On the homepage. Tap to take it off';
        featureBtn.addEventListener('click', () => unfeature(p));
      } else {
        featureBtn.className = 'admin-btn admin-btn--small admin-btn--ghost';
        featureBtn.textContent = '\u2606 Feature';
        featureBtn.title = 'Put this in a free homepage featured slot (up to 3)';
        featureBtn.addEventListener('click', () => makeFeatured(p));
      }
      actions.appendChild(featureBtn);
    }
    // While a release date is still ahead: in or out of the homepage
    // countdown in one tap, lit up green while it counts down.
    const today = new Date().toISOString().slice(0, 10);
    if (!p.discontinued && (p.refresh_history || []).some((d) => d >= today)) {
      const cdBtn = document.createElement('button');
      cdBtn.type = 'button';
      cdBtn.setAttribute('aria-pressed', p.in_countdown ? 'true' : 'false');
      if (p.in_countdown) {
        cdBtn.className = 'admin-btn admin-btn--small admin-btn--countdown is-on';
        cdBtn.textContent = '\u23f1 Counting down';
        cdBtn.title = 'In the homepage countdown. Tap to take it out';
        cdBtn.addEventListener('click', () => removeFromCountdown(p));
      } else {
        cdBtn.className = 'admin-btn admin-btn--small admin-btn--countdown';
        cdBtn.textContent = '\u23f1 Countdown';
        cdBtn.title = 'Add to the homepage countdown (up to ' + COUNTDOWN_MAX + ')';
        cdBtn.addEventListener('click', () => {
          const counting = cachedProducts.filter((x) => x.in_countdown && !x.discontinued && (x.refresh_history || []).some((d) => d >= today)).length;
          if (counting >= COUNTDOWN_MAX) {
            window.alert('The countdown already has ' + COUNTDOWN_MAX + ' products. Take one out first.');
            return;
          }
          addToCountdown(p, cdBtn);
        });
      }
      actions.appendChild(cdBtn);
    }
    card.appendChild(main);
    card.appendChild(actions);
    return card;
  }

  // From a product list, or from the search while another product is
  // open: the search clears so its results don't sit above the form.
  function openProduct(id, options) {
    if (productFormView.style.display !== 'none' && productFormDirty &&
        !window.confirm('Leave this product without saving your changes?')) return;
    if (productSearchInputEl) productSearchInputEl.value = '';
    document.getElementById('search-screen').style.display = 'none';
    editProduct(id, options);
  }

  // The free featured slot being filled from the strip (1-3), if any.
  let slotPickerFor = null;
  let slotPickerQuery = '';
  let focusSlotPicker = false;

  // A picker under the strip: a search box over a list of products, and
  // picking one calls onPick. Fills a featured slot, or adds a coming
  // product to the countdown.
  function stripPicker(opts) {
    const box = document.createElement('div');
    box.className = 'slot-picker';
    const head = document.createElement('div');
    head.className = 'slot-picker-head';
    const title = document.createElement('strong');
    title.textContent = opts.title;
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'slot-picker-close';
    close.textContent = '\u00d7';
    close.title = 'Close';
    close.setAttribute('aria-label', 'Close');
    close.addEventListener('click', opts.onClose);
    head.appendChild(title);
    head.appendChild(close);
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'admin-search-input slot-picker-search';
    input.placeholder = opts.placeholder;
    input.setAttribute('aria-label', opts.ariaLabel);
    input.autocomplete = 'off';
    input.value = opts.query || '';
    const list = document.createElement('div');
    list.className = 'slot-picker-list';
    function fill() {
      const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const matches = opts.candidates
        .filter((p) => words.every((w) => (p.name + ' ' + (p.category || '')).toLowerCase().includes(w)))
        .slice(0, words.length ? 12 : 8);
      list.innerHTML = '';
      if (!matches.length) {
        const none = document.createElement('p');
        none.className = 'slot-picker-empty';
        none.textContent = opts.empty(words.length > 0);
        list.appendChild(none);
        return;
      }
      matches.forEach((p) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'slot-picker-item';
        const icon = document.createElement('span');
        icon.className = 'slot-picker-icon';
        icon.innerHTML = iconHtml(p.category, p.icon_url, 26);
        const text = document.createElement('span');
        text.className = 'slot-picker-text';
        const name = document.createElement('span');
        name.className = 'slot-picker-name';
        name.textContent = p.name;
        const meta = document.createElement('span');
        meta.className = 'slot-picker-meta';
        meta.textContent = opts.meta(p);
        text.appendChild(name);
        text.appendChild(meta);
        item.appendChild(icon);
        item.appendChild(text);
        item.addEventListener('click', () => opts.onPick(p, item));
        list.appendChild(item);
      });
    }
    input.addEventListener('input', () => { opts.onQuery(input.value); fill(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); opts.onClose(); }
      if (e.key === 'Enter') {
        e.preventDefault();
        const first = list.querySelector('.slot-picker-item');
        if (first) first.click();
      }
    });
    fill();
    box.appendChild(head);
    box.appendChild(input);
    box.appendChild(list);
    // Only when just opened, so it never takes the cursor from elsewhere.
    if (focusSlotPicker) {
      focusSlotPicker = false;
      setTimeout(() => input.focus(), 0);
    }
    return box;
  }

  // Filling a featured slot: any product not featured yet, those on sale
  // first (newest release first), then discontinued ones (most recently
  // gone first). Picking one puts it in the slot.
  function slotPicker(slot, today) {
    const newest = (p) => (p.refresh_history || []).slice().sort().pop() || '';
    return stripPicker({
      title: 'Fill slot ' + slot + (slot === 1 ? ' (the big tile)' : ''),
      placeholder: 'Search products\u2026',
      ariaLabel: 'Search products to feature',
      query: slotPickerQuery,
      onQuery: (q) => { slotPickerQuery = q; },
      candidates: cachedProducts
        .filter((p) => !p.featured)
        .sort((a, b) => (!!a.discontinued !== !!b.discontinued ? (a.discontinued ? 1 : -1)
          : a.discontinued ? String(b.discontinued_date || '').localeCompare(String(a.discontinued_date || ''))
          : newest(b).localeCompare(newest(a))) || a.name.localeCompare(b.name)),
      meta: (p) => {
        if (p.discontinued) return [p.category, 'Discontinued' + (p.discontinued_date ? ' ' + formatAdminDate(p.discontinued_date) : '')].filter(Boolean).join(' \u00b7 ');
        const last = newest(p);
        return [p.category, last ? (last > today ? 'Coming ' : 'Released ') + formatAdminDate(last) : ''].filter(Boolean).join(' \u00b7 ');
      },
      empty: () => 'No products match.',
      onClose: () => { slotPickerFor = null; renderHomepageStrip(); },
      onPick: (p, item) => fillFeaturedSlot(p, slot, item),
    });
  }

  // The homepage countdown: up to ten coming products. The homepage
  // shows five, and the rest behind "+2 more coming".
  const COUNTDOWN_MAX = 10;
  let countdownPickerOpen = false;
  let countdownPickerQuery = '';

  // Adding to the countdown: products with a release date still to come
  // that aren't counting down yet, soonest first.
  function countdownPicker(today, count) {
    const due = (p) => (p.refresh_history || []).filter((d) => d >= today).sort()[0] || '';
    return stripPicker({
      title: 'Add a coming product to the countdown (' + count + ' of ' + COUNTDOWN_MAX + ')',
      placeholder: 'Search coming products\u2026',
      ariaLabel: 'Search coming products',
      query: countdownPickerQuery,
      onQuery: (q) => { countdownPickerQuery = q; },
      candidates: cachedProducts
        .filter((p) => !p.discontinued && !p.in_countdown && due(p))
        .sort((a, b) => due(a).localeCompare(due(b)) || a.name.localeCompare(b.name)),
      meta: (p) => [p.category, 'Coming ' + formatAdminDate(due(p))].filter(Boolean).join(' \u00b7 '),
      empty: (searching) => (searching
        ? 'No coming products match.'
        : 'No other product has a release date still to come. Give one a future release date, then add it here.'),
      onClose: () => { countdownPickerOpen = false; renderHomepageStrip(); },
      onPick: (p, item) => addToCountdown(p, item),
    });
  }

  async function addToCountdown(product, button) {
    if (button) button.disabled = true;
    const result = await client.from('products').update({ in_countdown: true }).eq('id', product.id);
    if (result.error) {
      window.alert('Failed to add "' + product.name + '" to the countdown: ' + result.error.message);
      if (button) button.disabled = false;
      return;
    }
    countdownPickerOpen = false;
    countdownPickerQuery = '';
    // The countdown is built into the page, so it needs a rebuild to show.
    const published = await rebuildSite();
    const statusEl = document.getElementById('publish-status');
    if (statusEl) {
      statusEl.textContent = published.ok
        ? product.name + ' is in the countdown. Live in about a minute.'
        : product.name + ' is in the countdown, but the rebuild didn\u2019t start (' + published.error + '). Press Publish changes.';
      statusEl.className = 'admin-hint admin-publish-status' + (published.ok ? ' is-ok' : ' is-error');
      adminToast(statusEl.textContent, published.ok);
    }
    loadProducts();
  }

  async function fillFeaturedSlot(product, slot, button) {
    if (button) button.disabled = true;
    const result = await client.from('products').update({ featured: true }).eq('id', product.id);
    if (result.error) {
      window.alert('Failed to feature "' + product.name + '": ' + result.error.message);
      if (button) button.disabled = false;
      return;
    }
    await setFeaturedSlot(product.id, slot);
    savedForLater(product.name + ' is featured.', product.name);
    slotPickerFor = null;
    slotPickerQuery = '';
    loadProducts();
  }

  // Top of the product lists: what the homepage shows right now, each
  // with an x to take it off, so nothing has to be hunted for.
  function renderHomepageStrip() {
    const strip = document.getElementById('homepage-strip');
    if (!strip) return;
    const searching = productSearchInputEl && productSearchInputEl.value.trim();
    const today = new Date().toISOString().slice(0, 10);
    const byId = (id) => cachedProducts.find((p) => String(p.id) === String(id));
    const counting = cachedProducts
      .map((p) => ({ p, due: (p.refresh_history || []).filter((d) => d >= today).sort()[0] }))
      .filter((x) => x.p.in_countdown && x.due)
      .sort((a, b) => (a.due < b.due ? -1 : 1));
    strip.innerHTML = '';
    strip.hidden = !!searching;

    function chip(text, product, removeTitle, onRemove, onOpen, openTitle) {
      const wrap = document.createElement('span');
      wrap.className = 'homepage-chip';
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'homepage-chip-name';
      open.textContent = text;
      open.title = openTitle || 'Edit ' + product.name;
      open.addEventListener('click', onOpen || (() => openProduct(product.id)));
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'homepage-chip-x';
      x.textContent = '\u00d7';
      x.title = removeTitle;
      x.setAttribute('aria-label', removeTitle);
      x.addEventListener('click', onRemove);
      wrap.appendChild(open);
      wrap.appendChild(x);
      return wrap;
    }
    function row(label, chips) {
      const r = document.createElement('div');
      r.className = 'homepage-strip-row';
      const l = document.createElement('span');
      l.className = 'homepage-strip-label';
      l.textContent = label;
      r.appendChild(l);
      chips.forEach((c) => r.appendChild(c));
      strip.appendChild(r);
    }

    const slots = featuredSlots();
    row('\u2605 Featured', slots.map((id, i) => {
      const p = id && byId(id);
      if (!p) {
        // A free slot opens a picker to fill it from here.
        const empty = document.createElement('button');
        empty.type = 'button';
        empty.className = 'homepage-chip homepage-chip--empty homepage-chip--add' + (slotPickerFor === i + 1 ? ' is-open' : '');
        empty.textContent = '+ Fill slot ' + (i + 1);
        empty.title = 'Pick a product for slot ' + (i + 1) + (i === 0 ? ' (the big tile)' : '');
        empty.setAttribute('aria-expanded', slotPickerFor === i + 1 ? 'true' : 'false');
        empty.addEventListener('click', () => {
          slotPickerFor = slotPickerFor === i + 1 ? null : i + 1;
          slotPickerQuery = '';
          countdownPickerOpen = false;
          focusSlotPicker = true;
          renderHomepageStrip();
        });
        return empty;
      }
      return chip((i + 1) + '. ' + p.name, p, 'Take ' + p.name + ' off the homepage', () => unfeature(p));
    }));
    if (slotPickerFor && !slots[slotPickerFor - 1]) strip.appendChild(slotPicker(slotPickerFor, today));
    else slotPickerFor = null;
    // The countdown: what's counting down, and while there's room (five),
    // a picker to add another coming product from here.
    const countdownChips = counting.map((x) => chip(x.p.name + ' \u00b7 ' + formatAdminDate(x.due), x.p,
      'Take ' + x.p.name + ' out of the countdown', () => removeFromCountdown(x.p)));
    if (counting.length < COUNTDOWN_MAX) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'homepage-chip homepage-chip--empty homepage-chip--add' + (countdownPickerOpen ? ' is-open' : '');
      add.textContent = '+ Add a coming product';
      add.title = 'Count down to another product (up to ' + COUNTDOWN_MAX + ')';
      add.setAttribute('aria-expanded', countdownPickerOpen ? 'true' : 'false');
      add.addEventListener('click', () => {
        countdownPickerOpen = !countdownPickerOpen;
        countdownPickerQuery = '';
        slotPickerFor = null;
        focusSlotPicker = true;
        renderHomepageStrip();
      });
      countdownChips.push(add);
    } else {
      countdownPickerOpen = false;
    }
    // Every coming product, as tiles here in the admin.
    const comingLink = document.createElement('button');
    comingLink.type = 'button';
    comingLink.className = 'homepage-chip homepage-chip--link';
    comingLink.textContent = 'All coming soon (' + comingProducts().length + ') \u2192';
    comingLink.title = 'Every product with a release date still ahead';
    comingLink.addEventListener('click', openComingList);
    countdownChips.push(comingLink);
    row('\u23f1 Countdown', countdownChips);
    if (countdownPickerOpen) strip.appendChild(countdownPicker(today, counting.length));
    // The next results: the line under the homepage countdown (or the
    // countdown itself when nothing else is coming). Hidden until the
    // earnings table exists.
    if (earningsTableReady) {
      const e = nextEarningsRow;
      if (e) {
        const name = 'Q' + e.fiscal_quarter + ' FY' + e.fiscal_year;
        row('$ Earnings', [chip(name + ' results \u00b7 ' + formatAdminDate(e.report_date) + (e.report_time ? ', ' + e.report_time : ''), null,
          'Delete ' + name, () => deleteNextEarnings(e), () => openEarningsTab(e), 'Edit ' + name)]);
      } else {
        const add = document.createElement('button');
        add.type = 'button';
        add.className = 'homepage-chip homepage-chip--empty homepage-chip--add';
        add.textContent = '+ Add the next quarter';
        add.addEventListener('click', () => openEarningsTab(null));
        row('$ Earnings', [add]);
      }
    }
  }

  // Products retired on the day their replacement reached shops, when
  // that replacement's announced date is on record: Apple usually drops
  // the old model the day the new one is announced, and the "Retire it"
  // buttons used the release date until October 2026. Listed above the
  // strip with a one-tap fix, or "Leave it" to stop asking.
  const RETIRE_OK_KEY = 'admin-retire-date-ok';
  function retireDateChecks() {
    let ok = [];
    try { ok = JSON.parse(localStorage.getItem(RETIRE_OK_KEY) || '[]'); } catch (e) { ok = []; }
    return cachedProducts.map((p) => {
      if (!p.discontinued || !p.discontinued_date) return null;
      const next = (p.replaced_by && cachedProducts.find((q) => q.slug === p.replaced_by)) ||
        cachedProducts.find((q) => q.previous_model === p.slug);
      if (!next) return null;
      const release = successorReleaseDate(next);
      const announced = successorRetireDate(next);
      if (!announced || announced === release || p.discontinued_date !== release) return null;
      if (ok.indexOf(p.id + ':' + p.discontinued_date) !== -1) return null;
      return { p, next, release, announced };
    }).filter(Boolean);
  }

  function renderRetireCheck() {
    const box = document.getElementById('retire-check');
    if (!box) return;
    const searching = productSearchInputEl && productSearchInputEl.value.trim();
    const checks = searching ? [] : retireDateChecks();
    box.innerHTML = '';
    box.hidden = !checks.length;
    if (!checks.length) return;
    const head = document.createElement('p');
    head.className = 'retire-check-head';
    head.textContent = 'Discontinued dates to check: these were retired on the day their replacement reached shops, but Apple usually drops a model the day its replacement is announced.';
    box.appendChild(head);
    checks.forEach((c) => {
      const row = document.createElement('div');
      row.className = 'retire-check-row';
      const text = document.createElement('span');
      text.className = 'retire-check-text';
      text.textContent = c.p.name + ': ' + formatAdminDate(c.release) + ' \u2192 ' + formatAdminDate(c.announced) + ' (' + c.next.name + ' announced)';
      const fix = document.createElement('button');
      fix.type = 'button';
      fix.className = 'admin-btn admin-btn--small admin-btn--primary';
      fix.textContent = 'Use ' + formatAdminDate(c.announced);
      fix.addEventListener('click', () => fixRetireDates([c]));
      const leave = document.createElement('button');
      leave.type = 'button';
      leave.className = 'admin-btn admin-btn--small admin-btn--ghost';
      leave.textContent = 'Leave it';
      leave.title = 'The release date is right for this one: stop asking';
      leave.addEventListener('click', () => {
        let ok = [];
        try { ok = JSON.parse(localStorage.getItem(RETIRE_OK_KEY) || '[]'); } catch (e) { ok = []; }
        ok.push(c.p.id + ':' + c.p.discontinued_date);
        try { localStorage.setItem(RETIRE_OK_KEY, JSON.stringify(ok)); } catch (e) { /* private mode: asks again next time */ }
        renderRetireCheck();
      });
      row.appendChild(text);
      row.appendChild(fix);
      row.appendChild(leave);
      box.appendChild(row);
    });
    if (checks.length > 1) {
      const all = document.createElement('button');
      all.type = 'button';
      all.className = 'admin-btn admin-btn--small admin-btn--primary retire-check-all';
      all.textContent = 'Fix all ' + checks.length;
      all.addEventListener('click', () => fixRetireDates(checks));
      box.appendChild(all);
    }
  }

  async function fixRetireDates(checks) {
    const list = checks.map((c) => c.p.name + ' \u2192 ' + formatAdminDate(c.announced)).join('\n');
    if (!window.confirm('Change the discontinued date of:\n\n' + list + '\n\nPress Publish at the top afterwards to update the site.')) return;
    for (const c of checks) {
      const result = await client.from('products').update({ discontinued_date: c.announced }).eq('id', c.p.id);
      if (result.error) window.alert('Could not update ' + c.p.name + ': ' + result.error.message);
    }
    savedForLater('Discontinued dates updated.');
    await loadProducts();
  }

  let nextEarningsRow = null;
  let earningsTableReady = false;
  async function loadNextEarnings() {
    const today = new Date().toISOString().slice(0, 10);
    try {
      const { data, error } = await client.from('earnings').select('*').gte('report_date', today).order('report_date', { ascending: true }).limit(1);
      earningsTableReady = !error;
      nextEarningsRow = !error && data && data.length ? data[0] : null;
    } catch (err) {
      earningsTableReady = false;
      nextEarningsRow = null;
    }
  }

  // Straight to that quarter's form on the Earnings tab (a new one with
  // no row).
  function openEarningsTab(row) {
    const tabBtn = document.querySelector('.admin-tab-btn[data-tab="earnings"]');
    if (tabBtn) tabBtn.click();
    openEarningsForm(row);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function deleteNextEarnings(row) {
    const name = 'Q' + row.fiscal_quarter + ' FY' + row.fiscal_year;
    if (!window.confirm('Delete ' + name + ' results (' + formatAdminDate(row.report_date) + ')?\n\nIt comes off the homepage and the Earnings page. The site rebuilds straight away.')) return;
    const { error } = await client.from('earnings').delete().eq('id', row.id);
    if (error) {
      window.alert('Could not delete ' + name + ': ' + error.message);
      return;
    }
    const published = await rebuildSite();
    const statusEl = document.getElementById('publish-status');
    if (statusEl) {
      statusEl.textContent = published.ok
        ? name + ' deleted. Live in about a minute.'
        : name + ' deleted, but the rebuild didn\u2019t start (' + published.error + '). Press Publish changes.';
      statusEl.className = 'admin-hint admin-publish-status' + (published.ok ? ' is-ok' : ' is-error');
    }
    await loadNextEarnings();
    renderHomepageStrip();
  }

  async function removeFromCountdown(product) {
    if (!window.confirm('Take ' + product.name + ' out of the homepage countdown?\n\nThe site rebuilds straight away, live in about a minute.')) return;
    const result = await client.from('products').update({ in_countdown: false }).eq('id', product.id);
    if (result.error) {
      window.alert('Failed to update "' + product.name + '": ' + result.error.message);
      return;
    }
    // The countdown is built into the page, so it needs a rebuild to go.
    const published = await rebuildSite();
    const statusEl = document.getElementById('publish-status');
    if (statusEl) {
      statusEl.textContent = published.ok
        ? product.name + ' is out of the countdown. Live in about a minute.'
        : product.name + ' is out of the countdown, but the rebuild didn\u2019t start (' + published.error + '). Press Publish changes.';
      statusEl.className = 'admin-hint admin-publish-status' + (published.ok ? ' is-ok' : ' is-error');
      adminToast(statusEl.textContent, published.ok);
    }
    loadProducts();
  }

  // Products with a release date still ahead, soonest first.
  function comingProducts() {
    const today = new Date().toISOString().slice(0, 10);
    const due = (p) => (p.refresh_history || []).filter((d) => d >= today).sort()[0] || '';
    return cachedProducts
      .filter((p) => !p.discontinued && due(p))
      .sort((a, b) => due(a).localeCompare(due(b)) || a.name.localeCompare(b.name));
  }
  function openAllList() {
    if (productFormView.style.display !== 'none' && productFormDirty &&
        !window.confirm('Leave this product without saving your changes?')) return;
    allView = true;
    comingView = false;
    selectedFamily = null;
    if (productSearchInputEl) productSearchInputEl.value = '';
    showProductList();
    renderProductList();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function openComingList() {
    if (productFormView.style.display !== 'none' && productFormDirty &&
        !window.confirm('Leave this product without saving your changes?')) return;
    comingView = true;
    allView = false;
    selectedFamily = null;
    if (productSearchInputEl) productSearchInputEl.value = '';
    showProductList();
    renderProductList();
    const screen = document.getElementById('coming-screen');
    if (screen) screen.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  // Where the Products tab is (a family's list, or the Coming soon list)
  // goes in the address, so a refresh comes back to it rather than to the
  // family tiles. An open product keeps its own address (?edit=).
  function productsListSearch() {
    return comingView ? '?coming=1' : allView ? '?all=1' : selectedFamily ? '?family=' + encodeURIComponent(selectedFamily) : '';
  }
  let productsUrlReady = false; // not until the page has read the address it opened on
  function syncProductsUrl() {
    if (!productsUrlReady || !window.history || !window.history.replaceState) return;
    if (productFormView.style.display !== 'none') return;
    const activeTab = document.querySelector('.admin-tab-btn.active');
    if (activeTab && activeTab.getAttribute('data-tab') !== 'products') return;
    const next = window.location.pathname + productsListSearch();
    if (window.location.pathname + window.location.search + window.location.hash !== next) {
      window.history.replaceState(window.history.state, '', next);
    }
  }

  function renderProductList() {
    renderRetireCheck();
    renderHomepageStrip();
    renderFamilyTiles();
    syncProductsUrl();
    const query = productSearchInputEl ? productSearchInputEl.value.trim().toLowerCase() : '';

    // Searching jumps straight to matching products, from either list
    // screen. While a product is open the results show above its form.
    if (query) {
      document.getElementById('family-screen').style.display = 'none';
      document.getElementById('products-screen').style.display = 'none';
      const searchScreen = document.getElementById('search-screen');
      const results = document.getElementById('search-results');
      searchScreen.style.display = '';
      results.innerHTML = '';
      // "Watch 12" should find "Apple Watch Series 12": each word has to
      // appear somewhere in the name or family, in any order, rather than
      // the whole phrase appearing as typed.
      const words = query.split(/\s+/).filter(Boolean);
      const matches = cachedProducts
        .filter((p) => {
          const haystack = ((p.name || '') + ' ' + (p.category || '')).toLowerCase();
          return words.every((word) => haystack.includes(word));
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      if (!matches.length) {
        results.textContent = 'No products match your search.';
        return;
      }
      matches.forEach((p) => results.appendChild(productCard(p, true)));
      return;
    }
    document.getElementById('search-screen').style.display = 'none';
    const comingScreen = document.getElementById('coming-screen');
    if (comingScreen) comingScreen.style.display = 'none';

    // The Coming soon list: one tile per product, soonest first.
    if (comingView && comingScreen) {
      document.getElementById('family-screen').style.display = 'none';
      document.getElementById('products-screen').style.display = 'none';
      comingScreen.style.display = '';
      const list = document.getElementById('coming-list');
      const coming = comingProducts();
      document.getElementById('coming-count').textContent = coming.length + ' product' + (coming.length === 1 ? '' : 's');
      list.innerHTML = '';
      if (!coming.length) list.textContent = 'Nothing has a release date still ahead. Add a future release date to a product and it shows here.';
      coming.forEach((p) => list.appendChild(productCard(p, true)));
      return;
    }

    if (!selectedFamily && !allView) {
      showFamilyScreen();
      return;
    }

    // A family is open (or All products), so show its products on their
    // own screen.
    document.getElementById('family-screen').style.display = 'none';
    document.getElementById('products-screen').style.display = '';
    const familyLabel = document.getElementById('products-screen-family');
    familyLabel.innerHTML = allView
      ? '<span>All products (' + cachedProducts.length + ')</span>'
      : iconHtml(selectedFamily, null, 22) + '<span>' + escapeAttr(selectedFamily) + '</span>';
    productListEl.innerHTML = '';
    const inFamily = sortFamilyProducts(allView ? cachedProducts : cachedProducts
      .filter((p) => (p.category || '').trim().toLowerCase() === selectedFamily.toLowerCase()), productSort);
    document.querySelectorAll('[data-product-sort]').forEach((btn) => {
      const on = btn.getAttribute('data-product-sort') === productSort;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    // A family whose last product is marked: said once, above the tiles.
    const endedNote = document.getElementById('line-ended-note');
    const last = !allView && inFamily.length && inFamily.every((p) => p.discontinued) && inFamily.find((p) => p.last_in_line);
    if (endedNote) {
      endedNote.hidden = !last;
      endedNote.textContent = last ? 'Line ended' + (last.discontinued_date ? ' ' + formatAdminDate(last.discontinued_date) : '') + ': the ' + last.name + ' was the last ' + selectedFamily + '.' : '';
    }
    inFamily.forEach((p) => productListEl.appendChild(productCard(p, allView, productSort === 'added')));

    const newCard = document.createElement('button');
    newCard.type = 'button';
    newCard.className = 'line-card line-card--new';
    newCard.innerHTML = '<span class="family-tile-plus">+</span><span>' + (allView ? 'Add a product' : 'Add a product to ' + escapeAttr(selectedFamily)) + '</span>';
    newCard.addEventListener('click', () => startNewProduct(allView ? undefined : { category: selectedFamily }));
    productListEl.appendChild(newCard);
  }

  const productSearchInputEl = document.getElementById('product-search-input');
  if (productSearchInputEl) productSearchInputEl.addEventListener('input', renderProductList);

  // A family's products in order: by when they came out (their life on
  // sale, newest or oldest first), when they were added here, or A to Z.
  // The choice is remembered on this device.
  const PRODUCT_SORT_KEY = 'admin-product-sort';
  let productSort = 'newest';
  try { productSort = localStorage.getItem(PRODUCT_SORT_KEY) || 'newest'; } catch (e) { /* private mode */ }
  function productFirstDate(p) {
    const dates = (p.refresh_history || []).slice().sort();
    return p.original_launch_date || dates[0] || '';
  }
  function sortFamilyProducts(list, mode) {
    const byName = (a, b) => a.name.localeCompare(b.name);
    const sorted = list.slice();
    if (mode === 'name') {
      return sorted.sort((a, b) => (!!a.discontinued !== !!b.discontinued ? (a.discontinued ? 1 : -1) : byName(a, b)));
    }
    if (mode === 'added') {
      return sorted.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')) || byName(a, b));
    }
    // Newest or oldest by first date; a product with no dates yet (just
    // added) goes at the top of Newest and the end of Oldest.
    return sorted.sort((a, b) => {
      const da = productFirstDate(a);
      const db = productFirstDate(b);
      if (!da || !db) return (!da && !db) ? byName(a, b) : (!da ? -1 : 1) * (mode === 'oldest' ? -1 : 1);
      const cmp = da.localeCompare(db) || (productLastDate(a) || '').localeCompare(productLastDate(b) || '');
      return (mode === 'oldest' ? cmp : -cmp) || byName(a, b);
    });
  }
  document.querySelectorAll('[data-product-sort]').forEach((btn) => {
    btn.addEventListener('click', () => {
      productSort = btn.getAttribute('data-product-sort');
      try { localStorage.setItem(PRODUCT_SORT_KEY, productSort); } catch (e) { /* private mode */ }
      renderProductList();
    });
  });

  // "Oct 2001 – Apr 2003", "Since Sep 2025" or "Coming Nov 2026": how long
  // the product was (or has been) on sale, for the tiles.
  function lifespanText(p) {
    const today = new Date().toISOString().slice(0, 10);
    const first = productFirstDate(p);
    if (!first) return '';
    const month = (d) => new Date(String(d).slice(0, 10) + 'T12:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    if (p.discontinued) return month(first) + (p.discontinued_date ? ' \u2013 ' + month(p.discontinued_date) : '');
    return (first > today ? 'Coming ' : 'Since ') + month(first);
  }

  // Home and New product sit either side of the pinned search, so they
  // are on screen from anywhere in the Products tab, mid-form included.
  function okToLeaveForm() {
    return productFormView.style.display === 'none' || !productFormDirty ||
      window.confirm('Leave this product without saving your changes?');
  }
  document.getElementById('admin-home-btn').addEventListener('click', () => {
    if (!okToLeaveForm()) return;
    selectedFamily = null;
    comingView = false;
    allView = false;
    editingId = null;
    editingSlug = null;
    if (productSearchInputEl) productSearchInputEl.value = '';
    if (window.history && window.history.pushState) window.history.pushState({}, '', '/admin/');
    showProductList();
    renderProductList();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.getElementById('admin-new-btn').addEventListener('click', () => {
    if (!okToLeaveForm()) return;
    if (productSearchInputEl) productSearchInputEl.value = '';
    document.getElementById('search-screen').style.display = 'none';
    startNewProduct();
  });

  // --- Step 3: dates.

  function detailFor(date) {
    if (!currentGenerationDetails[date]) currentGenerationDetails[date] = {};
    return currentGenerationDetails[date];
  }

  // A release time as stored ("9am ET", "8:30pm UK") from the form's
  // clock (24-hour "09:00") and zone, and back. The site's countdowns
  // read the same words (FactsKit.eventStartMs, app.js countdownTarget).
  function releaseTimeText(clock, zone) {
    const m = /^(\d{1,2}):(\d{2})/.exec(clock || '');
    if (!m) return null;
    const h = +m[1];
    const min = +m[2];
    const h12 = h % 12 || 12;
    return h12 + (min ? ':' + String(min).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm') + ' ' + (zone || 'UK');
  }
  function releaseTimeParts(text) {
    const m = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\s*([A-Za-z]{2,4})?/i.exec(text || '');
    if (!m) return { clock: '', zone: 'UK' };
    let h = +m[1];
    const ampm = (m[3] || '').toLowerCase();
    if (ampm === 'pm' && h < 12) h += 12;
    if (ampm === 'am' && h === 12) h = 0;
    return { clock: String(h).padStart(2, '0') + ':' + String(+(m[2] || 0)).padStart(2, '0'), zone: (m[4] || 'UK').toUpperCase() };
  }
  function setReleaseTimeFields(text) {
    const parts = releaseTimeParts(text);
    document.getElementById('release_time_clock').value = text ? parts.clock : '';
    const zoneEl = document.getElementById('release_time_zone');
    zoneEl.value = Array.from(zoneEl.options).some((o) => o.value === parts.zone) ? parts.zone : 'UK';
  }
  const releaseTimeClearBtn = document.getElementById('release_time_clear');
  if (releaseTimeClearBtn) releaseTimeClearBtn.addEventListener('click', () => { setReleaseTimeFields(null); productFormDirty = true; });
  // The pre-order time: the same clock and zone, for when pre-orders open.
  function setPreorderTimeFields(text) {
    const parts = releaseTimeParts(text);
    document.getElementById('preorder_time_clock').value = text ? parts.clock : '';
    const zoneEl = document.getElementById('preorder_time_zone');
    zoneEl.value = Array.from(zoneEl.options).some((o) => o.value === parts.zone) ? parts.zone : 'UK';
  }

  // The upcoming release: the soonest date still ahead, today included
  // (a release today is still to come until its moment; null if none).
  function upcomingReleaseDate() {
    const today = new Date().toISOString().slice(0, 10);
    return currentRefreshHistory.filter((d) => d >= today).sort()[0] || null;
  }
  const isFullDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');

  const precisionOf = (d) => (/^\d{4}$/.test(d || '') ? 'year' : /^\d{4}-\d{2}$/.test(d || '') ? 'month' : 'day');
  // Any of the three: "2001-01-09", "2001-01" or "2001".
  const anyDate = (d) => /^\d{4}(-\d{2}(-\d{2})?)?$/.test(d || '');
  // The first and last day a date can mean ("1985" is any day that year).
  const dateFloor = (d) => (/^\d{4}$/.test(d) ? d + '-01-01' : /^\d{4}-\d{2}$/.test(d) ? d + '-01' : d);
  const dateCeil = (d) => {
    if (/^\d{4}$/.test(d)) return d + '-12-31';
    if (/^\d{4}-\d{2}$/.test(d)) return d + '-' + String(new Date(+d.slice(0, 4), +d.slice(5, 7), 0).getDate()).padStart(2, '0');
    return d;
  };
  // A place on an object for a control's state across redraws, left out
  // of anything saved (it isn't enumerable).
  function uiState(obj) {
    if (!obj._ui) Object.defineProperty(obj, '_ui', { value: {}, enumerable: false });
    return obj._ui;
  }

  const UPDATE_KINDS = [
    { value: 'release', label: 'Release' },
    { value: 'update', label: 'Update' },
    { value: 'colour', label: 'New colour' },
    { value: 'price', label: 'Price change' },
  ];
  const blankUpdate = () => ({ date: null, kind: 'release', note: '' });
  const updateIsBlank = (u) => !u || (!u.date && !(u.note || '').trim());

  // --- End of the line: on the Discontinued row, for the last product of
  // its family (the family's page then says the line has ended).
  function paintEndOfLine() {
    const btn = document.getElementById('end_of_line_btn');
    const box = document.getElementById('last_in_line');
    const hint = document.getElementById('last-in-line-text');
    if (!btn || !box) return;
    const show = !!currentDiscontinuedDate;
    btn.hidden = !show;
    btn.setAttribute('aria-pressed', box.checked ? 'true' : 'false');
    btn.classList.toggle('is-on', box.checked);
    btn.textContent = box.checked ? '✓ End of the line: chosen' : 'End of the line';
    btn.title = box.checked ? 'Chosen. Tap again to undo.' : 'Tap if Apple ended the line with this product';
    if (hint) {
      hint.hidden = !show;
      const family = canonicalFamily(document.getElementById('category').value);
      hint.textContent = box.checked
        ? 'The last ' + (family || 'of its family') + ': Apple ended the ' + (family ? family + ' ' : '') + 'line with this one, and the family’s page says so. Only one product per family can be the last.'
        : 'Tap “End of the line” if Apple ended the ' + (family ? family + ' ' : '') + 'line with this one.';
    }
  }
  document.getElementById('end_of_line_btn').addEventListener('click', () => {
    const box = document.getElementById('last_in_line');
    box.checked = !box.checked;
    productFormDirty = true;
    paintEndOfLine();
  });

  // --- Models discontinued separately: three lines on the Discontinued
  // row, each a date and which model. Kept apart from the release updates
  // while editing; on save each joins the release current on its date.
  function takeDroppedFromDetails(details) {
    const out = [];
    Object.keys(details || {}).forEach((d) => {
      const info = details[d];
      if (!info || !Array.isArray(info.updates)) return;
      info.updates.forEach((u) => { if (u && u.kind === 'dropped') out.push({ date: u.date || null, note: u.note || '' }); });
      info.updates = info.updates.filter((u) => !(u && u.kind === 'dropped'));
    });
    return out.sort((a, b) => ((a.date || '') < (b.date || '') ? -1 : 1)).slice(0, MAX_DROPPED);
  }
  // The release a model's discontinuation belongs to: the newest one out by
  // then (the first release, if it's earlier than all of them).
  function releaseForDate(date, history) {
    const list = (history || []).slice().sort();
    if (!list.length) return null;
    return list.filter((d) => d <= date).pop() || list[0];
  }
  const droppedIsBlank = (u) => !u || (!u.date && !(u.note || '').trim());
  // The whole product's discontinued date: the last model line's, kept in
  // step as lines change, unless a different date was typed above.
  const lastDroppedDate = () => currentDropped.filter((u) => u && anyDate(u.date)).map((u) => u.date).sort().pop() || null;
  function syncDiscontinuedFromModels(before) {
    const after = lastDroppedDate();
    if (after === before) return;
    if (!currentDiscontinuedDate || currentDiscontinuedDate === before) {
      currentDiscontinuedDate = after;
      updateStatusReadout();
    }
  }

  // Pasting a date into any date box in the product form, written any
  // usual way ("19 September 2025", "Sept 19, 2025", "19/09/2025",
  // "2025-09-19") or inside a sentence from a press release. With no year
  // ("Friday, September 19") it takes the one nearest today. A sentence
  // with several dates gives each row its own: the date after "pre-order"
  // for Pre-orders, after "availability" for the release, and so on.
  const PASTE_MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  function pasteYear(m, d) {
    const now = Date.now();
    const y0 = new Date().getUTCFullYear();
    let best = null;
    [y0 - 1, y0, y0 + 1].forEach((y) => {
      const iso = isoFromParts(y, m, d);
      if (!iso) return;
      const gap = Math.abs(Date.parse(iso + 'T12:00:00Z') - now);
      if (!best || gap < best.gap) best = { iso, gap };
    });
    return best ? best.iso : null;
  }
  function datesInText(text) {
    const found = [];
    const add = (index, length, iso) => {
      if (!iso) return;
      if (found.some((f) => index < f.index + f.length && f.index < index + length)) return;
      found.push({ index, length, iso });
    };
    const year2 = (y) => (y.length === 2 ? 2000 + +y : +y);
    let m;
    const iso = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/g;
    while ((m = iso.exec(text))) add(m.index, m[0].length, isoFromParts(+m[1], +m[2], +m[3]));
    const num = /\b(\d{1,2})[\/.](\d{1,2})[\/.](\d{4}|\d{2})\b/g;
    while ((m = num.exec(text))) {
      const y = year2(m[3]);
      add(m.index, m[0].length, isoFromParts(y, +m[2], +m[1]) || isoFromParts(y, +m[1], +m[2]));
    }
    const dayFirst = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + PASTE_MONTH + '\\b\\.?,?(?:\\s+(\\d{4}))?', 'gi');
    while ((m = dayFirst.exec(text))) {
      const mon = typedMonthIndex(m[2]) + 1;
      add(m.index, m[0].length, m[3] ? isoFromParts(+m[3], mon, +m[1]) : pasteYear(mon, +m[1]));
    }
    const monthFirst = new RegExp('\\b' + PASTE_MONTH + '\\b\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?', 'gi');
    while ((m = monthFirst.exec(text))) {
      const mon = typedMonthIndex(m[1]) + 1;
      add(m.index, m[0].length, m[3] ? isoFromParts(+m[3], mon, +m[2]) : pasteYear(mon, +m[2]));
    }
    return found.sort((a, b) => a.index - b.index);
  }
  // A month on its own ("March 2027", "2027-03") for the month box.
  function monthInText(text) {
    const m = new RegExp('\\b' + PASTE_MONTH + '\\b\\.?,?\\s+(\\d{4})\\b', 'i').exec(text) || null;
    if (m) return m[2] + '-' + String(typedMonthIndex(m[1]) + 1).padStart(2, '0');
    const n = /\b(\d{4})-(\d{1,2})\b/.exec(text);
    return n && +n[2] >= 1 && +n[2] <= 12 ? n[1] + '-' + String(+n[2]).padStart(2, '0') : null;
  }
  const PASTE_WORDS = {
    launch: /launch|introduc|first|debut/i,
    announced: /announc|unveil|introduc|today/i,
    preorder: /pre-?order|order/i,
    release: /availab|in stores|release|arriv|on sale|ship|launch/i,
    discontinued: /discontinu|retir|no longer/i,
  };
  function pastedDate(text, row) {
    const dates = datesInText(text);
    if (!dates.length) return null;
    const words = PASTE_WORDS[row];
    if (words && dates.length > 1) {
      let prevEnd = 0;
      for (const d of dates) {
        const before = text.slice(Math.max(prevEnd, d.index - 80), d.index);
        if (words.test(before)) return d.iso;
        prevEnd = d.index + d.length;
      }
    }
    return dates[0].iso;
  }
  productForm.addEventListener('paste', (e) => {
    const input = e.target;
    if (!input || input.tagName !== 'INPUT' || (input.type !== 'date' && input.type !== 'month')) return;
    const text = ((e.clipboardData || window.clipboardData) && (e.clipboardData || window.clipboardData).getData('text')) || '';
    if (!text.trim()) return;
    e.preventDefault();
    const row = (input.id.match(/^(launch|announced|preorder|release|discontinued)_date_input$/) || [])[1];
    let value = null;
    if (input.type === 'month') value = monthInText(text) || ((pastedDate(text, 'release') || '').slice(0, 7) || null);
    else value = pastedDate(text, row);
    if (!value) {
      adminToast('No date found in what you pasted. Try 19 September 2025 or 19/09/2025.', false);
      return;
    }
    input.value = value;
    input.classList.remove('is-suggested');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });


  // ===== The Dates panel (step 3) =====
  // One line for each date, in the order they happen: Announced,
  // Pre-orders, Launched, Released (a group of lines for each release),
  // then Discontinued. Every date is three menus, Day / Month / Year;
  // the day, or the day and the month, can be left blank when only the
  // month or the year is known ("2001-01", "2001").
  //
  // What is saved stays as it was: currentRefreshHistory (the release
  // dates), currentGenerationDetails (each release's name, announced,
  // pre-order dates and updates, by release date), the launch and
  // discontinued dates, and currentDropped. relRows is the panel's own
  // list of release groups, so a release can sit there before it has a
  // date (its other dates wait in row.pend until it does).
  const MAX_DROPPED = 3;
  const MAX_UPDATES = 5;
  // Models discontinued before the rest (the 32GB on one date, the 64GB on
  // another): up to three, { date, note }. Saved with the release that was
  // current on that date, as updates of kind 'dropped'.
  let currentDropped = [];
  // A product opened with model lines but no whole-product date: it takes
  // the last model's date (set once its dates have loaded).
  let pendingModelsDiscontinued = null;

  let relRows = [];
  let relRowSeq = 0;
  const blankPend = () => ({ name: '', announced: null, preorder: null, updates: [] });
  const newRelRow = (date) => ({ id: 'r' + (++relRowSeq), date: date || null, pend: blankPend() });
  // Each line's three menus as last left, by line: { d, m, y, shown,
  // cleared }. Kept across redraws, so a half-picked date isn't lost.
  let lineUi = {};
  const lineState = (key) => lineUi[key] || (lineUi[key] = {});

  function sortRelRows() {
    const dated = relRows.filter((r) => r.date).sort((a, b) => (a.date < b.date ? -1 : 1));
    relRows = dated.concat(relRows.filter((r) => !r.date));
  }
  function rowGet(row, field) {
    const src = row.date ? (currentGenerationDetails[row.date] || {}) : row.pend;
    return src[field] || (field === 'name' ? '' : null);
  }
  function rowSet(row, field, value) {
    (row.date ? detailFor(row.date) : row.pend)[field] = value;
  }
  function rowUpdates(row) {
    const src = row.date ? detailFor(row.date) : row.pend;
    if (!Array.isArray(src.updates)) src.updates = [];
    return src.updates;
  }
  const rowHasData = (row) => !!(rowGet(row, 'announced') || rowGet(row, 'preorder') || (rowGet(row, 'name') || '').trim() ||
    rowUpdates(row).some((u) => !updateIsBlank(u)));

  // --- A date as three menus.
  const pad2 = (n) => String(n).padStart(2, '0');
  const partsOf = (v) => ({ y: v ? v.slice(0, 4) : '', m: v ? v.slice(5, 7) : '', d: v ? v.slice(8, 10) : '' });
  // What the three menus make: { empty }, { value } or { problem } when
  // they don't make a date yet (a day with no month, anything with no year).
  function trioValue(p) {
    if (!p.y && !p.m && !p.d) return { empty: true };
    if (!p.y) return { problem: 'Pick the year too.' };
    if (!p.m) return p.d ? { problem: 'Pick the month too, or set the day back to “Day”.' } : { value: p.y };
    if (!p.d) return { value: p.y + '-' + p.m };
    // The 31st of a 30-day month is its last day.
    const last = new Date(+p.y, +p.m, 0).getDate();
    return { value: p.y + '-' + p.m + '-' + pad2(Math.min(+p.d, last)) };
  }
  const DAY_OPTIONS = '<option value="">Day</option>' + Array.from({ length: 31 }, (x, i) => '<option value="' + pad2(i + 1) + '">' + (i + 1) + '</option>').join('');
  const MONTH_OPTIONS = '<option value="">Month</option>' + ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
    .map((m, i) => '<option value="' + pad2(i + 1) + '">' + m + '</option>').join('');
  function yearOptions(selected) {
    const last = new Date().getFullYear() + 2;
    let html = '<option value="">Year</option>';
    if (selected && +selected > last) html += '<option value="' + selected + '">' + selected + '</option>';
    for (let y = last; y >= 1976; y--) html += '<option value="' + y + '">' + y + '</option>';
    if (selected && +selected < 1976) html += '<option value="' + selected + '">' + selected + '</option>';
    return html;
  }
  //   opts.key         this line's name (also puts the cursor back after a redraw)
  //   opts.state       its menus as last left (lineState(key), or uiState(item))
  //   opts.value       the date now, or null
  //   opts.suggestion  a date to start from while it's empty, shown pale
  //   opts.label       what it is, for screen readers
  //   opts.onChange    called with trioValue()'s answer whenever a menu changes
  function dateTrio(opts) {
    const st = opts.state;
    const value = opts.value || null;
    // The date changed somewhere else (or this is the first draw): the
    // menus follow it. Otherwise they stay as the writer left them.
    if (!('shown' in st) || st.shown !== value) {
      Object.assign(st, partsOf(value));
      st.shown = value;
    }
    const suggested = !value && !st.y && !st.m && !st.d && !!opts.suggestion && !st.cleared;
    const show = suggested ? partsOf(opts.suggestion) : st;
    const wrap = document.createElement('span');
    wrap.className = 'date-trio' + (suggested ? ' is-suggested' : '');
    [['d', 'day', DAY_OPTIONS], ['m', 'month', MONTH_OPTIONS], ['y', 'year', yearOptions(show.y)]].forEach(([part, word, html]) => {
      const sel = document.createElement('select');
      sel.className = 'date-trio-' + word;
      sel.innerHTML = html;
      sel.value = show[part] || '';
      sel.dataset.fk = opts.key + ':' + part;
      sel.dataset.line = opts.key;
      sel.setAttribute('aria-label', opts.label + ': ' + word);
      sel.addEventListener('change', () => {
        // A pale date is the starting point: changing one menu keeps the
        // other two.
        const p = suggested ? partsOf(opts.suggestion) : { y: st.y, m: st.m, d: st.d };
        p[part] = sel.value;
        const made = trioValue(p);
        if (made.value && made.value.length === 10) p.d = made.value.slice(8, 10);
        st.y = p.y;
        st.m = p.m;
        st.d = p.d;
        st.cleared = false;
        opts.onChange(made);
      });
      wrap.appendChild(sel);
    });
    return wrap;
  }

  // --- Changing the dates.
  // A release's date: picked for the first time (it joins the list, with
  // the dates that were waiting for it), moved (its name and other dates
  // go with it), or emptied (it leaves the list; its other dates wait).
  // A date another release already has is left alone: the line says so.
  function setRelease(row, value) {
    const old = row.date;
    if (value === old) return;
    if (!value) {
      const info = currentGenerationDetails[old] || {};
      row.pend = {
        name: info.name || '',
        announced: info.announced || null,
        preorder: info.preorder || null,
        updates: Array.isArray(info.updates) ? info.updates.filter((u) => !updateIsBlank(u)) : [],
      };
      currentRefreshHistory = currentRefreshHistory.filter((d) => d !== old);
      delete currentGenerationDetails[old];
      row.date = null;
      return;
    }
    if (currentRefreshHistory.indexOf(value) !== -1) return;
    if (old) {
      currentRefreshHistory = currentRefreshHistory.map((d) => (d === old ? value : d));
      if (currentGenerationDetails[old]) {
        currentGenerationDetails[value] = currentGenerationDetails[old];
        delete currentGenerationDetails[old];
      }
      if (currentOriginalLaunchDate === old) currentOriginalLaunchDate = value;
    } else {
      currentRefreshHistory = currentRefreshHistory.concat(value);
      const info = detailFor(value);
      if ((row.pend.name || '').trim()) info.name = row.pend.name.trim();
      if (row.pend.announced) info.announced = row.pend.announced;
      if (row.pend.preorder) info.preorder = row.pend.preorder;
      if (row.pend.updates.some((u) => !updateIsBlank(u))) info.updates = row.pend.updates;
      row.pend = blankPend();
    }
    currentRefreshHistory.sort();
    row.date = value;
  }
  // The launch is the product's first ever release. Changing it moves
  // the release it was (when that is the only one, or the new date is
  // the same one made more or less exact), so the two never drift apart
  // into two releases.
  function setLaunch(value) {
    const old = currentOriginalLaunchDate;
    if (value && old && value !== old && currentRefreshHistory.indexOf(old) !== -1 && currentRefreshHistory.indexOf(value) === -1) {
      const samePeriod = value.indexOf(old) === 0 || old.indexOf(value) === 0;
      const row = relRows.find((r) => r.date === old);
      if (row && (currentRefreshHistory.length === 1 || samePeriod)) setRelease(row, value);
    }
    currentOriginalLaunchDate = value;
  }
  function removeRelease(row) {
    if (row.date) {
      if (currentOriginalLaunchDate === row.date) currentOriginalLaunchDate = null;
      currentRefreshHistory = currentRefreshHistory.filter((d) => d !== row.date);
      delete currentGenerationDetails[row.date];
    }
    relRows = relRows.filter((r) => r !== row);
    Object.keys(lineUi).forEach((k) => { if (k.indexOf(row.id + ':') === 0) delete lineUi[k]; });
  }
  // A launch date with no release listed is the first release: on save it
  // becomes one, taking the dates waiting on the first group's lines.
  function adoptLaunchAsRelease() {
    if (currentRefreshHistory.length || !currentOriginalLaunchDate) return;
    let row = relRows.find((r) => !r.date);
    if (!row) { row = newRelRow(); relRows.push(row); }
    setRelease(row, currentOriginalLaunchDate);
    delete lineUi[row.id + ':release'];
  }

  // --- What an empty line starts on (shown pale, never saved by itself).
  // Only for a release being filled in or still to come: the nearest date
  // above it in its group, else the same line of the release before (so a
  // new release starts on the last one's dates). Old releases stay plain.
  const LINE_WORDS = { announced: 'the announcement', preorder: 'pre-orders', launch: 'the launch', release: 'the release' };
  function lineSuggestion(row, index, field) {
    if (row.date && row.date < todayIso()) return null;
    const chain = index === 0 ? ['announced', 'preorder', 'launch', 'release'] : ['announced', 'preorder', 'release'];
    const valueOf = (f) => (f === 'launch' ? currentOriginalLaunchDate : f === 'release' ? row.date : rowGet(row, f));
    for (let i = chain.indexOf(field) - 1; i >= 0; i--) {
      if (valueOf(chain[i])) return { date: valueOf(chain[i]), from: LINE_WORDS[chain[i]] };
    }
    for (let i = index - 1; i >= 0; i--) {
      const prev = field === 'release' ? relRows[i].date : rowGet(relRows[i], field);
      if (prev) return { date: prev, from: 'the last release' };
    }
    return null;
  }
  function launchSuggestion() {
    const first = relRows[0];
    if (first && first.date) return { date: first.date, from: 'the first release' };
    return first ? lineSuggestion(first, 0, 'launch') : null;
  }

  // --- Anything the dates still need sorting out, by line. Shown under
  // the line as it happens, and checked again before saving.
  // strict: also what only matters once saving (a release still to be
  // dated), so it doesn't nag while the lines are being filled in.
  let datesChecked = false;
  function dateProblems(strict) {
    const out = {};
    const add = (key, text) => { if (!out[key]) out[key] = text; };
    // Menus that were left not making a date (a day with no month).
    const stuck = (key, value) => {
      const st = lineUi[key];
      if (!st || st.shown !== (value || null)) return null;
      return trioValue(st);
    };
    const later = (a, b) => !!a && !!b && dateFloor(a) > dateCeil(b);
    const releases = currentRefreshHistory.slice().sort();
    relRows.forEach((row, index) => {
      const key = (f) => row.id + ':' + f;
      const ann = rowGet(row, 'announced');
      const pre = rowGet(row, 'preorder');
      ['announced', 'preorder'].forEach((f) => {
        const made = stuck(key(f), rowGet(row, f));
        if (made && made.problem) add(key(f), made.problem);
      });
      const made = stuck(key('release'), row.date);
      if (made && made.problem) add(key('release'), made.problem);
      else if (made && made.value && made.value !== row.date) {
        add(key('release'), 'There is already a release on ' + formatAdminDate(made.value) + '. Pick a different date for this one' + (row.date ? ' (it is still ' + formatAdminDate(row.date) + ').' : '.'));
      }
      if (later(ann, pre)) add(key('preorder'), 'Pre-orders open on or after the announcement (' + formatAdminDate(ann) + ').');
      if (later(ann, row.date)) add(key('announced'), 'The announcement comes before the release (' + formatAdminDate(row.date) + ').');
      if (later(pre, row.date)) add(key('preorder'), 'Pre-orders open before the release (' + formatAdminDate(row.date) + ').');
      // Dates with no release to belong to would be lost. (The first
      // group's take the launch date when that is all there is.)
      const adopts = index === 0 && !releases.length && !!currentOriginalLaunchDate;
      if (strict && !row.date && rowHasData(row) && !adopts) {
        add(key('release'), 'Pick the release date these belong to (a month or a year is fine if that’s all that is known), or clear them.');
      }
      rowUpdates(row).forEach((u) => {
        if (!u.date && (u.note || '').trim()) add(key('updates'), 'Give each update a date, or remove it.');
        if (u.date && row.date && dateCeil(u.date) < dateFloor(row.date)) add(key('updates'), 'An update comes after the release it changes (' + formatAdminDate(row.date) + ').');
        const madeU = u._ui && u._ui.shown === (u.date || null) ? trioValue(u._ui) : null;
        if (madeU && madeU.problem) add(key('updates'), madeU.problem);
      });
    });
    const launch = currentOriginalLaunchDate;
    const madeLaunch = stuck('launch', launch);
    if (madeLaunch && madeLaunch.problem) add('launch', madeLaunch.problem);
    const earlier = launch ? releases.find((d) => dateCeil(d) < dateFloor(launch)) : null;
    if (earlier) add('launch', 'There is an earlier release, ' + formatAdminDate(earlier) + '. The launch is the first ever one: make it that date or earlier.');
    const madeEnd = stuck('discontinued', currentDiscontinuedDate);
    if (madeEnd && madeEnd.problem) add('discontinued', madeEnd.problem);
    currentDropped.forEach((u) => {
      if (!u.date && (u.note || '').trim()) add('dropped', 'Give each discontinued model a date, or remove it.');
      const madeD = u._ui && u._ui.shown === (u.date || null) ? trioValue(u._ui) : null;
      if (madeD && madeD.problem) add('dropped', madeD.problem);
    });
    if (currentDropped.some((u) => anyDate(u.date)) && !releases.length && !launch) add('dropped', 'Add a release date before the discontinued models.');
    return out;
  }

  // --- Drawing.
  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  };
  const smallBtn = (text, className) => {
    const btn = el('button', 'admin-btn admin-btn--small ' + (className || 'admin-btn--ghost'), text);
    btn.type = 'button';
    return btn;
  };
  // A date from typed or pasted words: a full date, else a month and
  // year ("Sept 2025"), else a year by itself.
  function typedDate(text, word) {
    const full = pastedDate(text, word);
    if (full) return full;
    const month = monthInText(text);
    if (month) return month;
    const year = /^\D*((?:19|20)\d{2})\D*$/.exec(String(text));
    return year ? year[1] : null;
  }
  // Which line a pasted date goes to, by line key: { set, word }.
  let lineSetters = {};
  // One line: its name, the three menus, "✓ Use" for a pale date, Clear,
  // anything extra (a time), then a note and anything wrong with it.
  //   o.key, o.label, o.value, o.suggestion ({ date, from }), o.usable,
  //   o.set(value or null), o.extras, o.note, o.problem, o.paste
  function dateLine(o) {
    const st = o.state || lineState(o.key);
    const line = el('div', 'dates-line' + (o.className ? ' ' + o.className : ''));
    line.appendChild(el('span', 'dates-line-label', o.label));
    const body = el('span', 'dates-line-body');
    const changed = () => { productFormDirty = true; renderDates(); };
    const trio = dateTrio({
      key: o.key,
      state: st,
      value: o.value,
      suggestion: o.suggestion ? o.suggestion.date : null,
      label: o.label,
      onChange: (made) => {
        if (made.empty) o.set(null);
        else if (made.value) o.set(made.value);
        changed();
      },
    });
    body.appendChild(trio);
    lineSetters[o.key] = { word: o.paste || null, set: (v) => { st.cleared = false; o.set(v); changed(); } };
    const suggested = trio.classList.contains('is-suggested');
    if (suggested && o.usable !== false) {
      const use = smallBtn('✓ Use', 'admin-date-use');
      use.title = 'Keep ' + formatAdminDate(o.suggestion.date);
      use.dataset.fk = o.key + ':use';
      use.addEventListener('click', () => { o.set(o.suggestion.date); changed(); });
      body.appendChild(use);
    }
    // Or the date typed or pasted, written any usual way ("19 September
    // 2025", "19/09/2025", "Sept 2025", "2025"), even inside a sentence
    // from a press release: it fills in the three menus.
    if (o.paste) {
      const box = document.createElement('input');
      box.type = 'text';
      box.className = 'dates-paste';
      box.placeholder = '\u2398 Paste date';
      box.autocomplete = 'off';
      box.dataset.fk = o.key + ':paste';
      box.setAttribute('aria-label', o.label + ': paste or type the date');
      const take = (text) => {
        if (!String(text || '').trim()) return;
        const value = typedDate(text, o.paste);
        if (!value) {
          adminToast('No date found in that. Try 19 September 2025, 19/09/2025, Sept 2025 or just 2025.', false);
          return;
        }
        box.value = '';
        st.cleared = false;
        o.set(value);
        changed();
      };
      box.addEventListener('paste', (e) => {
        const text = ((e.clipboardData || window.clipboardData) && (e.clipboardData || window.clipboardData).getData('text')) || '';
        if (!text.trim()) return;
        e.preventDefault();
        e.stopPropagation();
        take(text);
      });
      box.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); take(box.value); } });
      box.addEventListener('change', () => take(box.value));
      body.appendChild(box);
    }
    (o.extras || []).forEach((node) => body.appendChild(node));
    if (!o.noClear && (o.value || st.y || st.m || st.d || suggested)) {
      const clear = smallBtn('Clear');
      clear.dataset.fk = o.key + ':clear';
      clear.setAttribute('aria-label', 'Clear ' + o.label.toLowerCase());
      clear.addEventListener('click', () => {
        st.y = '';
        st.m = '';
        st.d = '';
        st.cleared = true;
        o.set(null);
        changed();
      });
      body.appendChild(clear);
    }
    line.appendChild(body);
    const note = suggested
      ? 'Starts on ' + o.suggestion.from + ' (' + formatAdminDate(o.suggestion.date) + '): change it' + (o.usable !== false ? ', or press “✓ Use” to keep it.' : ' to this release’s own date.')
      : o.note;
    if (note) line.appendChild(el('p', 'admin-hint dates-line-note', note));
    if (o.problem) line.appendChild(el('p', 'form-error dates-line-problem', o.problem));
    return line;
  }

  // A release's updates since it came out (a new model such as the 4GB
  // one, a new colour): up to five lines, each a date, a kind and what.
  // Stored with the release (generation_details[date].updates); the site
  // lists them under it. Blank lines are dropped on save.
  function updatesBlock(row, problem) {
    const wrap = el('div', 'dates-sub');
    const list = rowUpdates(row);
    const shown = list.filter((u) => !updateIsBlank(u) || uiState(u).open);
    if (shown.length) wrap.appendChild(el('span', 'dates-sub-title', 'Updates to this release'));
    shown.forEach((u, i) => {
      const n = list.indexOf(u);
      const prev = list.slice(0, n).filter((x) => x.date).pop();
      const start = prev ? { date: prev.date, from: 'the update before' } : row.date ? { date: row.date, from: 'the release' } : null;
      const kindIn = document.createElement('select');
      kindIn.className = 'dates-sub-kind';
      kindIn.setAttribute('aria-label', 'Update ' + (i + 1) + ': kind');
      kindIn.dataset.fk = row.id + ':u' + n + ':kind';
      UPDATE_KINDS.forEach((k) => {
        const opt = document.createElement('option');
        opt.value = k.value;
        opt.textContent = k.label;
        kindIn.appendChild(opt);
      });
      kindIn.value = UPDATE_KINDS.some((k) => k.value === u.kind) ? u.kind : 'update';
      kindIn.addEventListener('change', () => { u.kind = kindIn.value; productFormDirty = true; });
      const noteIn = document.createElement('input');
      noteIn.type = 'text';
      noteIn.className = 'dates-sub-note';
      noteIn.value = u.note || '';
      noteIn.maxLength = 120;
      noteIn.placeholder = 'What, e.g. 4GB model';
      noteIn.setAttribute('aria-label', 'Update ' + (i + 1) + ': what');
      noteIn.dataset.fk = row.id + ':u' + n + ':note';
      noteIn.addEventListener('input', () => { u.note = noteIn.value; productFormDirty = true; });
      const remove = smallBtn('Remove');
      remove.dataset.fk = row.id + ':u' + n + ':remove';
      remove.setAttribute('aria-label', 'Remove update ' + (i + 1));
      remove.addEventListener('click', () => {
        list.splice(list.indexOf(u), 1);
        productFormDirty = true;
        renderDates();
      });
      wrap.appendChild(dateLine({
        key: row.id + ':u' + n,
        state: uiState(u),
        className: 'dates-line--sub',
        label: 'Update ' + (i + 1),
        paste: 'release',
        value: anyDate(u.date) ? u.date : null,
        suggestion: start,
        set: (v) => { u.date = v; },
        extras: [kindIn, noteIn, remove],
        noClear: true,
      }));
    });
    if (problem) wrap.appendChild(el('p', 'form-error dates-line-problem', problem));
    if (list.filter((u) => !updateIsBlank(u) || uiState(u).open).length < MAX_UPDATES) {
      const add = smallBtn('+ An update to this release');
      add.dataset.fk = row.id + ':addupdate';
      add.title = 'A change after it came out: a new model, a new colour, a price change. It shows under this release and doesn’t restart the days-since count.';
      add.addEventListener('click', () => {
        const u = blankUpdate();
        uiState(u).open = true;
        list.push(u);
        renderDates();
        focusDatesKey(row.id + ':u' + list.indexOf(u) + ':y');
      });
      wrap.appendChild(add);
    }
    return wrap;
  }

  function releaseGroup(row, index, ctx) {
    const group = el('section', 'dates-group');
    const key = (f) => row.id + ':' + f;
    const many = relRows.length > 1;
    const releases = ctx.releases;
    const place = row.date ? releases.indexOf(row.date) : -1;
    const autoName = row.date ? autoGenerationName(ctx.productName, place, releases.length)
      : autoGenerationName(ctx.productName, releases.length, releases.length + 1);
    if (many) {
      const head = el('div', 'dates-group-head');
      head.appendChild(el('span', 'dates-group-title', 'Release ' + (index + 1)));
      const tagText = !row.date ? 'New' : row.date === ctx.upcoming ? 'Coming' : place === releases.length - 1 ? 'Latest' : place === 0 ? 'First' : '';
      if (tagText) head.appendChild(el('span', 'generation-tag', tagText));
      if (row.date) head.appendChild(el('span', 'dates-group-when', formatAdminDate(row.date)));
      const remove = el('button', 'generation-remove', 'Remove this release');
      remove.type = 'button';
      remove.dataset.fk = key('remove');
      remove.addEventListener('click', () => {
        if ((row.date || rowHasData(row)) && !window.confirm('Remove release ' + (index + 1) + (row.date ? ', ' + formatAdminDate(row.date) : '') + ', with its other dates?')) return;
        removeRelease(row);
        productFormDirty = true;
        renderDates();
        updateStatusReadout();
      });
      head.appendChild(remove);
      group.appendChild(head);
    }
    // The times belong to the release still to come (or being entered).
    const timed = row === ctx.timedRow;
    group.appendChild(dateLine({
      key: key('announced'),
      label: 'Announced',
      paste: 'announced',
      value: rowGet(row, 'announced'),
      suggestion: lineSuggestion(row, index, 'announced'),
      set: (v) => rowSet(row, 'announced', v),
      problem: ctx.problems[key('announced')],
    }));
    group.appendChild(dateLine({
      key: key('preorder'),
      label: 'Pre-orders',
      paste: 'preorder',
      value: rowGet(row, 'preorder'),
      suggestion: lineSuggestion(row, index, 'preorder'),
      set: (v) => rowSet(row, 'preorder', v),
      extras: timed ? [document.getElementById('preorder-time-wrap')] : [],
      note: timed && rowGet(row, 'preorder') ? 'The homepage counts down to pre-orders first, then to the release. Leave the time blank for 1pm UK.' : '',
      problem: ctx.problems[key('preorder')],
    }));
    if (index === 0) {
      const launch = currentOriginalLaunchDate;
      group.appendChild(dateLine({
        key: 'launch',
        label: 'Launched',
        paste: 'launch',
        value: launch,
        // Offered a starting date only when step 4 says this product
        // starts a new line; on any other product it stays empty.
        suggestion: document.getElementById('previous_model').value === NEW_LINE ? launchSuggestion() : null,
        set: (v) => setLaunch(v),
        note: launch && releases.length && releases.indexOf(launch) === -1
          ? 'Saving adds ' + formatAdminDate(launch) + ' as the first release.'
          : !launch ? 'Only for the first product of a line (the original Apple II, the first PowerBook G4): the day the line began. It shows as \u201cLaunch\u201d in the timeline and \u201cFirst of the line\u201d on the page. Leave it empty on every other product.' : '',
        problem: ctx.problems.launch,
      }));
    }
    const start = lineSuggestion(row, index, 'release');
    group.appendChild(dateLine({
      key: key('release'),
      label: 'Released',
      paste: 'release',
      value: row.date,
      suggestion: start,
      usable: !!start && currentRefreshHistory.indexOf(start.date) === -1,
      set: (v) => setRelease(row, v),
      extras: timed ? [document.getElementById('release-time-wrap')] : [],
      note: timed ? 'Leave the time blank for 8am on the day, when Apple Stores open.'
        : index === 0 && !row.date && currentOriginalLaunchDate && !releases.length ? 'Left blank, the launch date is used as the release.' : '',
      problem: ctx.problems[key('release')],
    }));
    // Its name, whether it's still sold beside a newer one, its updates.
    const more = el('div', 'dates-more');
    const nameLabel = el('label', 'dates-name');
    nameLabel.appendChild(el('span', 'dates-line-label', 'Name'));
    const nameIn = document.createElement('input');
    nameIn.type = 'text';
    nameIn.autocomplete = 'off';
    nameIn.value = rowGet(row, 'name') || '';
    nameIn.placeholder = autoName;
    nameIn.dataset.fk = key('name');
    nameIn.setAttribute('aria-label', 'Name of this version (blank uses ' + autoName + ')');
    nameIn.addEventListener('input', () => { rowSet(row, 'name', nameIn.value); productFormDirty = true; });
    nameLabel.appendChild(nameIn);
    more.appendChild(nameLabel);
    if (row.date && place !== releases.length - 1 && !currentDiscontinuedDate) {
      const onSale = el('label', 'checkbox-label dates-onsale');
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = !!(currentGenerationDetails[row.date] || {}).still_on_sale;
      box.dataset.fk = key('onsale');
      box.addEventListener('change', () => { detailFor(row.date).still_on_sale = box.checked; productFormDirty = true; });
      onSale.appendChild(box);
      onSale.appendChild(document.createTextNode(' Still on sale alongside the newer release'));
      more.appendChild(onSale);
    }
    more.appendChild(updatesBlock(row, ctx.problems[key('updates')]));
    group.appendChild(more);
    return group;
  }

  function endGroup(ctx) {
    const group = el('section', 'dates-group dates-group--end');
    const last = lastDroppedDate();
    group.appendChild(dateLine({
      key: 'discontinued',
      label: 'Discontinued',
      paste: 'discontinued',
      value: currentDiscontinuedDate,
      suggestion: last ? { date: last, from: 'the last model to go' }
        : ctx.releases.length ? { date: ctx.releases[ctx.releases.length - 1], from: 'the latest release' }
          : currentOriginalLaunchDate ? { date: currentOriginalLaunchDate, from: 'the launch' } : null,
      set: (v) => { currentDiscontinuedDate = v; updateStatusReadout(); },
      extras: [document.getElementById('end_of_line_btn')],
      problem: ctx.problems.discontinued,
    }));
    group.appendChild(document.getElementById('last-in-line-text'));
    // Models discontinued separately: each a date and which model.
    const shown = currentDropped.filter((u) => !droppedIsBlank(u) || uiState(u).open);
    if (shown.length) group.appendChild(el('span', 'dates-sub-title', 'Models discontinued separately'));
    shown.forEach((u, i) => {
      const n = currentDropped.indexOf(u);
      const prev = currentDropped.slice(0, n).filter((x) => x.date).pop();
      const start = prev ? { date: prev.date, from: 'the model before' }
        : currentDiscontinuedDate ? { date: currentDiscontinuedDate, from: 'the discontinued date' } : null;
      const noteIn = document.createElement('input');
      noteIn.type = 'text';
      noteIn.className = 'dates-sub-note';
      noteIn.value = u.note || '';
      noteIn.maxLength = 120;
      noteIn.placeholder = 'Which, e.g. 32GB model';
      noteIn.setAttribute('aria-label', 'Model discontinued ' + (i + 1) + ': which');
      noteIn.dataset.fk = 'drop' + n + ':note';
      noteIn.addEventListener('input', () => { u.note = noteIn.value; productFormDirty = true; });
      const remove = smallBtn('Remove');
      remove.dataset.fk = 'drop' + n + ':remove';
      remove.addEventListener('click', () => {
        const before = lastDroppedDate();
        currentDropped.splice(currentDropped.indexOf(u), 1);
        syncDiscontinuedFromModels(before);
        productFormDirty = true;
        renderDates();
      });
      const line = dateLine({
        key: 'drop' + n,
        state: uiState(u),
        className: 'dates-line--sub',
        label: 'Model ' + (i + 1),
        paste: 'discontinued',
        value: anyDate(u.date) ? u.date : null,
        suggestion: start,
        set: (v) => {
          const before = lastDroppedDate();
          u.date = v;
          syncDiscontinuedFromModels(before);
        },
        extras: [noteIn, remove],
        noClear: true,
      });
      group.appendChild(line);
    });
    if (shown.length) group.appendChild(el('p', 'admin-hint dates-line-note', 'When models go on different dates: the 32GB on one, the 64GB on another. Each shows in the release history, and the whole product is discontinued on the latest of them.'));
    if (ctx.problems.dropped) group.appendChild(el('p', 'form-error dates-line-problem', ctx.problems.dropped));
    return group;
  }

  // A release being entered whose menus (or the pale date they start
  // on) are in an earlier year: an old release, which needs no times.
  function startsInPast(row, index) {
    const st = lineUi[row.id + ':release'] || {};
    const start = lineSuggestion(row, index, 'release');
    const year = st.y || (start && !st.cleared ? start.date.slice(0, 4) : '');
    return !!year && +year < new Date().getFullYear();
  }

  function focusDatesKey(fk) {
    const node = fk ? document.querySelector('#dates-panel [data-fk="' + fk + '"]') : null;
    if (node && !node.disabled) node.focus({ preventScroll: true });
  }

  // Redrawing takes boxes off the page, and a box that had the cursor can
  // answer that by asking for another redraw: that one waits its turn.
  let drawingDates = false;
  let drawDatesAgain = false;
  function renderDates() {
    if (drawingDates) { drawDatesAgain = true; return; }
    drawingDates = true;
    try { drawDates(); } finally { drawingDates = false; }
    if (drawDatesAgain) {
      drawDatesAgain = false;
      renderDates();
    }
  }
  // Older name, still called from the rest of the form.
  const renderRefreshHistory = renderDates;

  function drawDates() {
    const panel = document.getElementById('dates-panel');
    if (!panel) return;
    const active = document.activeElement;
    const fk = active && panel.contains(active) ? active.dataset.fk : null;
    // The time boxes and the End of the line button are kept (other code
    // reads them): set aside while the lines are rebuilt, then put back.
    const parked = document.getElementById('dates-parked');
    ['preorder-time-wrap', 'release-time-wrap', 'end_of_line_btn', 'last-in-line-text'].forEach((id) => parked.appendChild(document.getElementById(id)));
    panel.innerHTML = '';
    lineSetters = {};
    relRows = relRows.filter((r) => !r.date || currentRefreshHistory.indexOf(r.date) !== -1);
    currentRefreshHistory.forEach((d) => { if (!relRows.some((r) => r.date === d)) relRows.push(newRelRow(d)); });
    if (!relRows.length) relRows.push(newRelRow());
    sortRelRows();
    const upcoming = upcomingReleaseDate();
    const ctx = {
      releases: currentRefreshHistory.slice().sort(),
      productName: document.getElementById('name').value.trim(),
      upcoming,
      // The release with the times: the one still to come, else the one
      // being entered.
      timedRow: relRows.find((r) => upcoming && r.date === upcoming && isFullDate(r.date)) || (upcoming ? null : relRows.find((r, i) => !r.date && !startsInPast(r, i))) || null,
      problems: dateProblems(datesChecked),
    };
    relRows.forEach((row, index) => panel.appendChild(releaseGroup(row, index, ctx)));
    panel.appendChild(endGroup(ctx));
    paintEndOfLine();

    document.getElementById('dates-add-dropped').disabled = currentDropped.filter((u) => !droppedIsBlank(u) || uiState(u).open).length >= MAX_DROPPED;
    // The countdown needs a release date still ahead.
    const cdBox = document.getElementById('in_countdown');
    cdBox.disabled = !upcoming;
    if (!upcoming) cdBox.checked = false;
    document.getElementById('in-countdown-hint').textContent = upcoming
      ? 'Counts down to the ' + formatAdminDate(upcoming) + ' release (to pre-orders first while they’re still to open). More than one product can be counted down at once, and each drops off by itself once its date passes.'
      : 'Pick a release date from today on (above) to switch this on.';
    document.getElementById('days-basis-wrap').style.display = ctx.releases.length > 1 ? '' : 'none';
    if (fk) focusDatesKey(fk);
  }

  // "+ Another release": a new group of lines under the last, starting
  // on the last release's dates so the new ones are quick to reach.
  document.getElementById('dates-add-release').addEventListener('click', () => {
    let row = relRows.length > 1 || (relRows[0] && relRows[0].date) ? relRows.find((r) => !r.date && !rowHasData(r)) : null;
    if (!row) {
      row = newRelRow();
      relRows.push(row);
    }
    Object.keys(lineUi).forEach((k) => { if (k.indexOf(row.id + ':') === 0) delete lineUi[k]; });
    renderDates();
    focusDatesKey(row.id + ':release:y');
    const node = document.querySelector('#dates-panel [data-fk="' + row.id + ':release:y"]');
    if (node) node.closest('.dates-group').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  document.getElementById('dates-add-dropped').addEventListener('click', () => {
    const u = { date: null, note: '' };
    uiState(u).open = true;
    currentDropped.push(u);
    renderDates();
    focusDatesKey('drop' + currentDropped.indexOf(u) + ':y');
  });
  // The times aren't dates in the list: they only mark the form changed.
  ['preorder_time_clock', 'preorder_time_zone', 'release_time_clock', 'release_time_zone'].forEach((id) => {
    document.getElementById(id).addEventListener('change', () => { productFormDirty = true; });
  });
  // A date pasted onto a line (from a press release, say) fills it in.
  document.getElementById('dates-panel').addEventListener('paste', (e) => {
    const target = e.target;
    const key = target && target.dataset ? target.dataset.line : null;
    if (!key || !lineSetters[key]) return;
    const text = ((e.clipboardData || window.clipboardData) && (e.clipboardData || window.clipboardData).getData('text')) || '';
    if (!text.trim()) return;
    e.preventDefault();
    const value = typedDate(text, lineSetters[key].word);
    if (!value) {
      adminToast('No date found in what you pasted. Try 19 September 2025 or 19/09/2025.', false);
      return;
    }
    lineSetters[key].set(value);
  });

  // A fresh panel for a product just opened (or a new one).
  function resetGenerationPanel() {
    lineUi = {};
    datesChecked = false;
    relRows = currentRefreshHistory.slice().sort().map((d) => newRelRow(d));
    const err = document.getElementById('generation-add-error');
    if (err) err.textContent = '';
  }


  // "Apple ended the iPod line with this one", by the End of the line button.
  function updateLastInLineText() {
    paintEndOfLine();
  }
  document.getElementById('category').addEventListener('input', updateLastInLineText);

  // Status is simply read off the dates, so there is no separate switch
  // to keep in step with them.
  function updateStatusReadout() {
    const readout = document.getElementById('status-readout');
    const isDiscontinued = !!currentDiscontinuedDate;
    document.getElementById('discontinued').checked = isDiscontinued;
    document.getElementById('discontinued-fields').style.display = isDiscontinued ? '' : 'none';
    updateLastInLineText();
    readout.className = 'admin-status-readout admin-status-readout--' + (isDiscontinued ? 'discontinued' : 'current');
    readout.textContent = isDiscontinued
      ? 'Discontinued ' + formatAdminDate(currentDiscontinuedDate) + '. Add or remove that date in step 3 to change this.'
      : 'Current. Add a Discontinued date in step 3 if it has been retired.';
  }

  const richTextEditor = document.getElementById('rumor_note_editor');
  if (document.queryCommandSupported && document.queryCommandSupported('defaultParagraphSeparator')) {
    document.execCommand('defaultParagraphSeparator', false, 'p');
  }

  // :not([data-editor]) matters: buttons that name their own editor are
  // handled further down. Without it they were caught here too and this
  // handler focused the Notes editor, losing the other field's selection.
  document.querySelectorAll('.richtext-toolbar [data-cmd]:not([data-editor])').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      richTextEditor.focus();
      document.execCommand(btn.getAttribute('data-cmd'));
    });
  });

  // What was typed as a link's address, as a full web address: "https://"
  // is added when it was left off, and "/products/…" becomes this site's
  // own page. Empty when it isn't an address at all.
  function linkAddress(raw) {
    let url = String(raw || '').trim();
    if (!url || /\s/.test(url)) return '';
    if (url.charAt(0) === '/') url = window.location.origin + url;
    else if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    try {
      const parsed = new URL(url);
      return /^https?:$/.test(parsed.protocol) && parsed.hostname.indexOf('.') > 0 ? parsed.href : '';
    } catch (e) { return ''; }
  }

  // Turns the highlighted words into a link (range is where the
  // highlight was when the link button was pressed); with nothing
  // highlighted, the address itself goes in as the link's words, so a
  // link is never silently lost. Words already inside a link have that
  // link's address changed instead.
  function insertLink(editor, url, range) {
    const sel = window.getSelection();
    const linkAt = (node) => {
      for (let n = node; n && n !== editor; n = n.parentNode) if (n.nodeType === 1 && n.tagName === 'A') return n;
      return null;
    };
    const done = (a) => {
      editor.focus();
      if (a) {
        const after = document.createRange();
        after.setStartAfter(a);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
      }
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    };
    if (range && !editor.contains(range.commonAncestorContainer)) range = null;
    const existing = range ? linkAt(range.startContainer) || linkAt(range.endContainer) : null;
    if (existing) { existing.setAttribute('href', url); return done(existing); }
    if (range && !range.collapsed) {
      // Put the highlight back (asking for the address moved it), let the
      // browser make the link, and build it by hand if that did nothing.
      editor.focus();
      sel.removeAllRanges();
      sel.addRange(range);
      const before = editor.querySelectorAll('a[href]').length;
      try { document.execCommand('createLink', false, url); } catch (e) { /* built by hand below */ }
      if (editor.querySelectorAll('a[href]').length > before) return done(null);
      const a = document.createElement('a');
      a.href = url;
      a.appendChild(range.extractContents());
      a.querySelectorAll('a').forEach((inner) => inner.replaceWith.apply(inner, Array.from(inner.childNodes)));
      range.insertNode(a);
      return done(a);
    }
    if (!range) {
      range = document.createRange();
      range.selectNodeContents(editor.lastElementChild && editor.lastElementChild.tagName === 'P' ? editor.lastElementChild : editor);
      range.collapse(false);
    }
    const a = document.createElement('a');
    a.href = url;
    a.textContent = url;
    range.insertNode(a);
    a.after(document.createTextNode('\u00a0'));
    done(a);
  }

  // The link button opens a small bar under the toolbar to paste the
  // address into. (It used to ask in the browser's own pop-up box, which
  // a browser can switch off for a page, leaving the button doing
  // nothing; the highlight could also be lost while the box was open.)
  function askForLink(btn, editor) {
    const toolbar = btn.closest('.richtext-toolbar');
    const wasOpen = toolbar.nextElementSibling && toolbar.nextElementSibling.classList.contains('richtext-linkbar') ? toolbar.nextElementSibling : null;
    if (wasOpen) { wasOpen.remove(); return; }
    const sel = window.getSelection();
    const range = sel && sel.rangeCount && editor.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
    const words = range && !range.collapsed ? range.toString().replace(/\s+/g, ' ').trim() : '';
    const bar = document.createElement('div');
    bar.className = 'richtext-linkbar';
    bar.innerHTML = '<input type="text" inputmode="url" class="richtext-linkbar-input" placeholder="Paste the link address, e.g. https://applesunset.com/products/ipad-air-m3/" aria-label="Link address" autocomplete="off" autocapitalize="off" spellcheck="false">' +
      '<button type="button" class="richtext-linkbar-add">Add link</button>' +
      '<button type="button" class="richtext-linkbar-cancel">Cancel</button>' +
      '<p class="richtext-linkbar-note"></p>';
    const input = bar.querySelector('input');
    const note = bar.querySelector('.richtext-linkbar-note');
    note.textContent = words
      ? 'Linking the words: \u201c' + (words.length > 60 ? words.slice(0, 58).trim() + '\u2026' : words) + '\u201d'
      : 'No words are highlighted, so the address itself will be shown as the link. To link some words, highlight them first, then press the link button.';
    const close = () => bar.remove();
    const add = () => {
      const url = linkAddress(input.value);
      if (!url) {
        note.textContent = 'That doesn\u2019t look like a web address. Paste the full address, e.g. https://applesunset.com/products/ipad-air-m3/';
        note.classList.add('richtext-linkbar-note--error');
        input.focus();
        return;
      }
      close();
      insertLink(editor, url, range);
    };
    bar.querySelector('.richtext-linkbar-add').addEventListener('click', add);
    bar.querySelector('.richtext-linkbar-cancel').addEventListener('click', () => { close(); editor.focus(); });
    input.addEventListener('keydown', (e) => {
      // Enter adds the link rather than saving the whole form.
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add(); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); editor.focus(); }
    });
    toolbar.insertAdjacentElement('afterend', bar);
    input.focus();
  }

  const richtextLinkBtn = document.getElementById('richtext-link-btn');
  richtextLinkBtn.addEventListener('mousedown', (e) => e.preventDefault());
  richtextLinkBtn.addEventListener('click', () => askForLink(richtextLinkBtn, richTextEditor));

  function extractParagraphs(root) {
    const paragraphs = [];
    let current = '';
    const flush = () => {
      const trimmed = current.trim();
      if (trimmed) paragraphs.push(trimmed);
      current = '';
    };
    root.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        current += node.textContent;
      } else if (node.nodeType === Node.ELEMENT_NODE) {
        if (node.tagName === 'P' || node.tagName === 'DIV') {
          flush();
          const text = (node.textContent || '').trim();
          if (text) paragraphs.push(text);
        } else if (node.tagName === 'BR') {
          flush();
        } else {
          current += node.textContent || '';
        }
      }
    });
    flush();
    return paragraphs;
  }

  document.getElementById('richtext-clear-all-btn').addEventListener('click', () => {
    if (!richTextEditor.textContent.trim()) return;
    if (!window.confirm('Remove all formatting from the notes? This keeps the text but clears bold, italic, and links.')) return;
    const escapeText = (str) => str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const paragraphs = extractParagraphs(richTextEditor);
    richTextEditor.innerHTML = paragraphs.map((para) => '<p>' + escapeText(para) + '</p>').join('');
  });

  document.getElementById('did-you-know-clear-all-btn').addEventListener('click', () => {
    const editor = document.getElementById('did_you_know_editor');
    if (!editor.textContent.trim()) return;
    if (!window.confirm('Remove all formatting from this fact? This keeps the text but clears bold, italic, and links.')) return;
    const escapeText = (str) => str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    editor.innerHTML = extractParagraphs(editor).map((para) => '<p>' + escapeText(para) + '</p>').join('');
    updateDidYouKnowCount();
  });


  // Suggested names and the timeline wording follow the name as it's typed.
  document.getElementById('name').addEventListener('input', () => {
    document.getElementById('name-error').textContent = '';
    renderRefreshHistory();
  });

  // One video per product: an upload, or a link typed in the box (the
  // box is left empty for an upload).
  // The press release link, and whose page it is: Apple's own, an
  // archive copy of Apple's release, or someone else's coverage. The
  // site the link points to picks one until you choose; the choice is
  // kept on the end of the link ("#as=independent"), as a video's is.
  const pressLinkEl = document.getElementById('press_release_url');
  let pressKindPicked = false;
  let pressHost = '';
  const hostOf = (url) => { try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; } };
  const pressKindChosen = () => (document.querySelector('input[name="press_kind"]:checked') || {}).value || '';
  function paintPressKind() {
    const url = pressLinkEl.value.trim();
    const box = document.getElementById('press-kind');
    const valid = /^https?:\/\/\S+\.\S+/i.test(url);
    box.hidden = !valid;
    if (!valid) return;
    // A link to a different site is a different page: start again from
    // what that site suggests.
    if (hostOf(url) !== pressHost) { pressHost = hostOf(url); pressKindPicked = false; }
    if (!pressKindPicked) {
      const guess = document.querySelector('input[name="press_kind"][value="' + window.FactsKit.pressKind(url) + '"]');
      if (guess) guess.checked = true;
    }
    const row = window.FactsKit.pressRow(window.FactsKit.videoWithKind(url, pressKindChosen()));
    const note = document.getElementById('press-kind-note');
    const plain = document.createElement('div');
    plain.innerHTML = row ? row.html : '';
    note.textContent = row ? 'On the page: ' + row.label + ' → ' + plain.textContent.replace(/\s*↗\s*/, ' · ').replace(/\s*·\s*$/, '').trim() : '';
  }
  function setPressLink(url) {
    const stored = String(url || '');
    pressLinkEl.value = window.FactsKit.videoPlain(stored);
    // A choice saved on the link is yours; otherwise the site decides.
    pressKindPicked = !!window.FactsKit.videoKind(stored);
    pressHost = hostOf(pressLinkEl.value.trim());
    const pick = document.querySelector('input[name="press_kind"][value="' + window.FactsKit.videoKind(stored) + '"]');
    if (pick) pick.checked = true;
    paintPressKind();
  }
  function pressLinkToSave() {
    const url = window.FactsKit.videoPlain(pressLinkEl.value.trim());
    if (!url) return null;
    // Only a choice that differs from what the site suggests is written
    // on the link, so an ordinary Apple Newsroom link is saved as it is.
    const kind = pressKindChosen();
    return !kind || kind === window.FactsKit.pressKind(url) ? url : window.FactsKit.videoWithKind(url, kind);
  }
  pressLinkEl.addEventListener('input', paintPressKind);
  pressLinkEl.addEventListener('change', paintPressKind);
  document.querySelectorAll('input[name="press_kind"]').forEach((r) => r.addEventListener('change', () => {
    pressKindPicked = true;
    productFormDirty = true;
    paintPressKind();
  }));

  const videoLinkEl = document.getElementById('video_link');
  const isUploadedVideo = (url) => /\/storage\/v1\/object\/public\//.test(url || '');
  // Whose video it is: the choice under the link, shown as a label on
  // the product page.
  const videoKindChosen = () => (document.querySelector('input[name="video_kind"]:checked') || {}).value || '';
  function setVideoKind(kind) {
    const pick = document.querySelector('input[name="video_kind"][value="' + (kind || '') + '"]');
    if (pick) pick.checked = true;
  }
  document.querySelectorAll('input[name="video_kind"]').forEach((r) => r.addEventListener('change', () => { productFormDirty = true; }));
  function renderVideoStatus() {
    videoStatusEl.innerHTML = '';
    document.getElementById('video-kind').hidden = !currentVideoUrl;
    if (videoLinkEl && document.activeElement !== videoLinkEl) videoLinkEl.value = currentVideoUrl && !isUploadedVideo(currentVideoUrl) ? currentVideoUrl : '';
    if (!currentVideoUrl) {
      videoStatusEl.textContent = 'No video yet.';
      return;
    }
    const info = window.FactsKit.videoInfo(currentVideoUrl);
    const span = document.createElement('span');
    span.textContent = !info
      ? 'That doesn\u2019t look like a link yet: it should start with https:// '
      : isUploadedVideo(currentVideoUrl)
      ? 'Uploaded video attached. '
      : info.kind === 'embed'
      ? info.host + ' video: plays on the product page. '
      : info.kind === 'file'
      ? 'Video file: plays on the product page. '
      : 'Link to a video on ' + info.host + ': shows as \u201cWatch on ' + info.host + '\u201d. ';
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.textContent = 'Remove';
    removeBtn.addEventListener('click', () => {
      currentVideoUrl = null;
      if (videoLinkEl) videoLinkEl.value = '';
      renderVideoStatus();
    });
    videoStatusEl.appendChild(span);
    videoStatusEl.appendChild(removeBtn);
  }

  function clearFormErrors() {
    ['family-error', 'name-error', 'discontinued-error', 'generation-add-error', 'video-error', 'price-error', 'save-error'].forEach((id) => {
      document.getElementById(id).textContent = '';
    });
  }

  // Every field of the product form, from a product: one being edited,
  // or one being imported (not saved yet, so it has no id). Returns the
  // date taken from its models when the product itself had none.
  // "N/A" in the price box: a product that never had a launch price (a
  // prototype, something only sold in a bundle). Saved as N/A; the
  // public pages then show no price for it.
  function noPriceText(t) { return /^n\s*\/?\s*a\.?$/i.test(String(t || '').trim()); }
  function fillProductForm(p) {
    document.getElementById('name').value = p.name || '';
    document.getElementById('category').value = canonicalFamily(p.category || '');
    document.getElementById('new-family-wrap').style.display = 'none';
    (function () {
      const raw = (p.price || '').trim();
      const symbolMatch = raw.match(/^[£$€]/);
      const symbol = symbolMatch ? symbolMatch[0] : '£';
      const radio = document.querySelector('input[name="price_currency"][value="' + symbol + '"]') || document.querySelector('input[name="price_currency"][value="£"]');
      radio.checked = true;
      document.getElementById('price').value = noPriceText(raw) ? 'N/A' : symbolMatch ? raw.slice(1) : raw;
    })();
    document.getElementById('external_link').value = p.external_link || '';
    document.getElementById('apple_url').value = p.apple_url || '';
    setPressLink(p.press_release_url);
    document.getElementById('apple_url_unavailable').checked = !!p.apple_url_unavailable;
    document.getElementById('specs_url').value = p.specs_url || '';
    document.getElementById('specs_url_unavailable').checked = !!p.specs_url_unavailable;
    document.getElementById('rumor_note_editor').innerHTML = window.FactsKit.mdLinks(p.rumor_note || '');
    updateFeaturedSlotOptions(p.id || null);
    document.getElementById('in_countdown').checked = !!p.in_countdown;
    loadedInCountdown = !!p.in_countdown;
    setReleaseTimeFields(p.release_time || null);
    loadedReleaseTime = p.release_time || null;
    setPreorderTimeFields(p.preorder_time || null);
    loadedPreorderTime = p.preorder_time || null;
    document.getElementById('did_you_know_editor').innerHTML = window.FactsKit.mdLinks(p.did_you_know || '');
    updateDidYouKnowCount();
    loadedFactText = (document.getElementById('did_you_know_editor').textContent || '').trim();
    factDateTouched = false;
    document.getElementById('did_you_know_date').value = p.did_you_know_date || '';
    document.getElementById('did-you-know-date-note').hidden = factDateColumnExists();
    document.getElementById(p.days_basis === 'launch' ? 'days_basis_launch' : 'days_basis_refresh').checked = true;
    currentRefreshHistory = (p.refresh_history || []).slice().sort();
    const details = p.generation_details && typeof p.generation_details === 'object' && !Array.isArray(p.generation_details) ? p.generation_details : {};
    currentGenerationDetails = JSON.parse(JSON.stringify(details));
    currentDropped = takeDroppedFromDetails(currentGenerationDetails);
    pendingModelsDiscontinued = !p.discontinued_date && lastDroppedDate() ? lastDroppedDate() : null;
    currentOriginalLaunchDate = p.original_launch_date || null;
    currentIconUrl = p.icon_url || null;
    // The video's address, and whose video it is (kept on its end).
    currentVideoUrl = window.FactsKit.videoPlain(p.video_url || '') || null;
    setVideoKind(window.FactsKit.videoKind(p.video_url));
    onFamilyChanged();
    setTimelineName(p.timeline_name || null);
    fillProductSelect(document.getElementById('replaced_by'), p.replaced_by || '');
    fillProductSelect(document.getElementById('previous_model'), p.previous_model || (p.is_new_launch ? NEW_LINE : ''));
    document.querySelector('input[name="previous_model_action"][value="keep"]').checked = true;
    const rk = document.querySelector('input[name="replaced_by_action"][value="keep"]');
    if (rk) rk.checked = true;
    updatePreviousModelChoice();
    document.getElementById('last_in_line').checked = !!p.last_in_line;
    currentDiscontinuedDate = p.discontinued ? (p.discontinued_date || null) : null;
    // Models discontinued one by one, but no date for the whole product
    // saved yet: it takes the last model's date.
    const fromModels = !currentDiscontinuedDate ? pendingModelsDiscontinued : null;
    if (fromModels) currentDiscontinuedDate = fromModels;
    pendingModelsDiscontinued = null;
    resetGenerationPanel();
    renderRefreshHistory();
    updateStatusReadout();
    renderVideoStatus();
    return fromModels;
  }

  function editProduct(id, options) {
    // By id, or by slug (the site's "Edit this product" link).
    const p = cachedProducts.find((x) => x.id === id) || cachedProducts.find((x) => x.slug === id);
    if (!p) return;
    id = p.id;
    editingId = id;
    editingSlug = p.slug;
    clearFormErrors();
    const advancedSection = document.querySelector('.admin-advanced');
    if (advancedSection) advancedSection.open = false;
    if (window.history && window.history.pushState) {
      window.history.pushState({}, '', '/admin/?edit=' + id);
    }
    // Opened straight from its address (a refresh) or the search: back
    // goes to its family's list.
    if (!comingView && !allView && !selectedFamily && p.category) selectedFamily = canonicalFamily(p.category);
    document.getElementById('form-title').textContent = 'Edit ' + (p.name || 'product');
    hideImportNote();
    const fromModels = fillProductForm(p);
    document.getElementById('delete-product-btn').style.display = '';
    showProductForm();
    if (fromModels) {
      productFormDirty = true;
      adminToast('Discontinued ' + formatAdminDate(fromModels) + ', the date of its last model. Save to keep it.', true);
    }
    if (options && options.focusGeneration) {
      const panel = document.getElementById('generation-add-panel');
      panel.scrollIntoView({ block: 'center' });
      panel.classList.add('generation-add--highlight');
      setTimeout(() => panel.classList.remove('generation-add--highlight'), 1600);
      // The cursor goes to the first empty line of the newest release.
      const lastRow = relRows[relRows.length - 1];
      const firstEmpty = lastRow ? ['announced', 'preorder', 'release'].find((f) => !(f === 'release' ? lastRow.date : rowGet(lastRow, f))) : null;
      if (firstEmpty) focusDatesKey(lastRow.id + ':' + firstEmpty + ':d');
    }
  }

  function startNewProduct(options) {
    hideImportNote();
    editingId = null;
    editingSlug = null;
    loadedInCountdown = false;
    loadedReleaseTime = null;
    loadedPreorderTime = null;
    clearFormErrors();
    const advancedSectionNew = document.querySelector('.admin-advanced');
    if (advancedSectionNew) advancedSectionNew.open = false;
    if (window.history && window.history.pushState) {
      window.history.pushState({}, '', '/admin/?new=1');
    }
    productForm.reset();
    updateFeaturedSlotOptions(null);
    const wantsNewFamily = !!(options && options.newFamily);
    const preset = wantsNewFamily ? '' : (options && options.category ? canonicalFamily(options.category) : (selectedFamily || ''));
    document.getElementById('category').value = preset;
    document.getElementById('new-family-wrap').style.display = wantsNewFamily ? '' : 'none';
    document.getElementById('rumor_note_editor').innerHTML = '';
    document.getElementById('did_you_know_editor').innerHTML = '';
    updateDidYouKnowCount();
    loadedFactText = '';
    factDateTouched = false;
    document.getElementById('did_you_know_date').value = '';
    document.getElementById('did-you-know-date-note').hidden = factDateColumnExists();
    currentOriginalLaunchDate = null;
    currentRefreshHistory = [];
    currentGenerationDetails = {};
    currentDropped = [];
    currentIconUrl = null;
    currentVideoUrl = null;
    setVideoKind('');
    setPressLink('');
    onFamilyChanged();
    setTimelineName(null);
    fillProductSelect(document.getElementById('replaced_by'), '');
    fillProductSelect(document.getElementById('previous_model'), '');
    document.querySelector('input[name="previous_model_action"][value="keep"]').checked = true;
    const rk = document.querySelector('input[name="replaced_by_action"][value="keep"]');
    if (rk) rk.checked = true;
    updatePreviousModelChoice();
    currentDiscontinuedDate = null;
    resetGenerationPanel();
    renderRefreshHistory();
    updateStatusReadout();
    renderVideoStatus();
    document.getElementById('delete-product-btn').style.display = 'none';
    document.getElementById('form-title').textContent = preset ? 'New product in ' + preset : 'New product';
    showProductForm();
    if (wantsNewFamily) document.getElementById('category').focus();
  }

  document.getElementById('new-product-btn').addEventListener('click', () => startNewProduct());

  // --- Importing a product written elsewhere (a chat's product card).
  // It arrives as one block of JSON: in the address (/admin/#import=...,
  // base64url) from the card's link, or pasted into the Import box. It
  // only fills the New product form. Nothing is saved until Save product
  // is pressed, so every import is checked by eye first.
  const importNoteEl = document.getElementById('import-note');
  function hideImportNote() {
    importNoteEl.hidden = true;
    importNoteEl.innerHTML = '';
    importedNewFamily = false;
    paintFamilyImportNote();
  }
  const importEsc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // Admin tabs talk to each other here, so a product link opened in a
  // new tab can be passed to the tab that is already open.
  const importChannel = 'BroadcastChannel' in window ? new BroadcastChannel('apple-sunset-admin-import') : null;
  const importTabId = Math.random().toString(36).slice(2) + Date.now().toString(36);
  // Asks the other admin tabs to take this product. True once one has
  // it: this tab then closes itself, or says it can be closed where the
  // browser won't let a page do that.
  function handImportToOpenTab(text) {
    if (!importChannel) return Promise.resolve(false);
    return new Promise((resolve) => {
      let taker = '';
      const done = (ok) => { importChannel.removeEventListener('message', hear); clearTimeout(timer); resolve(ok); };
      const hear = (e) => {
        const m = e.data || {};
        if (m.to !== importTabId) return;
        if (m.type === 'here' && !taker) {
          taker = m.from;
          importChannel.postMessage({ type: 'import', to: taker, from: importTabId, text });
          clearTimeout(timer);
          timer = setTimeout(() => done(false), 1500);
        } else if (m.type === 'got' && m.from === taker) {
          showHandedOver(text);
          done(true);
        }
      };
      importChannel.addEventListener('message', hear);
      let timer = setTimeout(() => done(false), 450);
      importChannel.postMessage({ type: 'who', from: importTabId });
    });
  }
  function showHandedOver(text) {
    let name = '';
    try { name = String(readImport(text).name || ''); } catch (e) { /* the open tab says what is wrong */ }
    loginSection.style.display = 'none';
    dashboard.style.display = 'none';
    const box = document.createElement('div');
    box.className = 'admin-handed-over';
    box.setAttribute('role', 'status');
    box.innerHTML = '<strong>Sent to your open admin tab</strong>' +
      '<p>' + (name ? importEsc(name) + ' is' : 'The product is') + ' filled in there, ready to check. You can close this tab.</p>' +
      '<button type="button" class="admin-btn">Open it in this tab instead</button>';
    box.querySelector('button').addEventListener('click', () => {
      try { sessionStorage.setItem('as-import-here', '1'); } catch (e) { /* private window */ }
      window.location.reload();
    });
    (dashboard.parentNode || document.body).insertBefore(box, dashboard);
    document.title = 'Sent to your open admin tab';
    window.close();
  }
  // "Open it in this tab instead" was pressed: this once, the product is
  // filled in here even though another admin tab is open.
  function importStaysHere() {
    try {
      if (sessionStorage.getItem('as-import-here') !== '1') return false;
      sessionStorage.removeItem('as-import-here');
      return true;
    } catch (e) { return false; }
  }
  // The product in the address, if there is one ('' otherwise).
  function importInAddress() {
    const m = /^#import=(.+)$/.exec(window.location.hash || '');
    return m ? m[1] : '';
  }
  // The pasted or linked text as an object: plain JSON (with or without
  // a code fence), a whole link, or the link's encoded part.
  function readImport(text) {
    let t = String(text || '').trim();
    const inLink = /#import=([^\s]+)/.exec(t);
    if (inLink) t = inLink[1];
    t = t.replace(/^```[a-z]*\s*/i, '').replace(/\s*```$/, '').trim();
    const tries = [
      () => t,
      () => decodeURIComponent(t),
      () => new TextDecoder().decode(Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/').replace(/\s+/g, '')), (c) => c.charCodeAt(0))),
    ];
    for (let i = 0; i < tries.length; i++) {
      try {
        const data = JSON.parse(tries[i]());
        if (data && typeof data === 'object' && !Array.isArray(data)) return data;
      } catch (e) { /* try the next form */ }
    }
    throw new Error('That isn’t a product from your chat. Copy it again with “Copy all for Apple Sunset” and paste the whole thing.');
  }
  // A date as the form keeps it (YYYY-MM-DD), from that, "10 February
  // 1993" or 10/02/1993 (day first). '' when it isn't a real date.
  function importDate(v) {
    const t = String(v == null ? '' : v).trim();
    if (!t) return '';
    const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
    let y; let m; let d;
    let x = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
    if (x) { y = +x[1]; m = +x[2]; d = +x[3]; }
    if (!x && (x = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t))) { d = +x[1]; m = +x[2]; y = +x[3]; }
    if (!x && (x = /^(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/.exec(t))) { d = +x[1]; m = months.findIndex((n) => n.indexOf(x[2].toLowerCase()) === 0 && x[2].length >= 3) + 1; y = +x[3]; }
    if (!x || !m) return '';
    const real = new Date(Date.UTC(y, m - 1, d));
    if (real.getUTCFullYear() !== y || real.getUTCMonth() !== m - 1 || real.getUTCDate() !== d || y < 1970 || y > 2100) return '';
    return y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }
  // The notes as the editor keeps them: paragraphs, with bold, italics
  // and links only. Given as a list of paragraphs or one text (a blank
  // line between paragraphs), with **bold**; or as simple HTML.
  function importNotes(v) {
    if (v == null || v === '') return '';
    const bold = (t) => String(t == null ? '' : t).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    // As HTML first: paragraphs given one by one (or split at blank
    // lines) are wrapped; text that already has paragraphs is taken as is.
    const html = Array.isArray(v) || !/<(p|ul|ol)\b/i.test(String(v))
      ? (Array.isArray(v) ? v : String(v).split(/\n\s*\n/)).map((t) => String(t == null ? '' : t).trim()).filter(Boolean).map((t) => '<p>' + window.FactsKit.mdLinks(bold(t)) + '</p>').join('')
      : window.FactsKit.mdLinks(bold(v));
    // Then only what the editor makes itself is kept.
    const doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    const keep = { P: 'p', STRONG: 'strong', B: 'strong', EM: 'em', I: 'em', BR: 'br', UL: 'ul', OL: 'ol', LI: 'li', A: 'a' };
    const walk = (node) => Array.from(node.childNodes).map((n) => {
      if (n.nodeType === 3) return importEsc(n.textContent.replace(/\s+/g, ' '));
      if (n.nodeType !== 1 || /^(SCRIPT|STYLE|IFRAME|OBJECT|TEMPLATE)$/.test(n.tagName)) return '';
      const tag = keep[n.tagName];
      const inner = walk(n);
      if (!tag) return inner;
      if (tag === 'br') return '<br>';
      if (tag === 'a') {
        const href = n.getAttribute('href') || '';
        return /^https?:\/\//i.test(href) ? '<a href="' + importEsc(href) + '">' + inner + '</a>' : inner;
      }
      const block = /^(p|ul|ol|li)$/.test(tag);
      const body = block ? inner.trim() : inner;
      return body.trim() ? '<' + tag + '>' + body + '</' + tag + '>' : '';
    }).join('');
    return walk(doc.body.firstChild).trim();
  }
  // The imported object as a product row would be, plus anything to
  // check by hand (things left out because they didn't make sense).
  function productFromImport(d) {
    const checks = [];
    const text = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    const link = (v, what) => {
      const u = String(v == null ? '' : v).trim();
      if (!u) return null;
      if (/^https?:\/\/[^\s"'<>]+$/i.test(u)) return u;
      checks.push('The ' + what + ' wasn’t a full web address, so it was left out.');
      return null;
    };
    const kind = (v) => (/^(official|apple|independent)$/.test(String(v || '')) ? String(v) : '');
    const date = (v, what) => {
      if (v == null || String(v).trim() === '') return null;
      const iso = importDate(v);
      if (!iso) checks.push('The ' + what + ' (“' + text(v) + '”) couldn’t be read, so it was left out.');
      return iso || null;
    };
    const name = text(d.name);
    if (!name) throw new Error('The product has no name. Copy it again from your chat.');
    const family = text(d.family || d.category);
    // The price with its currency in front, as the form saves it.
    let price = text(d.price).replace(/[\s,]/g, '');
    if (noPriceText(price)) price = 'N/A';
    else if (price && !/^[£$€]/.test(price)) {
      const sym = /^[£$€]$/.test(text(d.currency)) ? text(d.currency) : '$';
      if (!/^[£$€]$/.test(text(d.currency))) checks.push('The price came without a currency, so $ was assumed.');
      price = sym + price;
    }
    if (!price) checks.push('There is no launch price: add it in step 2, or type N/A there if it never had one (one or the other is needed to save).');
    // Releases, oldest first: each a release date, with its announcement
    // and pre-order dates and a name where it has them.
    const given = Array.isArray(d.releases) && d.releases.length ? d.releases : [{ released: d.released || d.release, announced: d.announced, preorder: d.preorder }];
    const history = [];
    const details = {};
    given.forEach((r, i) => {
      if (!r || typeof r !== 'object') return;
      const which = given.length > 1 ? ' of release ' + (i + 1) : '';
      const released = date(r.released || r.release || r.date, 'release date' + which);
      const announced = date(r.announced, 'announced date' + which);
      const preorder = date(r.preorder || r.pre_order, 'pre-order date' + which);
      if (!released) {
        if (announced || preorder) checks.push('A release came with no release date, so its other dates were left out.');
        return;
      }
      if (history.indexOf(released) !== -1) return;
      history.push(released);
      const info = { name: text(r.name) || null, announced: announced && announced !== released ? announced : null, preorder: preorder || null };
      if (info.name || info.announced || info.preorder) details[released] = info;
    });
    if (!history.length) checks.push('There is no release date: add it in step 3.');
    // What it replaced and what replaced it: a product already on the
    // site, by name or web address.
    const find = (v, what) => {
      const t = text(v);
      if (!t) return null;
      const key = t.toLowerCase();
      const hit = cachedProducts.find((p) => p.slug === key || p.slug === slugify(t) || (p.name || '').toLowerCase() === key);
      if (!hit) checks.push('“' + t + '” (' + what + ') isn’t a product on the site yet, so that was left empty: pick it in step 4 once it exists.');
      return hit ? hit.slug : null;
    };
    const replaces = text(d.replaces || d.previous_model);
    const allNew = /^(new|new line|all-new|none|nothing)$/i.test(replaces);
    const discontinued = date(d.discontinued || d.discontinued_date, 'discontinued date');
    const press = link(d.press_release_url, 'press release link');
    const video = link(d.video_url, 'video link');
    const p = {
      name,
      category: family,
      // A product joins its family's release history. A timeline named
      // after the product itself would cut it off from the family, so
      // that is never taken from an import; a group shared with other
      // products still is.
      timeline_name: text(d.timeline_name) && text(d.timeline_name).toLowerCase() !== String(name || '').trim().toLowerCase() ? text(d.timeline_name) : null,
      price,
      did_you_know: text(d.did_you_know) ? '<p>' + importEsc(text(d.did_you_know)) + '</p>' : '',
      rumor_note: importNotes(d.notes),
      refresh_history: history.slice().sort(),
      generation_details: details,
      original_launch_date: null,
      days_basis: d.days_basis === 'launch' ? 'launch' : 'refresh',
      discontinued: !!discontinued,
      discontinued_date: discontinued,
      is_new_launch: allNew,
      previous_model: allNew ? null : find(replaces, 'what it replaced'),
      replaced_by: find(d.replaced_by, 'what replaced it'),
      last_in_line: !!discontinued && d.last_in_line === true,
      apple_url: link(d.apple_url, 'Apple page link'),
      apple_url_unavailable: d.apple_url_unavailable === true,
      specs_url: link(d.specs_url, 'tech specs link'),
      specs_url_unavailable: d.specs_url_unavailable === true,
      external_link: link(d.external_link, 'more information link'),
      press_release_url: press && kind(d.press_release_kind) ? window.FactsKit.videoWithKind(press, kind(d.press_release_kind)) : press,
      video_url: video && kind(d.video_kind) ? window.FactsKit.videoWithKind(video, kind(d.video_kind)) : video,
      in_countdown: false,
    };
    if (!family) checks.push('There is no family: pick one in step 1.');
    const clash = cachedProducts.find((x) => x.slug === slugify(name));
    if (clash) checks.push('A product called “' + clash.name + '” is already on the site, so this one can’t be saved under the same name. Edit that one instead, or change the name.');
    return { p, checks };
  }
  // Opens the New product form filled in from an import. Returns true,
  // or throws with a message when the text can't be read.
  function importProduct(text) {
    const made = productFromImport(readImport(text));
    const p = made.p;
    const newFamily = !!p.category && !allFamilyNames().some((n) => n.toLowerCase() === p.category.toLowerCase());
    startNewProduct({ category: p.category });
    fillProductForm(p);
    if (newFamily) {
      document.getElementById('new-family-wrap').style.display = '';
      importedNewFamily = true;
      paintFamilyImportNote();
      made.checks.push('“' + p.category + '” is a new family: it is created when you save. Check its spelling in step 1.');
    }
    document.getElementById('form-title').textContent = 'New product: ' + p.name;
    document.getElementById('delete-product-btn').style.display = 'none';
    productFormDirty = true;
    importNoteEl.className = 'admin-import-note' + (made.checks.length ? ' has-checks' : '');
    importNoteEl.innerHTML = '<strong>Filled in from your chat. Nothing is saved yet.</strong>' +
      'Check each step, add an icon if it needs its own, then press Save product.' +
      (made.checks.length ? '<ul>' + made.checks.map((c) => '<li>' + importEsc(c) + '</li>').join('') + '</ul>' : '');
    importNoteEl.hidden = false;
    window.scrollTo({ top: 0 });
    return true;
  }
  // What to tell the chat, once: how to hand a product over.
  const IMPORT_HOWTO = [
    'From now on, add two things to the top of every Apple Sunset product card. Change nothing else: the fields, the wording and the style and standard already agreed all stay exactly as they are, and the copy buttons stay too.',
    '',
    '1. A link, "Open in Apple Sunset admin", that opens in a new tab:',
    '   https://applesunset.com/admin/#import=ENCODED',
    '   where ENCODED is the JSON below, encoded like this in JavaScript:',
    '   btoa(unescape(encodeURIComponent(JSON.stringify(product)))).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "")',
    '2. A button, "Copy all for Apple Sunset", that copies JSON.stringify(product, null, 2) as plain text.',
    '',
    'The product is one JSON object with exactly these keys. Use the same text as the card’s own fields. Use null for anything unknown or not applicable. Dates are always YYYY-MM-DD, whatever the card’s "Copy dates as" setting.',
    '',
    '{',
    '  "family": "PowerBook 100 series",',
    '  "name": "PowerBook 165c",',
    '  "price": "$3399",',
    '  "did_you_know": "The Did you know? text, as plain text.",',
    '  "notes": ["First paragraph of the Notes. Mark bold with **two asterisks**, as in **PowerBook 165c**.", "Second paragraph.", "And so on, one item per paragraph."],',
    '  "releases": [{ "released": "1993-02-10", "announced": "1993-02-10", "preorder": null, "name": null }],',
    '  "discontinued": "1993-12-01",',
    '  "replaces": null,',
    '  "replaced_by": null,',
    '  "last_in_line": false,',
    '  "apple_url": null,',
    '  "apple_url_unavailable": true,',
    '  "specs_url": "https://support.apple.com/en-us/112150",',
    '  "specs_url_unavailable": false,',
    '  "external_link": "https://en.wikipedia.org/wiki/PowerBook_160",',
    '  "press_release_url": null,',
    '  "press_release_kind": null,',
    '  "video_url": null,',
    '  "video_kind": null',
    '}',
    '',
    'Notes on the keys:',
    '- "price": the launch price with its currency symbol in front and no comma ("$3399", "£999"), or "N/A" for a product that never had a launch price.',
    '- "releases": one item for each release, oldest first. Most older products have one. "name" is only for a release that has its own name.',
    '- "discontinued": the date, or null if it is still on sale.',
    '- "replaces": the exact name of the product it replaced, as that product is named on Apple Sunset; "new" if it was an all-new product; null if not set.',
    '- "replaced_by": the exact name of the product that replaced it, or null.',
    '- "last_in_line": true only if it was discontinued and nothing replaced it.',
    '- "apple_url_unavailable" and "specs_url_unavailable": true when Apple no longer has that page.',
    '- "press_release_kind" and "video_kind": "official" (Apple’s own page), "apple" (an archive copy of Apple’s) or "independent" (someone else’s), or null.',
    '- Leave the icon out: I add it myself.',
    '',
    'The admin opens its New product form filled in from this. Nothing is saved or published until I have checked it and pressed Save there.',
  ].join('\n');
  (function () {
    const box = document.getElementById('import-box');
    const btn = document.getElementById('admin-import-btn');
    const area = document.getElementById('import-text');
    const err = document.getElementById('import-error');
    const howNote = document.getElementById('import-howto-note');
    const show = (on) => {
      box.hidden = !on;
      btn.setAttribute('aria-expanded', on ? 'true' : 'false');
      err.textContent = '';
      howNote.hidden = true;
      if (on) area.focus();
    };
    btn.addEventListener('click', () => show(box.hidden));
    document.getElementById('import-cancel-btn').addEventListener('click', () => { area.value = ''; show(false); });
    document.getElementById('import-go-btn').addEventListener('click', () => {
      err.textContent = '';
      if (!area.value.trim()) { err.textContent = 'Paste the product from your chat first.'; area.focus(); return; }
      if (!okToLeaveForm()) return;
      try {
        document.getElementById('search-screen').style.display = 'none';
        importProduct(area.value);
        area.value = '';
        show(false);
      } catch (e) {
        err.textContent = e.message;
      }
    });
    document.getElementById('import-howto-btn').addEventListener('click', async () => {
      howNote.hidden = false;
      try {
        await navigator.clipboard.writeText(IMPORT_HOWTO);
        howNote.textContent = 'Copied. Paste it into your product chat once; every card after that comes with the link and the button.';
      } catch (e) {
        area.value = IMPORT_HOWTO;
        area.select();
        howNote.textContent = 'Couldn’t copy by itself: the instructions are in the box above, selected. Copy them from there, then clear the box.';
      }
    });
    // The card's link opened in a new tab while this one was already
    // open: that tab asks who is here, then sends the product over. It is
    // filled in here straight away, or, with unsaved changes on screen,
    // once you are back on this tab and have said they can go.
    if (importChannel) {
      importChannel.addEventListener('message', (e) => {
        const m = e.data || {};
        if (m.from === importTabId || dashboard.style.display === 'none') return;
        if (m.type === 'who') importChannel.postMessage({ type: 'here', to: m.from, from: importTabId });
        if (m.type !== 'import' || m.to !== importTabId) return;
        importChannel.postMessage({ type: 'got', to: m.from, from: importTabId });
        const fill = () => {
          if (!okToLeaveForm()) return;
          try { importProduct(m.text); } catch (err) { adminToast(err.message, false); }
        };
        const busy = productFormView.style.display !== 'none' && productFormDirty;
        let name = '';
        try { name = String(readImport(m.text).name || ''); } catch (err) { /* said when it is filled in */ }
        if (document.visibilityState === 'visible') return fill();
        // Not on screen: mark the tab so it is easy to find.
        const title = document.title;
        document.title = '\u25cf Ready to check' + (name ? ': ' + name : '') + ' \u00b7 Admin';
        if (!busy) fill();
        document.addEventListener('visibilitychange', function back() {
          if (document.visibilityState !== 'visible') return;
          document.removeEventListener('visibilitychange', back);
          document.title = title;
          if (busy) fill();
        });
      });
    }
    // The card's link opened in a tab that already has the admin in it.
    window.addEventListener('hashchange', () => {
      const linked = importInAddress();
      if (!linked || dashboard.style.display === 'none' || !okToLeaveForm()) return;
      try { importProduct(linked); } catch (e) { adminToast(e.message, false); }
    });
  })();


  function backToList() {
    if (window.history && window.history.pushState) {
      window.history.pushState({}, '', '/admin/' + productsListSearch());
    }
    showProductList();
  }

  document.getElementById('back-to-list-btn').addEventListener('click', backToList);
  document.getElementById('coming-back-btn').addEventListener('click', () => {
    comingView = false;
    renderProductList();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  document.getElementById('back-to-families-btn').addEventListener('click', () => {
    selectedFamily = null;
    allView = false;
    if (productSearchInputEl) productSearchInputEl.value = '';
    renderProductList();
  });
  document.getElementById('cancel-product-btn').addEventListener('click', backToList);
  document.getElementById('delete-product-btn').addEventListener('click', async () => {
    if (!editingId) return;
    const deleted = await deleteProduct(editingId);
    if (deleted) backToList();
  });

  // --- Homepage featured products: up to 3, in slot order. The order
  // is kept as a list of product ids in the site_content row 'featured';
  // each product's own "featured" flag says whether it is in a slot.
  let featuredOrder = [];
  async function loadFeaturedOrder() {
    try {
      const { data } = await client.from('site_content').select('body').eq('id', 'featured').maybeSingle();
      const ids = JSON.parse((data && data.body) || '[]');
      featuredOrder = Array.isArray(ids) ? ids : [];
    } catch (err) {
      featuredOrder = [];
    }
  }

  // Which product id is in each of the 3 slots (null when empty).
  function featuredSlots() {
    const featured = cachedProducts.filter((p) => p.featured);
    const isFeatured = (id) => featured.some((p) => String(p.id) === String(id));
    const slots = [0, 1, 2].map((i) => (featuredOrder[i] != null && isFeatured(featuredOrder[i]) ? String(featuredOrder[i]) : null));
    featured
      .filter((p) => !slots.includes(String(p.id)))
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((p) => { const free = slots.indexOf(null); if (free > -1) slots[free] = String(p.id); });
    return slots;
  }

  function productNameById(id) {
    const p = cachedProducts.find((x) => String(x.id) === String(id));
    return p ? p.name : '';
  }

  // Shows who is in each slot, so it is clear what picking one replaces.
  function updateFeaturedSlotOptions(currentId) {
    const select = document.getElementById('featured_slot');
    if (!select) return;
    const slots = featuredSlots();
    [1, 2, 3].forEach((n) => {
      const occupant = slots[n - 1];
      const base = n === 1 ? 'Slot 1 (big tile)' : 'Slot ' + n;
      select.options[n].textContent = occupant && occupant !== String(currentId) ? base + ' \u2014 now ' + productNameById(occupant) : base;
    });
    const mine = currentId != null ? slots.indexOf(String(currentId)) : -1;
    select.value = String(mine + 1);
  }

  // Puts a product in a slot (0 takes it out), un-featuring whatever was
  // there, and saves the order.
  async function setFeaturedSlot(productId, slot) {
    const id = String(productId);
    const slots = featuredSlots().map((s) => (s === id ? null : s));
    if (slot > 0) {
      const displaced = slots[slot - 1];
      if (displaced) {
        const clear = await client.from('products').update({ featured: false }).eq('id', displaced);
        if (clear.error) window.alert('Could not un-feature ' + productNameById(displaced) + ': ' + clear.error.message);
      }
      slots[slot - 1] = id;
    }
    const result = await client.from('site_content').upsert({ id: 'featured', body: JSON.stringify(slots) });
    if (result.error) {
      window.alert('The featured order could not be saved: ' + result.error.message);
      return;
    }
    featuredOrder = slots;
  }

  // The "Feature" button in the list: the first free slot, or (when all
  // three are taken) slot 3 after asking.
  async function makeFeatured(product) {
    const slots = featuredSlots();
    let slot = slots.indexOf(null) + 1;
    if (!slot) {
      if (!window.confirm('All 3 featured slots are taken. Put ' + product.name + ' in slot 3 instead of ' + productNameById(slots[2]) + '?')) return;
      slot = 3;
    }
    const result = await client.from('products').update({ featured: true }).eq('id', product.id);
    if (result.error) {
      window.alert('Failed to feature "' + product.name + '": ' + result.error.message);
      return;
    }
    await setFeaturedSlot(product.id, slot);
    savedForLater(product.name + ' is featured.', product.name);
    loadProducts();
  }

  // The lit "Featured" button in the list: off the homepage, slot freed.
  async function unfeature(product) {
    if (!window.confirm('Take ' + product.name + ' off the homepage?')) return;
    const result = await client.from('products').update({ featured: false }).eq('id', product.id);
    if (result.error) {
      window.alert('Failed to un-feature "' + product.name + '": ' + result.error.message);
      return;
    }
    await setFeaturedSlot(product.id, 0);
    savedForLater(product.name + ' is no longer featured.', product.name);
    loadProducts();
  }

  // Deleting a product leaves its page address dead, so admin offers to
  // point it at whatever replaced it. The build turns these into 301s.
  async function askForRedirect(product) {
    const others = cachedProducts
      .filter((p) => p.id !== product.id)
      .sort((a, b) => a.name.localeCompare(b.name));
    const sameFamily = others.filter((p) => (p.category || '').toLowerCase() === (product.category || '').toLowerCase());
    const choices = (sameFamily.length ? sameFamily : others).slice(0, 20);
    const menu = choices.map((p, i) => (i + 1) + '. ' + p.name).join('\n');
    const answer = window.prompt(
      'Where should "' + product.name + '" send its old visitors and Google results?\n\n' +
      'Type a number, or leave blank to send them to the ' + (product.category || 'products') + ' page.\n\n' + menu,
      ''
    );
    if (answer === null) return null;
    const picked = choices[parseInt(answer, 10) - 1];
    if (picked) return '/products/' + picked.slug + '/';
    return '/categories/' + slugify(product.category || 'other') + '/';
  }

  async function deleteProduct(id) {
    const product = cachedProducts.find((p) => p.id === id);
    if (!window.confirm('Delete this product? This cannot be undone.')) return false;
    let redirectTo = null;
    if (product && window.confirm('Send its old page address somewhere, so existing links and Google results don\u2019t hit a "page not found"?')) {
      redirectTo = await askForRedirect(product);
    }
    const { error } = await client.from('products').delete().eq('id', id);
    if (error) {
      window.alert('Delete failed: ' + error.message);
      return false;
    }
    if (product && redirectTo) {
      const redirectResult = await client.from('product_redirects').upsert({ from_slug: product.slug, to_path: redirectTo });
      if (redirectResult.error) {
        window.alert('The product was deleted, but the redirect could not be saved: ' + redirectResult.error.message + '\n\nRun supabase-schema-update-21.sql if you have not yet.');
      }
    }
    savedForLater('Deleted.', (product ? product.name : 'A product') + ' (deleted)');
    await loadProducts();
    return true;
  }

  // "Replaces" is a deliberate, one-to-one relationship, unlike Timeline group
  // (which can validly hold multiple simultaneously-current siblings,
  // e.g. iPhone 17 and iPhone 17 Pro). So automatic discontinuation is
  // driven off Previous model specifically, never off Timeline group.
  // Saves the slot picked in the form. A new product's id is only known
  // after it has been inserted, so it is looked up by its address.
  async function saveFeaturedSlot(slug) {
    const slot = parseInt(document.getElementById('featured_slot').value, 10) || 0;
    let id = editingId;
    if (!id) {
      if (!slot) return;
      const { data } = await client.from('products').select('id').eq('slug', slug).maybeSingle();
      if (!data) return;
      id = data.id;
    }
    const current = featuredSlots().indexOf(String(id)) + 1;
    if (current === slot) return;
    await setFeaturedSlot(id, slot);
  }

  // Keeps the two halves of a relationship in step. Setting "previous
  // model" on a new product fills in that older product's "replaced by",
  // and setting "replaced by" on an older product fills in the newer
  // one's "previous model". Only fills a blank: an existing answer is
  // never overwritten, since that would be guessing at your intent.
  async function mirrorRelationships(payload) {
    const notes = [];
    const pairs = [
      { mine: payload.previous_model, theirField: 'replaced_by' },
      { mine: payload.replaced_by, theirField: 'previous_model' },
    ];
    for (const { mine, theirField } of pairs) {
      if (!mine) continue;
      const other = cachedProducts.find((p) => p.slug === mine);
      if (!other || other.slug === payload.slug) continue;
      if (other[theirField]) continue;
      const res = await client.from('products').update({ [theirField]: payload.slug }).eq('id', other.id);
      if (res.error) {
        console.error('Could not link ' + other.name + ':', res.error);
      } else {
        other[theirField] = payload.slug;
        notes.push(other.name);
      }
    }
    return notes;
  }

  async function autoDiscontinuePreviousModel(payload, shouldDiscontinue) {
    if (!payload.previous_model || !shouldDiscontinue) return;
    const cached = cachedProducts.find((p) => p.slug === payload.previous_model);
    if (!cached) return;
    // This writes the other product's row directly, where the form cannot
    // show what changed, so a date already on the record is left alone:
    // it may well have been corrected by hand. Read afresh rather than
    // from this tab's copy, which can predate a fix made elsewhere (on
    // the phone, or in another tab).
    const fresh = await client.from('products').select('id, discontinued, discontinued_date, replaced_by').eq('id', cached.id).maybeSingle();
    if (fresh.error || !fresh.data) return;
    const prev = fresh.data;
    if (prev.discontinued && prev.discontinued_date) return;
    const newLaunchDate = successorRetireDate(payload) ||
      payload.original_launch_date || (payload.refresh_history && payload.refresh_history[0]) || null;
    const result = await client.from('products').update({
      discontinued: true,
      replaced_by: prev.replaced_by || payload.slug,
      discontinued_date: prev.discontinued_date || newLaunchDate,
    }).eq('id', prev.id);
    if (result.error) {
      console.error('Failed to auto-discontinue the previous model:', result.error);
    }
  }

  // Keeps only details for dates that are still generations, and only
  // entries that actually hold something, so blank names keep using
  // the automatic suggestion on the site.
  function cleanGenerationDetails(history) {
    const out = {};
    history.forEach((date) => {
      const info = currentGenerationDetails[date];
      if (!info) return;
      const name = (info.name || '').trim();
      const announced = info.announced || null;
      const preorder = info.preorder || null;
      const stillOnSale = !!info.still_on_sale;
      const updates = (Array.isArray(info.updates) ? info.updates : [])
        .filter((u) => u && anyDate(u.date))
        .map((u) => ({ date: u.date, kind: UPDATE_KINDS.some((k) => k.value === u.kind) ? u.kind : 'update', note: (u.note || '').trim() || null }))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
        .slice(0, MAX_UPDATES);
      // preorder was missing here, so every pre-order date typed in was
      // thrown away on save without a word.
      if (name || announced || preorder || stillOnSale || updates.length) {
        out[date] = { name: name || null, announced, preorder };
        if (stillOnSale) out[date].still_on_sale = true;
        if (updates.length) out[date].updates = updates;
      }
    });
    // Models discontinued separately, each with the release current then.
    currentDropped.filter((u) => u && anyDate(u.date)).forEach((u) => {
      const release = releaseForDate(u.date, history);
      if (!release) return;
      if (!out[release]) {
        const info = currentGenerationDetails[release] || {};
        out[release] = { name: (info.name || '').trim() || null, announced: info.announced || null, preorder: info.preorder || null };
      }
      out[release].updates = (out[release].updates || []).concat({ date: u.date, kind: 'dropped', note: (u.note || '').trim() || null })
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    });
    return out;
  }

  productForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearFormErrors();
    const saveBtn = document.getElementById('save-product-btn');
    try {
      const name = document.getElementById('name').value.trim();
      const category = canonicalFamily(document.getElementById('category').value);
      // If a successor was named and "Retire it" chosen, retire this product
      // on the day that successor arrived.
      const retireEl = document.querySelector('input[name="replaced_by_action"]:checked');
      const successorSlug = document.getElementById('replaced_by').value;
      if (!currentDiscontinuedDate && successorSlug && retireEl && retireEl.value === 'discontinue') {
        const next = cachedProducts.find((p) => p.slug === successorSlug);
        const when = next ? (successorRetireDate(next) || successorReleaseDate(next)) : null;
        if (when) currentDiscontinuedDate = when;
      }
      const isDiscontinued = !!currentDiscontinuedDate;
      const discontinuedDate = currentDiscontinuedDate;

      let firstError = null;
      if (!category) {
        document.getElementById('family-error').textContent = 'Pick a family.';
        firstError = firstError || document.getElementById('step-family');
      }
      if (!name) {
        document.getElementById('name-error').textContent = 'Give this product line a name.';
        firstError = firstError || document.getElementById('step-line');
      }
      // The launch price is required: no product saves without one.
      const priceEntered = document.getElementById('price').value.trim();
      if (!priceEntered) {
        document.getElementById('price-error').textContent = 'Add the launch price before saving, e.g. 999, and pick \u00a3 or $ beside it. Type N/A if it never had one.';
        firstError = firstError || document.querySelector('.admin-subfield--price');
      } else if (!/\d/.test(priceEntered) && !noPriceText(priceEntered)) {
        document.getElementById('price-error').textContent = 'That price doesn\u2019t look right. Type the number only, e.g. 999 or 1,299, or N/A if it never had one.';
        firstError = firstError || document.querySelector('.admin-subfield--price');
      }
      // The Dates step: a launch date with no release listed is the first
      // release; then anything its lines still need sorting out (a date
      // half picked, dates with no release to belong to).
      adoptLaunchAsRelease();
      datesChecked = true;
      const dateIssues = dateProblems(true);
      const dateIssue = Object.keys(dateIssues).map((k) => dateIssues[k])[0];
      if (dateIssue) {
        document.getElementById('generation-add-error').textContent = 'A date above needs a look: ' + dateIssue;
        firstError = firstError || document.getElementById('generation-add-panel');
      }
      renderDates();
      // Never drop a video link without saying so.
      if (currentVideoUrl && !window.FactsKit.videoInfo(currentVideoUrl)) {
        document.getElementById('video-error').textContent = 'That video link doesn\u2019t look right. Paste the full address from YouTube, Vimeo or the video\u2019s page, or clear the box.';
        firstError = firstError || document.getElementById('step-extras');
      }
      if (firstError) {
        // Said beside the Save button too, so it's clear nothing was saved.
        const priceProblem = document.getElementById('price-error').textContent;
        document.getElementById('save-error').textContent = 'Not saved. ' + (priceProblem && firstError === document.querySelector('.admin-subfield--price')
          ? 'The launch price is required: add it above, then save again.'
          : 'Fix the message in red above, then save again.');
        firstError.scrollIntoView({ block: 'center', behavior: 'smooth' });
        if (firstError.classList.contains('admin-subfield--price')) setTimeout(() => document.getElementById('price').focus({ preventScroll: true }), 350);
        return;
      }

      // A discontinued date of today or later is almost always a slip (a
      // date picker left on today), and it shows straight away on the
      // site, so check before saving a new one.
      const todayStr = new Date().toISOString().slice(0, 10);
      const storedProduct = editingId ? cachedProducts.find((p) => p.id === editingId) : null;
      const storedDiscontinued = storedProduct && storedProduct.discontinued ? storedProduct.discontinued_date : null;
      if (discontinuedDate && discontinuedDate >= todayStr && discontinuedDate !== storedDiscontinued) {
        const ok = window.confirm('The discontinued date is ' + (discontinuedDate === todayStr ? 'today' : 'in the future') + ' (' + formatAdminDate(discontinuedDate) + ').\n\nIs that right? Press Cancel to change it.');
        if (!ok) {
          document.getElementById('step-generations').scrollIntoView({ block: 'center', behavior: 'smooth' });
          return;
        }
      }
      const prevAction = document.querySelector('input[name="previous_model_action"]:checked');
      const prevSlug = previousModelSlug();
      if (prevSlug && prevAction && prevAction.value === 'discontinue') {
        const prev = cachedProducts.find((p) => p.slug === prevSlug);
        const firstRelease = currentOriginalLaunchDate || currentRefreshHistory.slice().sort()[0] || null;
        const firstInfo = firstRelease ? currentGenerationDetails[firstRelease] : null;
        const prevWhen = (firstInfo && firstInfo.announced) || firstRelease;
        if (prev && !prev.discontinued && prevWhen && prevWhen >= todayStr) {
          const ok = window.confirm('This marks the ' + prev.name + ' discontinued on ' + (prevWhen === todayStr ? 'today' : formatAdminDate(prevWhen) + ', which is in the future') + '.\n\nIs that right? Press Cancel to change it.');
          if (!ok) return;
        }
      }

      saveBtn.disabled = true;
      saveBtn.textContent = 'Saving…';

      // New products take their slug from the name. When editing, the
      // slug is deliberately kept so live URLs don't break, but if the
      // name no longer matches we offer to fix it and leave a redirect
      // behind so old links and Google results still work.
      let slug = editingId ? editingSlug : slugify(name);
      let oldSlugToRedirect = null;
      if (editingId && slugify(name) !== editingSlug) {
        const suggested = slugify(name);
        const clash = cachedProducts.find((p) => p.slug === suggested && p.id !== editingId);
        if (clash) {
          window.alert('Cannot update the web address to /products/' + suggested + '/ because "' + clash.name + '" already uses it. Rename or remove that product first.');
        } else if (window.confirm('This product\u2019s web address is currently:\n\n/products/' + editingSlug + '/\n\nUpdate it to match the name?\n\n/products/' + suggested + '/\n\nThe old address will redirect to the new one, so existing links keep working.')) {
          slug = suggested;
          oldSlugToRedirect = editingSlug;
        }
      }
      if (!editingId) {
        const clash = cachedProducts.find((p) => p.slug === slug);
        if (clash) {
          window.alert('A product called "' + clash.name + '" already uses the web address /products/' + slug + '/. Give this product a different name, or edit the existing one instead.');
          saveBtn.disabled = false;
          saveBtn.textContent = 'Save product';
          return;
        }
      }
      const originalLaunchDate = currentOriginalLaunchDate;
      const refreshHistoryWithLaunch = (originalLaunchDate && !currentRefreshHistory.includes(originalLaunchDate)
        ? [...currentRefreshHistory, originalLaunchDate]
        : currentRefreshHistory.slice()).sort();

      const payload = {
        slug,
        name,
        category,
        timeline_name: getTimelineName(),
        price: (function () {
          const raw = document.getElementById('price').value.trim();
          if (!raw) return null;
          if (noPriceText(raw)) return 'N/A';
          const symbol = document.querySelector('input[name="price_currency"]:checked').value;
          return symbol + raw;
        })(),
        external_link: document.getElementById('external_link').value.trim() || null,
        press_release_url: pressLinkToSave(),
        apple_url: document.getElementById('apple_url').value.trim() || null,
        apple_url_unavailable: document.getElementById('apple_url_unavailable').checked,
        specs_url: document.getElementById('specs_url').value.trim() || null,
        refresh_history: refreshHistoryWithLaunch,
        generation_details: cleanGenerationDetails(refreshHistoryWithLaunch),
        icon_url: currentIconUrl,
        original_launch_date: originalLaunchDate,
        rumor_note: (function () {
          const html = window.FactsKit.mdLinks(document.getElementById('rumor_note_editor').innerHTML.trim());
          return html && html !== '<br>' ? html : null;
        })(),
        featured: document.getElementById('featured_slot').value !== '0',
        in_countdown: document.getElementById('in_countdown').checked,
        did_you_know: (() => { const h = window.FactsKit.mdLinks(document.getElementById('did_you_know_editor').innerHTML.trim()); return h && h !== '<br>' ? h : null; })(),
        days_basis: document.querySelector('input[name="days_basis"]:checked').value,
        is_new_launch: document.getElementById('previous_model').value === NEW_LINE,
        previous_model: previousModelSlug(),
        discontinued: isDiscontinued,
        discontinued_date: isDiscontinued ? discontinuedDate : null,
        // Was only saved for discontinued products, so setting a successor
        // on a product still on sale was silently thrown away.
        replaced_by: document.getElementById('replaced_by').value || null,
        // A half-typed link that isn't one yet isn't saved.
        video_url: window.FactsKit.videoInfo(currentVideoUrl) ? window.FactsKit.videoWithKind(currentVideoUrl, videoKindChosen()) : null,
      };
      // Sent when ticked, or once the column exists, so saving still works
      // before supabase-schema-update-32.sql has been run.
      const specsGone = document.getElementById('specs_url_unavailable').checked;
      if (specsGone || cachedProducts.some((p) => 'specs_url_unavailable' in p)) payload.specs_url_unavailable = specsGone;
      // Likewise before supabase-schema-update-33.sql. Only a discontinued
      // product can be the last of its line.
      const lastInLine = isDiscontinued && document.getElementById('last_in_line').checked;
      const lineColumn = cachedProducts.some((p) => 'last_in_line' in p);
      if (lastInLine || lineColumn) payload.last_in_line = lastInLine;
      // The release time: sent when set, or once the column exists, so
      // saving still works before supabase-schema-update-37.sql is run.
      const releaseTime = releaseTimeText(document.getElementById('release_time_clock').value, document.getElementById('release_time_zone').value);
      if (releaseTime || cachedProducts.some((p) => 'release_time' in p)) payload.release_time = releaseTime;
      // Likewise the pre-order time, before supabase-schema-update-38.sql.
      const preorderTime = releaseTimeText(document.getElementById('preorder_time_clock').value, document.getElementById('preorder_time_zone').value);
      if (preorderTime || cachedProducts.some((p) => 'preorder_time' in p)) payload.preorder_time = preorderTime;
      if (factDateColumnExists()) {
        const factDate = document.getElementById('did_you_know_date').value || null;
        payload.did_you_know_date = payload.did_you_know ? (factDate || todayIso()) : null;
      }

      // The saved row is asked back, so a save the database quietly
      // ignored (no error, nothing changed, e.g. a lapsed login) is caught
      // here rather than looking like it worked.
      const saveRow = (body) => (editingId
        ? client.from('products').update(body).eq('id', editingId).select('id, refresh_history')
        : client.from('products').insert(body).select('id, refresh_history'));
      let result = await saveRow(payload);
      // The "last of the line" column missing (supabase-schema-update-33.sql
      // not run, or Supabase not caught up with it yet) must never cost the
      // rest of the product: save without it, then say so.
      // Likewise the release time, before supabase-schema-update-37.sql.
      let timeNotSaved = false;
      for (const column of ['release_time', 'preorder_time']) {
        if (result.error && new RegExp(column).test(result.error.message || '') && column in payload) {
          console.error('Save failed on ' + column + ', saving without it:', result.error);
          timeNotSaved = timeNotSaved || !!payload[column];
          delete payload[column];
          result = await saveRow(payload);
        }
      }
      let lineNotSaved = false;
      if (result.error && /last_in_line/.test(result.error.message || '') && 'last_in_line' in payload) {
        console.error('Save failed on last_in_line, saving without it:', result.error);
        lineNotSaved = payload.last_in_line;
        delete payload.last_in_line;
        result = await saveRow(payload);
      }

      // A month-only or year-only discontinued date, on a database whose
      // column still only takes a full date (supabase-schema-update-40.sql
      // not run yet): say exactly what to do, with the form left as it is.
      if (result.error && payload.discontinued_date && !isFullDate(payload.discontinued_date) &&
          (result.error.code === '22007' || /type date/i.test(result.error.message || ''))) {
        console.error('Save failed on a discontinued date that is not a full date:', result.error);
        window.alert('Not saved yet. A month-only or year-only discontinued date needs a one-off database update first.\n\n' +
          'Run supabase-schema-update-40.sql in the Supabase SQL editor, then press Save again. Everything you typed is still in the form.\n\n' +
          '(Or switch the Discontinued date back to \u201cExact day\u201d to save now.)');
        return;
      }
      if (result.error) {
        console.error('Save failed:', result.error);
        const missingColumns = /generation_details|icon_url|specs_url|press_release_url|in_countdown|did_you_know/.test(result.error.message || '');
        window.alert(missingColumns
          ? 'Save failed because the database hasn\u2019t been updated yet. Run the latest supabase-schema-update SQL file in the Supabase SQL editor, then save again.\n\n(' + result.error.message + ')'
          : 'Save failed: ' + result.error.message);
        return;
      }
      if (!result.data || !result.data.length) {
        window.alert('Nothing was saved: the database didn\u2019t accept the change, and no error came back. This usually means the login has lapsed. Log out and in again, then save again (your changes are still in the form).');
        return;
      }
      if (timeNotSaved) {
        window.alert('Saved, except the release or pre-order time: the database doesn\u2019t have those columns yet.\n\nIn the Supabase SQL editor, run supabase-schema-update-37.sql and supabase-schema-update-38.sql, then set the time and save again.');
      }
      if (lineNotSaved) {
        window.alert('Saved, dates and all, except the \u201clast of the line\u201d tick: the database doesn\u2019t have that column yet.\n\nIn the Supabase SQL editor, run:\n\nalter table products add column if not exists last_in_line boolean not null default false;\nnotify pgrst, \'reload schema\';\n\nThen tick it and save again.');
      }
      if (oldSlugToRedirect) {
        const redirectResult = await client.from('product_redirects').upsert({ from_slug: oldSlugToRedirect, to_path: '/products/' + slug + '/' });
        if (redirectResult.error) {
          window.alert('The product was saved with its new web address, but the redirect from the old one could not be stored: ' + redirectResult.error.message);
        }
        // Other products may point at the old slug as their successor or
        // predecessor. Left alone those references break and show the raw
        // slug on the page, so repoint them at the new one.
        const repointed = await Promise.all([
          client.from('products').update({ replaced_by: slug }).eq('replaced_by', oldSlugToRedirect),
          client.from('products').update({ previous_model: slug }).eq('previous_model', oldSlugToRedirect),
        ]);
        const repointError = repointed.find((r) => r.error);
        if (repointError) {
          window.alert('The new web address was saved, but links from other products to this one could not be updated: ' + repointError.error.message);
        }
      }
      // One last product per family: marking this one unmarks any other.
      if (lastInLine && !lineNotSaved) {
        const others = cachedProducts.filter((p) => p.last_in_line && p.slug !== slug &&
          (p.category || '').trim().toLowerCase() === category.trim().toLowerCase());
        for (const other of others) {
          const res = await client.from('products').update({ last_in_line: false }).eq('id', other.id);
          if (res.error) console.error('Could not unmark ' + other.name + ':', res.error);
        }
      }
      await autoDiscontinuePreviousModel(payload, document.querySelector('input[name="previous_model_action"]:checked').value === 'discontinue');
      const linked = await mirrorRelationships({ ...payload, slug });
      if (linked.length) {
        window.alert('Also updated ' + linked.join(' and ') + ' so the two link to each other. Publish when you are ready for that to show on the site.');
      }
      await saveFeaturedSlot(slug);
      // The countdown is built into the homepage: a changed tick rebuilds
      // the site now, so it shows within a minute. Anything else waits for
      // Publish changes or the nightly rebuild: every rebuild uses credits.
      const timeChanged = ('release_time' in payload && (payload.release_time || null) !== loadedReleaseTime) ||
        ('preorder_time' in payload && (payload.preorder_time || null) !== loadedPreorderTime);
      if (!!payload.in_countdown !== loadedInCountdown || (payload.in_countdown && timeChanged)) {
        const published = await rebuildSite();
        const statusEl = document.getElementById('publish-status');
        if (statusEl) {
          const name = payload.name || 'This product';
          statusEl.textContent = published.ok
            ? name + (payload.in_countdown ? ' is in' : ' is out of') + ' the homepage countdown. Live in about a minute.'
            : name + '\u2019s countdown tick is saved, but the rebuild didn\u2019t start (' + published.error + '). Press Publish changes.';
          statusEl.className = 'admin-hint admin-publish-status' + (published.ok ? ' is-ok' : ' is-error');
          adminToast(statusEl.textContent, published.ok);
        }
      } else {
        savedForLater('Saved.');
      }
      loadedInCountdown = false;
      loadedReleaseTime = null;
      selectedFamily = category;
      editingId = null;
      editingSlug = null;
      await loadProducts();
      backToList();
    } catch (err) {
      console.error('Unexpected error while saving:', err);
      window.alert('Something went wrong saving this product: ' + err.message + '. Check the browser console for the full error.');
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save product';
    }
  });

  // --- Gallery ---

  let cachedGalleryPhotos = [];
  let editingGalleryId = null;
  let currentGalleryTags = [];
  let currentGalleryImageUrls = [];

  const galleryListView = document.getElementById('gallery-list-view');
  const galleryFormView = document.getElementById('gallery-form-view');
  const galleryListEl = document.getElementById('gallery-list');
  const galleryForm = document.getElementById('gallery-form');
  const showStoryCount = window.FactsKit.countStory(document.getElementById('gallery-story'), document.getElementById('gallery-story-count'));
  // (The form empties just after it says it is resetting.)
  galleryForm.addEventListener('reset', () => setTimeout(showStoryCount, 0));
  const galleryTagsListEl = document.getElementById('gallery-tags-list');
  const galleryImageThumbsEl = document.getElementById('gallery-image-thumbs');
  // Photos in one album (the same limit as the phone app, upload.js).
  const MAX_GALLERY_IMAGES = 24;

  function showGalleryList() {
    galleryListView.style.display = 'block';
    galleryFormView.style.display = 'none';
  }

  const askStoryHint = document.getElementById('gallery-ask-story-note').innerHTML;
  function showGalleryForm() {
    document.getElementById('gallery-ask-story-note').innerHTML = askStoryHint;
    galleryListView.style.display = 'none';
    galleryFormView.style.display = 'block';
    window.scrollTo(0, 0);
  }

  function updateGalleryLocationCountryOptions() {
    const locationOptions = document.getElementById('gallery-location-options');
    const countryOptions = document.getElementById('gallery-country-options');
    if (!locationOptions || !countryOptions) return;
    const locations = Array.from(new Set(cachedGalleryPhotos.map((p) => p.location).filter(Boolean))).sort();
    const countries = Array.from(new Set(cachedGalleryPhotos.map((p) => p.country).filter(Boolean))).sort();
    locationOptions.innerHTML = locations.map((v) => `<option value="${v.replace(/"/g, '&quot;')}">`).join('');
    countryOptions.innerHTML = countries.map((v) => `<option value="${v.replace(/"/g, '&quot;')}">`).join('');
  }

  // A gallery photo's 800px copy, or the photo itself if there isn't one.
  function smallPhoto(img, url) {
    const small = FactsKit.sizedPhotoUrl(url, 800);
    img.src = small;
    if (small !== url) img.onerror = () => { img.onerror = null; img.src = url; };
  }

  // --- Quick-loading copies ---
  // Photos added before October 2026 have no smaller copies, so pages load
  // them at full size. Checked once per visit; the button makes the copies.
  const speedBox = document.getElementById('gallery-speed');
  const speedText = document.getElementById('gallery-speed-text');
  const speedBtn = document.getElementById('gallery-speed-btn');
  let photosWithoutCopies = null;
  let copiesRunning = false;

  async function checkPhotoCopies(albums) {
    if (photosWithoutCopies !== null || copiesRunning) return;
    photosWithoutCopies = [];
    try {
      photosWithoutCopies = await FactsKit.photosMissingCopies(albums);
    } catch (err) {
      console.error('Checking photo copies failed:', err);
      return;
    }
    if (!photosWithoutCopies.length) return;
    const n = photosWithoutCopies.length;
    speedText.textContent = n + (n === 1 ? ' photo loads' : ' photos load') + ' slowly on the site because ' + (n === 1 ? 'it has' : 'they have') + ' no quick-loading copies yet. Making them takes a few seconds a photo; keep this page open until it finishes.';
    speedBtn.hidden = false;
    speedBox.hidden = false;
  }

  speedBtn.addEventListener('click', async () => {
    if (copiesRunning || !photosWithoutCopies || !photosWithoutCopies.length) return;
    copiesRunning = true;
    speedBtn.hidden = true;
    const todo = photosWithoutCopies.slice();
    const failed = [];
    for (let i = 0; i < todo.length; i++) {
      speedText.textContent = 'Making quick-loading copies: ' + (i + 1) + ' of ' + todo.length + '…';
      try {
        await FactsKit.makePhotoCopies(client, todo[i]);
      } catch (err) {
        console.error('Copies failed for', todo[i], err);
        failed.push(todo[i]);
      }
    }
    copiesRunning = false;
    photosWithoutCopies = failed;
    if (failed.length) {
      speedText.textContent = (todo.length - failed.length) + ' done, but ' + failed.length + ' couldn’t be copied. Try again, and if it keeps failing, tell Claude.';
      speedBtn.hidden = false;
    } else {
      speedText.textContent = 'Done: every gallery photo now has quick-loading copies.';
    }
  });

  async function loadGalleryPhotos() {
    const { data, error } = await client.from('gallery_photos').select('*').order('created_at', { ascending: false });
    galleryListEl.innerHTML = '';
    if (error) {
      galleryListEl.textContent = 'Could not load gallery photos: ' + error.message + ' (has supabase-schema-update-9.sql been run?)';
      return;
    }
    cachedGalleryPhotos = data;
    updateGalleryLocationCountryOptions();
    checkPhotoCopies(data);
    if (!data.length) {
      galleryListEl.textContent = 'No photos yet, add your first one below.';
      return;
    }
    const table = document.createElement('table');
    table.className = 'admin-table';
    const thead = document.createElement('thead');
    thead.innerHTML = '<tr><th></th><th>Caption</th><th>Date taken</th><th>Location</th><th></th></tr>';
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    data.forEach((photo) => {
      const tr = document.createElement('tr');

      const photoTd = document.createElement('td');
      photoTd.className = 'admin-table-photo';
      const thumbUrl = (photo.image_urls && photo.image_urls[0]) || photo.image_url;
      if (thumbUrl) {
        const img = document.createElement('img');
        smallPhoto(img, thumbUrl);
        img.alt = '';
        photoTd.appendChild(img);
      } else {
        const placeholder = document.createElement('span');
        placeholder.className = 'admin-table-photo-placeholder';
        photoTd.appendChild(placeholder);
      }

      const captionTd = document.createElement('td');
      captionTd.textContent = photo.caption || '\u2014';
      if (photo.pinned === true) {
        const pinMark = document.createElement('span');
        pinMark.className = 'admin-pin-mark';
        pinMark.textContent = 'Pinned to top';
        captionTd.appendChild(document.createTextNode(' '));
        captionTd.appendChild(pinMark);
      }

      const dateTd = document.createElement('td');
      dateTd.textContent = photo.date_taken || '\u2014';

      const locationTd = document.createElement('td');
      locationTd.textContent = photo.location || '\u2014';

      const actionsTd = document.createElement('td');
      actionsTd.className = 'admin-row-actions';
      // One album at a time is the wide banner across the top of the
      // Gallery page (galleryPinHtml in src/templates.js).
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.textContent = photo.pinned === true ? 'Unpin' : 'Pin to top';
      pinBtn.addEventListener('click', () => pinGalleryPhoto(photo.id, photo.pinned !== true, pinBtn));
      actionsTd.appendChild(pinBtn);
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => editGalleryPhoto(photo.id));
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', () => deleteGalleryPhoto(photo.id));
      actionsTd.appendChild(editBtn);
      actionsTd.appendChild(deleteBtn);

      tr.appendChild(photoTd);
      tr.appendChild(captionTd);
      tr.appendChild(dateTd);
      tr.appendChild(locationTd);
      tr.appendChild(actionsTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    galleryListEl.appendChild(table);
  }

  // Pin (or unpin) an album: any other pinned album is unpinned first,
  // so there is only ever one banner.
  async function pinGalleryPhoto(id, pin, btn) {
    if (btn) btn.disabled = true;
    const needsColumn = (err) => /pinned/.test((err && err.message) || '');
    const cleared = await client.from('gallery_photos').update({ pinned: false }).eq('pinned', true).neq('id', id);
    const result = cleared.error ? cleared : await client.from('gallery_photos').update({ pinned: pin }).eq('id', id);
    if (result.error) {
      window.alert(needsColumn(result.error)
        ? 'Could not pin: run supabase-schema-update-42.sql in the Supabase SQL editor first, so an album can be pinned.'
        : 'Could not ' + (pin ? 'pin' : 'unpin') + ': ' + result.error.message);
      if (btn) btn.disabled = false;
      return;
    }
    savedForLater(pin ? 'Pinned.' : 'Unpinned.', pin ? 'Pinned album' : 'Unpinned album');
    await loadGalleryPhotos();
  }

  function renderGalleryTags() {
    galleryTagsListEl.innerHTML = '';
    currentGalleryTags.forEach((tag, i) => {
      const li = document.createElement('li');
      const span = document.createElement('span');
      span.textContent = tag;
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        currentGalleryTags.splice(i, 1);
        renderGalleryTags();
      });
      li.appendChild(span);
      li.appendChild(removeBtn);
      galleryTagsListEl.appendChild(li);
    });
  }

  let draggedGalleryIndex = null;

  // Moves a photo to another place in the album's order. `focus` names
  // the button to keep the keyboard on (the same photo's arrow), so it
  // can be pressed again and again to walk a photo along.
  function moveGalleryImage(from, to, focus) {
    if (to < 0 || to >= currentGalleryImageUrls.length || from === to) return;
    const [moved] = currentGalleryImageUrls.splice(from, 1);
    currentGalleryImageUrls.splice(to, 0, moved);
    renderGalleryImageThumbs();
    const cell = focus && galleryImageThumbsEl.children[to];
    if (!cell) return;
    const btn = cell.querySelector(focus);
    const other = cell.querySelector('.admin-thumb-move-btn:not([disabled])');
    if (btn && !btn.disabled) btn.focus();
    else if (other) other.focus();
  }

  function renderGalleryImageThumbs() {
    galleryImageThumbsEl.innerHTML = '';
    const total = currentGalleryImageUrls.length;
    const orderHint = document.getElementById('gallery-image-order-hint');
    if (orderHint) orderHint.hidden = total < 2;
    currentGalleryImageUrls.forEach((url, i) => {
      const wrap = document.createElement('div');
      wrap.className = 'admin-thumb admin-thumb--reorderable' + (i === 0 ? ' admin-thumb--main' : '');
      wrap.draggable = true;
      wrap.setAttribute('aria-label', 'Photo ' + (i + 1) + ' of ' + total + (i === 0 ? ', the main photo' : ''));

      wrap.addEventListener('dragstart', (e) => {
        draggedGalleryIndex = i;
        wrap.classList.add('admin-thumb--dragging');
        if (e.dataTransfer) { e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', String(i)); } catch (err) { /* ignore */ } }
      });
      wrap.addEventListener('dragend', () => {
        wrap.classList.remove('admin-thumb--dragging');
        draggedGalleryIndex = null;
        Array.prototype.forEach.call(galleryImageThumbsEl.children, (c) => c.classList.remove('admin-thumb--over'));
      });
      // The photo under the one being dragged is marked, so it is clear
      // where it will land.
      wrap.addEventListener('dragover', (e) => {
        e.preventDefault();
        if (draggedGalleryIndex !== null && draggedGalleryIndex !== i) wrap.classList.add('admin-thumb--over');
      });
      wrap.addEventListener('dragleave', () => wrap.classList.remove('admin-thumb--over'));
      wrap.addEventListener('drop', (e) => {
        e.preventDefault();
        if (draggedGalleryIndex === null || draggedGalleryIndex === i) return;
        moveGalleryImage(draggedGalleryIndex, i);
      });

      const img = document.createElement('img');
      smallPhoto(img, url);
      img.alt = '';
      img.draggable = false;
      wrap.appendChild(img);

      if (i === 0) {
        const mainLabel = document.createElement('span');
        mainLabel.className = 'admin-thumb-main-label';
        mainLabel.textContent = 'Main';
        wrap.appendChild(mainLabel);
      } else {
        const mainBtn = document.createElement('button');
        mainBtn.type = 'button';
        mainBtn.className = 'admin-thumb-main-btn';
        mainBtn.textContent = '\u2605';
        mainBtn.setAttribute('aria-label', 'Make photo ' + (i + 1) + ' the main photo');
        mainBtn.title = 'Make this the main photo';
        mainBtn.addEventListener('click', () => moveGalleryImage(i, 0));
        wrap.appendChild(mainBtn);
      }

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'admin-thumb-remove-btn';
      removeBtn.textContent = '\u00d7';
      removeBtn.setAttribute('aria-label', 'Remove photo ' + (i + 1));
      removeBtn.title = 'Remove this photo';
      removeBtn.addEventListener('click', () => {
        currentGalleryImageUrls.splice(i, 1);
        renderGalleryImageThumbs();
      });
      wrap.appendChild(removeBtn);

      // Its place in the order, with an arrow each side to move it.
      const move = document.createElement('div');
      move.className = 'admin-thumb-move';
      const arrow = (cls, text, label, to) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'admin-thumb-move-btn ' + cls;
        btn.textContent = text;
        btn.setAttribute('aria-label', label);
        btn.title = label;
        btn.disabled = to < 0 || to >= total;
        btn.addEventListener('click', () => moveGalleryImage(i, to, '.' + cls));
        return btn;
      };
      const pos = document.createElement('span');
      pos.className = 'admin-thumb-pos';
      pos.textContent = String(i + 1);
      move.appendChild(arrow('admin-thumb-move-btn--back', '\u2190', 'Move photo ' + (i + 1) + ' earlier', i - 1));
      move.appendChild(pos);
      move.appendChild(arrow('admin-thumb-move-btn--on', '\u2192', 'Move photo ' + (i + 1) + ' later', i + 1));
      wrap.appendChild(move);
      galleryImageThumbsEl.appendChild(wrap);
    });
  }

  document.getElementById('add-gallery-tag-btn').addEventListener('click', () => {
    const input = document.getElementById('new-gallery-tag');
    const value = input.value.trim();
    if (!value) return;
    if (currentGalleryTags.indexOf(value) === -1) currentGalleryTags.push(value);
    input.value = '';
    renderGalleryTags();
  });

  document.getElementById('gallery-image-upload').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const remaining = MAX_GALLERY_IMAGES - currentGalleryImageUrls.length;
    if (remaining <= 0) {
      window.alert('You already have ' + MAX_GALLERY_IMAGES + ' photos, remove one first.');
      e.target.value = '';
      return;
    }
    const toUpload = files.slice(0, remaining);
    if (files.length > remaining) {
      window.alert('Only ' + remaining + ' more photo(s) can be added (' + MAX_GALLERY_IMAGES + ' max), the rest were skipped.');
    }
    const uploadStatus = document.getElementById('gallery-image-upload-status');
    for (let n = 0; n < toUpload.length; n++) {
      if (uploadStatus) {
        uploadStatus.hidden = false;
        uploadStatus.textContent = 'Uploading photo ' + (n + 1) + ' of ' + toUpload.length + '\u2026 You can put the ones already here in order meanwhile.';
      }
      try {
        // Resized to at most 2560px with location data removed, plus the
        // smaller copies the gallery loads (as on the phone upload page).
        const url = await FactsKit.uploadGalleryPhoto(client, toUpload[n]);
        currentGalleryImageUrls.push(url);
        renderGalleryImageThumbs();
      } catch (err) {
        window.alert('Upload failed: ' + err.message);
      }
    }
    if (uploadStatus) uploadStatus.hidden = true;
    e.target.value = '';
  });

  function editGalleryPhoto(id) {
    const photo = cachedGalleryPhotos.find((p) => p.id === id);
    if (!photo) return;
    editingGalleryId = id;
    document.getElementById('gallery-form-title').textContent = 'Edit photo';
    document.getElementById('gallery-caption').value = photo.caption || '';
    document.getElementById('gallery-story').value = photo.story || '';
    showStoryCount();
    document.getElementById('gallery-location').value = photo.location || '';
    document.getElementById('gallery-country').value = photo.country || '';
    setDatePrecisionValue('gallery_date_taken', photo.date_taken || null);
    currentGalleryTags = (photo.tags || []).slice();
    currentGalleryImageUrls = (photo.image_urls && photo.image_urls.length ? photo.image_urls : photo.image_url ? [photo.image_url] : []).slice();
    renderGalleryTags();
    renderGalleryImageThumbs();
    showGalleryForm();
  }

  function startNewGalleryPhoto() {
    editingGalleryId = null;
    galleryForm.reset();
    setDatePrecisionValue('gallery_date_taken', null);
    currentGalleryTags = [];
    currentGalleryImageUrls = [];
    renderGalleryTags();
    renderGalleryImageThumbs();
    document.getElementById('gallery-form-title').textContent = 'Add photo';
    showGalleryForm();
  }

  document.getElementById('new-photo-btn').addEventListener('click', startNewGalleryPhoto);

  document.getElementById('gallery-back-to-list-btn').addEventListener('click', showGalleryList);

  // An album's story with Claude's help (same as the phone app): opens with
  // the album's details filled in, either to write up the rough words in
  // Story (reword) or to find something from nothing.
  function askAlbumStory(reword) {
    const val = (id) => document.getElementById(id).value.trim();
    const note = document.getElementById('gallery-ask-story-note');
    const album = {
      title: val('gallery-caption'),
      location: val('gallery-location'),
      country: val('gallery-country'),
      date: getDatePrecisionValue('gallery_date_taken'),
      tags: currentGalleryTags.slice(),
      story: val('gallery-story'),
    };
    if (!album.title) {
      note.textContent = 'Give the album a caption first, so Claude knows what it is about.';
      document.getElementById('gallery-caption').focus();
      return;
    }
    if (reword && !album.story) {
      note.textContent = 'Type a few rough words in Story first, or press Start from scratch.';
      document.getElementById('gallery-story').focus();
      return;
    }
    const prompt = reword
      ? window.FactsKit.albumRewordPrompt(album)
      : window.FactsKit.albumStoryPrompt(album, cachedGalleryPhotos.filter((p) => p.id !== editingGalleryId).map((p) => p.story));
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(prompt).catch(() => {});
    note.textContent = 'Claude opened in a new tab (the request is also copied, in case it opens empty). Add a photo or two there so Claude can see what they show, then copy the one you like into Story above' + (reword ? ', in place of your notes.' : '.');
    window.open(window.FactsKit.claudeResearchUrl(prompt), '_blank', 'noopener');
  }
  document.getElementById('gallery-reword-story').addEventListener('click', () => askAlbumStory(true));
  document.getElementById('gallery-ask-story').addEventListener('click', () => askAlbumStory(false));

  async function deleteGalleryPhoto(id) {
    if (!window.confirm('Delete this photo? This cannot be undone.')) return;
    const { error } = await client.from('gallery_photos').delete().eq('id', id);
    if (error) {
      window.alert('Delete failed: ' + error.message);
      return;
    }
    savedForLater('Deleted.', 'A photo album (deleted)');
    loadGalleryPhotos();
  }

  galleryForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentGalleryImageUrls.length) {
      window.alert('Add at least one photo first.');
      return;
    }
    try {
      const payload = {
        image_urls: currentGalleryImageUrls,
        caption: document.getElementById('gallery-caption').value.trim() || null,
        date_taken: getDatePrecisionValue('gallery_date_taken'),
        location: document.getElementById('gallery-location').value.trim() || null,
        country: document.getElementById('gallery-country').value.trim() || null,
        tags: currentGalleryTags,
      };
      // Sent when written, or once the column exists, so saving still
      // works before supabase-schema-update-36.sql has been run.
      const story = document.getElementById('gallery-story').value.trim();
      if (story || cachedGalleryPhotos.some((p) => 'story' in p)) payload.story = story || null;
      const result = editingGalleryId
        ? await client.from('gallery_photos').update(payload).eq('id', editingGalleryId)
        : await client.from('gallery_photos').insert(payload);
      if (result.error) {
        window.alert(/story/.test(result.error.message || '')
          ? 'Save failed: run supabase-schema-update-36.sql in the Supabase SQL editor first, so albums can have a story.'
          : 'Save failed: ' + result.error.message);
        return;
      }
      galleryForm.reset();
      setDatePrecisionValue('gallery_date_taken', null);
      editingGalleryId = null;
      currentGalleryTags = [];
      currentGalleryImageUrls = [];
      renderGalleryTags();
      renderGalleryImageThumbs();
      savedForLater('Saved.');
      await loadGalleryPhotos();
      showGalleryList();
    } catch (err) {
      window.alert('Something went wrong saving this photo: ' + err.message);
    }
  });

  // --- File upload (shared: product photos, video, and the about image) ---

  async function uploadFile(picked) {
    // (An iPhone's HEIC goes up as a JPG: most visitors' browsers can't
    // show one.)
    const file = await window.FactsKit.readablePhoto(picked, { always: true });
    const safeName = file.name.replace(/[^a-zA-Z0-9.\-_]/g, '-');
    const path = Date.now() + '-' + safeName;
    const { error } = await client.storage.from('product-images').upload(path, file);
    if (error) {
      console.error('Storage upload failed:', error);
      throw error;
    }
    const { data } = client.storage.from('product-images').getPublicUrl(path);
    return data.publicUrl;
  }

  // A link pasted without its https:// ("youtube.com/watch?v=…",
  // "www.youtube.com/…") was saved as nothing at all; it gets one.
  function fullLink(value) {
    const t = String(value || '').trim();
    if (!t || /^https?:\/\//i.test(t)) return t;
    if (/^\/\//.test(t)) return 'https:' + t;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(?:[/?#]|$)/i.test(t)) return 'https://' + t;
    return t;
  }
  if (videoLinkEl) {
    videoLinkEl.addEventListener('input', () => {
      currentVideoUrl = fullLink(videoLinkEl.value) || null;
      document.getElementById('video-error').textContent = '';
      renderVideoStatus();
    });
    videoLinkEl.addEventListener('blur', () => {
      if (currentVideoUrl && !isUploadedVideo(currentVideoUrl)) videoLinkEl.value = currentVideoUrl;
    });
  }

  document.getElementById('video-upload').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      currentVideoUrl = await uploadFile(file);
      renderVideoStatus();
    } catch (err) {
      window.alert('Video upload failed: ' + err.message);
    }
    e.target.value = '';
  });

  document.getElementById('about-image-upload').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      document.getElementById('about_image_url').value = await uploadFile(file);
    } catch (err) {
      window.alert('Upload failed: ' + err.message);
    }
  });

  // --- Apple Event ---

  let cachedEvents = [];
  let editingEventId = null;
  let currentEventProducts = [];

  const eventListView = document.getElementById('event-list-view');
  const eventFormView = document.getElementById('event-form-view');
  const eventListEl = document.getElementById('event-list');
  const eventForm = document.getElementById('event-form');
  const eventProductsListEl = document.getElementById('event-products-list');

  // The open event goes in the address (?editEvent=), so a refresh
  // reopens it; back on the list it comes out again.
  function setEventUrl(search) {
    if (window.history && window.history.replaceState) window.history.replaceState(window.history.state, '', window.location.pathname + search + '#event');
  }
  function showEventList() {
    eventListView.style.display = 'block';
    eventFormView.style.display = 'none';
    setEventUrl('');
  }

  function showEventForm() {
    eventListView.style.display = 'none';
    eventFormView.style.display = 'block';
    window.scrollTo(0, 0);
  }

  async function loadEvents() {
    const { data, error } = await client.from('apple_events').select('*').order('event_date', { ascending: false });
    eventListEl.innerHTML = '';
    if (error) {
      eventListEl.textContent = 'Could not load events: ' + error.message + ' (has supabase-schema-update-16.sql been run?)';
      return;
    }
    cachedEvents = data;
    if (!data.length) {
      eventListEl.textContent = 'No events yet, add your first one below.';
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const table = document.createElement('table');
    table.className = 'admin-table';
    const thead = document.createElement('thead');
    thead.innerHTML = '<tr><th></th><th>Title</th><th>Date</th><th>Status</th><th></th></tr>';
    table.appendChild(thead);
    const tbody = document.createElement('tbody');
    data.forEach((event) => {
      const tr = document.createElement('tr');

      const photoTd = document.createElement('td');
      photoTd.className = 'admin-table-photo';
      if (event.image_url) {
        const img = document.createElement('img');
        img.src = event.image_url;
        img.alt = '';
        photoTd.appendChild(img);
      } else {
        const placeholder = document.createElement('span');
        placeholder.className = 'admin-table-photo-placeholder';
        photoTd.appendChild(placeholder);
      }

      const titleTd = document.createElement('td');
      titleTd.textContent = event.heading || '\u2014';

      const dateTd = document.createElement('td');
      dateTd.textContent = event.event_date || '\u2014';

      const statusTd = document.createElement('td');
      const phase = window.FactsKit.eventPhase(event, Date.now());
      statusTd.textContent = phase === 'upcoming' ? 'Upcoming' : phase === 'live' ? 'Live now' : phase === 'recap' ? 'Just held (on the homepage)' : event.event_date ? 'Past' : '\u2014';

      const actionsTd = document.createElement('td');
      actionsTd.className = 'admin-row-actions';
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => editEvent(event.id));
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', () => deleteEvent(event.id));
      // A ready-made post with the event's own card, in the X posts tab.
      const xBtn = document.createElement('button');
      xBtn.type = 'button';
      xBtn.textContent = 'Post to X';
      // Read afresh, so products added since this list loaded (say, from
      // the phone app) are in the post.
      xBtn.addEventListener('click', async () => {
        const { data: latest } = await client.from('apple_events').select('*').eq('id', event.id).maybeSingle();
        window.AdminX.use(window.FactsKit.eventPostIdea(latest || event, { origin: window.location.origin }));
      });
      actionsTd.appendChild(xBtn);
      actionsTd.appendChild(editBtn);
      actionsTd.appendChild(deleteBtn);

      tr.appendChild(photoTd);
      tr.appendChild(titleTd);
      tr.appendChild(dateTd);
      tr.appendChild(statusTd);
      tr.appendChild(actionsTd);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    eventListEl.appendChild(table);
  }

  function renderEventProducts() {
    eventProductsListEl.innerHTML = '';
    currentEventProducts.forEach((product, i) => {
      const li = document.createElement('li');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.checked = !!product.featured;
      checkbox.title = 'Feature on the archive card preview';
      checkbox.addEventListener('change', () => {
        currentEventProducts[i].featured = checkbox.checked;
      });
      // Typed straight into, so a misspelt name can be put right
      // without removing it and adding it again.
      const nameInput = document.createElement('input');
      nameInput.type = 'text';
      nameInput.className = 'event-product-name';
      nameInput.value = product.name;
      nameInput.setAttribute('aria-label', 'Product name');
      nameInput.autocomplete = 'off';
      nameInput.addEventListener('input', () => {
        currentEventProducts[i].name = nameInput.value;
      });
      // Enter finishes the name rather than saving the whole event.
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); nameInput.blur(); }
      });
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.textContent = 'Remove';
      removeBtn.addEventListener('click', () => {
        currentEventProducts.splice(i, 1);
        renderEventProducts();
      });
      li.appendChild(checkbox);
      li.appendChild(nameInput);
      li.appendChild(removeBtn);
      eventProductsListEl.appendChild(li);
    });
  }

  document.getElementById('add-event-product-btn').addEventListener('click', () => {
    const input = document.getElementById('new-event-product');
    const value = input.value.trim();
    if (!value) return;
    if (!currentEventProducts.some((p) => p.name.trim().toLowerCase() === value.toLowerCase())) {
      currentEventProducts.push({ name: value, featured: false });
    }
    input.value = '';
    renderEventProducts();
  });

  function renderEventImageThumb() {
    const thumbEl = document.getElementById('event-image-thumb');
    const url = document.getElementById('event_image_url').value;
    thumbEl.innerHTML = '';
    if (!url) return;
    const wrap = document.createElement('div');
    wrap.className = 'admin-thumb';
    const img = document.createElement('img');
    img.src = url;
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.textContent = '\u00d7';
    removeBtn.setAttribute('aria-label', 'Remove image');
    removeBtn.addEventListener('click', () => {
      document.getElementById('event_image_url').value = '';
      renderEventImageThumb();
    });
    wrap.appendChild(img);
    wrap.appendChild(removeBtn);
    thumbEl.appendChild(wrap);
  }

  document.getElementById('event-image-upload').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      document.getElementById('event_image_url').value = await uploadFile(file);
      renderEventImageThumb();
    } catch (err) {
      window.alert('Upload failed: ' + err.message);
    }
    e.target.value = '';
  });

  function editEvent(id) {
    const event = cachedEvents.find((ev) => ev.id === id);
    if (!event) return;
    editingEventId = id;
    document.getElementById('event-form-title').textContent = 'Edit event';
    document.getElementById('event_heading').value = event.heading || '';
    document.getElementById('event_image_url').value = event.image_url || '';
    document.getElementById('event_date').value = event.event_date || '';
    document.getElementById('event_time').value = event.event_time || '';
    document.getElementById('event_url').value = event.event_url || '';
    document.getElementById('event_summary_editor').innerHTML = window.FactsKit.summaryToEditorHtml(event.summary);
    updateEventSummaryCount();
    document.getElementById('event_featured').checked = !!event.featured;
    currentEventProducts = (event.announced_products || []).map((p) => (typeof p === 'string' ? { name: p, featured: false } : p));
    renderEventImageThumb();
    renderEventProducts();
    showEventForm();
    setEventUrl('?editEvent=' + encodeURIComponent(id));
  }

  function startNewEvent() {
    editingEventId = null;
    eventForm.reset();
    document.getElementById('event_image_url').value = '';
    currentEventProducts = [];
    renderEventImageThumb();
    renderEventProducts();
    document.getElementById('event_summary_editor').innerHTML = '';
    updateEventSummaryCount();
    document.getElementById('event-form-title').textContent = 'Add event';
    showEventForm();
    setEventUrl('?newEvent=1');
  }

  // A running count, since a summary reads best at a line or two.
  function updateEventSummaryCount() {
    document.getElementById('event-summary-count').textContent = window.FactsKit.summaryLengthNote(document.getElementById('event_summary_editor'));
  }
  document.getElementById('event_summary_editor').addEventListener('input', updateEventSummaryCount);
  document.getElementById('event-summary-clear-all-btn').addEventListener('click', () => {
    const editor = document.getElementById('event_summary_editor');
    if (!editor.textContent.trim()) return;
    if (!window.confirm('Remove all formatting from this summary? This keeps the text but clears bold, italic, and links.')) return;
    const escapeText = (str) => str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    editor.innerHTML = extractParagraphs(editor).map((para) => '<p>' + escapeText(para) + '</p>').join('');
    updateEventSummaryCount();
  });

  document.getElementById('new-event-btn').addEventListener('click', startNewEvent);

  document.getElementById('event-back-to-list-btn').addEventListener('click', showEventList);

  async function deleteEvent(id) {
    if (!window.confirm('Delete this event? This cannot be undone.')) return;
    const { error } = await client.from('apple_events').delete().eq('id', id);
    if (error) {
      window.alert('Delete failed: ' + error.message);
      return;
    }
    loadEvents();
    const published = await rebuildSite();
    eventStatus(published.ok ? 'Deleted. The site updates in about a minute.' : 'Deleted, but the site rebuild didn\u2019t start (' + published.error + '). Press Publish changes.', !published.ok);
  }

  function eventStatus(text, isError) {
    const el = document.getElementById('event-status');
    if (!el) return;
    el.textContent = text || '';
    el.style.color = isError ? 'var(--overdue-text)' : '';
  }

  eventForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      heading: document.getElementById('event_heading').value.trim(),
      image_url: document.getElementById('event_image_url').value.trim() || null,
      event_date: document.getElementById('event_date').value || null,
      event_time: document.getElementById('event_time').value.trim() || null,
      event_url: document.getElementById('event_url').value.trim() || null,
      featured: document.getElementById('event_featured').checked,
      // A name cleared out while editing counts as removed.
      announced_products: currentEventProducts
        .map((p) => ({ ...p, name: p.name.trim() }))
        .filter((p) => p.name),
    };
    // Sent when there is one, or once the column exists, so saving still
    // works before supabase-schema-update-31.sql has been run.
    const summaryText = window.FactsKit.summaryFromEditor(document.getElementById('event_summary_editor'));
    const editingEvent = editingEventId ? cachedEvents.find((ev) => ev.id === editingEventId) : null;
    if (summaryText || (editingEvent && 'summary' in editingEvent)) payload.summary = summaryText || null;
    if (!payload.heading || !payload.image_url || !payload.event_date) {
      window.alert('Title, image, and event date are all needed.');
      return;
    }
    try {
      const result = editingEventId
        ? await client.from('apple_events').update(payload).eq('id', editingEventId)
        : await client.from('apple_events').insert(payload);
      if (result.error) {
        window.alert(/summary/.test(result.error.message || '')
          ? 'Save failed: run supabase-schema-update-31.sql in Supabase first, so events can have a summary.'
          : /featured/.test(result.error.message || '')
          ? 'Save failed: run supabase-schema-update-24.sql in Supabase first.'
          : 'Save failed: ' + result.error.message);
        return;
      }
      // Only one event can hold the homepage slot.
      if (payload.featured) {
        const others = cachedEvents.filter((ev) => ev.featured && ev.id !== editingEventId);
        for (const other of others) {
          const clear = await client.from('apple_events').update({ featured: false }).eq('id', other.id);
          if (clear.error) console.error('Could not un-feature an event:', clear.error);
        }
      }
      eventForm.reset();
      editingEventId = null;
      currentEventProducts = [];
      renderEventImageThumb();
      renderEventProducts();
      await loadEvents();
      showEventList();
      eventStatus('Saved. Updating the site\u2026');
      const published = await rebuildSite();
      eventStatus(published.ok ? 'Saved. The homepage and event pages update in about a minute.' : 'Saved, but the site rebuild didn\u2019t start (' + published.error + '). Press Publish changes.', !published.ok);
    } catch (err) {
      window.alert('Something went wrong saving this event: ' + err.message);
    }
  });

  // --- Facts ---

  // The fact generator, tweet text and image card live in facts-kit.js,
  // shared with the phone app.
  const generateFactImage = (text) => window.FactsKit.generateFactImage(text);
  const generateFactCandidates = () => window.FactsKit.generateFactCandidates(cachedProducts);

  function renderFactCandidates() {
    const listEl = document.getElementById('fact-candidates');
    const candidates = generateFactCandidates();
    listEl.innerHTML = '';
    if (!candidates.length) {
      listEl.textContent = 'No strong patterns yet, add more products with release dates to unlock these.';
      return;
    }
    candidates.forEach((text) => {
      const row = document.createElement('div');
      row.className = 'admin-fact-row';
      const textarea = document.createElement('textarea');
      textarea.className = 'admin-fact-textarea';
      textarea.value = text;
      textarea.rows = 2;
      const publishBtn = document.createElement('button');
      publishBtn.type = 'button';
      publishBtn.className = 'admin-btn admin-btn--small admin-btn--primary';
      publishBtn.textContent = 'Publish';
      publishBtn.addEventListener('click', async () => {
        const finalText = textarea.value.trim();
        if (!finalText) return;
        const { data, error } = await client.from('facts').insert({ text: finalText }).select();
        if (error) {
          window.alert('Failed to publish: ' + error.message);
          return;
        }
        // Saves the fact's card online for its page's tweet preview.
        if (data && data[0] && data[0].id) await window.FactsKit.uploadFactCard(client, data[0]);
        loadPublishedFacts();
      });
      const xOnlyBtn = document.createElement('button');
      xOnlyBtn.type = 'button';
      xOnlyBtn.className = 'admin-btn admin-btn--small';
      xOnlyBtn.textContent = 'Post to X only';
      xOnlyBtn.addEventListener('click', () => {
        const finalText = textarea.value.trim();
        if (finalText) window.AdminX.use({ text: finalText, link: window.location.origin + '/facts/', kind: 'Did you know?' });
      });
      row.appendChild(textarea);
      row.appendChild(publishBtn);
      row.appendChild(xOnlyBtn);
      listEl.appendChild(row);
    });
  }

  document.getElementById('generate-facts-btn').addEventListener('click', renderFactCandidates);

  let cachedFacts = [];

  // --- Research a fact with Claude, and add your own (same as the phone app) ---

  document.getElementById('ask-claude-btn').addEventListener('click', () => {
    const topicEl = document.getElementById('fact-topic');
    const note = document.getElementById('ask-claude-note');
    const topic = topicEl.value.trim();
    if (!topic) {
      note.textContent = 'Type what the fact should be about first.';
      topicEl.focus();
      return;
    }
    const prompt = window.FactsKit.claudeResearchPrompt(topic, cachedFacts.map((f) => f.text));
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(prompt).catch(() => {});
    note.textContent = 'Claude opened in a new tab (the request is also copied, in case it opens empty). Copy the fact you like into "Add your own fact" below.';
    window.open(window.FactsKit.claudeResearchUrl(prompt), '_blank', 'noopener');
  });
  document.getElementById('fact-topic').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') document.getElementById('ask-claude-btn').click();
  });

  document.getElementById('own-fact-x-btn').addEventListener('click', () => {
    const text = document.getElementById('own-fact').value.trim();
    if (!text) { document.getElementById('own-fact-note').textContent = 'Type or paste a fact first.'; return; }
    const named = window.FactsKit.productNamed(text, cachedProducts);
    window.AdminX.use({ text, link: window.location.origin + (named ? '/products/' + named.slug + '/' : '/facts/'), kind: 'Did you know?' });
  });

  // --- The homepage rotation: the same pool and daily pick the build
  // uses (FactsKit.dailyFactPool / pickDailyFact), for today and the next
  // six days, each one ready to post to X.
  async function loadFactRotation() {
    const listEl = document.getElementById('fact-rotation');
    if (!listEl) return;
    const [factsRes, eventsRes, lockRes] = await Promise.all([
      client.from('facts').select('*'),
      client.from('apple_events').select('*'),
      client.from('site_content').select('body').eq('id', 'daily_fact').maybeSingle(),
    ]);
    // Today's fact as the build saved it, so the list matches the homepage.
    let locked = null;
    try { locked = JSON.parse((lockRes.data && lockRes.data.body) || 'null'); } catch (err) { locked = null; }
    const published = factsRes.data || [];
    const events = eventsRes.data || [];
    // The products in the homepage hero, as the build picks them: featured,
    // with a release date and none still to come, slot order first, at most 3.
    const todayIso = new Date().toISOString().slice(0, 10);
    const featured = cachedProducts.filter((p) => p.featured && (p.refresh_history || []).length && !(p.refresh_history || []).some((d) => d >= todayIso));
    const order = featuredOrder.map(String);
    featured.sort((a, b) => {
      const ia = order.indexOf(String(a.id)); const ib = order.indexOf(String(b.id));
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return String(a.name).localeCompare(String(b.name));
    });
    const tileSlugs = featured.slice(0, 3).map((p) => p.slug);
    const pool = window.FactsKit.dailyFactPool(cachedProducts, published);
    listEl.innerHTML = '';
    if (!pool.length) { listEl.textContent = 'No facts yet.'; return; }
    for (let i = 0; i < 7; i++) {
      const day = new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
      const item = window.FactsKit.pickDailyFact(pool, day, tileSlugs, locked);
      if (!item) continue;
      const row = document.createElement('div');
      row.className = 'admin-fact-row fact-rotation-row' + (i === 0 ? ' is-today' : '');
      const when = document.createElement('p');
      when.className = 'fact-rotation-when';
      when.textContent = i === 0 ? 'Today' : new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
      const kind = document.createElement('span');
      kind.className = 'fact-rotation-kind';
      kind.textContent = item.key.charAt(0) === 'p' ? item.name + "'s fact" : item.key.charAt(0) === 'f' ? 'Published fact' : 'Statistic';
      when.appendChild(kind);
      const text = document.createElement('p');
      text.className = 'fact-rotation-text';
      text.textContent = item.plain;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'admin-btn admin-btn--small admin-btn--primary';
      btn.textContent = 'Post to X';
      btn.addEventListener('click', () => window.AdminX.use({
        text: item.post || item.plain,
        link: window.location.origin + (item.slug ? '/products/' + item.slug + '/' : '/facts/'),
        kind: 'Did you know?',
      }));
      const body = document.createElement('div');
      body.className = 'fact-rotation-body';
      body.appendChild(when);
      body.appendChild(text);
      row.appendChild(body);
      row.appendChild(btn);
      listEl.appendChild(row);
    }
  }

  // The site's day is UTC (the daily build), so "today" here is too.
  const pinToday = () => new Date().toISOString().slice(0, 10);
  const niceDay = (iso) => new Date(iso + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  // The homepage day chosen for a new fact: null for the rotation, the
  // date to pin it to, or false when "on a date" has no date yet.
  function homepageDay(selectId, dateId) {
    const when = document.getElementById(selectId).value;
    if (when === 'today') return pinToday();
    if (when === 'date') return document.getElementById(dateId).value || false;
    return null;
  }
  document.getElementById('own-fact-when').addEventListener('change', (e) => {
    const dateEl = document.getElementById('own-fact-date');
    dateEl.hidden = e.target.value !== 'date';
    dateEl.min = pinToday();
    if (!dateEl.hidden && !dateEl.value) dateEl.focus();
  });

  document.getElementById('own-fact-btn').addEventListener('click', async () => {
    const box = document.getElementById('own-fact');
    const note = document.getElementById('own-fact-note');
    const btn = document.getElementById('own-fact-btn');
    const text = box.value.trim().replace(/\s+/g, ' ');
    if (!text) return;
    if (cachedFacts.some((f) => window.FactsKit.sameFact(f.text, text))) {
      note.textContent = 'That fact is already published.';
      return;
    }
    const pin = homepageDay('own-fact-when', 'own-fact-date');
    if (pin === false) { note.textContent = 'Pick the day to show it on the homepage.'; return; }
    btn.disabled = true;
    const { data, error, pinSkipped } = await window.FactsKit.insertFact(client, text, pin);
    if (error) {
      btn.disabled = false;
      note.textContent = 'Could not publish: ' + error.message;
      return;
    }
    if (data && data[0] && data[0].id) await window.FactsKit.uploadFactCard(client, data[0]);
    box.value = '';
    document.getElementById('own-fact-when').value = 'rotation';
    document.getElementById('own-fact-date').hidden = true;
    note.textContent = 'Publishing…';
    const published = await rebuildSite();
    btn.disabled = false;
    note.textContent = (pinSkipped ? 'Published, but not yet on a set day: run supabase-schema-update-30.sql in Supabase first. ' : '') +
      (published.ok
        ? (pin === pinToday() ? 'Published. It will be on the homepage in about a minute.' : pin ? 'Published. It will be on the homepage on ' + niceDay(pin) + '.' : 'Published. It will take its turn on the homepage.')
        : 'Saved, but publishing failed (' + published.error + '). Press Publish changes.');
    loadPublishedFacts();
    loadFactRotation();
  });

  async function loadPublishedFacts() {
    const listEl = document.getElementById('published-facts');
    const { data, error } = await client.from('facts').select('*').order('created_at', { ascending: false });
    listEl.innerHTML = '';
    cachedFacts = data || [];
    if (error) {
      listEl.textContent = 'Could not load facts: ' + error.message + ' (has supabase-schema-update-17.sql been run?)';
      return;
    }
    if (!data.length) {
      listEl.textContent = 'Nothing published yet.';
      return;
    }
    data.forEach((fact) => {
      const row = document.createElement('div');
      row.className = 'admin-fact-row';
      const p = document.createElement('p');
      p.textContent = fact.text;
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'admin-btn admin-btn--small';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', () => {
        const textarea = document.createElement('textarea');
        textarea.className = 'admin-fact-textarea';
        textarea.value = fact.text;
        textarea.rows = 2;
        const saveBtn = document.createElement('button');
        saveBtn.type = 'button';
        saveBtn.className = 'admin-btn admin-btn--small admin-btn--primary';
        saveBtn.textContent = 'Save';
        saveBtn.addEventListener('click', async () => {
          const newText = textarea.value.trim();
          if (!newText) return;
          const { error: updateError } = await client.from('facts').update({ text: newText }).eq('id', fact.id);
          if (updateError) {
            window.alert('Save failed: ' + updateError.message);
            return;
          }
          await window.FactsKit.uploadFactCard(client, { id: fact.id, text: newText });
          loadPublishedFacts();
        });
        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'admin-btn admin-btn--small';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.addEventListener('click', () => loadPublishedFacts());
        const editBox = document.createElement('div');
        editBox.className = 'fact-admin-edit';
        editBox.appendChild(textarea);
        const editActions = document.createElement('div');
        editActions.className = 'fact-admin-actions';
        editActions.appendChild(saveBtn);
        editActions.appendChild(cancelBtn);
        editBox.appendChild(editActions);
        p.replaceWith(editBox);
        actions.hidden = true;
        textarea.focus();
      });
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'admin-btn admin-btn--small';
      copyBtn.textContent = 'Copy text';
      copyBtn.addEventListener('click', () => {
        const tweetText = window.FactsKit.buildTweetText(fact.text, window.FactsKit.factPageUrl(fact), cachedProducts);
        navigator.clipboard.writeText(tweetText).then(() => {
          copyBtn.textContent = 'Copied!';
          setTimeout(() => { copyBtn.textContent = 'Copy text'; }, 1500);
        }).catch(() => {
          window.alert('Could not copy automatically, here is the text:\n\n' + tweetText);
        });
      });
      // Post to X: the tweet links to the fact's own page, whose preview
      // is the fact's card. X remembers a preview for days, so the button
      // only opens X once that page is live with the card.
      const xBtn = document.createElement('button');
      xBtn.type = 'button';
      xBtn.className = 'admin-btn admin-btn--small admin-btn--primary';
      xBtn.textContent = 'Checking card\u2026';
      xBtn.disabled = true;
      let xReady = false;
      const markReady = () => { xReady = true; xBtn.disabled = false; xBtn.textContent = 'Post to X'; };
      const waitForPage = async (tries) => {
        if (!xBtn.isConnected) return;
        if (await window.FactsKit.factPageLive(fact)) { markReady(); return; }
        if (tries >= 40) { xBtn.disabled = false; xBtn.textContent = 'Make card'; return; }
        xBtn.textContent = 'Card ready in a moment\u2026';
        setTimeout(() => waitForPage(tries + 1), 15000);
      };
      window.FactsKit.factPageLive(fact).then((live) => {
        if (live) markReady();
        else { xBtn.disabled = false; xBtn.textContent = 'Make card'; }
      });
      xBtn.addEventListener('click', async () => {
        if (xReady) {
          const tweetText = window.FactsKit.buildTweetText(fact.text, window.FactsKit.factPageUrl(fact), cachedProducts);
          window.open('https://x.com/intent/post?text=' + encodeURIComponent(tweetText), '_blank', 'noopener');
          return;
        }
        xBtn.disabled = true;
        xBtn.textContent = 'Making card\u2026';
        if (!(await window.FactsKit.factCardExists(client, fact))) await window.FactsKit.uploadFactCard(client, fact);
        const rebuilt = await rebuildSite();
        if (!rebuilt.ok) {
          xBtn.disabled = false;
          xBtn.textContent = 'Make card';
          window.alert('The card is saved, but the site rebuild didn\u2019t start (' + rebuilt.error + '). Press Publish changes, then try again.');
          return;
        }
        waitForPage(0);
      });
      const imageBtn = document.createElement('button');
      imageBtn.type = 'button';
      imageBtn.className = 'admin-btn admin-btn--small';
      imageBtn.textContent = 'Image';
      imageBtn.title = 'Download the card image';
      imageBtn.addEventListener('click', async () => {
        const dataUrl = await generateFactImage(fact.text);
        const link = document.createElement('a');
        link.href = dataUrl;
        link.download = 'apple-sunset-fact.png';
        link.click();
      });
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.className = 'fact-admin-delete';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', async () => {
        if (!window.confirm('Delete this fact? It comes off the Facts page and the homepage rotation.')) return;
        const { error: delError } = await client.from('facts').delete().eq('id', fact.id);
        if (delError) {
          window.alert('Delete failed: ' + delError.message);
          return;
        }
        loadPublishedFacts();
      });
      // Homepage day: shown as a status pill; "Homepage day…" opens a
      // small panel to set, change or clear it.
      const pin = fact.homepage_date ? String(fact.homepage_date).slice(0, 10) : '';
      const today = new Date().toISOString().slice(0, 10);
      const pill = document.createElement('span');
      pill.className = 'fact-admin-pill' + (pin && pin >= today ? ' is-scheduled' : '');
      pill.textContent = pin === today ? 'On the homepage today'
        : pin > today ? 'On the homepage ' + new Date(pin + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
        : 'In the daily rotation';
      const meta = document.createElement('p');
      meta.className = 'fact-admin-meta';
      meta.textContent = fact.created_at ? 'Published ' + new Date(fact.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Published';
      meta.appendChild(pill);

      const pinPanel = document.createElement('div');
      pinPanel.className = 'fact-admin-pin';
      pinPanel.hidden = true;
      const pinLabel = document.createElement('label');
      pinLabel.textContent = 'Show it on the homepage on ';
      const pinInput = document.createElement('input');
      pinInput.type = 'date';
      pinInput.value = pin;
      pinInput.min = today;
      pinLabel.appendChild(pinInput);
      const savePin = async (value) => {
        const { error: pinError } = await client.from('facts').update({ homepage_date: value || null }).eq('id', fact.id);
        if (pinError) {
          window.alert(/homepage_date/.test(pinError.message) ? 'Run supabase-schema-update-30.sql in Supabase first.' : 'Could not save: ' + pinError.message);
          return;
        }
        await rebuildSite();
        loadPublishedFacts();
        loadFactRotation();
      };
      const pinSave = document.createElement('button');
      pinSave.type = 'button';
      pinSave.className = 'admin-btn admin-btn--small admin-btn--primary';
      pinSave.textContent = 'Save';
      pinSave.addEventListener('click', () => { if (pinInput.value) savePin(pinInput.value); else pinInput.focus(); });
      const pinToday = document.createElement('button');
      pinToday.type = 'button';
      pinToday.className = 'admin-btn admin-btn--small';
      pinToday.textContent = 'Today';
      pinToday.addEventListener('click', () => savePin(today));
      const pinClear = document.createElement('button');
      pinClear.type = 'button';
      pinClear.className = 'admin-btn admin-btn--small';
      pinClear.textContent = 'Back to the rotation';
      pinClear.hidden = !pin;
      pinClear.addEventListener('click', () => savePin(''));
      pinPanel.appendChild(pinLabel);
      pinPanel.appendChild(pinSave);
      pinPanel.appendChild(pinToday);
      pinPanel.appendChild(pinClear);
      const pinBtn = document.createElement('button');
      pinBtn.type = 'button';
      pinBtn.className = 'admin-btn admin-btn--small';
      pinBtn.textContent = 'Homepage day\u2026';
      pinBtn.addEventListener('click', () => { pinPanel.hidden = !pinPanel.hidden; if (!pinPanel.hidden) pinInput.focus(); });

      row.className = 'fact-admin-card';
      p.className = 'fact-admin-text';
      const actions = document.createElement('div');
      actions.className = 'fact-admin-actions';
      [xBtn, copyBtn, imageBtn, editBtn, pinBtn].forEach((btn) => actions.appendChild(btn));
      actions.appendChild(deleteBtn);
      row.appendChild(p);
      row.appendChild(meta);
      row.appendChild(actions);
      row.appendChild(pinPanel);
      listEl.appendChild(row);
    });
  }

  // --- Page text (homepage and family page intros) ---

  const pagetextForm = document.getElementById('pagetext-form');
  const pagetextTargetEl = document.getElementById('pagetext_target');
  let pageContentRows = {};

  function pagetextKeys() {
    const families = [];
    cachedProducts.forEach((p) => {
      const name = (p.category || '').trim();
      if (name && !families.some((f) => f.toLowerCase() === name.toLowerCase())) families.push(name);
    });
    families.sort((a, b) => a.localeCompare(b));
    return [
      { key: 'home', label: 'Homepage', path: '/' },
      { key: 'products', label: 'Currently on sale page', path: '/products/' },
      { key: 'a-z', label: 'A to Z page', path: '/a-z/' },
      { key: 'categories', label: 'Next expected page', path: '/categories/' },
      { key: 'discontinued', label: 'Discontinued page', path: '/discontinued/' },
      { key: 'coming-soon', label: 'Coming soon page', path: '/coming-soon/' },
      { key: 'gallery', label: 'Gallery page', path: '/gallery/' },
      { key: 'events', label: 'Apple Events page', path: '/events/' },
      { key: 'facts', label: 'Facts page', path: '/facts/' },
      { key: 'earnings', label: 'Earnings page', path: '/earnings/' },
      { key: 'search', label: 'Search page', path: '/search/' },
    ].concat(
      families.map((f) => ({ key: 'category:' + slugify(f), label: f + ' family page', path: '/categories/' + slugify(f) + '/' }))
    );
  }

  function fillPagetextTargets() {
    if (!pagetextTargetEl) return;
    const current = pagetextTargetEl.value;
    pagetextTargetEl.innerHTML = '';
    pagetextKeys().forEach((entry) => {
      const opt = document.createElement('option');
      opt.value = entry.key;
      opt.textContent = entry.label + (pageContentRows[entry.key] ? '  (has text)' : '');
      opt.dataset.path = entry.path;
      pagetextTargetEl.appendChild(opt);
    });
    if (current && Array.from(pagetextTargetEl.options).some((o) => o.value === current)) pagetextTargetEl.value = current;
    showPagetextRow();
  }

  function showPagetextRow() {
    const key = pagetextTargetEl.value;
    const row = pageContentRows[key] || {};
    document.getElementById('pagetext_heading').value = row.heading || '';
    document.getElementById('pagetext_subheading').value = row.subheading || '';
    document.getElementById('pagetext_hide_default_line').checked = !!row.hide_default_line;
    document.getElementById('pagetext_intro').innerHTML = row.intro_html || '';
    document.getElementById('pagetext_footer').innerHTML = row.footer_html || '';
    document.getElementById('pagetext_show_stats').checked = row.show_stats !== false;
    // The automatic stats sentence is about a family's refresh dates, so
    // it only belongs on a family page.
    document.getElementById('pagetext-stats-step').style.display = key.indexOf('category:') === 0 ? '' : 'none';
    const selected = pagetextTargetEl.options[pagetextTargetEl.selectedIndex];
    const path = selected ? selected.dataset.path : '/';
    const link = document.getElementById('pagetext-preview-link');
    link.innerHTML = '';
    const a = document.createElement('a');
    a.href = path;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'View this page \u2197';
    link.appendChild(a);
    document.getElementById('pagetext-status').textContent = '';
  }

  async function loadPageContent() {
    const { data, error } = await client.from('page_content').select('*');
    pageContentRows = {};
    if (!error) {
      (data || []).forEach((row) => { pageContentRows[row.key] = row; });
    }
    // The list of pages comes from the site itself, not the database, so
    // it is filled either way. Only the saved text needs the table.
    fillPagetextTargets();
    if (error) {
      document.getElementById('pagetext-status').textContent =
        'Saved text can\u2019t be loaded yet: run supabase-schema-update-22.sql and 23 in Supabase. You can still pick a page below.';
    }
  }

  if (pagetextTargetEl) pagetextTargetEl.addEventListener('change', showPagetextRow);

  // Counts the words a reader sees, not the formatting tags around them.
  function updateDidYouKnowCount() {
    const editor = document.getElementById('did_you_know_editor');
    const out = document.getElementById('did-you-know-count');
    if (!editor || !out) return;
    const len = (editor.textContent || '').trim().length;
    out.textContent = len ? len + ' / 320 characters' : '';
    out.classList.toggle('is-over', len > 320);
  }
  (function wireDidYouKnowCount() {
    const editor = document.getElementById('did_you_know_editor');
    if (!editor) return;
    editor.addEventListener('input', updateDidYouKnowCount);
    editor.addEventListener('input', stampFactDate);
  })();

  // --- Fact helper: three facts worked out from this product's own data,
  // or a Claude research request built from an idea.

  // This product as it stands in the form, for the fact helpers.
  function formProduct() {
    const symbol = (document.querySelector('input[name="price_currency"]:checked') || {}).value || '';
    const priceRaw = document.getElementById('price').value.trim();
    return {
      name: document.getElementById('name').value.trim(),
      refresh_history: currentRefreshHistory.slice(),
      discontinued: !!currentDiscontinuedDate,
      discontinued_date: currentDiscontinuedDate,
      generation_details: currentGenerationDetails,
      previous_model: previousModelSlug(),
      price: priceRaw && !noPriceText(priceRaw) ? symbol + priceRaw : null,
    };
  }

  function productFactSuggestions() {
    return window.FactsKit.productFactCandidates(formProduct(), cachedProducts);
  }

  function setFactText(text) {
    const editor = document.getElementById('did_you_know_editor');
    if (editor.textContent.trim() && !window.confirm('Replace the current fact with this one?')) return;
    const p = document.createElement('p');
    p.textContent = text;
    editor.innerHTML = '';
    editor.appendChild(p);
    editor.dispatchEvent(new Event('input', { bubbles: true }));
  }

  document.getElementById('fact-suggest-btn').addEventListener('click', () => {
    const box = document.getElementById('fact-suggestions');
    const list = productFactSuggestions();
    box.innerHTML = '';
    if (!list.length) {
      document.getElementById('fact-helper-note').textContent = 'Add this product\u2019s release dates first, or use Research with Claude.';
      return;
    }
    list.forEach((text) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'fact-suggestion';
      btn.textContent = text;
      btn.addEventListener('click', () => { setFactText(text); box.innerHTML = ''; });
      box.appendChild(btn);
    });
    document.getElementById('fact-helper-note').textContent = 'Tap one to use it. You can edit it in the box above.';
  });

  // "Find a video with Claude": a search for the product's video. Apple's
  // own first; other people's are allowed, but each is marked as not
  // official, with its link, so it can be checked before it is used.
  document.getElementById('video-find-btn').addEventListener('click', () => {
    const name = document.getElementById('name').value.trim();
    const note = document.getElementById('video-find-note');
    if (!name) {
      note.textContent = 'Give the product a name first.';
      return;
    }
    const first = currentOriginalLaunchDate || currentRefreshHistory.slice().sort()[0] || '';
    const prompt = window.FactsKit.productVideoPrompt(name, first ? first.slice(0, 4) : '');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(prompt).catch(() => {});
    note.textContent = 'Claude opened in a new tab (the request is also copied, in case it opens empty). It marks any video that isn\u2019t Apple\u2019s own and gives every link: watch one before pasting it above.';
    window.open(window.FactsKit.claudeResearchUrl(prompt), '_blank', 'noopener');
  });

  document.getElementById('fact-research-btn').addEventListener('click', () => {
    const name = document.getElementById('name').value.trim();
    const seed = document.getElementById('fact-seed').value.trim();
    const note = document.getElementById('fact-helper-note');
    if (!name && !seed) {
      note.textContent = 'Give the product a name, or type an idea, first.';
      return;
    }
    const prompt = window.FactsKit.productFactPrompt(name, seed, cachedProducts.filter((p) => p.id !== editingId), cachedFacts.map((f) => f.text));
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(prompt).catch(() => {});
    note.textContent = 'Claude opened in a new tab with your request (also copied, in case it opens empty). It finds 3 checked facts; paste the one you like into the box above.';
    window.open(window.FactsKit.claudeResearchUrl(prompt), '_blank', 'noopener');
  });
  document.getElementById('notes-research-btn').addEventListener('click', () => {
    const product = formProduct();
    const note = document.getElementById('notes-helper-note');
    if (!product.name) {
      note.textContent = 'Give the product a name first.';
      return;
    }
    product.category = document.getElementById('category').value || selectedFamily || '';
    product.rumor_note = document.getElementById('rumor_note_editor').innerHTML;
    const prompt = window.FactsKit.productNotesPrompt(product, document.getElementById('notes-seed').value.trim(), cachedProducts);
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(prompt).catch(() => {});
    note.textContent = 'Claude opened in a new tab with your request (also copied, in case it opens empty). Check its sources, paste the notes into the box above, edit, then save.';
    window.open(window.FactsKit.claudeResearchUrl(prompt), '_blank', 'noopener');
  });
  document.getElementById('notes-seed').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); document.getElementById('notes-research-btn').click(); }
  });
  document.getElementById('fact-seed').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); document.getElementById('fact-research-btn').click(); }
  });

  // The fact's "As of" date: set to today whenever the fact's wording
  // changes, unless a date has been picked by hand.
  let loadedFactText = '';
  let factDateTouched = false;
  function todayIso() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function stampFactDate() {
    const input = document.getElementById('did_you_know_date');
    const text = (document.getElementById('did_you_know_editor').textContent || '').trim();
    if (!input || factDateTouched) return;
    if (!text) { input.value = ''; return; }
    if (text !== loadedFactText) input.value = todayIso();
  }
  (function wireFactDate() {
    const input = document.getElementById('did_you_know_date');
    if (input) input.addEventListener('input', () => { factDateTouched = true; });
  })();
  // A Clear button beside a date box: a browser's own date box has no
  // quick way to empty it (in Safari, none at all). It empties the box
  // and tells the box's own code, as if the date had been deleted by hand.
  function addDateClear(input) {
    if (!input || input.dataset.hasClear) return;
    input.dataset.hasClear = '1';
    const wrap = document.createElement('span');
    wrap.className = 'date-with-clear';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'admin-btn admin-btn--small admin-btn--ghost date-clear-btn';
    btn.textContent = 'Clear';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    });
    wrap.appendChild(btn);
  }
  ['did_you_know_date', 'event_date', 'earn_date', 'earn_qend'].forEach((id) => addDateClear(document.getElementById(id)));
  // Only send the date once the database has the column, so saving keeps
  // working before the SQL update has been run.
  function factDateColumnExists() {
    return cachedProducts.some((p) => Object.prototype.hasOwnProperty.call(p, 'did_you_know_date'));
  }

  document.querySelectorAll('.richtext-toolbar [data-editor]').forEach((btn) => {
    // Stops the click stealing focus, which would clear the highlight
    // before the command runs.
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => {
      document.getElementById(btn.getAttribute('data-editor')).focus();
      document.execCommand(btn.getAttribute('data-cmd'));
    });
  });

  document.querySelectorAll('.richtext-toolbar [data-link-for]').forEach((btn) => {
    btn.addEventListener('mousedown', (e) => e.preventDefault());
    btn.addEventListener('click', () => askForLink(btn, document.getElementById(btn.getAttribute('data-link-for'))));
  });

  if (pagetextForm) {
    pagetextForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const key = pagetextTargetEl.value;
      const clean = (html) => (html && html.trim() && html.trim() !== '<br>' ? html.trim() : null);
      const text = (id) => document.getElementById(id).value.trim() || null;
      const payload = {
        key,
        heading: text('pagetext_heading'),
        subheading: text('pagetext_subheading'),
        hide_default_line: document.getElementById('pagetext_hide_default_line').checked,
        intro_html: clean(document.getElementById('pagetext_intro').innerHTML),
        footer_html: clean(document.getElementById('pagetext_footer').innerHTML),
        show_stats: document.getElementById('pagetext_show_stats').checked,
        updated_at: new Date().toISOString(),
      };
      const { error } = await client.from('page_content').upsert(payload);
      const statusEl = document.getElementById('pagetext-status');
      if (error) {
        // No table at all, or one missing the newer columns: the script
        // that sets it up (safe to run either way) is named.
        statusEl.textContent = /page_content|schema cache|does not exist|heading|subheading|hide_default_line/.test(error.message || '')
          ? 'Save failed: the page text table isn\u2019t set up in Supabase yet. Run supabase-schema-update-39.sql in the Supabase SQL editor, then save again.'
          : 'Save failed: ' + error.message;
        return;
      }
      pageContentRows[key] = payload;
      fillPagetextTargets();
      // Rebuild straight away, as saving earnings does, so the new words
      // go live without a separate Publish.
      statusEl.textContent = 'Saved. Rebuilding the site\u2026';
      const built = await rebuildSite();
      statusEl.textContent = built.ok
        ? 'Saved and rebuilding: live in a minute or two, then refresh the page to see it.'
        : 'Saved, but the rebuild didn\u2019t start (' + built.error + '). Press Publish changes at the top.';
    });
  }

  // --- Finding links ---
  //
  // A browser can't read another site's search results from this page,
  // so these open the right search in a new tab. One tap, then paste.
  // gl=us&hl=en keeps results on Apple's US site rather than apple.com/uk
  const US = '&gl=us&hl=en';
  const LINK_SEARCHES = {
    apple: (name) => 'https://www.google.com/search?q=' + encodeURIComponent('site:apple.com ' + name) + US,
    specs: (name) => 'https://www.google.com/search?q=' + encodeURIComponent('site:support.apple.com/en-us ' + name + ' technical specifications') + US,
    wikipedia: (name) => 'https://en.wikipedia.org/w/index.php?search=' + encodeURIComponent(name),
    newsroom: (name) => 'https://www.google.com/search?q=' + encodeURIComponent('site:apple.com/newsroom ' + name) + US,
  };

  document.querySelectorAll('[data-find-link]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const name = document.getElementById('name').value.trim();
      if (!name) {
        window.alert('Give the product a name first, in step 2.');
        return;
      }
      window.open(LINK_SEARCHES[btn.getAttribute('data-find-link')](name), '_blank', 'noopener');
    });
  });

  // Wikipedia has an open API that allows requests from other sites, so
  // this one can be filled in without leaving admin.
  const wikipediaBtn = document.getElementById('wikipedia-auto-btn');
  if (wikipediaBtn) {
    wikipediaBtn.addEventListener('click', async () => {
      const status = document.getElementById('wikipedia-auto-status');
      const name = document.getElementById('name').value.trim();
      if (!name) {
        status.textContent = 'Give the product a name first, in step 2.';
        return;
      }
      status.textContent = 'Searching Wikipedia\u2026';
      try {
        const url = 'https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=' +
          encodeURIComponent(name) + '&srlimit=1&format=json&origin=*';
        const res = await fetch(url);
        const data = await res.json();
        const hit = data && data.query && data.query.search && data.query.search[0];
        if (!hit) {
          status.textContent = 'Nothing found. Try the Find button instead.';
          return;
        }
        document.getElementById('external_link').value = 'https://en.wikipedia.org/wiki/' + encodeURIComponent(hit.title.replace(/ /g, '_'));
        status.textContent = 'Filled in "' + hit.title + '". Check it is the right page before saving.';
      } catch (err) {
        status.textContent = 'Wikipedia could not be reached. Use the Find button instead.';
      }
    });
  }

  // --- Banner tab: the home page's advertising banner ---
  // A banner for each product, as many as wanted, kept in the
  // site_content row 'banner' as { slides: [{ url, title, image, slug,
  // line, cta, ad, pin }] } and drawn by FactsKit.bannerHtml (the same
  // markup the site uses, so each preview here is the real thing). The
  // home page shows three at a time: the pinned ones, then others
  // picked afresh on each visit.
  // A banner's title and picture are
  // pulled from its link (through the article-info function, as the X
  // tab's article cards are); its facts come from the Apple Sunset
  // product it is matched to. Nothing changes on the site until Save.
  const BANNER_SHOWN = 3;
  const BANNER_LIMIT = 80;
  const blankBannerSlide = () => ({ url: '', title: '', image: '', plate: '', slug: '', line: '', lineFor: '', cta: '', ad: false, pin: false });
  // Kept by the banner itself, so adding or removing one above it loses
  // nothing: which are open, what each one's note says, and which were
  // started for a named product (its link doesn't change the product).
  const bannerOpen = new WeakSet();
  const bannerNotes = new WeakMap();
  const bannerFor = new WeakSet();
  let bannerSlides = [];
  let bannerLoaded = false;
  // The line suggested for each slide: which of the product's lines is
  // on offer (at), and whether it has been turned down (off). Never
  // saved: a line reaches the site only once it is in the slide's own
  // line field.
  const bannerSuggest = new WeakMap();
  const bannerCoverEl = document.getElementById('banner-cover');
  const bannerSlotsEl = document.getElementById('banner-slots');
  const bannerStatusEl = document.getElementById('banner-status');
  const bannerAttr = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  function isOwnHost(host) {
    return /(^|\.)applesunset\.com$/i.test(host) || host === window.location.hostname;
  }
  // "Buy iPad Air - Apple (UK)" is "Buy iPad Air": the shop's own name on
  // the end of a page title says nothing on a banner.
  function cleanBannerTitle(title) {
    let t = String(title || '').replace(/\s+/g, ' ').trim();
    const cut = t.match(/^(.*?)\s+[-|\u2013\u2014\u00b7]\s+[^-|\u2013\u2014\u00b7]{1,40}$/);
    if (cut && cut[1].length >= 4) t = cut[1];
    return t.slice(0, 90);
  }
  // The Apple Sunset product a link is about: the one whose Apple page it
  // is, else the one on sale whose name (without its "(M4)" or "2nd
  // generation") the title carries, the longest such name winning.
  function matchBannerProduct(title, url) {
    const norm = (s) => ' ' + String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
    const bare = (u) => String(u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');
    // Two generations often share one Apple page: the one on sale wins,
    // and a discontinued one stands for the model that replaced it.
    const onPage = cachedProducts.filter((p) => p.apple_url && bare(p.apple_url) === bare(url));
    const byPage = onPage.find((p) => !p.discontinued) || bannerOnSale(onPage[0]);
    if (byPage) return byPage;
    const hay = norm(title);
    let best = null;
    cachedProducts.forEach((p) => {
      const base = norm(String(p.name || '').replace(/\([^)]*\)/g, ' ').replace(/\b\d+(st|nd|rd|th) generation\b/i, ' ').replace(/\b(19|20)\d\d\b/g, ' ')).trim();
      if (base.length < 3 || hay.indexOf(' ' + base + ' ') === -1) return;
      const latest = (p.refresh_history || []).slice().sort().pop() || '';
      const score = (p.discontinued ? 0 : 1000) + base.length;
      if (!best || score > best.score || (score === best.score && latest > best.latest)) best = { p, score, latest };
    });
    return best ? bannerOnSale(best.p) : null;
  }
  // The model on sale now for a product: itself, or what replaced it.
  function bannerOnSale(product) {
    if (!product) return null;
    const bySlug = {};
    cachedProducts.forEach((p) => { bySlug[p.slug] = p; });
    return window.FactsKit && window.FactsKit.bannerProduct ? window.FactsKit.bannerProduct(product.slug, bySlug) : (product.discontinued ? null : product);
  }
  // The check on a slide's product: a slide matched to a model that is
  // no longer on sale moves to the one that replaced it (or to none),
  // and loses a line that was written about the old model. Returns what
  // to tell the person, or nothing when the slide was fine.
  function checkBannerSlide(s) {
    const saved = s.slug ? cachedProducts.find((p) => p.slug === s.slug) : null;
    if (!saved || !saved.discontinued) return '';
    const now = bannerOnSale(saved);
    const bySlug = {};
    cachedProducts.forEach((p) => { bySlug[p.slug] = p; });
    const kept = window.FactsKit.bannerLineFor(s, now, bySlug, cachedProducts, Date.now());
    const dropped = String(s.line || '').trim() && !kept;
    s.slug = now ? now.slug : '';
    if (dropped) { s.line = ''; s.lineFor = ''; }
    return saved.name + ' is no longer on sale, so this banner ' + (now ? 'now follows ' + now.name + ', the model that replaced it' : 'no longer follows a product (nothing on sale replaced it)') +
      (dropped ? ', and the line written about ' + saved.name + ' has been taken off' : '') + '. Press Save banner to keep the change.';
  }
  async function bannerLinkInfo(body) {
    const { data } = await client.auth.getSession();
    const token = data && data.session ? data.session.access_token : null;
    if (!token) throw new Error('you are signed out');
    const res = await fetch('/.netlify/functions/article-info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify(body),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || 'the site answered ' + res.status);
    return out;
  }
  // A picture made small enough for a banner (800px at most) and saved
  // with the site's own files, so the banner never leans on another
  // site's server. Drawn on white: product shots with a see-through
  // background would otherwise turn black as a JPEG.
  // Resolves to the file and how to show it. plate is a colour when the
  // picture must be seen whole: the banner then fits it inside the box on
  // a plate of that colour, rather than filling the box and cutting the
  // edges off. That is every picture chosen by hand (own), and one from a
  // link that is too tall for the box. Pictures made for link previews
  // are wide, with room around the product, and fill the box ('').
  function bannerPictureFile(src, own) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 800 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * scale));
        c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const plate = own || c.width / c.height < 1.55 ? bannerPlate(ctx, c.width, c.height) : '';
        c.toBlob((blob) => (blob ? resolve({ file: new File([blob], 'banner.jpg', { type: 'image/jpeg' }), plate }) : reject(new Error('the picture could not be read'))), 'image/jpeg', 0.88);
      };
      img.onerror = () => reject(new Error('the picture could not be read'));
      img.src = src;
    });
  }
  // The colour of a picture's own background, so the plate behind it
  // carries on where it stops: its four corners when they agree, else white.
  function bannerPlate(ctx, w, h) {
    const size = Math.max(1, Math.min(4, w, h));
    const corners = [[0, 0], [w - size, 0], [0, h - size], [w - size, h - size]].map(([x, y]) => {
      const d = ctx.getImageData(x, y, size, size).data;
      const sum = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += d[i + k];
      return sum.map((v) => v / (d.length / 4));
    });
    const agree = [0, 1, 2].every((k) => Math.max(...corners.map((c) => c[k])) - Math.min(...corners.map((c) => c[k])) <= 24);
    if (!agree) return '#ffffff';
    return '#' + [0, 1, 2].map((k) => Math.round(corners.reduce((t, c) => t + c[k], 0) / 4).toString(16).padStart(2, '0')).join('');
  }
  const fileAsDataUrl = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('the file could not be read'));
    reader.readAsDataURL(file);
  });

  function bannerProductOptions(selected) {
    const sorted = cachedProducts.slice().sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    const opt = (p) => '<option value="' + bannerAttr(p.slug) + '"' + (p.slug === selected ? ' selected' : '') + '>' + bannerAttr(p.name) + '</option>';
    // Only what is on sale: the banner advertises things to buy now.
    return '<option value="">None: no tracking facts</option>' +
      '<optgroup label="On sale now">' + sorted.filter((p) => !p.discontinued).map(opt).join('') + '</optgroup>';
  }
  function paintBannerPreview(i) {
    const box = bannerSlotsEl.querySelector('[data-slot="' + i + '"] [data-preview]');
    if (!box || !window.FactsKit) return;
    const html = window.FactsKit.bannerHtml(window.FactsKit.bannerViews({ slides: [bannerSlides[i]] }, cachedProducts, Date.now(), 'applesunset.com'));
    box.innerHTML = html || '<p class="banner-slot-empty">Empty. Paste a link below and press Read link.</p>';
    // A preview is to look at: its links don't leave the page.
    box.querySelectorAll('a').forEach((link) => link.addEventListener('click', (e) => e.preventDefault()));
  }
  // The lines offered under a slide's own line, for the matched product:
  // those written for it (public/banner-lines.js), or else ones from its
  // own notes, then what the tracker can say. A few at a time; tapping
  // one puts it on the preview, so they can be compared there.
  const BANNER_LINES_SHOWN = 4;
  // A line picked for one product comes off when the slide moves to another.
  function dropStaleBannerLine(s) {
    if (!s.lineFor || s.lineFor === s.slug) return;
    s.line = '';
    s.lineFor = '';
  }
  function bannerLineOptions(i) {
    const s = bannerSlides[i];
    const product = s && s.slug ? cachedProducts.find((p) => p.slug === s.slug) : null;
    const kit = window.FactsKit;
    if (!product || !kit || !kit.bannerLines) return [];
    const written = (window.BANNER_LINES || {})[product.slug] || kit.bannerNoteLines(product);
    return Array.from(new Set(written.concat(kit.bannerLines(product, cachedProducts, Date.now()))));
  }
  function paintBannerSuggest(i) {
    const box = bannerSlotsEl.querySelector('[data-slot="' + i + '"] [data-suggest]');
    if (!box) return;
    const s = bannerSlides[i];
    if (!bannerSuggest.has(s)) bannerSuggest.set(s, { at: 0, off: false, slug: '' });
    const state = bannerSuggest.get(s);
    if (state.slug !== (s.slug || '')) { state.slug = s.slug || ''; state.at = 0; state.off = false; }
    const lines = bannerLineOptions(i);
    const current = String(s.line || '').trim();
    box.hidden = !lines.length;
    if (!lines.length) return;
    if (state.at >= lines.length) state.at = 0;
    box.classList.toggle('is-off', state.off);
    box.querySelector('[data-suggest-list]').innerHTML = lines.slice(state.at, state.at + BANNER_LINES_SHOWN).map((line) =>
      '<button type="button" class="banner-suggest-line" data-act="use-line" aria-pressed="' + (line === current) + '">' + bannerAttr(line) + '</button>').join('');
    box.querySelector('[data-act="next-line"]').hidden = lines.length <= BANNER_LINES_SHOWN;
    const last = Math.min(lines.length, state.at + BANNER_LINES_SHOWN);
    box.querySelector('[data-suggest-count]').textContent = lines.length <= BANNER_LINES_SHOWN ? '' : (last > state.at + 1 ? (state.at + 1) + ' to ' + last : last) + ' of ' + lines.length;
  }
  function bannerNote(i, text, bad) {
    if (bannerSlides[i]) bannerNotes.set(bannerSlides[i], { text: text || '', bad: !!bad });
    const note = bannerSlotsEl.querySelector('[data-slot="' + i + '"] [data-note]');
    if (!note) return;
    note.textContent = text || '';
    note.classList.toggle('form-error', !!bad && !!text);
  }
  function fillBannerSlot(i) {
    const slot = bannerSlotsEl.querySelector('[data-slot="' + i + '"]');
    const s = bannerSlides[i];
    slot.querySelectorAll('[data-f]').forEach((el) => {
      const key = el.getAttribute('data-f');
      if (el.type === 'checkbox') el.checked = !!s[key];
      else if (key === 'slug') el.innerHTML = bannerProductOptions(s.slug);
      else el.value = s[key] || '';
    });
    paintBannerPreview(i);
    paintBannerSuggest(i);
    paintBannerHead(i);
    paintBannerCover();
  }
  // Pinned banners sit at the top of the list, the rest below, each in
  // the order they had. Done when the tab opens and on every save, not as
  // the box is ticked, so a banner never jumps away while it is open.
  function pinnedBannersFirst() {
    const before = bannerSlides.slice();
    bannerSlides = before.filter((s) => s.pin).concat(before.filter((s) => !s.pin));
    return bannerSlides.some((s, i) => s !== before[i]);
  }
  // A banner with nothing in it yet.
  const bannerIsBlank = (s) => !String(s.url || '').trim() && !String(s.title || '').trim();
  // The line a closed banner shows: its picture, title, product, and
  // whether it is pinned.
  function paintBannerHead(i) {
    const slot = bannerSlotsEl.querySelector('[data-slot="' + i + '"]');
    const s = bannerSlides[i];
    if (!slot || !s) return;
    const product = s.slug ? cachedProducts.find((p) => p.slug === s.slug) : null;
    const thumb = slot.querySelector('[data-thumb]');
    thumb.innerHTML = /^https:\/\//i.test(String(s.image || '')) ? '<img src="' + bannerAttr(s.image) + '" alt="">' : '';
    slot.querySelector('[data-name]').textContent = String(s.title || '').trim() || (product ? 'New banner for ' + product.name : 'New banner');
    slot.querySelector('[data-sub]').textContent = bannerIsBlank(s) ? 'Nothing in it yet' : product ? product.name : 'No Apple Sunset product';
    slot.querySelector('[data-pinned]').hidden = !s.pin;
    slot.classList.toggle('is-pinned', !!s.pin);
  }
  // The count at the top, and the products on sale still without a
  // banner: a button each, which starts a banner for that product.
  function paintBannerCover() {
    if (!bannerCoverEl) return;
    const filled = bannerSlides.filter((s) => !bannerIsBlank(s));
    const onSale = cachedProducts.filter((p) => !p.discontinued).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
    const has = {};
    bannerSlides.forEach((s) => { if (s.slug) has[s.slug] = true; });
    const missing = onSale.filter((p) => !has[p.slug]);
    const pinned = filled.filter((s) => s.pin).length;
    const n = filled.length;
    bannerCoverEl.innerHTML =
      '<p class="banner-cover-count"><strong>' + n + '</strong> ' + (n === 1 ? 'banner' : 'banners') +
        '<span class="banner-cover-sep">\u00b7</span><strong>' + (onSale.length - missing.length) + '</strong> of ' + onSale.length + ' products on sale have one' +
        (pinned ? '<span class="banner-cover-sep">\u00b7</span><strong>' + pinned + '</strong> pinned' : '') + '</p>' +
      '<p class="admin-hint banner-cover-how">' + (n > BANNER_SHOWN
        ? 'The home page shows ' + BANNER_SHOWN + ' of these at a time, picked afresh on each visit' + (pinned ? '; the pinned ' + (pinned === 1 ? 'one is' : 'ones are') + ' always among them.' : '.') +
          (pinned >= BANNER_SHOWN ? ' With ' + BANNER_SHOWN + ' pinned there is no room for the rest: unpin one to let them take turns.' : '')
        : 'With ' + BANNER_SHOWN + ' or fewer, the home page shows them all. Add more and it picks ' + BANNER_SHOWN + ' afresh on each visit.') + '</p>' +
      (missing.length
        ? '<details class="banner-cover-missing" open><summary>Still without a banner (' + missing.length + ')</summary><p class="banner-cover-chips">' +
          missing.map((p) => '<button type="button" class="banner-cover-chip" data-add-for="' + bannerAttr(p.slug) + '">+ ' + bannerAttr(p.name) + '</button>').join('') + '</p></details>'
        : (onSale.length ? '<p class="banner-cover-done">Every product on sale has a banner.</p>' : ''));
  }
  function renderBannerSlots() {
    bannerSlotsEl.innerHTML = bannerSlides.map((s, i) =>
      '<details class="admin-step banner-slot" data-slot="' + i + '"' + (bannerOpen.has(s) ? ' open' : '') + '>' +
        '<summary class="banner-slot-head"><span class="admin-step-num">' + (i + 1) + '</span><span class="banner-slot-thumb" data-thumb></span>' +
          '<span class="banner-slot-name"><strong data-name></strong><span data-sub></span></span>' +
          '<span class="banner-slot-pinned" data-pinned hidden>Pinned</span><span class="banner-slot-toggle" aria-hidden="true"></span></summary>' +
        '<div class="banner-slot-body">' +
        '<div class="banner-slot-preview" data-preview></div>' +
        '<label>Link<span class="banner-link-row"><input type="url" data-f="url" placeholder="https://www.apple.com/shop/buy-ipad/ipad-air" autocomplete="off"><button type="button" class="admin-btn admin-btn--primary" data-act="read">Read link</button></span></label>' +
        '<p class="admin-hint banner-slot-note" data-note role="status"></p>' +
        '<label>Title<input type="text" data-f="title" maxlength="90" autocomplete="off"></label>' +
        '<label>Apple Sunset product<select data-f="slug"></select></label>' +
        '<p class="admin-hint">Only products on sale now are listed. Its tracking facts go on the banner: whether it is a fresh release or due a refresh, days since release and its launch price. The banner also gets a \u201cMore info\u201d button to its Apple Sunset page.</p>' +
        '<label>Extra line under the title (optional)<input type="text" data-f="line" maxlength="110" placeholder="A few words under the title" autocomplete="off"></label>' +
        '<div class="banner-suggest" data-suggest hidden>' +
          '<p class="banner-suggest-head"><span class="banner-suggest-label">Suggested lines</span><span class="banner-suggest-count" data-suggest-count></span></p>' +
          '<p class="admin-hint banner-suggest-hint">Tap one to try it in the preview above. Phones show the banner without this line.</p>' +
          '<div class="banner-suggest-list" data-suggest-list></div>' +
          '<p class="banner-suggest-actions">' +
            '<button type="button" class="admin-btn admin-btn--small" data-act="next-line">Show others</button>' +
            '<button type="button" class="admin-btn admin-btn--small" data-act="no-line">Hide</button>' +
            '<button type="button" class="banner-suggest-back" data-act="show-line">Show suggested lines</button>' +
          '</p>' +
        '</div>' +
        '<div class="banner-slot-row">' +
          '<label>Button text<input type="text" data-f="cta" maxlength="24" placeholder="View at Apple" autocomplete="off"></label>' +
          '<label class="banner-check"><input type="checkbox" data-f="ad"> Paid or affiliate link (shows a small \u201cAd\u201d tag)</label>' +
        '</div>' +
        '<label class="banner-check banner-check--pin"><input type="checkbox" data-f="pin"> Pin to the home page: always one of the three showing</label>' +
        '<div class="banner-slot-save"><button type="button" class="admin-btn admin-btn--primary banner-save-btn" data-act="save">Save banner</button><p class="admin-hint" data-save-status hidden></p></div>' +
        '<div class="banner-slot-actions">' +
          '<label class="admin-btn admin-btn--small">Choose a picture<input type="file" accept="image/*" data-act="upload" class="admin-file-input"></label>' +
          '<button type="button" class="admin-btn admin-btn--small" data-act="nopic">Remove picture</button>' +
          '<button type="button" class="admin-btn admin-btn--small banner-slot-clear" data-act="remove">Remove banner</button>' +
        '</div>' +
        '</div>' +
      '</details>').join('');
    bannerSlides.forEach((s, i) => {
      fillBannerSlot(i);
      const said = bannerNotes.get(s);
      if (said && said.text) bannerNote(i, said.text, said.bad);
    });
    paintBannerCover();
  }
  // A new banner at the end of the list, open and ready for its link.
  // slug: started from "Still without a banner", so it is for that product.
  function addBanner(slug) {
    if (bannerSlides.length >= BANNER_LIMIT) { bannerStatusEl.textContent = 'That is the most banners there can be (' + BANNER_LIMIT + ').'; return; }
    const s = Object.assign(blankBannerSlide(), { slug: slug || '' });
    const product = slug ? cachedProducts.find((p) => p.slug === slug) : null;
    if (product) bannerFor.add(s);
    bannerOpen.add(s);
    bannerSlides.push(s);
    renderBannerSlots();
    const i = bannerSlides.length - 1;
    if (product) bannerNote(i, 'For ' + product.name + '. Paste the link to where it is sold and press Read link.');
    const slot = bannerSlotsEl.querySelector('[data-slot="' + i + '"]');
    if (slot) {
      if (slot.scrollIntoView) slot.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const link = slot.querySelector('[data-f="url"]');
      if (link) link.focus({ preventScroll: true });
    }
  }
  async function loadBannerAdmin() {
    if (bannerLoaded || !bannerSlotsEl) return;
    bannerLoaded = true;
    let saved = [];
    try {
      const { data } = await client.from('site_content').select('body').eq('id', 'banner').maybeSingle();
      const banner = JSON.parse((data && data.body) || 'null');
      if (banner && Array.isArray(banner.slides)) saved = banner.slides;
    } catch (err) { /* nothing saved yet */ }
    bannerSlides = saved.filter((s) => s && typeof s === 'object').slice(0, BANNER_LIMIT).map((s) => Object.assign(blankBannerSlide(), s));
    if (!bannerSlides.length) bannerSlides.push(blankBannerSlide());
    pinnedBannersFirst();
    const checks = bannerSlides.map((s) => checkBannerSlide(s));
    // A few banners are all open, as they always were; a long list
    // opens only the ones that need a look.
    bannerSlides.forEach((s, i) => {
      if (bannerSlides.length <= BANNER_SHOWN || bannerIsBlank(s) || checks[i]) bannerOpen.add(s);
      if (checks[i]) bannerNotes.set(s, { text: checks[i], bad: true });
    });
    renderBannerSlots();
  }
  async function readBannerLink(i) {
    const s = bannerSlides[i];
    let url;
    try { url = new URL(String(s.url || '').trim()); } catch (e) { bannerNote(i, 'That isn\u2019t a link. Paste the whole address, starting https://', true); return; }
    if (url.protocol !== 'https:') { bannerNote(i, 'The link must start with https://', true); return; }
    // One of this site's own product pages: everything comes from the product.
    if (isOwnHost(url.hostname)) {
      const m = url.pathname.match(/^\/products\/([^/]+)\/?$/);
      const own = m ? cachedProducts.find((p) => p.slug === decodeURIComponent(m[1])) : null;
      if (own) {
        s.title = own.name;
        s.slug = own.discontinued ? '' : own.slug;
        dropStaleBannerLine(s);
        fillBannerSlot(i);
        if (own.discontinued) { bannerNote(i, own.name + ' is discontinued, so the banner carries no tracking facts. The banner is for products on sale now.', true); return; }
        bannerNote(i, 'Matched to ' + own.name + '. Apple Sunset pages have no product photo, so choose a picture or leave the sun emblem.');
      } else {
        bannerNote(i, 'That Apple Sunset page isn\u2019t a product page. Type a title and it will still work as a link.', true);
      }
      return;
    }
    bannerNote(i, 'Reading the link\u2026');
    let info;
    try {
      info = await bannerLinkInfo({ url: url.toString() });
    } catch (err) {
      bannerNote(i, 'The link could not be read (' + err.message + '). Type the title and choose a picture yourself: the banner works the same.', true);
      return;
    }
    if (bannerSlides[i] !== s) return;
    s.title = cleanBannerTitle(info.title) || s.title;
    const match = matchBannerProduct(info.title, url.toString());
    // Started for a named product: the link doesn't change which one.
    const chosen = bannerFor.has(s) && s.slug ? cachedProducts.find((p) => p.slug === s.slug) : null;
    if (match && !chosen) s.slug = match.slug;
    dropStaleBannerLine(s);
    fillBannerSlot(i);
    const said = (s.title ? 'Title pulled in. ' : 'The page gave no title: type one. ') + (chosen ? 'Kept as the banner for ' + chosen.name + '. ' : match ? 'Matched to ' + match.name + ' (change it below if that is wrong). ' : 'No Apple Sunset product matched: pick one below. ');
    if (!info.image) { bannerNote(i, said + 'The page offers no picture: choose one below.'); return; }
    bannerNote(i, said + 'Fetching the picture\u2026');
    try {
      const pic = await bannerLinkInfo({ image: info.image });
      const made = await bannerPictureFile('data:' + pic.type + ';base64,' + pic.data);
      const stored = await uploadFile(made.file);
      if (bannerSlides[i] !== s) return;
      s.image = stored;
      s.plate = made.plate;
      paintBannerPreview(i);
      paintBannerHead(i);
      bannerNote(i, said + 'Picture pulled in.');
    } catch (err) {
      bannerNote(i, said + 'The picture could not be fetched (' + (err.message || err) + '): choose one below.', true);
    }
  }
  // After a save the site rebuilds, which takes a minute or two. The
  // home page is read until it shows what was saved, so the status line
  // can say the banner is live rather than leave it to guesswork.
  let bannerLiveWatch = 0;
  async function bannerIsLive(slides) {
    const res = await fetch('/?banner-check=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return false;
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const text = (el) => (el ? el.textContent.trim() : '');
    // More than three: every banner rides in the home page's <template>
    // (in the order saved), and three of them show. Three or fewer:
    // they are all showing, pinned ones first.
    const pool = doc.querySelector('[data-promo] template[data-promo-pool]');
    const drawn = pool && pool.content ? pool.content.querySelectorAll('[data-promo-slide]') : doc.querySelectorAll('[data-promo] [data-promo-slide]');
    const order = pool ? slides : slides.filter((x) => x.pin).concat(slides.filter((x) => !x.pin));
    const live = Array.from(drawn).map((a) => {
      const img = a.querySelector('.promo-art img');
      const link = a.querySelector('[data-promo-link]') || a;
      return [link.getAttribute('href'), text(a.querySelector('.promo-title')), text(a.querySelector('.promo-line')), img ? img.getAttribute('src') : '', a.hasAttribute('data-promo-pin') ? 'pinned' : ''].join('\n');
    });
    const want = order.map((s) => [s.url, s.title.slice(0, 90), s.line.slice(0, 110).trim(), /^https:\/\//i.test(s.image) ? s.image : '', s.pin ? 'pinned' : ''].join('\n'));
    return live.length === want.length && live.every((v, i) => v === want[i]);
  }
  async function watchBannerLive(slides, setStatus, every) {
    const mine = ++bannerLiveWatch;
    const started = Date.now();
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    while (Date.now() - started < 6 * 60 * 1000) {
      await wait(every || 8000);
      if (mine !== bannerLiveWatch) return;
      let live = false;
      try { live = await bannerIsLive(slides); } catch (err) { /* try again */ }
      if (mine !== bannerLiveWatch) return;
      if (live) {
        setStatus(slides.length ? (slides.length > BANNER_SHOWN ? 'Live: all ' + slides.length + ' banners are on the site now, ' + BANNER_SHOWN + ' at a time on the home page. ' : 'Live: the banner is on the home page now. ') : 'Live: the banner is off the home page now. ');
        const link = document.createElement('a');
        link.href = '/';
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = 'View the home page';
        bannerStatusEl.appendChild(link);
        return;
      }
      const secs = Math.round((Date.now() - started) / 1000);
      setStatus('Saved. The site is rebuilding (' + secs + ' seconds so far): this line will say when the banner is live.');
    }
    if (mine === bannerLiveWatch) setStatus('Saved, but the home page hasn\u2019t changed after six minutes. Press Publish changes, then check the home page.', true);
  }
  if (bannerSlotsEl) {
    // Saved from inside a banner: what the line at the foot of the page
    // says is shown beside that button too.
    let bannerSaidIn = null;
    new MutationObserver(() => {
      const said = bannerSaidIn && bannerSlotsEl.querySelector('[data-slot="' + bannerSlides.indexOf(bannerSaidIn) + '"] [data-save-status]');
      if (!said) return;
      said.innerHTML = bannerStatusEl.innerHTML;
      said.className = bannerStatusEl.className;
      said.hidden = !bannerStatusEl.textContent;
    }).observe(bannerStatusEl, { childList: true, characterData: true, subtree: true, attributes: true });
    bannerSlotsEl.addEventListener('input', (e) => {
      const slot = e.target.closest('[data-slot]');
      const key = e.target.getAttribute('data-f');
      if (!slot || !key) return;
      const i = Number(slot.getAttribute('data-slot'));
      bannerSlides[i][key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
      // Words typed by hand are the banner's own, whatever it follows.
      if (key === 'line') bannerSlides[i].lineFor = '';
      // The product chosen by hand is the one to keep.
      if (key === 'slug') {
        bannerFor.delete(bannerSlides[i]);
        dropStaleBannerLine(bannerSlides[i]);
        slot.querySelector('[data-f="line"]').value = bannerSlides[i].line || '';
      }
      paintBannerPreview(i);
      paintBannerSuggest(i);
      paintBannerHead(i);
      paintBannerCover();
      bannerLiveWatch += 1;
      bannerStatusEl.textContent = '';
    });
    bannerSlotsEl.addEventListener('change', async (e) => {
      const slot = e.target.closest('[data-slot]');
      if (!slot || e.target.getAttribute('data-act') !== 'upload') return;
      const i = Number(slot.getAttribute('data-slot'));
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;
      const s = bannerSlides[i];
      bannerNote(i, 'Uploading the picture\u2026');
      try {
        const made = await bannerPictureFile(await fileAsDataUrl(await window.FactsKit.readablePhoto(file)), true);
        const stored = await uploadFile(made.file);
        if (bannerSlides[i] !== s) return;
        s.image = stored;
        s.plate = made.plate;
        paintBannerPreview(i);
        paintBannerHead(i);
        bannerNote(i, 'Picture added. The whole of it shows in the banner, as in the preview.');
      } catch (err) {
        bannerNote(i, 'The picture could not be uploaded: ' + (err.message || err), true);
      }
    });
    bannerSlotsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-act]');
      const slot = e.target.closest('[data-slot]');
      if (!btn || !slot || btn.tagName !== 'BUTTON') return;
      const i = Number(slot.getAttribute('data-slot'));
      const act = btn.getAttribute('data-act');
      if (act === 'read') readBannerLink(i);
      if (act === 'save') { bannerSaidIn = bannerSlides[i]; document.getElementById('banner-save').click(); }
      if (act === 'nopic') { bannerSlides[i].image = ''; bannerSlides[i].plate = ''; paintBannerPreview(i); paintBannerHead(i); bannerNote(i, 'Picture removed.'); }
      if (act === 'remove') {
        const gone = bannerSlides.splice(i, 1)[0];
        if (!bannerSlides.length) { const blank = blankBannerSlide(); bannerOpen.add(blank); bannerSlides.push(blank); }
        renderBannerSlots();
        bannerLiveWatch += 1;
        bannerStatusEl.classList.remove('form-error');
        bannerStatusEl.textContent = bannerIsBlank(gone) ? '' : 'Banner removed. Press Save banner to take it off the site.';
        return;
      }
      // The suggested lines: try one, see others, or fold them away.
      const offer = bannerSuggest.get(bannerSlides[i]);
      if (act === 'use-line' && offer) {
        // Tapped again: taken off.
        const line = btn.textContent;
        const on = String(bannerSlides[i].line || '').trim() !== line;
        bannerSlides[i].line = on ? line : '';
        bannerSlides[i].lineFor = on ? bannerSlides[i].slug : '';
        const at = Array.from(slot.querySelectorAll('.banner-suggest-line')).indexOf(btn);
        fillBannerSlot(i);
        const same = slot.querySelectorAll('.banner-suggest-line')[at];
        if (same) same.focus({ preventScroll: true });
        bannerLiveWatch += 1;
        bannerStatusEl.textContent = '';
        bannerNote(i, on ? 'Line added. Press Save banner to put it on the site.' : 'Line taken off.');
      }
      if (act === 'next-line' && offer) { offer.at += BANNER_LINES_SHOWN; paintBannerSuggest(i); }
      if (act === 'no-line' && offer) { offer.off = true; paintBannerSuggest(i); }
      if (act === 'show-line' && offer) { offer.off = false; paintBannerSuggest(i); }
    });
    // Open or closed is remembered, so adding a banner leaves the rest as they were.
    bannerSlotsEl.addEventListener('toggle', (e) => {
      const slot = e.target.closest && e.target.closest('[data-slot]');
      if (!slot || e.target !== slot) return;
      const s = bannerSlides[Number(slot.getAttribute('data-slot'))];
      if (!s) return;
      if (slot.open) bannerOpen.add(s); else bannerOpen.delete(s);
    }, true);
    const bannerAddBtn = document.getElementById('banner-add');
    if (bannerAddBtn) bannerAddBtn.addEventListener('click', () => addBanner(''));
    if (bannerCoverEl) bannerCoverEl.addEventListener('click', (e) => {
      const chip = e.target.closest('[data-add-for]');
      if (chip) addBanner(chip.getAttribute('data-add-for'));
    });
    // Pasting a link reads it straight away.
    bannerSlotsEl.addEventListener('paste', (e) => {
      const slot = e.target.closest('[data-slot]');
      if (!slot || e.target.getAttribute('data-f') !== 'url') return;
      const i = Number(slot.getAttribute('data-slot'));
      setTimeout(() => { bannerSlides[i].url = e.target.value; readBannerLink(i); }, 0);
    });
    document.getElementById('banner-save').addEventListener('click', async () => {
      const setStatus = (text, bad) => { bannerStatusEl.textContent = text; bannerStatusEl.classList.toggle('form-error', !!bad); };
      const slides = [];
      for (let i = 0; i < bannerSlides.length; i++) {
        const s = bannerSlides[i];
        const url = String(s.url || '').trim();
        const title = String(s.title || '').replace(/\s+/g, ' ').trim();
        if (!url && !title) continue;
        const openIt = () => { bannerOpen.add(s); const slot = bannerSlotsEl.querySelector('[data-slot="' + i + '"]'); if (slot) { slot.open = true; if (slot.scrollIntoView) slot.scrollIntoView({ block: 'center' }); } };
        if (!/^https:\/\/\S+$/i.test(url)) { openIt(); setStatus('Banner ' + (i + 1) + ' needs a link starting https://', true); return; }
        if (!title) { openIt(); setStatus('Banner ' + (i + 1) + ' needs a title.', true); return; }
        slides.push({ url, title, image: s.image || '', plate: (s.image && s.plate) || '', slug: s.slug || '', line: String(s.line || '').trim(), lineFor: (String(s.line || '').trim() && s.lineFor) || '', cta: String(s.cta || '').trim(), ad: !!s.ad, pin: !!s.pin });
      }
      if (slides.filter((x) => x.pin).length > BANNER_SHOWN) { setStatus('Only ' + BANNER_SHOWN + ' banners can be pinned, as the home page shows ' + BANNER_SHOWN + ' at a time. Unpin one and save again.', true); return; }
      // The list and what is saved are in the same order.
      slides.sort((a, b) => Number(b.pin) - Number(a.pin));
      if (pinnedBannersFirst()) {
        renderBannerSlots();
        const at = bannerSaidIn ? bannerSlides.indexOf(bannerSaidIn) : -1;
        const moved = at === -1 ? null : bannerSlotsEl.querySelector('[data-slot="' + at + '"] .banner-slot-save');
        if (moved && moved.scrollIntoView) moved.scrollIntoView({ block: 'center' });
      }
      setStatus('Saving\u2026');
      const result = await client.from('site_content').upsert({ id: 'banner', body: JSON.stringify({ slides }) });
      if (result.error) { setStatus('The banner could not be saved: ' + result.error.message, true); return; }
      const published = await rebuildSite();
      setStatus(published.ok
        ? (slides.length ? 'Saved. The site is rebuilding: the banner shows on the home page in a minute or two. This line will say when it is live.' : 'Saved with no banners. The site is rebuilding: the banner comes off the home page in a minute or two.')
        : 'Saved, but the rebuild didn\u2019t start (' + published.error + '). Press Publish changes.', !published.ok);
      if (published.ok) watchBannerLive(slides, setStatus, window.__bannerLiveEvery);
    });
  }

  // --- About page ---

  async function loadAbout() {
    const { data } = await client.from('site_content').select('*').eq('id', 'about').maybeSingle();
    if (data) {
      document.getElementById('about_heading').value = data.heading || '';
      document.getElementById('about_body').value = data.body || '';
      document.getElementById('about_image_url').value = data.image_url || '';
    }
  }

  aboutForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      id: 'about',
      heading: document.getElementById('about_heading').value.trim(),
      body: document.getElementById('about_body').value.trim(),
      image_url: document.getElementById('about_image_url').value.trim() || null,
      updated_at: new Date().toISOString(),
    };
    const { error } = await client.from('site_content').upsert(payload);
    if (error) {
      window.alert('Save failed: ' + error.message);
      return;
    }
    savedForLater('About page saved.');
  });

  checkSession();
})();

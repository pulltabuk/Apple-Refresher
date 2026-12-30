// Phone upload page (/upload/): pick photos, give them a title, date,
// place and tags, and publish, without opening the admin panel. The
// "Edit existing" tab edits or deletes any gallery set, including ones
// added from the admin panel. Uses the
// same Supabase sign-in as the admin panel; the database only accepts
// writes from signed-in users, so the page itself holds no secrets.
(function () {
  const client = supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  const showStoryCount = window.FactsKit.countStory(document.getElementById('up-story'), document.getElementById('up-story-count'));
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

  const MAX_PHOTOS = 24; // photos in one album (the same limit as the admin, admin.js)
  const MAX_EDGE = 2560; // longest side in pixels after resizing
  const JPEG_QUALITY = 0.85;
  const LIST_CACHE_KEY = 'upload-gallery-cache-v1';
  const SUGGESTED_TAG_LIMIT = 16;

  const $ = (id) => document.getElementById(id);
  const sections = { loading: $('up-loading'), login: $('up-login'), home: $('up-home'), panel: $('up-panel'), products: $('up-products'), product: $('up-product'), events: $('up-events'), event: $('up-event'), main: $('up-main'), library: $('up-library'), facts: $('up-facts'), done: $('up-done') };

  // Photos already on the site have a url and no file.
  let photos = []; // { id, file, preview, status: 'working'|'done'|'error', url, error, promise }
  let photoSeq = 0;
  let processQueue = Promise.resolve();
  let selectedTags = [];
  let allTags = []; // existing tags, most used first
  let showAllTags = false;
  let submitting = false;
  let editingId = null; // null while adding a new set
  let gallerySets = []; // every gallery_photos row, newest first

  // A gallery photo's small copy (see sizedPhotoUrl in facts-kit.js)
  // instead of the full-size photo; anything else, or a photo without
  // copies, falls back to the original file.
  function thumbUrl(url) {
    return FactsKit.sizedPhotoUrl(url, 800);
  }

  function thumbImg(img, url, size) {
    img.src = thumbUrl(url);
    if (img.src !== url) {
      img.addEventListener('error', function fallback() {
        img.removeEventListener('error', fallback);
        img.src = url;
      });
    }
  }

  function readListCache() {
    try {
      const cached = JSON.parse(localStorage.getItem(LIST_CACHE_KEY) || 'null');
      return cached && Array.isArray(cached.rows) ? cached : null;
    } catch (err) {
      return null;
    }
  }

  function writeListCache(rows, productNames) {
    try {
      localStorage.setItem(LIST_CACHE_KEY, JSON.stringify({ rows, productNames }));
    } catch (err) {
      // Storage full or blocked: the list just loads from the network.
    }
  }

  let current = 'loading'; // the screen on show
  let panelTitle = ''; // the admin section on show, when it is one
  let panelTab = '';
  let panelReturnTo = null; // where its back button goes, when not the menu
  function show(name) {
    current = name;
    Object.keys(sections).forEach((key) => { sections[key].hidden = key !== name; });
    $('up-footer').hidden = name === 'login' || name === 'loading';
    // The menu is the starting page; every other page has a Menu button
    // back to it.
    $('up-tabs').hidden = true;
    const atStart = name === 'home' || name === 'login' || name === 'loading';
    $('up-home-btn').hidden = atStart;
    $('up-home-btn').textContent = '\u2039 Menu';
    $('up-logo').hidden = !atStart;
    // An admin section fills the screen under the header and scrolls by
    // itself, so its own save bars and messages stay where they belong.
    document.documentElement.classList.toggle('up-in-panel', name === 'panel');
    $('up-panel-publish').hidden = name !== 'panel' || panelTab === 'x';
    $('up-heading').textContent = atStart ? 'Apple Sunset'
      : name === 'facts' ? 'Did you know?'
      : name === 'products' || name === 'product' ? 'Facts & notes'
      : name === 'panel' ? panelTitle
      : name === 'events' || name === 'event' ? 'Apple Events'
      : name === 'library' || (name === 'main' && editingId) ? 'Edit albums'
      : name === 'done' ? 'Done'
      : 'Add photos';
    window.scrollTo(0, 0);
    if (name === 'home') publishKit.refresh();
  }

  // --- Sign in ---

  async function start() {
    const { data } = await client.auth.getSession();
    if (data.session) enterApp(data.session);
    else show('login');
  }

  $('up-login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const errorEl = $('up-login-error');
    errorEl.textContent = '';
    const { data, error } = await client.auth.signInWithPassword({
      email: $('up-email').value.trim(),
      password: $('up-password').value,
    });
    if (error) {
      errorEl.textContent = 'Sign in failed: ' + error.message;
      return;
    }
    $('up-password').value = '';
    enterApp(data.session);
  });

  $('up-logout').addEventListener('click', async () => {
    await client.auth.signOut();
    try { localStorage.removeItem(LIST_CACHE_KEY); } catch (err) { /* ignore */ }
    gallerySets = [];
    panelForget();
    show('login');
  });

  function enterApp(session) {
    $('up-user').textContent = session && session.user ? session.user.email : '';
    clearForm(true);
    setFormMode();
    show('home');
    loadSuggestions();
  }

  // --- Suggestions: existing tags, places and product names ---

  // Loads every gallery set (for the Edit list) and builds the tag, place
  // and product suggestions from them.
  // Shows the copy remembered from last time straight away, then refreshes
  // it from the database.
  let suggestionsFromCache = false;
  async function loadSuggestions() {
    if (!gallerySets.length && !suggestionsFromCache) {
      suggestionsFromCache = true;
      const cached = readListCache();
      if (cached) applySuggestions(cached.rows, cached.productNames || []);
    }
    const [photosRes, productsRes] = await Promise.all([
      client.from('gallery_photos').select('*').order('created_at', { ascending: false }),
      client.from('products').select('name'),
    ]);
    if (photosRes.error) return;
    const productNames = (productsRes.data || []).map((p) => p.name).filter(Boolean);
    writeListCache(photosRes.data || [], productNames);
    applySuggestions(photosRes.data || [], productNames);
  }

  function applySuggestions(rows, productNames) {
    gallerySets = rows;
    if (!sections.library.hidden) renderLibrary();
    const counts = new Map();
    rows.forEach((row) => (row.tags || []).forEach((tag) => {
      const t = String(tag).trim();
      if (t) counts.set(t, (counts.get(t) || 0) + 1);
    }));
    allTags = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([t]) => t);
    fillDatalist('up-tag-options', uniqueSorted(allTags.concat(productNames)));
    fillDatalist('up-location-options', uniqueSorted(rows.map((r) => r.location)));
    fillDatalist('up-country-options', uniqueSorted(rows.map((r) => r.country)));
    renderTags();
  }

  function uniqueSorted(values) {
    return [...new Set(values.filter(Boolean).map((v) => String(v).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  }

  function fillDatalist(id, values) {
    const list = $(id);
    list.innerHTML = '';
    values.forEach((v) => {
      const opt = document.createElement('option');
      opt.value = v;
      list.appendChild(opt);
    });
  }

  // --- Tags ---

  function pill(text, on, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'up-pill' + (on ? ' up-pill--on' : '');
    btn.textContent = text;
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (on) btn.setAttribute('aria-label', 'Remove tag ' + text);
    btn.addEventListener('click', onClick);
    return btn;
  }

  function hasTag(tag) {
    return selectedTags.some((t) => t.toLowerCase() === tag.toLowerCase());
  }

  function addTag(raw) {
    const tag = (raw || '').trim().replace(/\s+/g, ' ');
    if (!tag || hasTag(tag)) return;
    // Reuse the existing spelling of a tag, so "iphone 17" joins "iPhone 17".
    const existing = allTags.find((t) => t.toLowerCase() === tag.toLowerCase());
    selectedTags.push(existing || tag);
    renderTags();
  }

  function renderTags() {
    const selectedEl = $('up-selected-tags');
    selectedEl.innerHTML = '';
    selectedTags.forEach((tag) => selectedEl.appendChild(pill(tag, true, () => {
      selectedTags = selectedTags.filter((t) => t !== tag);
      renderTags();
    })));

    const suggestEl = $('up-suggested-tags');
    suggestEl.innerHTML = '';
    const available = allTags.filter((t) => !hasTag(t));
    const visible = showAllTags ? available : available.slice(0, SUGGESTED_TAG_LIMIT);
    visible.forEach((tag) => suggestEl.appendChild(pill(tag, false, () => addTag(tag))));
    const moreBtn = $('up-more-tags');
    moreBtn.hidden = showAllTags || available.length <= SUGGESTED_TAG_LIMIT;
    moreBtn.textContent = 'Show all ' + available.length + ' tags';
  }

  $('up-more-tags').addEventListener('click', () => {
    showAllTags = true;
    renderTags();
  });

  function addTypedTag() {
    const input = $('up-new-tag');
    addTag(input.value);
    input.value = '';
  }

  $('up-add-tag-btn').addEventListener('click', addTypedTag);
  $('up-new-tag').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addTypedTag();
    }
  });
  // Picking a suggestion from the keyboard's list adds it straight away.
  $('up-new-tag').addEventListener('input', (e) => {
    if (e.inputType === 'insertReplacementText' || e.inputType === undefined) {
      const value = e.target.value.trim();
      const options = [...$('up-tag-options').options].map((o) => o.value);
      if (options.includes(value)) addTypedTag();
    }
  });

  // --- Date: typed, read day-first, echoed back with the weekday ---

  const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

  function monthIndex(word) {
    const w = word.toLowerCase().replace(/\.$/, '');
    if (w.length < 3) return -1;
    if (w === 'sept') return 8;
    return MONTHS.findIndex((m) => m === w || (w.length === 3 && m.startsWith(w)));
  }

  function isoFromParts(y, m, d) {
    if (!(y >= 1000 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
    const date = new Date(Date.UTC(y, m - 1, d));
    if (date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
    return String(y) + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
  }

  // Returns "YYYY-MM-DD", or "YYYY-MM" / "YYYY" for a month or year only
  // (the gallery already stores those for some older sets), or null.
  function parseTypedDate(text) {
    const s = (text || '').trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
    if (!s) return null;
    if (/^\d{4}$/.test(s)) return +s >= 1000 ? s : null;
    let m = s.match(/^(\d{4})-(\d{1,2})$/) || s.match(/^(\d{1,2})[/.-](\d{4})$/);
    if (m) {
      const [y, mo] = m[1].length === 4 ? [+m[1], +m[2]] : [+m[2], +m[1]];
      return mo >= 1 && mo <= 12 ? y + '-' + String(mo).padStart(2, '0') : null;
    }
    const monthOnly = s.split(' ');
    if (monthOnly.length === 2 && /^\d{4}$/.test(monthOnly[1]) && monthIndex(monthOnly[0]) >= 0) {
      return monthOnly[1] + '-' + String(monthIndex(monthOnly[0]) + 1).padStart(2, '0');
    }
    m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return isoFromParts(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (m) return isoFromParts(+m[3], +m[2], +m[1]);
    const words = s.split(' ');
    const first = words[0].toLowerCase().replace(/\.$/, '');
    if (words.length === 4 && WEEKDAYS.some((d) => d === first || (first.length === 3 && d.startsWith(first)))) words.shift();
    if (words.length !== 3 || !/^\d{4}$/.test(words[2])) return null;
    const dayOf = (w) => (/^\d{1,2}(st|nd|rd|th)?$/i.test(w) ? parseInt(w, 10) : NaN);
    let day = dayOf(words[0]);
    let month = monthIndex(words[1]);
    if (isNaN(day) || month < 0) {
      day = dayOf(words[1]);
      month = monthIndex(words[0]);
    }
    if (isNaN(day) || month < 0) return null;
    return isoFromParts(+words[2], month + 1, day);
  }

  function longDate(iso) {
    if (/^\d{4}$/.test(iso)) return iso;
    const [y, m, d] = iso.split('-').map(Number);
    if (!d) return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return new Date(Date.UTC(y, m - 1, d))
      .toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
      .replace(',', '');
  }

  function precisionNote(iso) {
    if (/^\d{4}$/.test(iso)) return 'Year only';
    if (/^\d{4}-\d{2}$/.test(iso)) return 'Month and year only';
    return '';
  }

  const dateInput = $('up-date');
  const dateEcho = $('up-date-echo');
  let dateFromPhoto = false;

  function updateDateEcho(final) {
    const raw = dateInput.value.trim();
    const iso = parseTypedDate(raw);
    dateEcho.classList.toggle('up-hint--error', !!raw && !iso && final);
    // Once the box already reads as the tidy long date, don't repeat it.
    if (iso) {
      const note = dateFromPhoto ? 'Taken from the photo' : precisionNote(iso);
      dateEcho.textContent = dateInput.value === longDate(iso) ? note : longDate(iso) + (note ? ' (' + note.toLowerCase() + ')' : '');
    }
    else if (raw) dateEcho.textContent = 'Not a date I can read. Try 15 Oct 2024, 15/10/2024 or Oct 2024.';
    else dateEcho.textContent = '';
    return iso;
  }

  dateInput.addEventListener('input', () => {
    dateFromPhoto = false;
    updateDateEcho(false);
  });
  dateInput.addEventListener('blur', () => {
    const iso = parseTypedDate(dateInput.value);
    if (iso) dateInput.value = longDate(iso);
    updateDateEcho(true);
  });

  // An old error shouldn't linger once something has been changed.
  $('up-form').addEventListener('input', () => {
    if ($('up-status').classList.contains('up-status--error')) setStatus('');
  });

  function setDate(iso, fromPhoto) {
    dateFromPhoto = !!fromPhoto;
    dateInput.value = iso ? longDate(iso) : '';
    updateDateEcho(true);
  }

  // Reads DateTimeOriginal from a JPEG's EXIF block. Returns YYYY-MM-DD or null.
  async function readExifDate(file) {
    try {
      const buf = await file.slice(0, 256 * 1024).arrayBuffer();
      const v = new DataView(buf);
      if (v.getUint16(0) !== 0xffd8) return null;
      let off = 2;
      while (off + 4 <= v.byteLength) {
        const marker = v.getUint16(off);
        if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) return null;
        if (marker === 0xffe1 && v.getUint32(off + 4) === 0x45786966) return exifDateFromTiff(v, off + 10);
        off += 2 + v.getUint16(off + 2);
      }
    } catch (err) {
      // Unreadable or unusual file: leave the date for typing.
    }
    return null;
  }

  function exifDateFromTiff(v, t) {
    const le = v.getUint16(t) === 0x4949;
    const u16 = (o) => v.getUint16(o, le);
    const u32 = (o) => v.getUint32(o, le);
    const readIfd = (ifdOffset) => {
      const entries = {};
      const count = u16(t + ifdOffset);
      for (let i = 0; i < count; i++) {
        const e = t + ifdOffset + 2 + i * 12;
        entries[u16(e)] = { count: u32(e + 4), valueAt: e + 8 };
      }
      return entries;
    };
    const readString = (entry) => {
      const at = entry.count > 4 ? t + u32(entry.valueAt) : entry.valueAt;
      let s = '';
      for (let i = 0; i < entry.count - 1; i++) s += String.fromCharCode(v.getUint8(at + i));
      return s;
    };
    const ifd0 = readIfd(u32(t + 4));
    let raw = null;
    if (ifd0[0x8769]) {
      const exif = readIfd(u32(ifd0[0x8769].valueAt));
      if (exif[0x9003]) raw = readString(exif[0x9003]);
      else if (exif[0x9004]) raw = readString(exif[0x9004]);
    }
    if (!raw && ifd0[0x0132]) raw = readString(ifd0[0x0132]);
    const m = raw && raw.match(/^(\d{4}):(\d{2}):(\d{2})/);
    return m ? isoFromParts(+m[1], +m[2], +m[3]) : null;
  }

  // --- Photos: resize, strip metadata, upload in the background ---

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not read this photo.'));
      img.src = src;
    });
  }

  // Redrawing through a canvas shrinks the file for mobile data and drops
  // the EXIF block, including GPS location, before anything is public.
  async function prepareImage(picked) {
    const file = await FactsKit.readablePhoto(picked);
    const src = URL.createObjectURL(file);
    try {
      const img = await loadImage(src);
      const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.naturalWidth * scale);
      canvas.height = Math.round(img.naturalHeight * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
      canvas.width = 0;
      canvas.height = 0;
      if (!blob) throw new Error('Could not prepare this photo.');
      return blob;
    } finally {
      URL.revokeObjectURL(src);
    }
  }

  function processPhoto(entry) {
    entry.status = 'working';
    entry.error = null;
    renderPhotos();
    // One at a time keeps memory down on older iPhones.
    entry.promise = processQueue = processQueue.then(async () => {
      if (!photos.includes(entry)) return;
      try {
        // Resized, location data removed, plus the smaller copies pages load.
        // (Away from Safari an iPhone's HEIC is made into a JPG first, so
        // it can be seen here too.)
        const ready = await FactsKit.readablePhoto(entry.file);
        if (ready !== entry.file) {
          entry.file = ready;
          URL.revokeObjectURL(entry.preview);
          entry.preview = URL.createObjectURL(ready);
          renderPhotos();
        }
        entry.url = await FactsKit.uploadGalleryPhoto(client, entry.file);
        entry.status = 'done';
      } catch (err) {
        entry.status = 'error';
        entry.error = err.message || 'Upload failed';
      }
      renderPhotos();
    });
  }

  $('up-file').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    const room = MAX_PHOTOS - photos.length;
    if (files.length > room) setStatus('Only ' + MAX_PHOTOS + ' photos per set, so ' + (files.length - room) + ' were left out.', true);
    const added = files.slice(0, Math.max(0, room)).map((file) => ({
      id: ++photoSeq,
      file,
      preview: URL.createObjectURL(file),
      status: 'working',
    }));
    const wasEmpty = photos.length === 0 && !editingId;
    photos = photos.concat(added);
    added.forEach(processPhoto);
    if (wasEmpty && added.length && !dateInput.value.trim()) {
      for (const entry of added) {
        const iso = await readExifDate(entry.file);
        if (iso) {
          if (!dateInput.value.trim()) setDate(iso, true);
          break;
        }
      }
    }
  });

  function renderPhotos() {
    const grid = $('up-photos');
    grid.innerHTML = '';
    photos.forEach((entry, i) => {
      const cell = document.createElement('div');
      cell.className = 'up-photo up-photo--' + entry.status;
      const img = document.createElement('img');
      if (entry.file) img.src = entry.preview;
      else thumbImg(img, entry.url, 360);
      img.alt = 'Photo ' + (i + 1);
      img.decoding = 'async';
      cell.appendChild(img);

      const state = document.createElement('div');
      state.className = 'up-photo-state';
      if (entry.status === 'error') {
        state.textContent = 'Failed. Tap to retry';
        state.addEventListener('click', () => processPhoto(entry));
      } else {
        state.textContent = 'Uploading…';
      }
      cell.appendChild(state);

      // Under the photo: its place in the order, with an arrow each side
      // to move it one place earlier or later.
      const slot = document.createElement('div');
      slot.className = 'up-photo-slot';
      slot.appendChild(cell);
      if (photos.length > 1) {
        const order = document.createElement('div');
        order.className = 'up-photo-order';
        const arrow = (step, text, word) => {
          const to = i + step;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'up-photo-move';
          btn.textContent = text;
          btn.setAttribute('aria-label', 'Move photo ' + (i + 1) + ' ' + word);
          btn.disabled = to < 0 || to >= photos.length;
          btn.addEventListener('click', () => {
            photos.splice(i, 1);
            photos.splice(to, 0, entry);
            renderPhotos();
          });
          return btn;
        };
        const num = document.createElement('span');
        num.className = 'up-photo-num';
        num.textContent = String(i + 1);
        order.appendChild(arrow(-1, '\u2190', 'earlier'));
        order.appendChild(num);
        order.appendChild(arrow(1, '\u2192', 'later'));
        slot.appendChild(order);
      }

      if (i === 0 && photos.length > 1) {
        const main = document.createElement('span');
        main.className = 'up-photo-main';
        main.textContent = 'Main';
        cell.appendChild(main);
      } else if (i > 0) {
        const first = document.createElement('button');
        first.type = 'button';
        first.className = 'up-photo-first';
        first.textContent = 'Make main';
        first.addEventListener('click', () => {
          photos.splice(i, 1);
          photos.unshift(entry);
          renderPhotos();
        });
        cell.appendChild(first);
      }

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'up-photo-remove';
      remove.setAttribute('aria-label', 'Remove photo ' + (i + 1));
      remove.textContent = '×';
      remove.addEventListener('click', () => {
        photos = photos.filter((p) => p !== entry);
        if (entry.file) URL.revokeObjectURL(entry.preview);
        renderPhotos();
      });
      cell.appendChild(remove);
      grid.appendChild(slot);
    });
    $('up-file-label').textContent = photos.length ? 'Add more photos' : 'Choose photos';
    $('up-file-label').hidden = photos.length >= MAX_PHOTOS;
  }

  // --- Submit ---

  function setStatus(text, isError) {
    const el = $('up-status');
    el.textContent = text || '';
    el.classList.toggle('up-status--error', !!isError);
  }

  $('up-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (!photos.length) {
      setStatus('Choose at least one photo first.', true);
      return;
    }
    const rawDate = dateInput.value.trim();
    const dateTaken = parseTypedDate(rawDate);
    if (rawDate && !dateTaken) {
      updateDateEcho(true);
      setStatus('Fix the date, or clear it, first.', true);
      dateInput.focus();
      return;
    }
    if ($('up-new-tag').value.trim()) addTypedTag();

    submitting = true;
    const submitBtn = $('up-submit');
    submitBtn.disabled = true;
    try {
      if (photos.some((p) => p.status === 'working')) {
        setStatus('Finishing the photo uploads…');
        await Promise.all(photos.map((p) => p.promise));
      }
      const failed = photos.filter((p) => p.status !== 'done');
      if (failed.length) {
        setStatus(failed.length + ' photo' + (failed.length === 1 ? '' : 's') + ' did not upload. Tap it to retry, or remove it.', true);
        return;
      }

      setStatus('Saving…');
      const payload = {
        image_urls: photos.map((p) => p.url),
        caption: $('up-title').value.trim() || null,
        date_taken: dateTaken,
        location: $('up-location').value.trim() || null,
        country: $('up-country').value.trim() || null,
        tags: selectedTags.slice(),
      };
      // Sent when written, or once the column exists (an album loaded here
      // has it), so saving still works before supabase-schema-update-36.sql.
      const story = $('up-story').value.trim();
      if (story || gallerySets.some((s) => 'story' in s)) payload.story = story || null;
      const wasEditing = !!editingId;
      const { data: saved, error } = wasEditing
        ? await client.from('gallery_photos').update(payload).eq('id', editingId)
        : await client.from('gallery_photos').insert(payload).select();
      if (error) {
        setStatus('Could not save: ' + error.message, true);
        return;
      }

      let doneText = 'Saved to the gallery.';
      if ($('up-publish').checked) {
        setStatus('Publishing…');
        const published = await publishSite();
        doneText = published.ok
          ? 'It will be live on the site in about a minute.'
          : 'Saved, but publishing failed (' + published.error + '). It will go live at the next publish, or overnight.';
      } else {
        doneText = 'Saved. It will go live the next time you publish, or overnight.';
      }
      const count = payload.image_urls.length;
      $('up-done-title').textContent = wasEditing ? 'Changes saved' : (count === 1 ? 'Photo uploaded' : count + ' photos uploaded');
      $('up-done-text').textContent = doneText;
      setStatus('');
      lastSavedId = wasEditing ? editingId : (saved && saved[0] && saved[0].id) || null;
      $('up-edit-saved').hidden = !lastSavedId;
      // Clear the form now, so the Add tab is fresh if tapped from here.
      // A new upload keeps its place for the next set from the same outing.
      editingId = null;
      clearForm(!wasEditing);
      setFormMode();
      show('done');
      loadSuggestions();
    } finally {
      submitting = false;
      submitBtn.disabled = false;
    }
  });

  const publishSite = () => publishKit.publish();

  function clearForm(keepPlace) {
    photos.forEach((p) => { if (p.file) URL.revokeObjectURL(p.preview); });
    photos = [];
    selectedTags = [];
    showAllTags = false;
    $('up-title').value = '';
    $('up-story').value = '';
    showStoryCount();
    if (!keepPlace) {
      $('up-location').value = '';
      $('up-country').value = '';
    }
    $('up-new-tag').value = '';
    setDate(null);
    setStatus('');
    renderPhotos();
    renderTags();
  }

  const askStoryHint = $('up-ask-story-note').innerHTML;
  function setFormMode() {
    $('up-ask-story-note').innerHTML = askStoryHint;
    $('up-ask-story-note').classList.remove('up-hint--error');
    const editing = !!editingId;
    $('up-editing').hidden = !editing;
    $('up-remove-card').hidden = !editing;
    $('up-submit').textContent = editing ? 'Save changes' : 'Upload';
  }

  // Location and country are kept for the next set, since photos taken
  // on the same outing usually share them.
  function startNew() {
    const wasEditing = !!editingId;
    editingId = null;
    clearForm(!wasEditing);
    setFormMode();
    show('main');
    loadSuggestions();
  }

  $('up-again').addEventListener('click', startNew);

  // "Edit this set" on the done screen: straight back into what was saved.
  let lastSavedId = null;
  $('up-edit-saved').addEventListener('click', async () => {
    if (!lastSavedId) return;
    if (!gallerySets.some((set) => set.id === lastSavedId)) await loadSuggestions();
    editSet(lastSavedId);
  });

  // --- Edit existing sets ---

  function hasUnsavedNewSet() {
    return !editingId && photos.length > 0;
  }

  function setTitle(set) {
    return set.caption || (set.tags && set.tags[0]) || 'Untitled photo';
  }

  function setImages(set) {
    if (set.image_urls && set.image_urls.length) return set.image_urls;
    return set.image_url ? [set.image_url] : [];
  }

  function openLibrary() {
    show('library');
    renderLibrary();
    loadSuggestions();
  }

  function renderLibrary() {
    const list = $('up-library-list');
    const query = $('up-search').value.trim().toLowerCase();
    const words = query.split(/\s+/).filter(Boolean);
    const matches = gallerySets.filter((set) => {
      const hay = [set.caption, set.location, set.country].concat(set.tags || []).filter(Boolean).join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    $('up-library-count').textContent = gallerySets.length
      ? (query ? matches.length + ' of ' + gallerySets.length + ' sets' : gallerySets.length + ' sets. Tap one to edit it.')
      : 'No photos in the gallery yet.';
    list.innerHTML = '';
    matches.forEach((set) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'up-set';
      const images = setImages(set);
      if (images[0]) {
        const img = document.createElement('img');
        thumbImg(img, images[0], 160);
        img.alt = '';
        img.loading = 'lazy';
        img.decoding = 'async';
        btn.appendChild(img);
      } else {
        const blank = document.createElement('span');
        blank.className = 'up-set-noimg';
        btn.appendChild(blank);
      }
      const text = document.createElement('span');
      text.className = 'up-set-text';
      const title = document.createElement('span');
      title.className = 'up-set-title';
      title.textContent = setTitle(set);
      const meta = document.createElement('span');
      meta.className = 'up-set-meta';
      meta.textContent = [set.date_taken ? longDate(set.date_taken).replace(/^[A-Za-z]+day /, '') : '', set.location, set.country].filter(Boolean).join(' · ') || 'No date or place';
      text.appendChild(title);
      text.appendChild(meta);
      btn.appendChild(text);
      if (images.length > 1) {
        const count = document.createElement('span');
        count.className = 'up-set-count';
        count.textContent = images.length + ' photos';
        btn.appendChild(count);
      }
      btn.addEventListener('click', () => editSet(set.id));
      list.appendChild(btn);
    });
  }

  $('up-search').addEventListener('input', renderLibrary);

  function editSet(id) {
    const set = gallerySets.find((s) => s.id === id);
    if (!set) return;
    if (hasUnsavedNewSet() && !window.confirm('Discard the new photos you haven\'t uploaded yet?')) return;
    clearForm(false);
    editingId = id;
    photos = setImages(set).map((url) => ({ id: ++photoSeq, file: null, preview: url, url, status: 'done', promise: Promise.resolve() }));
    $('up-title').value = set.caption || '';
    $('up-story').value = set.story || '';
    showStoryCount();
    $('up-location').value = set.location || '';
    $('up-country').value = set.country || '';
    selectedTags = (set.tags || []).slice();
    setDate(set.date_taken || null);
    $('up-editing-title').textContent = setTitle(set);
    setFormMode();
    renderPhotos();
    renderTags();
    show('main');
  }

  $('up-cancel-edit').addEventListener('click', () => {
    editingId = null;
    clearForm(false);
    setFormMode();
    openLibrary();
  });

  // --- Menu ---
  $('up-home-btn').addEventListener('click', () => { if (current === 'panel' && panelReturnTo) panelReturnTo(); else show('home'); });

  // --- Swipe back: a swipe in from the left edge of the screen goes back
  // one screen, the same as that screen's own back link (or the Menu
  // button where it has none). Nothing is saved or thrown away by it.
  function canGoBack() {
    return !submitting && current !== 'home' && current !== 'login' && current !== 'loading';
  }
  function goBack() {
    if (!canGoBack()) return;
    if (current === 'product') $('up-product-back').click();
    else if (current === 'event') $('up-ev-back').click();
    else if (current === 'panel') {
      // One step at a time: out of a form to its list, then to the menu.
      const inner = panelBackLink();
      if (inner) { inner.click(); return; }
      if (panelReturnTo) panelReturnTo(); else show('home');
    }
    else if (current === 'main' && editingId) openLibrary();
    else show('home');
    const section = sections[current];
    section.classList.remove('up-from-back');
    void section.offsetWidth;
    section.classList.add('up-from-back');
    section.addEventListener('animationend', () => section.classList.remove('up-from-back'), { once: true });
  }

  const SWIPE_EDGE = 28; // how close to the left edge a swipe has to start
  const SWIPE_GO = 72; // how far across it has to travel
  const swipeHint = document.createElement('div');
  swipeHint.className = 'up-swipe-hint';
  swipeHint.setAttribute('aria-hidden', 'true');
  swipeHint.textContent = '\u2039';
  document.body.appendChild(swipeHint);

  // Something under the finger that scrolls sideways and has been scrolled
  // keeps the swipe for itself.
  function scrollsSideways(el) {
    for (; el && el.nodeType === 1; el = el.parentNode) {
      if (el.scrollLeft > 0) return true;
      if (el.matches('input[type="range"]')) return true;
    }
    return false;
  }

  // doc is this page or the admin panel's framed page; origin gives where
  // that page's top-left corner sits on the screen.
  function watchSwipe(doc, origin) {
    let swipe = null;
    const finish = (go) => {
      if (!swipe) return;
      const on = swipe.on && swipe.dx >= SWIPE_GO;
      swipe = null;
      swipeHint.classList.remove('is-on', 'is-go');
      swipeHint.style.transform = '';
      if (go && on) goBack();
    };
    doc.addEventListener('touchstart', (e) => {
      swipe = null;
      if (e.touches.length !== 1 || !canGoBack()) return;
      const t = e.touches[0];
      const at = origin();
      if (t.clientX + at.x > SWIPE_EDGE || scrollsSideways(e.target)) return;
      swipe = { x: t.clientX, y: t.clientY, top: t.clientY + at.y, on: false, dx: 0 };
    }, { passive: true });
    doc.addEventListener('touchmove', (e) => {
      if (!swipe) return;
      if (e.touches.length !== 1) { finish(false); return; }
      const t = e.touches[0];
      const dx = t.clientX - swipe.x;
      const dy = t.clientY - swipe.y;
      if (!swipe.on) {
        if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
        // Up, down or back towards the edge: an ordinary scroll.
        if (dx <= 0 || Math.abs(dy) > dx) { swipe = null; return; }
        swipe.on = true;
        swipeHint.style.top = Math.max(60, swipe.top) + 'px';
        swipeHint.classList.add('is-on');
      }
      if (e.cancelable) e.preventDefault();
      swipe.dx = dx;
      swipeHint.style.transform = 'translate(' + Math.round(Math.min(dx, 120) * 0.5) + 'px, -50%)';
      swipeHint.classList.toggle('is-go', dx >= SWIPE_GO);
    }, { passive: false });
    doc.addEventListener('touchend', () => finish(true));
    doc.addEventListener('touchcancel', () => finish(false));
  }
  watchSwipe(document, () => ({ x: 0, y: 0 }));
  // Add photos picks up a half-finished new album where it was left;
  // otherwise it starts a fresh one.
  $('up-go-add').addEventListener('click', () => {
    if (editingId) { startNew(); return; }
    show('main');
    loadSuggestions();
  });
  $('up-go-edit').addEventListener('click', openLibrary);
  $('up-go-facts').addEventListener('click', openFacts);
  $('up-go-products').addEventListener('click', openProducts);
  $('up-go-events').addEventListener('click', () => openEvents());

  // --- The admin panel's own sections, shown here in a frame, so the
  // phone and the computer always have the same things: every tab of the
  // admin is a tile on the menu (phoneMenuHtml in src/templates.js). One
  // frame serves them all, and keeps what was being done in it.
  const panelFrame = $('up-panel-frame');
  let panelReady = null;
  function panelForget() {
    panelReady = null;
    panelReturnTo = null;
    panelFrame.classList.remove('is-ready');
    panelFrame.removeAttribute('src');
  }
  function panelShowTab() {
    const doc = panelFrame.contentDocument;
    const btn = doc && doc.querySelector('.admin-tab-btn[data-tab="' + panelTab + '"]');
    if (btn && !btn.classList.contains('active')) { btn.click(); panelFrame.contentWindow.scrollTo(0, 0); }
  }
  // The back link of whatever is open in the section, if there is one.
  function panelBackLink() {
    const doc = panelFrame.contentDocument;
    if (!doc) return null;
    return Array.from(doc.querySelectorAll('.admin-back-link, .x-editing-back')).find((el) => el.getClientRects().length) || null;
  }
  // Every load of the frame (the panel can reload itself after an update).
  let panelLoaded = null;
  panelFrame.addEventListener('load', () => {
    const win = panelFrame.contentWindow;
    const doc = panelFrame.contentDocument;
    if (!panelReady || !doc || !/^\/admin\//.test(win.location.pathname)) return;
    // Swipe back works over the framed page too.
    watchSwipe(doc, () => { const r = panelFrame.getBoundingClientRect(); return { x: r.left, y: r.top }; });
    // Ready once the admin is signed in with the products loaded (or,
    // failing that, after a while: it then shows whatever it has).
    let tries = 0;
    const wait = setInterval(() => {
      if (panelFrame.contentDocument !== doc) { clearInterval(wait); return; }
      tries++;
      const ready = win.AdminX && doc.documentElement.hasAttribute('data-admin-ready');
      if (!ready && tries < 80) return;
      clearInterval(wait);
      $('up-panel-loading').hidden = true;
      panelFrame.classList.add('is-ready');
      panelShowTab();
      if (panelLoaded) panelLoaded(ready ? win.AdminX : null);
    }, 150);
  });
  function panelLoad() {
    if (!panelReady) {
      $('up-panel-loading').hidden = false;
      panelReady = new Promise((resolve) => { panelLoaded = resolve; });
      panelFrame.src = '/admin/?app=1#' + panelTab;
    } else if (panelFrame.classList.contains('is-ready')) {
      panelShowTab();
    }
    return panelReady;
  }

  // Opened from another screen (a fact or an event sent to X posts), the
  // header's button goes back there; from the menu it goes to the menu.
  function openPanel(tab, title, returnTo, backText) {
    panelTab = tab;
    panelTitle = title;
    panelReturnTo = returnTo || null;
    show('panel');
    if (returnTo) $('up-home-btn').textContent = '\u2039 ' + backText;
    return panelLoad();
  }
  document.querySelectorAll('[data-panel]').forEach((tile) => {
    tile.addEventListener('click', () => openPanel(tile.getAttribute('data-panel'), tile.getAttribute('data-title')));
  });
  function openXPosts() { return openPanel('x', 'X posts'); }
  $('up-go-x').addEventListener('click', openXPosts);
  // From another screen: the post filled in, with its card, in the composer.
  async function xFromIdea(idea, returnTo, backText) {
    const adminX = await openPanel('x', 'X posts', returnTo, backText);
    if (adminX) adminX.use(idea);
  }
  function xFromFact(idea) { return xFromIdea(idea, openFacts, 'Facts'); }

  // Publish: the box at the top of the menu says what is waiting to go
  // live, as in the admin panel on the computer (public/publish-kit.js),
  // and an admin section's own button is in the header.
  const PUBLISH_BTNS = [$('up-publish-all'), $('up-panel-publish')];
  let publishState = '';
  const publishKit = window.PublishKit.create({
    client,
    draw: ({ state, title, line, count, button }) => {
      publishState = state;
      $('up-publish-bar').className = 'up-publish is-' + state;
      $('up-publish-title').textContent = title;
      $('up-publish-line').textContent = line;
      PUBLISH_BTNS.forEach((btn) => {
        clearTimeout(btn.armed);
        btn.armed = 0;
        btn.disabled = state === 'busy';
        btn.label = btn.id === 'up-publish-all' ? button : state === 'busy' ? 'Publishing\u2026' : count ? 'Publish ' + count : 'Publish';
        btn.textContent = btn.label;
      });
    },
  });
  PUBLISH_BTNS.forEach((btn) => btn.addEventListener('click', async () => {
    // With nothing known to be waiting, a second tap makes sure, as each
    // publish uses some of the site's build allowance.
    if (publishState !== 'waiting' && !btn.armed) {
      btn.textContent = 'Tap again';
      btn.armed = setTimeout(() => { btn.armed = 0; btn.textContent = btn.label || 'Publish'; }, 4000);
      return;
    }
    const result = await publishKit.press();
    if (!result.ok && btn.id === 'up-panel-publish') window.alert('Couldn\u2019t publish: ' + result.error);
  }));
  // Something saved in an admin section, or the app opened again.
  window.addEventListener('publish-changed', () => publishKit.refresh());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && current !== 'loading' && current !== 'login') publishKit.refresh();
  });

  // --- Product facts & notes: a product's "Did you know?" and its Notes,
  // written here or researched with Claude, then saved and published.
  let allProducts = [];
  let currentProduct = null;
  let loadedFact = '';
  let loadedNotes = '';
  let factDateTouchedApp = false;

  function todayIsoApp() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function escapeText(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
  // Plain text from the phone back to the page's paragraphs.
  function textToHtml(text) {
    return text.split(/\n+/).map((p) => p.trim()).filter(Boolean).map((p) => '<p>' + escapeText(p) + '</p>').join('');
  }
  // Bold, italics or links in what is stored, which plain text would lose.
  function hasFormatting(html) {
    return /<(a|b|strong|i|em|u)\b/i.test(html || '');
  }
  function lastRelease(p) {
    const dates = (p.refresh_history || []).filter((d) => d !== p.discontinued_date).slice().sort();
    return dates[dates.length - 1] || null;
  }

  async function openProducts() {
    show('products');
    if (!allProducts.length) $('up-product-count').textContent = 'Loading…';
    const { data, error } = await client.from('products').select('*').order('name');
    if (error) {
      $('up-product-count').textContent = 'Could not load products: ' + error.message;
      return;
    }
    allProducts = data || [];
    renderProducts();
  }

  function renderProducts() {
    const list = $('up-product-list');
    const words = $('up-product-search').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = allProducts.filter((p) => {
      const hay = [p.name, p.category].filter(Boolean).join(' ').toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    $('up-product-count').textContent = words.length ? matches.length + ' of ' + allProducts.length + ' products' : allProducts.length + ' products. Tap one to write its fact or notes.';
    list.innerHTML = '';
    matches.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'up-set';
      const text = document.createElement('span');
      text.className = 'up-set-text';
      const title = document.createElement('span');
      title.className = 'up-set-title';
      title.textContent = p.name;
      const meta = document.createElement('span');
      meta.className = 'up-set-meta';
      meta.textContent = [p.category, p.discontinued ? 'Discontinued' : '', p.did_you_know ? 'Has a fact' : 'No fact yet'].filter(Boolean).join(' · ');
      text.appendChild(title);
      text.appendChild(meta);
      btn.appendChild(text);
      btn.addEventListener('click', () => openProduct(p));
      list.appendChild(btn);
    });
  }
  $('up-product-search').addEventListener('input', renderProducts);
  $('up-product-back').addEventListener('click', () => { show('products'); renderProducts(); });

  function updateProductFactCount() {
    const len = $('up-pf-fact').value.trim().length;
    $('up-pf-fact-count').textContent = len ? len + ' / 320 characters' : '';
    $('up-pf-fact-count').classList.toggle('up-fact-count--over', len > 320);
  }

  function openProduct(p) {
    currentProduct = p;
    $('up-product-name').textContent = p.name;
    const latest = lastRelease(p);
    $('up-product-meta').textContent = [p.category, latest ? 'Last released ' + longDate(latest).replace(/^[A-Za-z]+day /, '') : '', p.discontinued ? 'Discontinued' : ''].filter(Boolean).join(' · ');
    loadedFact = window.FactsKit.plainText(p.did_you_know).replace(/\n+/g, ' ');
    loadedNotes = window.FactsKit.plainText(p.rumor_note);
    $('up-pf-fact').value = loadedFact;
    $('up-pf-notes').value = loadedNotes;
    $('up-pf-notes-format').textContent = hasFormatting(p.rumor_note) ? 'These notes have bold or links. Saving changed notes from here keeps the words but drops that formatting.' : '';
    const hasDateColumn = Object.prototype.hasOwnProperty.call(p, 'did_you_know_date');
    $('up-pf-date-wrap').hidden = !hasDateColumn;
    $('up-pf-date').value = p.did_you_know_date || '';
    factDateTouchedApp = false;
    ['up-pf-suggestions', 'up-pf-fact-note', 'up-pf-notes-note', 'up-pf-status'].forEach((id) => { $(id).textContent = ''; });
    $('up-pf-fact-idea').value = '';
    $('up-pf-notes-idea').value = '';
    updateProductFactCount();
    show('product');
  }

  $('up-pf-fact').addEventListener('input', () => {
    updateProductFactCount();
    if (factDateTouchedApp) return;
    const text = $('up-pf-fact').value.trim();
    $('up-pf-date').value = !text ? '' : text !== loadedFact ? todayIsoApp() : (currentProduct.did_you_know_date || '');
  });
  $('up-pf-date').addEventListener('input', () => { factDateTouchedApp = true; });

  $('up-pf-suggest').addEventListener('click', () => {
    const box = $('up-pf-suggestions');
    box.innerHTML = '';
    const list = window.FactsKit.productFactCandidates(currentProduct, allProducts);
    if (!list.length) {
      $('up-pf-fact-note').textContent = 'Not enough dates on this product yet. Try Research a fact with Claude.';
      return;
    }
    $('up-pf-fact-note').textContent = 'Tap one to use it, then edit it if you like.';
    list.forEach((text) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'up-fact-pick';
      btn.textContent = text;
      btn.addEventListener('click', () => {
        if ($('up-pf-fact').value.trim() && !window.confirm('Replace the current fact with this one?')) return;
        $('up-pf-fact').value = text;
        $('up-pf-fact').dispatchEvent(new Event('input'));
        box.innerHTML = '';
        $('up-pf-fact-note').textContent = '';
      });
      box.appendChild(btn);
    });
  });

  // Opens the Claude app with the request (and copies it, in case the
  // app opens without it).
  function openClaude(prompt, noteId, message) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(prompt).catch(() => {});
    $(noteId).textContent = message;
    window.open(window.FactsKit.claudeResearchUrl(prompt), '_blank');
  }
  $('up-pf-fact-claude').addEventListener('click', () => {
    const others = allProducts.filter((p) => p.id !== currentProduct.id);
    const prompt = window.FactsKit.productFactPrompt(currentProduct.name, $('up-pf-fact-idea').value.trim(), others, publishedFacts.map((f) => f.text));
    openClaude(prompt, 'up-pf-fact-note', 'Claude is finding 3 checked facts (the request is also copied). Check its sources, then copy the one you like into the box above.');
  });
  $('up-pf-notes-claude').addEventListener('click', () => {
    const product = Object.assign({}, currentProduct, { rumor_note: textToHtml($('up-pf-notes').value) });
    const prompt = window.FactsKit.productNotesPrompt(product, $('up-pf-notes-idea').value.trim(), allProducts);
    openClaude(prompt, 'up-pf-notes-note', 'Claude is drafting notes, checking each point against two sources (the request is also copied). Check its sources, then paste the notes into the box above and edit.');
  });

  $('up-pf-save').addEventListener('click', async () => {
    const btn = $('up-pf-save');
    const status = $('up-pf-status');
    const fact = $('up-pf-fact').value.trim().replace(/\s+/g, ' ');
    const notes = $('up-pf-notes').value.trim();
    const update = {};
    if (fact !== loadedFact) update.did_you_know = fact ? textToHtml(fact) : null;
    if (notes !== loadedNotes) update.rumor_note = notes ? textToHtml(notes) : null;
    if (Object.prototype.hasOwnProperty.call(currentProduct, 'did_you_know_date')) {
      const date = fact ? ($('up-pf-date').value || todayIsoApp()) : null;
      if (date !== (currentProduct.did_you_know_date || null)) update.did_you_know_date = date;
    }
    if (!Object.keys(update).length) {
      status.textContent = 'Nothing has changed.';
      return;
    }
    btn.disabled = true;
    status.classList.remove('up-status--error');
    status.textContent = 'Saving…';
    const { error } = await client.from('products').update(update).eq('id', currentProduct.id);
    if (error) {
      btn.disabled = false;
      status.classList.add('up-status--error');
      status.textContent = 'Could not save: ' + error.message;
      return;
    }
    Object.assign(currentProduct, update);
    loadedFact = fact;
    loadedNotes = notes;
    status.textContent = 'Saved. Publishing…';
    const published = await publishSite();
    btn.disabled = false;
    status.textContent = published.ok ? 'Saved and published. The page updates in a minute or two.' : 'Saved, but publishing didn’t start (' + published.error + '). It will go live with the next publish.';
  });

  $('up-tab-new').addEventListener('click', () => {
    if (!sections.main.hidden) return;
    if (!sections.done.hidden) { startNew(); return; }
    show('main');
  });
  $('up-tab-facts').addEventListener('click', () => {
    if (!sections.facts.hidden) return;
    openFacts();
  });
  $('up-tab-edit').addEventListener('click', () => {
    if (!sections.library.hidden) return;
    openLibrary();
  });
  $('up-to-library').addEventListener('click', () => {
    clearForm(false);
    setFormMode();
    openLibrary();
  });

  $('up-remove-set').addEventListener('click', async () => {
    if (!editingId || submitting) return;
    const set = gallerySets.find((s) => s.id === editingId);
    if (!window.confirm('Delete "' + (set ? setTitle(set) : 'this set') + '" from the gallery? This can\'t be undone.')) return;
    submitting = true;
    try {
      setStatus('Deleting…');
      const { error } = await client.from('gallery_photos').delete().eq('id', editingId);
      if (error) {
        setStatus('Could not delete: ' + error.message, true);
        return;
      }
      let doneText = 'It has been removed from the gallery.';
      if ($('up-publish').checked) {
        setStatus('Publishing…');
        const published = await publishSite();
        doneText = published.ok
          ? 'It will be gone from the site in about a minute.'
          : 'Deleted, but publishing failed (' + published.error + '). It will disappear at the next publish, or overnight.';
      } else {
        doneText = 'Deleted. It will disappear from the site the next time you publish, or overnight.';
        publishKit.saved('A photo album (deleted)');
      }
      editingId = null;
      clearForm(false);
      setFormMode();
      $('up-done-title').textContent = 'Photo set deleted';
      $('up-done-text').textContent = doneText;
      lastSavedId = null;
      $('up-edit-saved').hidden = true;
      show('done');
      loadSuggestions();
    } finally {
      submitting = false;
    }
  });

  // --- Did you know? facts ---
  // Candidates come from FactsKit (facts-kit.js, shared with the admin
  // panel's Facts tab); publishing writes to the facts table and rebuilds
  // the site so the fact appears on the homepage and /facts/.

  let factProducts = [];
  let publishedFacts = [];

  function factsStatus(text, isError) {
    const el = $('up-facts-status');
    el.textContent = text || '';
    el.classList.toggle('up-status--error', !!isError);
  }

  function actionButton(label, extraClass, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'gallery-action' + (extraClass ? ' ' + extraClass : '');
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  function flash(btn, text) {
    const original = btn.textContent;
    btn.textContent = text;
    setTimeout(() => { btn.textContent = original; }, 1600);
  }

  let factEvents = [];
  let factFeaturedOrder = [];
  let factLock = null;
  async function loadFactData() {
    const [productsRes, factsRes, eventsRes, featuredRes, lockRes] = await Promise.all([
      client.from('products').select('*'),
      client.from('facts').select('*').order('created_at', { ascending: false }),
      client.from('apple_events').select('*'),
      client.from('site_content').select('body').eq('id', 'featured').maybeSingle(),
      client.from('site_content').select('body').eq('id', 'daily_fact').maybeSingle(),
    ]);
    if (!productsRes.error) factProducts = productsRes.data || [];
    factEvents = eventsRes.data || [];
    // Today's fact as the build saved it, so the list matches the homepage.
    try { factLock = JSON.parse((lockRes.data && lockRes.data.body) || 'null'); } catch (err) { factLock = null; }
    try {
      const ids = JSON.parse((featuredRes.data && featuredRes.data.body) || '[]');
      factFeaturedOrder = Array.isArray(ids) ? ids.map(String) : [];
    } catch (err) {
      factFeaturedOrder = [];
    }
    if (factsRes.error) {
      factsStatus('Could not load facts: ' + factsRes.error.message, true);
      return;
    }
    publishedFacts = factsRes.data || [];
    renderFactRotation();
    renderPublishedFacts();
    makeMissingCards();
  }

  // Facts published before cards were saved online (or from somewhere
  // that didn't save one) get their card made now, then one rebuild so
  // their pages pick it up.
  let makingCards = false;
  async function makeMissingCards() {
    if (makingCards) return;
    makingCards = true;
    try {
      const missing = [];
      for (const fact of publishedFacts) {
        if (!(await window.FactsKit.factCardExists(client, fact))) missing.push(fact);
      }
      if (!missing.length) return;
      factsStatus('Making tweet cards for ' + missing.length + ' fact' + (missing.length === 1 ? '' : 's') + '…');
      let made = 0;
      for (const fact of missing) {
        if (await window.FactsKit.uploadFactCard(client, fact)) made++;
      }
      if (made) {
        const published = await publishSite();
        factsStatus(published.ok ? 'Tweet cards ready. Post to X will show them in about a minute.' : 'Cards saved, but the site rebuild failed (' + published.error + ').', !published.ok);
      } else {
        factsStatus('Could not save the tweet cards. Check the connection and open this tab again.', true);
      }
    } finally {
      makingCards = false;
    }
  }

  const niceDay = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  // The site's day is UTC (the daily build), so "today" here is too.
  const utcToday = () => new Date().toISOString().slice(0, 10);
  const factLink = (text) => {
    const page = window.FactsKit.pageNamed(text, factProducts);
    return window.location.origin + (page ? page.path : '/facts/');
  };

  // Part 1: the same pool and daily pick the build uses
  // (FactsKit.dailyFactPool / pickDailyFact), today and the next six days.
  function renderFactRotation() {
    const list = $('up-fact-rotation');
    list.innerHTML = '';
    // The products in the big homepage tile, as the build picks them:
    // featured, on sale and with a release date, slot order first, at most 3.
    const featured = factProducts.filter((p) => p.featured && !p.discontinued && (p.refresh_history || []).length);
    featured.sort((a, b) => {
      const ia = factFeaturedOrder.indexOf(String(a.id)); const ib = factFeaturedOrder.indexOf(String(b.id));
      if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
      return String(a.name).localeCompare(String(b.name));
    });
    const tileSlugs = featured.slice(0, 3).map((p) => p.slug);
    const pool = window.FactsKit.dailyFactPool(factProducts, publishedFacts);
    if (!pool.length) {
      list.innerHTML = '<p class="up-muted">No facts yet.</p>';
      return;
    }
    for (let i = 0; i < 7; i++) {
      const day = new Date(Date.now() + i * 86400000).toISOString().slice(0, 10);
      // An Apple Event in the big tile means no product is there that day.
      const eventInTile = factEvents.some((e) => e.featured) || factEvents.some((e) => e.event_date >= day);
      const item = window.FactsKit.pickDailyFact(pool, day, eventInTile ? [] : tileSlugs, factLock);
      if (!item) continue;
      const card = document.createElement('div');
      card.className = 'up-card up-rotation-row' + (i === 0 ? ' is-today' : '');
      const when = document.createElement('p');
      when.className = 'up-rotation-when';
      when.textContent = i === 0 ? 'Today' : niceDay(day);
      const kind = document.createElement('span');
      kind.className = 'up-x-kind';
      kind.textContent = item.key.charAt(0) === 'p' ? item.name : item.key.charAt(0) === 'f' ? 'Your fact' : 'Statistic';
      when.appendChild(kind);
      const text = document.createElement('p');
      text.className = 'up-fact-text';
      text.textContent = item.plain;
      const toX = actionButton('Post to X', (i === 0 ? 'gallery-action--primary ' : '') + 'gallery-action--block', () => xFromFact({
        text: item.post || item.plain,
        link: window.location.origin + (item.slug ? '/products/' + item.slug + '/' : '/facts/'),
        kind: 'Did you know?',
      }));
      card.appendChild(when);
      card.appendChild(text);
      card.appendChild(toX);
      list.appendChild(card);
    }
  }

  function openFacts() {
    show('facts');
    loadFactData();
  }

  const sameFact = (a, b) => window.FactsKit.sameFact(a, b);

  function tweetCount(textarea, countEl) {
    const text = textarea.value.trim();
    // buildTweetText shortens the fact itself when the tweet runs over 280.
    const over = text && !window.FactsKit.buildTweetText(text).includes(text);
    countEl.textContent = over ? 'Too long for one tweet, it will be shortened' : 'Fits in a tweet';
    countEl.classList.toggle('up-fact-count--over', !!over);
  }

  function renderFactChoices() {
    const list = $('up-fact-choices');
    list.innerHTML = '';
    const candidates = window.FactsKit.generateFactCandidates(factProducts)
      .filter((text) => !publishedFacts.some((f) => sameFact(f.text, text)));
    if (!factProducts.length) {
      factsStatus('Could not load the product data to work facts out from.', true);
      return;
    }
    if (!candidates.length) {
      factsStatus('No new facts right now. Every one the data supports is already published; add more products or dates to unlock more.');
      return;
    }
    factsStatus(candidates.length + ' fact' + (candidates.length === 1 ? '' : 's') + ' to choose from. Edit the wording if you like, then tap Use this fact.');
    candidates.forEach((text) => {
      const card = document.createElement('div');
      card.className = 'up-card';
      const area = document.createElement('textarea');
      area.className = 'up-fact-edit';
      area.value = text;
      area.setAttribute('aria-label', 'Fact wording');
      const count = document.createElement('p');
      count.className = 'up-fact-count';
      area.addEventListener('input', () => tweetCount(area, count));
      const use = actionButton('Use this fact', 'gallery-action--primary gallery-action--block', async () => {
        if (await publishFact(area.value, use)) card.remove();
      });
      card.appendChild(area);
      card.appendChild(count);
      card.appendChild(use);
      list.appendChild(card);
      tweetCount(area, count);
    });
  }

  // Saves a fact, makes its tweet card, rebuilds the site. Shared by the
  // generated choices and "Add your own fact". Returns true when saved.
  if ($('up-fact-when')) {
    $('up-fact-when').addEventListener('change', (e) => {
      $('up-fact-date').hidden = e.target.value !== 'date';
      $('up-fact-date').min = new Date().toISOString().slice(0, 10);
    });
  }

  async function publishFact(rawText, button) {
    const finalText = (rawText || '').trim().replace(/\s+/g, ' ');
    if (!finalText) return false;
    if (publishedFacts.some((f) => sameFact(f.text, finalText))) {
      factsStatus('That fact is already published.', true);
      return false;
    }
    // The day it goes on the homepage, if one was chosen above.
    const when = $('up-fact-when') ? $('up-fact-when').value : 'rotation';
    const today = new Date().toISOString().slice(0, 10);
    const pin = when === 'today' ? today : when === 'date' ? $('up-fact-date').value : null;
    if (when === 'date' && !pin) {
      factsStatus('Pick the day to show it on the homepage first.', true);
      return false;
    }
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Publishing…';
    const { data, error, pinSkipped } = await window.FactsKit.insertFact(client, finalText, pin);
    if (error) {
      button.disabled = false;
      button.textContent = label;
      factsStatus('Could not publish: ' + error.message, true);
      return false;
    }
    const row = data && data[0];
    if (row && row.id) await window.FactsKit.uploadFactCard(client, row); // the tweet preview card
    const published = await publishSite();
    const whenText = pin === today ? 'It will be on the homepage in about a minute.'
      : pin ? 'It will be on the homepage on ' + new Date(pin + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + '.'
      : 'It will take its turn on the homepage, and is on the Facts page in about a minute.';
    factsStatus(published.ok
      ? (pinSkipped ? 'Published, but not on a set day yet: run supabase-schema-update-30.sql in Supabase first.' : 'Published. ' + whenText)
      : 'Saved, but the site rebuild failed (' + published.error + '). It will appear at the next publish or overnight.', !published.ok || !!pinSkipped);
    if ($('up-fact-when')) { $('up-fact-when').value = 'rotation'; $('up-fact-date').hidden = true; }
    button.disabled = false;
    button.textContent = label;
    await loadFactData();
    return true;
  }

  // --- Research a fact with Claude (free: uses the Claude app, not the API) ---
  // Builds a careful research request and opens Claude with it filled in
  // (also copied, in case Claude opens without it).
  const claudeResearchPrompt = (topic) =>
    window.FactsKit.claudeResearchPrompt(topic, publishedFacts.map((f) => f.text));

  $('up-ask-claude').addEventListener('click', () => {
    const topic = $('up-fact-topic').value.trim();
    const note = $('up-ask-claude-note');
    if (!topic) {
      note.textContent = 'Type what the fact should be about first.';
      note.classList.add('up-hint--error');
      $('up-fact-topic').focus();
      return;
    }
    note.classList.remove('up-hint--error');
    const prompt = claudeResearchPrompt(topic);
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(prompt).catch(() => {});
    note.textContent = 'Opening Claude. The request is also copied: if it opens empty, paste it in. When Claude replies, copy the fact you like into "Add your own fact" below.';
    window.open('https://claude.ai/new?q=' + encodeURIComponent(prompt), '_blank', 'noopener');
  });

  // --- An album's story, the same free way: Claude opens with the album's
  // details filled in, either to write up the rough words in Story
  // (reword) or to find something from nothing. The line you like is
  // pasted into Story.
  function askAlbumStory(reword) {
    const note = $('up-ask-story-note');
    const album = {
      title: $('up-title').value.trim(),
      location: $('up-location').value.trim(),
      country: $('up-country').value.trim(),
      date: parseTypedDate(dateInput.value),
      tags: selectedTags.slice(),
      story: $('up-story').value.trim(),
    };
    if (!album.title) {
      note.textContent = 'Give the album a title first, so Claude knows what it is about.';
      note.classList.add('up-hint--error');
      $('up-title').focus();
      return;
    }
    if (reword && !album.story) {
      note.textContent = 'Type a few rough words in Story first, or tap Start from scratch.';
      note.classList.add('up-hint--error');
      $('up-story').focus();
      return;
    }
    note.classList.remove('up-hint--error');
    const prompt = reword
      ? window.FactsKit.albumRewordPrompt(album)
      : window.FactsKit.albumStoryPrompt(album, gallerySets.filter((s) => s.id !== editingId).map((s) => s.story));
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(prompt).catch(() => {});
    note.textContent = 'Opening Claude. The request is also copied: if it opens empty, paste it in. Add a photo or two there so Claude can see what they show, then copy the one you like into Story above' + (reword ? ', in place of your notes.' : '.');
    window.open(window.FactsKit.claudeResearchUrl(prompt), '_blank', 'noopener');
  }
  $('up-reword-story').addEventListener('click', () => askAlbumStory(true));
  $('up-ask-story').addEventListener('click', () => askAlbumStory(false));

  $('up-own-fact').addEventListener('input', () => tweetCount($('up-own-fact'), $('up-own-fact-count')));
  $('up-own-fact-x').addEventListener('click', () => {
    const text = $('up-own-fact').value.trim().replace(/\s+/g, ' ');
    if (!text) {
      $('up-own-fact').focus();
      return;
    }
    xFromFact({ text, link: factLink(text), kind: 'Did you know?' });
  });
  $('up-own-fact-use').addEventListener('click', async () => {
    if (await publishFact($('up-own-fact').value, $('up-own-fact-use'))) {
      $('up-own-fact').value = '';
      $('up-own-fact-count').textContent = '';
    }
  });

  $('up-generate-facts').addEventListener('click', async () => {
    factsStatus('Working them out…');
    if (!factProducts.length) await loadFactData();
    renderFactChoices();
  });

  // The share sheet has to open straight from the tap, so each card's
  // image is made ahead of time.
  function renderPublishedFacts() {
    const list = $('up-fact-published');
    list.innerHTML = '';
    if (!publishedFacts.length) {
      const empty = document.createElement('p');
      empty.className = 'up-muted';
      empty.textContent = 'Nothing published yet.';
      list.appendChild(empty);
      return;
    }
    publishedFacts.forEach((fact) => list.appendChild(publishedFactCard(fact)));
  }

  // Part 3: each published fact with its homepage status, and Post to X
  // (the X posts screen, card ready), Homepage day, Edit and Delete.
  function publishedFactCard(fact) {
    const card = document.createElement('div');
    card.className = 'up-card';
    const text = document.createElement('p');
    text.className = 'up-fact-text';
    text.textContent = fact.text;
    card.appendChild(text);

    const pin = fact.homepage_date ? String(fact.homepage_date).slice(0, 10) : '';
    const today = utcToday();
    const meta = document.createElement('p');
    meta.className = 'up-fact-date';
    meta.textContent = fact.created_at ? 'Published ' + new Date(fact.created_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Published';
    const pill = document.createElement('span');
    pill.className = 'up-pill' + (pin && pin >= today ? ' is-scheduled' : '');
    pill.textContent = pin === today ? 'On the homepage today' : pin > today ? 'On the homepage ' + niceDay(pin) : 'In the daily rotation';
    meta.appendChild(pill);
    card.appendChild(meta);

    // Homepage day: set, change or clear it.
    const panel = document.createElement('div');
    panel.className = 'up-pin-panel';
    panel.hidden = true;
    const label = document.createElement('span');
    label.className = 'up-label';
    label.textContent = 'Show it on the homepage on';
    const dateInput = document.createElement('input');
    dateInput.type = 'date';
    dateInput.className = 'up-select';
    dateInput.value = pin;
    dateInput.min = today;
    dateInput.setAttribute('aria-label', 'Day to show it on the homepage');
    const savePin = async (value, btn) => {
      btn.disabled = true;
      const { error } = await client.from('facts').update({ homepage_date: value || null }).eq('id', fact.id);
      if (error) {
        btn.disabled = false;
        factsStatus(/homepage_date/.test(error.message) ? 'Run supabase-schema-update-30.sql in Supabase first.' : 'Could not save: ' + error.message, true);
        return;
      }
      const published = await publishSite();
      factsStatus(published.ok
        ? (!value ? 'Back in the daily rotation.' : value === today ? 'On the homepage in about a minute.' : 'On the homepage on ' + niceDay(value) + '.')
        : 'Saved, but the site rebuild failed (' + published.error + ').', !published.ok);
      loadFactData();
    };
    const panelActions = document.createElement('div');
    panelActions.className = 'up-fact-actions';
    const saveDay = actionButton('Save day', 'gallery-action--primary', () => {
      if (dateInput.value) savePin(dateInput.value, saveDay); else dateInput.focus();
    });
    const todayBtn = actionButton('Today', '', () => savePin(today, todayBtn));
    panelActions.appendChild(saveDay);
    panelActions.appendChild(todayBtn);
    if (pin) {
      const clear = actionButton('Back to the daily rotation', 'gallery-action--wide', () => savePin('', clear));
      panelActions.appendChild(clear);
    }
    panel.appendChild(label);
    panel.appendChild(dateInput);
    panel.appendChild(panelActions);

    const actions = document.createElement('div');
    actions.className = 'up-fact-actions';
    const toX = actionButton('Post to X', 'gallery-action--primary gallery-action--wide', () => xFromFact({ text: fact.text, link: factLink(fact.text), kind: 'Did you know?' }));
    const dayBtn = actionButton('Homepage day\u2026', '', () => { panel.hidden = !panel.hidden; });
    const edit = actionButton('Edit', '', () => editFact(card, fact));
    const remove = actionButton('Delete', 'gallery-action--danger gallery-action--wide', async () => {
      if (!window.confirm('Delete this fact? It will come off the site.')) return;
      const { error } = await client.from('facts').delete().eq('id', fact.id);
      if (error) {
        factsStatus('Could not delete: ' + error.message, true);
        return;
      }
      card.remove();
      const published = await publishSite();
      factsStatus(published.ok ? 'Deleted. It will be gone from the site in about a minute.' : 'Deleted, but the site rebuild failed (' + published.error + ').', !published.ok);
      loadFactData();
    });
    [toX, dayBtn, edit, remove].forEach((b) => actions.appendChild(b));
    card.appendChild(actions);
    card.appendChild(panel);
    return card;
  }

  // Opens the X app's composer with the tweet. A Home Screen app can't
  // hand x.com links to the X app (they open in a Safari sheet), so on
  // iPhone this uses the app's own link, and falls back to the website
  // only if the app didn't open.
  function openInX(text) {
    const web = 'https://x.com/intent/post?text=' + encodeURIComponent(text);
    const go = window.__uploadNavigate || ((url) => { window.location.href = url; });
    if (!/iPhone|iPad|iPod/.test(navigator.userAgent)) {
      window.open(web, '_blank', 'noopener');
      return;
    }
    let left = false;
    const markLeft = () => { left = true; };
    window.addEventListener('blur', markLeft, { once: true });
    document.addEventListener('visibilitychange', markLeft, { once: true });
    go('twitter://post?message=' + encodeURIComponent(text));
    setTimeout(() => {
      window.removeEventListener('blur', markLeft);
      document.removeEventListener('visibilitychange', markLeft);
      if (!left && document.visibilityState === 'visible') go(web);
    }, 2000);
  }

  function copyText(text, btn) {
    const done = () => flash(btn, 'Copied');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(() => window.prompt('Copy this:', text));
    } else {
      window.prompt('Copy this:', text);
    }
  }

  function editFact(card, fact) {
    card.innerHTML = '';
    const area = document.createElement('textarea');
    area.className = 'up-fact-edit';
    area.value = fact.text;
    area.setAttribute('aria-label', 'Fact wording');
    const count = document.createElement('p');
    count.className = 'up-fact-count';
    area.addEventListener('input', () => tweetCount(area, count));
    const actions = document.createElement('div');
    actions.className = 'up-fact-actions';
    const saveBtn = actionButton('Save', 'gallery-action--primary', async () => {
      const newText = area.value.trim();
      if (!newText) return;
      saveBtn.disabled = true;
      const { error } = await client.from('facts').update({ text: newText }).eq('id', fact.id);
      if (error) {
        saveBtn.disabled = false;
        factsStatus('Could not save: ' + error.message, true);
        return;
      }
      await window.FactsKit.uploadFactCard(client, { id: fact.id, text: newText }); // new wording, new card
      const published = await publishSite();
      factsStatus(published.ok ? 'Saved. The site will update in about a minute.' : 'Saved, but the site rebuild failed (' + published.error + ').', !published.ok);
      loadFactData();
    });
    const cancel = actionButton('Cancel', '', () => card.replaceWith(publishedFactCard(fact)));
    actions.appendChild(saveBtn);
    actions.appendChild(cancel);
    card.appendChild(area);
    card.appendChild(count);
    card.appendChild(actions);
    tweetCount(area, count);
    area.focus();
  }

  // --- Apple Events: the same fields as the admin's Events tab ---

  let evList = [];
  let evEditingId = null;
  let evProducts = []; // { name, featured }
  let evImageUrl = '';
  let evUploading = false;

  function evStatus(id, text, isError) {
    const el = $(id);
    el.textContent = text || '';
    el.classList.toggle('up-status--error', !!isError);
  }

  function evDateText(ev) {
    if (!ev.event_date) return '';
    const d = new Date(String(ev.event_date).slice(0, 10) + 'T12:00:00Z');
    return isNaN(d) ? ev.event_date : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  }

  async function openEvents(message, isError) {
    show('events');
    evStatus('up-ev-list-status', message || '', isError);
    if (!evList.length) $('up-ev-count').textContent = 'Loading…';
    const { data, error } = await client.from('apple_events').select('*').order('event_date', { ascending: false });
    if (error) {
      $('up-ev-count').textContent = 'Could not load events: ' + error.message;
      return;
    }
    evList = (data || []).slice().sort((a, b) => String(b.event_date || '').localeCompare(String(a.event_date || '')));
    renderEvents();
  }

  function renderEvents() {
    const list = $('up-ev-list');
    list.innerHTML = '';
    $('up-ev-count').textContent = evList.length ? evList.length + (evList.length === 1 ? ' event' : ' events') + '. Tap one to edit it or post it to X.' : 'No events yet.';
    const now = Date.now();
    evList.forEach((ev) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'up-set';
      if (ev.image_url) {
        const img = document.createElement('img');
        img.alt = '';
        thumbImg(img, ev.image_url, 128);
        btn.appendChild(img);
      } else {
        const none = document.createElement('span');
        none.className = 'up-set-noimg';
        btn.appendChild(none);
      }
      const text = document.createElement('span');
      text.className = 'up-set-text';
      const title = document.createElement('span');
      title.className = 'up-set-title';
      title.textContent = ev.heading || 'Untitled event';
      const meta = document.createElement('span');
      meta.className = 'up-set-meta';
      const phase = window.FactsKit.eventPhase(ev, now);
      const phaseText = phase === 'upcoming' ? 'Coming up' : phase === 'live' ? 'Live now' : phase === 'recap' ? 'Just held' : 'Past';
      meta.textContent = [evDateText(ev), phaseText, ev.featured ? 'First on the homepage' : ''].filter(Boolean).join(' · ');
      text.appendChild(title);
      text.appendChild(meta);
      btn.appendChild(text);
      btn.addEventListener('click', () => openEventForm(ev));
      list.appendChild(btn);
    });
  }

  async function evLoadProductNames() {
    if (!allProducts.length) {
      const { data } = await client.from('products').select('*');
      allProducts = data || [];
    }
    const names = Array.from(new Set(allProducts.map((p) => p.name).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    const list = $('up-ev-product-options');
    list.innerHTML = '';
    names.forEach((n) => { const o = document.createElement('option'); o.value = n; list.appendChild(o); });
  }

  function evRenderArt() {
    $('up-ev-art').hidden = !evImageUrl;
    if (evImageUrl) $('up-ev-art-img').src = evImageUrl;
    $('up-ev-file-label').textContent = evImageUrl ? 'Change the artwork' : 'Choose the event artwork';
  }

  function evRenderProducts() {
    const box = $('up-ev-products');
    box.innerHTML = '';
    evProducts.forEach((p, i) => {
      const row = document.createElement('div');
      row.className = 'up-ev-prod';
      const star = document.createElement('button');
      star.type = 'button';
      star.className = 'up-ev-star';
      star.textContent = p.featured ? '★' : '☆';
      star.setAttribute('aria-pressed', p.featured ? 'true' : 'false');
      star.setAttribute('aria-label', 'Show ' + p.name + ' on the event card');
      star.addEventListener('click', () => { evProducts[i].featured = !evProducts[i].featured; evRenderProducts(); });
      // Typed straight into, so a misspelt name can be put right
      // without removing it and adding it again.
      const name = document.createElement('input');
      name.type = 'text';
      name.className = 'up-ev-prod-name';
      name.value = p.name;
      name.autocomplete = 'off';
      name.setAttribute('aria-label', 'Product name');
      name.addEventListener('input', () => { evProducts[i].name = name.value; });
      // Enter finishes the name rather than saving the whole event.
      name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'up-ev-remove';
      remove.textContent = '×';
      remove.setAttribute('aria-label', 'Remove ' + p.name);
      remove.addEventListener('click', () => { evProducts.splice(i, 1); evRenderProducts(); });
      row.appendChild(star);
      row.appendChild(name);
      row.appendChild(remove);
      box.appendChild(row);
    });
  }

  // What the typed time means in the UK, worked out the way the site does.
  function evTimeEcho() {
    const date = $('up-ev-date').value;
    const time = $('up-ev-time').value.trim();
    let text = '';
    if (date && !time) text = 'With no time, 10am PT is assumed.';
    else if (date && time) {
      const uk = window.FactsKit.eventUkTime({ event_date: date, event_time: time });
      const start = window.FactsKit.eventStartMs({ event_date: date, event_time: time });
      text = uk ? 'That’s ' + uk + '.' : isNaN(start) ? 'Couldn’t read that time. Try e.g. 10am PT or 6pm BST.' : '';
    }
    $('up-ev-time-echo').textContent = text;
  }
  const SUMMARY_HINT = 'Shown on the event page and in Google results. Select words, then tap B to make them bold.';
  function evSummaryCount() {
    const note = window.FactsKit.summaryLengthNote($('up-ev-summary'));
    $('up-ev-summary-count').textContent = note ? note + '. ' + SUMMARY_HINT : SUMMARY_HINT;
  }
  $('up-ev-summary').addEventListener('input', evSummaryCount);

  // The summary's formatting toolbar. Tapping a button mustn't take the
  // focus (and the selected words) away from the summary first.
  (function summaryToolbar() {
    const editor = $('up-ev-summary');
    const toolbar = document.querySelector('.up-rt-toolbar');
    if (!editor || !toolbar) return;
    try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (err) { /* older browsers */ }
    const inEditor = () => { const sel = window.getSelection(); return !!(sel && sel.rangeCount && editor.contains(sel.anchorNode)); };
    const placeCaretAtEnd = () => {
      const range = document.createRange();
      range.selectNodeContents(editor);
      range.collapse(false);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    };
    // What was typed as a link's address, as a full web address:
    // "https://" is added when it was left off, and "/products/…" becomes
    // this site's own page. Empty when it isn't an address at all.
    function linkAddress(raw) {
      let url = String(raw || '').trim();
      if (!url || /\s/.test(url)) return '';
      if (url.charAt(0) === '/') url = window.location.origin + url;
      else if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
      try {
        const parsed = new URL(url);
        return /^https?:$/.test(parsed.protocol) && parsed.hostname.indexOf('.') > 0 ? parsed.href : '';
      } catch (err) { return ''; }
    }
    // Turns the highlighted words into a link (range is where the
    // highlight was when Link was tapped); with nothing highlighted, the
    // address itself goes in as the link's words. Words already inside a
    // link have that link's address changed instead.
    function insertLink(url, range) {
      const sel = window.getSelection();
      const linkAt = (node) => {
        for (let n = node; n && n !== editor; n = n.parentNode) if (n.nodeType === 1 && n.tagName === 'A') return n;
        return null;
      };
      const caretAfter = (a) => {
        const after = document.createRange();
        after.setStartAfter(a);
        after.collapse(true);
        sel.removeAllRanges();
        sel.addRange(after);
      };
      if (range && !editor.contains(range.commonAncestorContainer)) range = null;
      const existing = range ? linkAt(range.startContainer) || linkAt(range.endContainer) : null;
      editor.focus();
      if (existing) { existing.setAttribute('href', url); caretAfter(existing); return; }
      if (range && !range.collapsed) {
        // Put the highlight back (typing the address moved it), let the
        // browser make the link, and build it by hand if that did nothing.
        sel.removeAllRanges();
        sel.addRange(range);
        const before = editor.querySelectorAll('a[href]').length;
        try { document.execCommand('createLink', false, url); } catch (err) { /* built by hand below */ }
        if (editor.querySelectorAll('a[href]').length > before) return;
        const made = document.createElement('a');
        made.href = url;
        made.appendChild(range.extractContents());
        made.querySelectorAll('a').forEach((inner) => inner.replaceWith.apply(inner, Array.from(inner.childNodes)));
        range.insertNode(made);
        caretAfter(made);
        return;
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
      caretAfter(a);
    }
    // Link opens a small bar under the toolbar to paste the address into.
    // (It used to ask in the browser's own pop-up box, which can be
    // switched off for a page and doesn't always appear in an app saved to
    // the Home Screen, leaving the button doing nothing.)
    function askForLink() {
      const wasOpen = toolbar.nextElementSibling && toolbar.nextElementSibling.classList.contains('up-rt-linkbar') ? toolbar.nextElementSibling : null;
      if (wasOpen) { wasOpen.remove(); return; }
      const sel = window.getSelection();
      const range = inEditor() ? sel.getRangeAt(0).cloneRange() : null;
      const words = range && !range.collapsed ? range.toString().replace(/\s+/g, ' ').trim() : '';
      const bar = document.createElement('div');
      bar.className = 'up-rt-linkbar';
      bar.innerHTML = '<input type="text" inputmode="url" placeholder="Paste the link address (https://…)" aria-label="Link address" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done">' +
        '<div class="up-rt-linkbar-buttons"><button type="button" class="up-rt-linkbar-add">Add link</button><button type="button" class="up-rt-linkbar-cancel">Cancel</button></div>' +
        '<p class="up-rt-linkbar-note"></p>';
      const input = bar.querySelector('input');
      const note = bar.querySelector('.up-rt-linkbar-note');
      note.textContent = words
        ? 'Linking the words: \u201c' + (words.length > 60 ? words.slice(0, 58).trim() + '\u2026' : words) + '\u201d'
        : 'No words are selected, so the address itself will be shown as the link. To link some words, select them first, then tap Link.';
      const close = () => bar.remove();
      const add = () => {
        const url = linkAddress(input.value);
        if (!url) {
          note.textContent = 'That doesn\u2019t look like a web address. Paste the full address, starting https://';
          note.classList.add('up-rt-linkbar-note--error');
          input.focus();
          return;
        }
        close();
        insertLink(url, range);
        evSummaryCount();
        markButtons();
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      };
      bar.querySelector('.up-rt-linkbar-add').addEventListener('click', add);
      bar.querySelector('.up-rt-linkbar-cancel').addEventListener('click', close);
      input.addEventListener('keydown', (e) => {
        // Enter (Done on a phone) adds the link rather than saving the event.
        if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); add(); }
        else if (e.key === 'Escape') { e.preventDefault(); close(); }
      });
      toolbar.insertAdjacentElement('afterend', bar);
      input.focus();
    }
    function markButtons() {
      toolbar.querySelectorAll('[data-cmd="bold"], [data-cmd="italic"], [data-cmd="underline"]').forEach((btn) => {
        let on = false;
        try { on = inEditor() && document.queryCommandState(btn.getAttribute('data-cmd')); } catch (err) { on = false; }
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    toolbar.querySelectorAll('button').forEach((btn) => {
      ['pointerdown', 'mousedown'].forEach((type) => btn.addEventListener(type, (e) => e.preventDefault()));
      btn.addEventListener('click', () => {
        const cmd = btn.getAttribute('data-cmd');
        if (cmd === 'clear') {
          if (!editor.textContent.trim() || !window.confirm('Remove all formatting from the summary? The words stay.')) return;
          editor.innerHTML = window.FactsKit.summaryToEditorHtml(editor.innerText.replace(/\n{2,}/g, '\n'));
        } else {
          // The link button opens its own small bar (askForLink below)
          // and finishes there once an address has been given.
          if (cmd === 'link') { askForLink(); return; }
          editor.focus();
          if (!inEditor()) placeCaretAtEnd();
          document.execCommand(cmd);
        }
        evSummaryCount();
        markButtons();
        editor.dispatchEvent(new Event('input', { bubbles: true }));
      });
    });
    document.addEventListener('selectionchange', markButtons);
    // Pasted text comes in plain, so it takes the site's own style.
    editor.addEventListener('paste', (e) => {
      const text = e.clipboardData && e.clipboardData.getData('text/plain');
      if (text == null) return;
      e.preventDefault();
      document.execCommand('insertText', false, text);
    });
  })();

  $('up-ev-date').addEventListener('input', evTimeEcho);
  $('up-ev-time').addEventListener('input', evTimeEcho);

  function openEventForm(ev) {
    evEditingId = ev ? ev.id : null;
    $('up-ev-form-title').textContent = ev ? 'Edit event' : 'Add an event';
    $('up-ev-heading').value = ev ? ev.heading || '' : '';
    $('up-ev-date').value = ev && ev.event_date ? String(ev.event_date).slice(0, 10) : '';
    $('up-ev-time').value = ev ? ev.event_time || '' : '';
    $('up-ev-url').value = ev ? ev.event_url || '' : '';
    $('up-ev-summary').innerHTML = window.FactsKit.summaryToEditorHtml(ev ? ev.summary : '');
    evSummaryCount();
    $('up-ev-featured').checked = !!(ev && ev.featured);
    evImageUrl = ev ? ev.image_url || '' : '';
    evProducts = ev ? (ev.announced_products || []).map((p) => (typeof p === 'string' ? { name: p, featured: false } : { name: p.name, featured: !!p.featured })) : [];
    $('up-ev-new-product').value = '';
    $('up-ev-more').hidden = !ev;
    evStatus('up-ev-status', '');
    $('up-ev-art-note').classList.remove('up-hint--error');
    evRenderArt();
    evRenderProducts();
    evTimeEcho();
    show('event');
    evLoadProductNames();
  }

  // A "Still needed" note goes as soon as the form is being filled in.
  ['input', 'change'].forEach((type) => $('up-ev-form').addEventListener(type, () => {
    if (/^Still needed/.test($('up-ev-status').textContent)) evStatus('up-ev-status', '');
  }));

  $('up-ev-new').addEventListener('click', () => openEventForm(null));
  $('up-ev-back').addEventListener('click', () => openEvents());

  function evAddProduct() {
    const input = $('up-ev-new-product');
    const value = input.value.trim();
    if (!value) return;
    if (!evProducts.some((p) => p.name.trim().toLowerCase() === value.toLowerCase())) evProducts.push({ name: value, featured: false });
    input.value = '';
    evRenderProducts();
  }
  $('up-ev-add-product').addEventListener('click', evAddProduct);
  $('up-ev-new-product').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); evAddProduct(); }
  });

  // PNG artwork keeps its transparency; anything else is resized and
  // re-saved like the gallery photos, which also drops location data.
  $('up-ev-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const note = $('up-ev-art-note');
    evUploading = true;
    $('up-ev-file-label').textContent = 'Uploading…';
    note.classList.remove('up-hint--error');
    try {
      let blob = file;
      let ext = 'png';
      if (!(file.type === 'image/png' && file.size <= 8 * 1024 * 1024)) { blob = await prepareImage(file); ext = 'jpg'; }
      const path = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-event.' + ext;
      const { error } = await client.storage.from('product-images').upload(path, blob, { contentType: ext === 'png' ? 'image/png' : 'image/jpeg' });
      if (error) throw error;
      evImageUrl = client.storage.from('product-images').getPublicUrl(path).data.publicUrl;
      note.textContent = 'Artwork uploaded.';
    } catch (err) {
      note.textContent = 'Upload failed: ' + (err.message || err) + '. Try again.';
      note.classList.add('up-hint--error');
    }
    evUploading = false;
    evRenderArt();
  });

  $('up-ev-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (evUploading) { evStatus('up-ev-status', 'Wait for the artwork to finish uploading.', true); return; }
    const pending = $('up-ev-new-product').value.trim();
    if (pending) evAddProduct();
    const payload = {
      heading: $('up-ev-heading').value.trim(),
      image_url: evImageUrl || null,
      event_date: $('up-ev-date').value || null,
      event_time: $('up-ev-time').value.trim() || null,
      event_url: $('up-ev-url').value.trim() || null,
      featured: $('up-ev-featured').checked,
      // A name cleared out while editing counts as removed.
      announced_products: evProducts.map((p) => ({ ...p, name: p.name.trim() })).filter((p) => p.name),
    };
    // Sent when there is one, or once the column exists, so saving still
    // works before supabase-schema-update-31.sql has been run.
    const summaryText = window.FactsKit.summaryFromEditor($('up-ev-summary'));
    const editingEvent = evEditingId ? evList.find((x) => x.id === evEditingId) : null;
    if (summaryText || (editingEvent && 'summary' in editingEvent)) payload.summary = summaryText || null;
    const missing = [!payload.image_url && 'the artwork', !payload.heading && 'a title', !payload.event_date && 'the date'].filter(Boolean);
    if (missing.length) {
      evStatus('up-ev-status', 'Still needed: ' + missing.join(', ') + '.', true);
      return;
    }
    const btn = $('up-ev-save');
    btn.disabled = true;
    evStatus('up-ev-status', 'Saving…');
    try {
      const result = evEditingId
        ? await client.from('apple_events').update(payload).eq('id', evEditingId)
        : await client.from('apple_events').insert(payload).select();
      if (result.error) throw result.error;
      if (!evEditingId) {
        const row = Array.isArray(result.data) ? result.data[0] : result.data;
        evEditingId = row && row.id ? row.id : null;
      }
      // Only one event can go first on the homepage.
      if (payload.featured) {
        const others = evList.filter((ev) => ev.featured && ev.id !== evEditingId);
        for (const other of others) {
          const clear = await client.from('apple_events').update({ featured: false }).eq('id', other.id);
          if (clear.error) console.error('Could not un-feature an event:', clear.error);
        }
      }
      const { data } = await client.from('apple_events').select('*').order('event_date', { ascending: false });
      evList = (data || []).slice().sort((a, b) => String(b.event_date || '').localeCompare(String(a.event_date || '')));
      $('up-ev-form-title').textContent = 'Edit event';
      $('up-ev-more').hidden = !evEditingId;
      evStatus('up-ev-status', 'Saved. Publishing…');
      const published = await publishSite();
      evStatus('up-ev-status', published.ok
        ? 'Saved and published. The homepage and event page update in a minute or two. Tap Post to X below to promote it.'
        : 'Saved, but publishing didn’t start (' + published.error + '). It will go live with the next publish or overnight.', !published.ok);
    } catch (err) {
      evStatus('up-ev-status', /summary/.test(err.message || '')
        ? 'Could not save the summary yet: the database needs supabase-schema-update-31.sql running first. Clear the summary to save the rest.'
        : 'Could not save: ' + (err.message || err), true);
    }
    btn.disabled = false;
  });

  $('up-ev-delete').addEventListener('click', async () => {
    if (!evEditingId || !window.confirm('Delete this event? This cannot be undone.')) return;
    const { error } = await client.from('apple_events').delete().eq('id', evEditingId);
    if (error) { evStatus('up-ev-status', 'Could not delete: ' + error.message, true); return; }
    evEditingId = null;
    evList = [];
    const published = await publishSite();
    openEvents(published.ok ? 'Deleted. The site updates in a minute or two.' : 'Deleted, but publishing didn’t start (' + published.error + ').', !published.ok);
  });

  // A ready-made post with the event's own card, back to the event after.
  $('up-ev-x').addEventListener('click', () => {
    const saved = evList.find((x) => x.id === evEditingId);
    if (!saved) return;
    // What's on screen, saved or not: products just added go in the post.
    const pending = $('up-ev-new-product').value.trim();
    const named = evProducts.map((p) => ({ ...p, name: p.name.trim() })).filter((p) => p.name);
    const products = pending && !named.some((p) => p.name.toLowerCase() === pending.toLowerCase())
      ? named.concat([{ name: pending, featured: false }])
      : named;
    const ev = Object.assign({}, saved, {
      heading: $('up-ev-heading').value.trim() || saved.heading,
      image_url: evImageUrl || saved.image_url,
      event_date: $('up-ev-date').value || saved.event_date,
      event_time: $('up-ev-time').value.trim() || null,
      event_url: $('up-ev-url').value.trim() || null,
      announced_products: products,
      summary: window.FactsKit.summaryFromEditor($('up-ev-summary')) || null,
    });
    xFromIdea(window.FactsKit.eventPostIdea(ev, { origin: window.location.origin }), () => show('event'), 'Event');
  });


  start();
})();

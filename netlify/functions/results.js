// The admin's Results page: how the site did on Google in one week
// (Monday to Sunday) against the week before, what was added to it, and
// two or three things worth doing next.
//
// The site owner only (Authorization: Bearer ..., the admin's login):
//   { action: "report", week: "2026-12-14" }  the page; week is its Monday,
//                                             left out for the last full one
//   { action: "connect", key: {...} }         save the Google key file
//   { action: "proof" }                       the DNS record that lets it in
//   { action: "prove" }                       the record is there: ask Google
//   { action: "disconnect" }                  forget it
//   { action: "index", since, peek }          the pages Google doesn't list.
//                                             Asks Google about the next few not
//                                             looked at since then (a week ago
//                                             if left out); peek: asks nothing,
//                                             only says what is known
// The Monday email's scheduled task, with its own key in an x-results-token
// header (only the key's SHA-256 is kept here), "index" and this, nothing else:
//   { action: "email" }                       last week as a ready message, and
//                                             the page for its PDF
//
// Google's figures come from Search Console, read afresh each time (it
// keeps 16 months, so nothing is stored here). They are read as a Google
// "service account", a login of its own. Search Console refuses to add new
// ones as users ("email not found", a fault of Google's since April 2026),
// so this one proves the domain is its own instead: Google gives it a line
// to put in the domain's DNS (a TXT record), and then lets it in as an
// owner. That proof is the only thing done with more than view-only
// permission. If adding a user works again, that lets it in just as well.
// The key is kept encrypted in x_secrets and never goes back to the browser.
// GOOGLE_SERVICE_ACCOUNT in Netlify (the file's text) is used instead if
// set; it is long, though, and Netlify allows a function's settings 4 KB
// in all.

const crypto = require('crypto');
const dns = require('dns').promises;
const { ownerCheck } = require('../lib/owner');
const { weeklyEmail } = require('../lib/results-email');
const { resultsPage } = require('../lib/results-pdf');
const { seal, unseal } = require('../lib/vault')('results-secret');

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const DOMAIN = 'applesunset.com';
const SECRET_ID = 'google-search-console';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const API = 'https://searchconsole.googleapis.com/webmasters/v3/sites';
const VERIFY_API = 'https://www.googleapis.com/siteVerification/v1';
const SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';
// Only for proving the domain (prove below).
const PROOF_SCOPE = 'https://www.googleapis.com/auth/siteverification.verify_only https://www.googleapis.com/auth/webmasters';
const WEEKS = 13;
const EMAIL_TOKEN_SHA256 = '3ff225e24c6e93f202d0aec5b14e61742da3a630aa025934ee8ea7251b65bc06';

const reply = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });
const oneLine = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const slugify = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

async function rest(path, opts) {
  const o = opts || {};
  const res = await fetch(SUPABASE_URL + '/rest/v1/' + path, {
    method: o.method || 'GET',
    headers: Object.assign({ apikey: SERVICE_KEY, Authorization: 'Bearer ' + SERVICE_KEY, 'Content-Type': 'application/json' }, o.headers || {}),
    body: o.body ? JSON.stringify(o.body) : undefined,
  });
  if (!res.ok) throw new Error('Supabase ' + (o.method || 'GET') + ' ' + path.split('?')[0] + ' answered ' + res.status);
  const text = res.status === 204 ? '' : await res.text();
  return text ? JSON.parse(text) : null;
}

// --- Days, as YYYY-MM-DD. ---------------------------------------------------

const DAY = 86400000;
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
const mondayOf = (day) => addDays(day, -((new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7));
const londonDay = (now) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
// The Monday of the last week that is over.
const lastWeek = (now) => addDays(mondayOf(londonDay(now)), -7);
function weekAsked(value, now) {
  const last = lastWeek(now);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) || Number.isNaN(Date.parse(value + 'T00:00:00Z'))) return last;
  const monday = mondayOf(value);
  return monday > last ? last : monday;
}

// --- Google. ----------------------------------------------------------------

// A mistake with Google that the owner can put right: said on the page.
const googleError = (message, code) => Object.assign(new Error(message), { google: code || 'error' });

// The two things needed from the key file, or a plain reason it won't do.
function keyOf(value) {
  let k = value;
  if (typeof k === 'string') { try { k = JSON.parse(k); } catch (e) { k = null; } }
  if (!k || typeof k !== 'object') return { error: 'That isn\u2019t the key file. It is the .json file Google downloads when you create a key.' };
  if (k.installed || k.web) return { error: 'That file is for a different kind of Google login. Create a key for a service account instead (step 2).' };
  const email = oneLine(k.client_email, 200);
  const key = String(k.private_key || '');
  if (k.type !== 'service_account' || !/^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/i.test(email) || !/BEGIN PRIVATE KEY/.test(key)) return { error: 'That file isn\u2019t a service account key. It is the .json file from step 2.' };
  try { crypto.createPrivateKey(key); } catch (e) { return { error: 'The key in that file is damaged. Create a new one and choose that file.' }; }
  return { email, key };
}

async function savedKey() {
  if (process.env.GOOGLE_SERVICE_ACCOUNT) {
    const k = keyOf(process.env.GOOGLE_SERVICE_ACCOUNT);
    return k.error ? null : k;
  }
  const rows = await rest('x_secrets?select=value&id=eq.' + SECRET_ID);
  const saved = rows && rows[0] ? unseal(rows[0].value) : null;
  return saved && saved.email && saved.key ? saved : null;
}

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function signedClaim(k, now, scope) {
  const t = Math.floor(now / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: k.email, scope: scope || SCOPE, aud: TOKEN_URL, iat: t - 30, exp: t + 3000 });
  return head + '.' + crypto.sign('RSA-SHA256', Buffer.from(head), k.key).toString('base64url');
}

async function accessToken(k, scope) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: signedClaim(k, Date.now(), scope) }).toString(),
  });
  const body = await res.json().catch(() => ({}));
  if (res.ok && body.access_token) return body.access_token;
  if (res.status === 400 || res.status === 401) throw googleError('Google no longer accepts this key. Create a new one (step 2) and choose its file.', 'key');
  throw googleError('Google\u2019s sign-in answered ' + res.status + '. Try again in a minute.');
}

async function google(token, path, body, method) {
  const res = await fetch(/^https:/.test(path) ? path : API + path, {
    method: method || (body ? 'POST' : 'GET'),
    headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'Content-Type': 'application/json' } : {}),
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  const said = oneLine(data && data.error && data.error.message, 220);
  if (res.status === 403 && /has not been used|is disabled|not enabled/i.test(said)) throw googleError('The ' + (/site.?verification/i.test(said) ? 'Site Verification' : 'Search Console') + ' API is switched off in your Google project. Switch it on (step 1), wait a minute and try again.', 'api');
  if (res.status === 429) throw googleError('Google\u2019s limit is used up for the moment. Try again in a few minutes.');
  throw googleError('Google answered ' + res.status + (said ? ': ' + said : '') + '.');
}

// The site as Search Console names it: the whole domain if it has that,
// else the https address.
function pickSite(entries) {
  const mine = (entries || []).filter((s) => s && s.permissionLevel !== 'SITE_UNVERIFIED_USER' && s.permissionLevel !== 'siteUnverifiedUser').map((s) => String(s.siteUrl || ''));
  return ['sc-domain:' + DOMAIN, 'https://' + DOMAIN + '/', 'https://www.' + DOMAIN + '/', 'http://' + DOMAIN + '/'].find((u) => mine.includes(u)) || '';
}

// --- The figures. -----------------------------------------------------------

// Rows with the same key put together: clicks and showings add up, the
// place is averaged by showings.
function gather(rows, keyFor) {
  const out = new Map();
  (rows || []).forEach((r) => {
    const key = keyFor(r.keys || []);
    if (!key) return;
    const at = out.get(key) || { key, clicks: 0, shown: 0, places: 0 };
    at.clicks += r.clicks || 0;
    at.shown += r.impressions || 0;
    at.places += (r.position || 0) * (r.impressions || 0);
    out.set(key, at);
  });
  return out;
}
const placeOf = (r) => (r && r.shown ? r.places / r.shown : null);
const rate = (r) => (r && r.shown ? r.clicks / r.shown : 0);

// A page's own path: no "#part" or "?query", always with its last slash.
function pathOf(url) {
  try {
    const u = new URL(url);
    if (u.hostname.replace(/^www\./, '') !== DOMAIN) return '';
    let p = u.pathname;
    if (!/\/$|\.[a-z0-9]+$/i.test(p)) p += '/';
    return p;
  } catch (e) { return ''; }
}

// This week's rows with the week before's beside them.
function compared(now, before) {
  const keys = new Set([...now.keys(), ...before.keys()]);
  return [...keys].map((key) => {
    const a = now.get(key); const b = before.get(key);
    return { key, clicks: a ? a.clicks : 0, shown: a ? a.shown : 0, place: placeOf(a), was: b ? b.clicks : 0, wasShown: b ? b.shown : 0, wasPlace: placeOf(b) };
  });
}

// About how often the result in each place gets clicked. Only used to
// put chances in order and to spot a title that does far worse.
const USUAL = [0, 0.27, 0.15, 0.1, 0.07, 0.05, 0.04, 0.03, 0.025, 0.02, 0.018];
const usualRate = (place) => (place >= 10.5 ? 0.008 : USUAL[Math.max(1, Math.round(place))]);
const isOwnName = (q) => /apple\s*sunset/i.test(q);

// Searches that already show the site, but too far down to be clicked.
function easyWins(rows, min) {
  const byQuery = new Map();
  (rows || []).forEach((r) => {
    const [query, url] = r.keys || [];
    const path = pathOf(url);
    if (!query || !path || isOwnName(query)) return;
    const list = byQuery.get(query) || [];
    list.push({ path, clicks: r.clicks || 0, shown: r.impressions || 0, place: r.position || 0 });
    byQuery.set(query, list);
  });
  return [...byQuery.entries()].map(([query, list]) => {
    // Its best-shown page speaks for the search.
    const page = list.sort((a, b) => b.shown - a.shown)[0];
    return { query, path: page.path, shown: page.shown, clicks: page.clicks, place: page.place, worth: page.shown * Math.max(0, usualRate(3) - (page.shown ? page.clicks / page.shown : 0)) };
  }).filter((w) => w.shown >= min && w.place >= 4.5 && w.place <= 20.5 && w.worth > 0)
    .sort((a, b) => b.worth - a.worth);
}

const plural = (n, one, many) => n.toLocaleString('en-GB') + ' ' + (n === 1 ? one : (many || one + 's'));

// Is the search already answered on its page? The words are compared as
// plain ones: no capitals, accents or brackets, and "gen" is "generation".
const plainWords = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\bgen\b/g, 'generation').split(/[^a-z0-9]+/).filter(Boolean);
// True when one title, heading or sentence of the page holds every word.
function saysIt(html, query) {
  const title = (/<title>([\s\S]*?)<\/title>/i.exec(html) || [])[1] || '';
  const main = (/<main\b[\s\S]*?<\/main>/i.exec(html) || [])[0] || '';
  const text = main.replace(/<(script|style|svg)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<\/?(p|h[1-6]|li|td|th|tr|div|section|article|dt|dd|br|ul|ol|table|nav|a class="gallery-strip-item")\b[^>]*>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&(nbsp|#160);/g, ' ').replace(/&#?\w+;/g, ' ');
  const wanted = [...new Set(plainWords(query))];
  return wanted.length > 0 && [title].concat(text.split(/\n|[.!?](?=\s)/)).some((bit) => { const has = new Set(plainWords(bit)); return wanted.every((w) => has.has(w)); });
}
// Which of these searches their pages already answer, read from the live
// site. A page that can't be read counts as not done.
const CHECKED = 40;
async function answered(wins) {
  const pages = new Map();
  await Promise.all([...new Set(wins.map((w) => w.path))].map(async (path) => {
    try {
      const res = await fetch('https://' + DOMAIN + path, { signal: AbortSignal.timeout(4000) });
      if (res.ok) pages.set(path, await res.text());
    } catch (e) { /* not read: still suggested */ }
  }));
  return new Set(wins.filter((w) => pages.has(w.path) && saysIt(pages.get(w.path), w.query)).map((w) => w.query));
}

// Two or three things to do, the likeliest to help first, each about a
// different page. "act" is the button: edit the product, or write a post.
function suggestions({ wins, pages, monthPages, nameOf, settling }) {
  const out = []; const used = new Set();
  const add = (path, s) => { if (out.length < 3 && !used.has(path)) { used.add(path); out.push(Object.assign({ path }, s)); } };
  const productAct = (path) => { const m = /^\/products\/([^/]+)\/$/.exec(path); return m ? { kind: 'edit', slug: m[1] } : { kind: 'open' }; };

  // While Google is still adding a week's last days, every page looks down.
  const fall = settling ? null : pages.filter((p) => p.was - p.clicks >= 5 && p.clicks <= p.was * 0.7).sort((a, b) => (b.was - b.clicks) - (a.was - a.clicks))[0];
  const rise = pages.filter((p) => p.clicks - p.was >= 5 && p.clicks >= p.was * 1.3 && p.key !== '/').sort((a, b) => (b.clicks - b.was) - (a.clicks - a.was))[0];
  const dull = monthPages.filter((p) => p.shown >= 200 && p.place <= 8.5 && rate({ clicks: p.clicks, shown: p.shown }) < usualRate(p.place) * 0.4)
    .sort((a, b) => b.shown * usualRate(b.place) - a.shown * usualRate(a.place))[0];
  const winText = (w) => 'Google showed ' + nameOf(w.path) + ' for this ' + plural(w.shown, 'time') + ' in 4 weeks, but around place ' + Math.round(w.place) + '. Work those exact words into the page\u2019s text to help it climb.';

  if (wins[0]) add(wins[0].path, { title: 'Help \u201c' + wins[0].query + '\u201d climb', text: winText(wins[0]), act: productAct(wins[0].path) });
  if (rise) add(rise.key, { title: 'Post about ' + nameOf(rise.key), text: 'People are looking for it: ' + plural(rise.clicks, 'click') + ', up from ' + rise.was.toLocaleString('en-GB') + ' the week before.', act: { kind: 'post', topic: nameOf(rise.key) } });
  if (fall) add(fall.key, { title: 'Check ' + nameOf(fall.key) + ' is up to date', text: 'Its clicks fell from ' + fall.was.toLocaleString('en-GB') + ' to ' + fall.clicks.toLocaleString('en-GB') + '.', act: productAct(fall.key) });
  if (dull) add(dull.key, { title: 'Give ' + nameOf(dull.key) + ' a stronger title', text: 'It was shown ' + plural(dull.shown, 'time') + ' in 4 weeks, around place ' + Math.round(dull.place) + ', and clicked ' + plural(dull.clicks, 'time') + '. Ask Claude for a title that says more.', act: { kind: 'open' } });
  wins.slice(1, 6).forEach((w) => add(w.path, { title: 'Help \u201c' + w.query + '\u201d climb', text: winText(w), act: productAct(w.path) }));
  return out;
}

function nameFinder(products) {
  const bySlug = new Map(); const families = new Map();
  (products || []).forEach((p) => { bySlug.set(p.slug, p.name); if (p.category) families.set(slugify(p.category), p.category); });
  const known = { '/': 'Home page', '/products/': 'All products', '/next-expected/': 'Next expected', '/categories/': 'Next expected (old address)', '/gallery/': 'Gallery', '/events/': 'Apple Events', '/earnings/': 'Earnings', '/facts/': 'Facts', '/about/': 'About' };
  return (path) => {
    if (known[path]) return known[path];
    const parts = path.split('/').filter(Boolean);
    const last = parts[parts.length - 1] || '';
    if (parts[0] === 'products' && bySlug.has(last)) return bySlug.get(last);
    if (parts[0] === 'categories' && families.has(last)) return families.get(last) + ' family';
    const words = last.replace(/\.[a-z]+$/, '').replace(/-/g, ' ');
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : path;
  };
}

// A busier site needs more showings before a search is worth a line.
function winsOf(rows) {
  const shown = (rows || []).reduce((n, r) => n + (pathOf((r.keys || [])[1]) ? r.impressions || 0 : 0), 0);
  // Only as many as have their pages read, so none is suggested unread.
  return easyWins(rows, Math.max(10, Math.min(100, Math.round(shown / 1000)))).slice(0, CHECKED);
}

// Everything Google's part of the page shows, from its raw answers.
function shape({ week, days, queries, queriesBefore, pages, pagesBefore, month, products, done }) {
  const nameOf = nameFinder(products);
  const round = (r) => ({ clicks: r.clicks, shown: r.shown, place: placeOf(r) });
  const perWeek = gather(days.rows, ([day]) => mondayOf(day));
  const empty = { clicks: 0, shown: 0, places: 0 };
  const weeks = [];
  for (let i = WEEKS - 1; i >= 0; i--) { const start = addDays(week, -7 * i); weeks.push(Object.assign({ start }, round(perWeek.get(start) || empty))); }

  const byPath = ([url]) => pathOf(url);
  const q = compared(gather(queries.rows, ([s]) => s), gather(queriesBefore.rows, ([s]) => s));
  const p = compared(gather(pages.rows, byPath), gather(pagesBefore.rows, byPath));
  const most = (a, b) => b.clicks - a.clicks || b.shown - a.shown;
  const monthPages = [...gather(month.rows, ([, url]) => pathOf(url)).values()].map((r) => ({ key: r.key, clicks: r.clicks, shown: r.shown, place: placeOf(r) }));
  const wins = winsOf(month.rows);
  const isDone = (w) => !!done && done.has(w.query);
  const named = (r) => Object.assign({}, r, { name: nameOf(r.key) });
  const moved = p.filter((r) => Math.abs(r.clicks - r.was) >= 2);
  const incomplete = days.metadata && (days.metadata.firstIncompleteDate || days.metadata.first_incomplete_date);
  const settling = incomplete && incomplete <= addDays(week, 6) ? incomplete : null;
  return {
    weeks,
    settling,
    searches: q.filter((r) => r.shown).sort(most).slice(0, 10),
    pages: p.filter((r) => r.shown).sort(most).slice(0, 10).map(named),
    up: moved.filter((r) => r.clicks > r.was).sort((a, b) => (b.clicks - b.was) - (a.clicks - a.was)).slice(0, 5).map(named),
    down: moved.filter((r) => r.clicks < r.was).sort((a, b) => (a.clicks - a.was) - (b.clicks - b.was)).slice(0, 5).map(named),
    wins: wins.slice(0, 8).map((w) => ({ query: w.query, path: w.path, name: nameOf(w.path), shown: w.shown, clicks: w.clicks, place: w.place })),
    todo: suggestions({ wins: wins.filter((w) => !isDone(w)), pages: p, monthPages, nameOf, settling }),
    // Their pages say it already: nothing to do but wait.
    waiting: wins.filter(isDone).slice(0, 3).map((w) => ({ query: w.query, path: w.path, name: nameOf(w.path), place: w.place })),
  };
}

// The week's finished days, and the same days a week earlier.
function finishedDays(days, week) {
  const incomplete = days.metadata && (days.metadata.firstIncompleteDate || days.metadata.first_incomplete_date);
  const to = incomplete && incomplete <= addDays(week, 6) ? addDays(incomplete, -1) : addDays(week, 6);
  if (to < week) return null;
  const sum = (from, end) => (days.rows || []).filter((r) => r.keys[0] >= from && r.keys[0] <= end).reduce((t, r) => ({ clicks: t.clicks + (r.clicks || 0), shown: t.shown + (r.impressions || 0), places: t.places + (r.position || 0) * (r.impressions || 0) }), { clicks: 0, shown: 0, places: 0 });
  const part = (from, end) => { const t = sum(from, end); return { clicks: t.clicks, shown: t.shown, place: placeOf(t) }; };
  return { to, now: part(week, to), was: part(addDays(week, -7), addDays(to, -7)) };
}

// finishedOnly (the email): leaves out days Google is still counting, on
// both sides, so a Monday doesn't always look like a fall.
async function googleReport(k, week, products, finishedOnly) {
  const token = await accessToken(k);
  const site = pickSite((await google(token, '')).siteEntry);
  if (!site) throw googleError('The key works. One step left: step 3.', 'user');
  const ask = (startDate, endDate, dimensions, rowLimit) => google(token, '/' + encodeURIComponent(site) + '/searchAnalytics/query', { startDate, endDate, dimensions, rowLimit, type: 'web', dataState: 'all' });
  const askDays = ask(addDays(week, -7 * (WEEKS - 1)), addDays(week, 6), ['date'], 1000);
  const total = finishedOnly ? finishedDays(await askDays, week) : null;
  if (finishedOnly && !total) throw googleError('Google hasn\u2019t finished counting any of that week yet.');
  const end = total ? total.to : addDays(week, 6); const before = addDays(week, -7); const beforeEnd = addDays(end, -7);
  const [days, queries, queriesBefore, pages, pagesBefore, month] = await Promise.all([
    askDays,
    ask(week, end, ['query'], 5000), ask(before, beforeEnd, ['query'], 5000),
    ask(week, end, ['page'], 5000), ask(before, beforeEnd, ['page'], 5000),
    ask(addDays(week, -21), end, ['query', 'page'], 10000),
  ]);
  const done = await answered(winsOf(month.rows));
  // With only finished days in the lists, nothing in them is still settling.
  return Object.assign(shape({ week, days: total ? { rows: days.rows } : days, queries, queriesBefore, pages, pagesBefore, month, products, done }), { total });
}

// --- Which pages Google lists. ----------------------------------------------
//
// Google has no list of these to read, but answers for one page at a time
// (2,000 a day, 600 a minute). The answers are kept in google_index, so the
// page can show them at once and a check can carry on where it stopped.

const INSPECT_API = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';
const AT_ONCE = 15; // as many as one request can ask about in good time

function whyMissing(state, canonical, path) {
  if (/duplicate|alternat/i.test(state) || (canonical && pathOf(canonical) !== path)) return 'copy';
  if (/^crawled/i.test(state)) return 'read';
  if (/^discovered/i.test(state)) return 'known';
  if (/unknown/i.test(state)) return 'unknown';
  return 'other';
}

async function sitemapPaths() {
  const res = await fetch('https://' + DOMAIN + '/sitemap.xml', { signal: AbortSignal.timeout(4000) });
  if (!res.ok) throw new Error('the sitemap answered ' + res.status);
  return [...new Set([...(await res.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => pathOf(m[1].replace(/&amp;/g, '&'))).filter(Boolean))];
}

async function inspect(token, site, path) {
  let timer;
  const late = new Promise((yes, no) => { timer = setTimeout(() => no(new Error('no answer in time')), 7500); });
  // In English whatever the account's language, as whyMissing reads it.
  const ask = google(token, INSPECT_API, { inspectionUrl: 'https://' + DOMAIN + path, siteUrl: site, languageCode: 'en-US' });
  const data = await Promise.race([ask, late]).finally(() => clearTimeout(timer));
  const r = (data.inspectionResult || {}).indexStatusResult;
  if (!r || !r.verdict) throw new Error('no answer for the page');
  return { path, indexed: r.verdict === 'PASS', state: oneLine(r.coverageState, 200), google_canonical: r.googleCanonical || null, last_crawl: r.lastCrawlTime || null, checked_at: new Date().toISOString() };
}

async function indexCheck(body) {
  const asked = Date.parse(body.since || '');
  const since = Number.isNaN(asked) ? Date.now() - 7 * DAY : Math.min(asked, Date.now());
  const [paths, saved, products, k] = await Promise.all([sitemapPaths(), rest('google_index?select=*&limit=5000'), rest('products?select=slug,name,category&limit=2000'), connectedKey()]);
  const known = new Map((saved || []).map((r) => [r.path, r]));
  const due = () => paths.filter((p) => !known.has(p) || Date.parse(known.get(p).checked_at) < since);
  let problem = '';
  const next = body.peek ? [] : due().slice(0, AT_ONCE);
  if (next.length) {
    const token = await accessToken(k);
    const site = pickSite((await google(token, '')).siteEntry);
    if (!site) throw googleError('The key works. One step left: step 3.', 'user');
    const got = await Promise.allSettled(next.map((p) => inspect(token, site, p)));
    const rows = got.filter((g) => g.status === 'fulfilled').map((g) => g.value);
    if (rows.length) await rest('google_index?on_conflict=path', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: rows });
    rows.forEach((r) => known.set(r.path, r));
    // One slow page is asked about again next time. None at all is a problem.
    const failed = got.filter((g) => g.status === 'rejected').map((g) => g.reason);
    if (!rows.length) problem = (failed.find((e) => e.google) || { message: 'Google didn\u2019t answer just now. Try again in a minute.' }).message;
  }
  const nameOf = nameFinder(products);
  const seen = paths.filter((p) => known.has(p)).map((p) => known.get(p));
  return reply(200, {
    ok: true, total: paths.length, seen: seen.length, left: due().length, problem,
    // When the oldest of these answers came.
    checked: seen.map((r) => r.checked_at).sort()[0] || null,
    missing: seen.filter((r) => !r.indexed).map((r) => {
      const why = whyMissing(r.state, r.google_canonical, r.path);
      return { path: r.path, name: nameOf(r.path), why, state: r.state, copyOf: why === 'copy' && r.google_canonical ? r.google_canonical : '' };
    }),
  });
}

// --- What went on the site that week. ---------------------------------------

async function added(week, now) {
  const from = week + 'T00:00:00Z'; const to = addDays(week, 7) + 'T00:00:00Z';
  const made = 'created_at=gte.' + from + '&created_at=lt.' + to + '&order=created_at.asc';
  const [products, albums, facts, posts] = await Promise.all([
    rest('products?select=name,slug&' + made),
    rest('gallery_photos?select=caption,location,image_urls&' + made),
    rest('facts?select=text&' + made),
    rest('x_drafts?select=text,scheduled_for,decided_at&status=in.(scheduled,queued)&decided_at=gte.' + addDays(week, -21) + 'T00:00:00Z&decided_at=lt.' + to),
  ]);
  const sent = (posts || []).filter((p) => { const t = new Date(p.scheduled_for || p.decided_at).getTime(); return t >= Date.parse(from) && t < Date.parse(to) && t <= now.getTime(); });
  return {
    products: (products || []).map((p) => ({ name: p.name, path: '/products/' + p.slug + '/' })),
    albums: (albums || []).map((a) => ({ name: oneLine(a.caption || a.location || 'Photo album', 80), photos: Array.isArray(a.image_urls) && a.image_urls.length ? a.image_urls.length : 1 })),
    facts: (facts || []).map((f) => oneLine(String(f.text || '').replace(/<[^>]*>/g, ''), 110)),
    posts: sent.map((p) => oneLine(p.text, 110)),
  };
}

// --- Requests. --------------------------------------------------------------

async function report(body, forEmail) {
  const now = new Date();
  const week = weekAsked(body.week, now);
  const [k, add, products] = await Promise.all([savedKey(), added(week, now), rest('products?select=slug,name,category&limit=2000')]);
  const out = { ok: true, week, end: addDays(week, 6), last: lastWeek(now), added: add, connected: !!k, email: k ? k.email : '', google: null, problem: null };
  const answer = () => reply(200, forEmail ? Object.assign({ ok: true }, weeklyEmail(out), { page: resultsPage(out) }) : out);
  if (!k) return answer();
  try { out.google = await googleReport(k, week, products, forEmail); } catch (err) {
    if (!err.google) console.error('results: Google part failed:', err);
    out.problem = { code: err.google || 'error', text: err.google ? err.message : 'Couldn\u2019t reach Google just now. Try again in a minute.' };
  }
  return answer();
}

async function connect(body) {
  const k = keyOf(body.key);
  if (k.error) return reply(400, { ok: false, error: k.error });
  // Google must accept it before it is kept. Being let into Search Console
  // comes next, so that is not asked for yet.
  await accessToken(k);
  await rest('x_secrets?on_conflict=id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: [{ id: SECRET_ID, value: seal({ email: k.email, key: k.key }), updated_at: new Date().toISOString() }] });
  return reply(200, { ok: true, email: k.email });
}

// --- Letting the login in, by proving the domain. ---------------------------

const DOMAIN_SITE = { type: 'INET_DOMAIN', identifier: DOMAIN };

// Who looks after the domain's DNS, from its name servers, so the page can
// say where the record goes.
const DNS_HOSTS = [[/nsone\.net|netlify/, 'Netlify'], [/cloudflare/, 'Cloudflare'], [/domaincontrol/, 'GoDaddy'], [/registrar-servers|namecheap/, 'Namecheap'], [/ui-dns|ionos|1and1/, 'IONOS'], [/123-reg/, '123 Reg'], [/googledomains|squarespace/, 'Squarespace'], [/awsdns/, 'Amazon Route 53'], [/hover/, 'Hover'], [/gandi/, 'Gandi'], [/ovh/, 'OVH'], [/dnsimple/, 'DNSimple'], [/fasthosts|livedns/, 'Fasthosts'], [/wixdns/, 'Wix'], [/porkbun/, 'Porkbun'], [/hostinger|dns-parking/, 'Hostinger'], [/name\.com/, 'Name.com'], [/tsohost/, 'tsoHost'], [/heartinternet/, 'Heart Internet']];
function dnsHost(names) {
  const all = (names || []).join(' ').toLowerCase();
  const known = DNS_HOSTS.find(([re]) => re.test(all));
  return known ? known[1] : '';
}

async function connectedKey() {
  const k = await savedKey();
  if (!k) throw googleError('Choose the key file first (step 2).', 'key');
  return k;
}

async function proof() {
  const k = await connectedKey();
  const token = await accessToken(k, PROOF_SCOPE);
  const [given, names] = await Promise.all([
    google(token, VERIFY_API + '/token', { site: DOMAIN_SITE, verificationMethod: 'DNS_TXT' }),
    dns.resolveNs(DOMAIN).catch(() => []),
  ]);
  if (!given.token) throw googleError('Google didn\u2019t give a record to add. Try again in a minute.');
  return reply(200, { ok: true, record: String(given.token), host: dnsHost(names), servers: names });
}

async function prove() {
  const k = await connectedKey();
  const token = await accessToken(k, PROOF_SCOPE);
  // Already let in (added as a user, or proved before)? Then nothing to do.
  if (pickSite((await google(token, '')).siteEntry)) return reply(200, { ok: true });
  try {
    await google(token, VERIFY_API + '/webResource?verificationMethod=DNS_TXT', { site: DOMAIN_SITE });
  } catch (err) {
    if (/could not be found|unable to find|not found/i.test(err.message) && err.google === 'error') throw googleError('Google can\u2019t see the record yet. New records usually take a few minutes, sometimes an hour or more. Leave it in place and check again.', 'wait');
    throw err;
  }
  await google(token, '/' + encodeURIComponent('sc-domain:' + DOMAIN), null, 'PUT');
  return reply(200, { ok: true });
}

// Is this the Monday email's task, by its key?
function emailTask(event) {
  const given = String((event.headers || {})['x-results-token'] || '');
  if (!given) return false;
  return crypto.timingSafeEqual(crypto.createHash('sha256').update(given).digest(), Buffer.from(EMAIL_TOKEN_SHA256, 'hex'));
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return reply(405, { ok: false, error: 'POST only.' });
  if (!SUPABASE_URL || !SERVICE_KEY) return reply(500, { ok: false, error: 'Not configured.' });
  const forEmail = emailTask(event);
  const denied = forEmail ? null : await ownerCheck(event);
  if (denied) return reply(denied.statusCode, { ok: false, error: denied.error });
  let body;
  try { body = JSON.parse(String(event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body || '')); } catch (e) { body = null; }
  if (!body || typeof body !== 'object') return reply(400, { ok: false, error: 'The body must be JSON.' });
  try {
    if (body.action === 'index') return await indexCheck(body);
    if (forEmail) return body.action === 'email' ? await report({}, true) : reply(403, { ok: false, error: 'This key only reads the weekly email.' });
    if (body.action === 'report') return await report(body);
    if (body.action === 'connect') return await connect(body);
    if (body.action === 'proof') return await proof();
    if (body.action === 'prove') return await prove();
    if (body.action === 'disconnect') { await rest('x_secrets?id=eq.' + SECRET_ID, { method: 'DELETE' }); return reply(200, { ok: true }); }
    return reply(400, { ok: false, error: 'Unknown action.' });
  } catch (err) {
    if (err.google) return reply(400, { ok: false, error: err.message, code: err.google });
    console.error('results failed:', err);
    return reply(502, { ok: false, error: 'Something went wrong on the site\u2019s side: ' + oneLine(err && err.message, 160) });
  }
};

// For the tests.
exports._test = { dnsHost, keyOf, signedClaim, weekAsked, lastWeek, mondayOf, addDays, pathOf, shape, pickSite, easyWins, saysIt, whyMissing };

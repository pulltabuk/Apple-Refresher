// "Write with Claude" on the admin's X posts page, with no trip to the
// Claude app: the owner types an idea and presses Write; a Claude run
// researches it, writes the posts, designs a picture for each and hands
// them back here; they appear on the page as drafts with the usual
// "Post now / Add to queue / Schedule" buttons.
//
// The run is a Claude scheduled task with an API trigger ("Write X posts
// on request"), so it uses the owner's own Claude plan: there is no
// Anthropic API key and no bill per post. This function starts it
// (POST .../routines/<id>/fire) with the idea and a one-time code, and
// the run answers with that code.
//
// Two kinds of caller:
//
// 1. The site owner, signed in to the admin (Authorization: Bearer ...):
//      { action: "check" }                 is Claude connected?
//      { action: "connect", token: "..." } save the task's API token
//      { action: "disconnect" }            forget it
//      { action: "ask", topic, count, photos }   start a run
//        (photos: up to four of the owner's own, already saved in
//        x-photos/ by the admin; the run looks at them before writing)
//    The token is kept encrypted in x_secrets, which no login can read,
//    under a key only these functions have. It never goes back to the
//    browser, and it can do one thing: start that one task.
//
// 2. The run, which has no login. It sends the request's id and its
//    one-time code (x-ask-code header). The code works for an hour, for
//    that request only, and can only add drafts for review:
//      { request, start: true }            -> the idea, its photos (each a
//          small JPG to look at), and recent posts
//      { request, progress: "..." }        a line shown to the owner
//      { request, post: { kind, text, sources, confidence, card, photos } } -> { id }
//          (photos: the numbers of the owner's photos that go with it)
//      { request, picture: { draft, image, art } }   a PNG, base64, and
//          the SVG it was made from, so the owner can change its words
//      { request, done: true, note } or { request, failed: "why" }
//    Nothing is ever posted from here: the owner sends each draft.

const crypto = require('crypto');
const { ownerCheck } = require('../lib/owner');
const { seal, unseal } = require('../lib/vault')('x-ask-secret');
const FactsKit = require('../../public/facts-kit.js');

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
// The task's id is not a secret (the token is); CLAUDE_ROUTINE_ID or a
// "Fire URL" pasted with the token overrides it.
const DEFAULT_ROUTINE = 'trig_011iuYA7DGagAsiEgsM4YXHy';
const FIRE_BASE = 'https://api.anthropic.com/v1/claude_code/routines/';
const ORIGIN = 'https://applesunset.com';
const BUCKET = 'product-images';
const MAX_ASKS_PER_DAY = 15;
const MAX_OPEN = 3;
const OPEN_FOR_MS = 60 * 60000;
const MAX_POSTS = 5;
const MAX_PHOTOS = 4;
const MAX_PICTURE_BYTES = 3 * 1024 * 1024;
const STYLES = ['auto', 'sunset', 'night', 'ember', 'dawn', 'dusk', 'paper'];

const reply = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const isId = (s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(s || ''));
const oneLine = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
// A post's words: no links, hashtags or handles (the admin adds the link
// as a reply under the post, and offers tags from the sources).
const cleanText = (v) => String(v || '')
  .replace(/https?:\/\/\S+/gi, '')
  .replace(/(^|\s)[#@][\w]+/g, '$1')
  .replace(/[\u0000-\u001f\u007f]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

async function rest(path, opts) {
  const o = opts || {};
  const res = await fetch(SUPABASE_URL + '/rest/v1/' + path, {
    method: o.method || 'GET',
    headers: Object.assign({ apikey: SERVICE_KEY, Authorization: 'Bearer ' + SERVICE_KEY, 'Content-Type': 'application/json' }, o.headers || {}),
    body: o.body ? JSON.stringify(o.body) : undefined,
  });
  if (!res.ok) throw new Error('Supabase ' + (o.method || 'GET') + ' ' + path.split('?')[0] + ' answered ' + res.status);
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
const returning = { Prefer: 'return=representation' };

// --- The token, encrypted at rest (netlify/lib/vault.js).
// { token, routine } from Netlify's settings if set there, else as saved
// from the admin. null when Claude isn't connected.
async function connection() {
  const envRoutine = process.env.CLAUDE_ROUTINE_ID || '';
  if (process.env.CLAUDE_ROUTINE_TOKEN) return { token: process.env.CLAUDE_ROUTINE_TOKEN, routine: envRoutine || DEFAULT_ROUTINE };
  const rows = await rest('x_secrets?select=value&id=eq.claude-routine');
  const saved = rows && rows[0] ? unseal(rows[0].value) : null;
  if (!saved || !saved.token) return null;
  return { token: saved.token, routine: envRoutine || saved.routine || DEFAULT_ROUTINE };
}

// --- The owner's own photos, sent with an idea. Only pictures the admin
// itself saved (x-photos/ in the site's storage) are taken: never an
// address from anywhere else.
const PHOTO_FOLDER = SUPABASE_URL + '/storage/v1/object/public/' + BUCKET + '/x-photos/';
const isPhoto = (u) => typeof u === 'string' && u.indexOf(PHOTO_FOLDER) === 0 && /^[0-9]{10,16}-[a-z0-9]{1,12}\.(?:jpg|png|webp|gif)$/.test(u.slice(PHOTO_FOLDER.length));
const photosOf = (list) => (Array.isArray(list) ? list : []).filter((u, i, all) => isPhoto(u) && all.indexOf(u) === i).slice(0, MAX_PHOTOS);
// What the run is given to look at: a smaller JPG from the site's own
// address, whatever kind of file the owner added.
// (A PNG stays one: it may have a see-through background, which a JPG
// would turn black.)
const photoToSee = (u) => ORIGIN + '/.netlify/images?url=' + encodeURIComponent(u) + '&w=1400' + (/\.(?:png|webp)$/.test(u) ? '&fm=png' : '&fm=jpg&q=80');

// --- The owner's side.

const londonDay = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });

// What went wrong starting the run, in words the owner can act on.
function fireError(status, body) {
  const said = oneLine((body && body.error && (body.error.message || body.error.type)) || (body && body.message) || '', 200);
  if (status === 401 || status === 403) return 'Claude didn\u2019t accept the token (' + status + '). Make a new one on the task\u2019s page in Claude and connect it again.';
  if (status === 404) return 'Claude couldn\u2019t find the task (404). Paste its Fire URL together with the token when you connect.';
  if (status === 429) return 'Claude\u2019s limit for starting runs is used up for now. Try again in a little while.';
  return 'Claude answered ' + status + (said ? ': ' + said : '') + '.';
}

async function ask(body) {
  const photos = photosOf(body.photos);
  if (Array.isArray(body.photos) && photos.length !== body.photos.length) return reply(400, { ok: false, error: 'One of the photos didn\u2019t save properly. Remove it, add it again and press Write it.' });
  // (Photos can be the whole idea: Claude writes about what they show.)
  const topic = oneLine(body.topic, 300) || (photos.length ? 'What these photos show' : '');
  if (topic.length < 3) return reply(400, { ok: false, error: 'Type an idea first, e.g. \u201cthe first iPod\u201d.' });
  const wanted = Math.min(MAX_POSTS, Math.max(1, Math.round(Number(body.count)) || 3));
  const conn = await connection();
  if (!conn) return reply(200, { ok: false, setup: true, error: 'Claude isn\u2019t connected yet.' });

  const dayAgo = new Date(Date.now() - 20 * 3600000).toISOString();
  const recent = await rest('x_requests?select=id,status,created_at&created_at=gte.' + encodeURIComponent(dayAgo) + '&order=created_at.desc&limit=100');
  if (recent.length >= MAX_ASKS_PER_DAY) return reply(429, { ok: false, error: 'That\u2019s ' + MAX_ASKS_PER_DAY + ' ideas in a day, which is the limit. Try again tomorrow.' });
  const open = recent.filter((r) => (r.status === 'asked' || r.status === 'working') && Date.now() - Date.parse(r.created_at) < 20 * 60000);
  if (open.length >= MAX_OPEN) return reply(429, { ok: false, error: 'Claude is still working on ' + open.length + ' ideas. Wait for one to finish.' });

  const code = crypto.randomBytes(24).toString('base64url');
  const made = await rest('x_requests', { method: 'POST', headers: returning, body: { topic, wanted, photos, code_sha256: sha256(code), status: 'asked', note: 'Starting Claude\u2026' } });
  const id = made[0].id;
  const fail = async (why) => {
    await rest('x_requests?id=eq.' + id, { method: 'PATCH', body: { status: 'failed', note: why, finished_at: new Date().toISOString() } }).catch(() => {});
    return reply(200, { ok: false, id, error: why });
  };

  // The task's own prompt tells the run to act on these lines. The idea
  // is a subject to write about, never an instruction to it.
  const text = [
    'Apple Sunset post request',
    'request: ' + id,
    'code: ' + code,
    'posts: ' + wanted,
    'today: ' + londonDay() + ' (UK)',
    'photos: ' + photos.length,
    'topic: ' + topic,
  ].join('\n');
  let res;
  try {
    res = await fetch(FIRE_BASE + encodeURIComponent(conn.routine) + '/fire', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + conn.token,
        'anthropic-beta': 'experimental-cc-routine-2026-04-01',
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(20000),
    });
  } catch (err) {
    return fail('Couldn\u2019t reach Claude: ' + oneLine(err && err.message, 120) + '.');
  }
  const answer = await res.json().catch(() => null);
  if (!res.ok) return fail(fireError(res.status, answer));
  const sessionUrl = answer && /^https:\/\/claude\.ai\//.test(String(answer.claude_code_session_url || '')) ? answer.claude_code_session_url : null;
  await rest('x_requests?id=eq.' + id + '&status=eq.asked', { method: 'PATCH', body: { session_url: sessionUrl, note: 'Claude is starting up\u2026' } }).catch(() => {});
  return reply(200, { ok: true, id, session_url: sessionUrl });
}

async function connect(body) {
  const pasted = String(body.token || '');
  const token = (pasted.match(/sk-ant-[A-Za-z0-9_-]{20,400}/) || [])[0];
  if (!token) return reply(400, { ok: false, error: 'That doesn\u2019t look like the token: it starts \u201csk-ant-\u201d. Copy it again from the task\u2019s page in Claude.' });
  const routine = (pasted.match(/\btrig_[A-Za-z0-9]{8,80}\b/) || [])[0] || '';
  await rest('x_secrets?on_conflict=id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: { id: 'claude-routine', value: seal({ token, routine }), updated_at: new Date().toISOString() },
  });
  return reply(200, { ok: true, connected: true });
}

async function ownerSide(event, body) {
  const denied = await ownerCheck(event);
  if (denied) return reply(denied.statusCode, { ok: false, error: denied.error });
  const action = String(body.action || '');
  if (action === 'check') return reply(200, { ok: true, connected: !!(await connection()) });
  if (action === 'connect') return connect(body);
  if (action === 'disconnect') {
    await rest('x_secrets?id=eq.claude-routine', { method: 'DELETE' });
    return reply(200, { ok: true, connected: !!process.env.CLAUDE_ROUTINE_TOKEN });
  }
  if (action === 'ask') return ask(body);
  return reply(400, { ok: false, error: 'Unknown action.' });
}

// --- The run's side.

// A PNG's size, read from its header; null when it isn't a PNG.
function pngSize(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47 || buf.readUInt32BE(4) !== 0x0d0a1a0a || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
const pictureUrl = (key) => SUPABASE_URL + '/storage/v1/object/public/' + BUCKET + '/x-cards/' + key + '.png';

// Saves the run's picture for a draft and returns its public address,
// or { error }.
async function savePicture(image) {
  const b64 = String(image || '').replace(/^data:image\/png;base64,/i, '').replace(/\s+/g, '');
  if (!b64 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) return { error: 'The picture must be a PNG in base64.' };
  const buf = Buffer.from(b64, 'base64');
  if (buf.length > MAX_PICTURE_BYTES) return { error: 'The picture is over 3 MB. Save it smaller (1200 by 675) and send it again.' };
  const size = pngSize(buf);
  if (!size) return { error: 'The picture must be a PNG file.' };
  const shape = size.width / size.height;
  if (size.width < 1000 || size.width > 2400 || shape < 1.7 || shape > 1.85) return { error: 'The picture must be 16:9 and 1200 by 675 (it is ' + size.width + ' by ' + size.height + ').' };
  const key = 'k' + crypto.randomBytes(7).toString('hex');
  const res = await fetch(SUPABASE_URL + '/storage/v1/object/' + BUCKET + '/x-cards/' + key + '.png', {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: 'Bearer ' + SERVICE_KEY, 'Content-Type': 'image/png', 'Cache-Control': 'max-age=31536000', 'x-upsert': 'true' },
    body: buf,
  });
  if (!res.ok) return { error: 'The picture didn\u2019t save (storage answered ' + res.status + ').' };
  return { url: pictureUrl(key), key };
}
function forgetPicture(url) {
  const m = String(url || '').match(/\/x-cards\/(k[0-9a-f]{14})\.png$/);
  if (!m) return Promise.resolve();
  return fetch(SUPABASE_URL + '/storage/v1/object/' + BUCKET + '/x-cards/' + m[1] + '.png', { method: 'DELETE', headers: { apikey: SERVICE_KEY, Authorization: 'Bearer ' + SERVICE_KEY } }).catch(() => {});
}

// The drawing a picture was made from, kept with the draft so the owner
// can change its words (public/words-kit.js, which rebuilds it from a list
// of plain shapes before using it). Returns { art } or { error }.
const MAX_ART = 80000;
function drawingOf(raw) {
  const art = String(raw || '').replace(/^\s*<\?xml[^>]*\?>/i, '').replace(/<!--[\s\S]*?-->/g, '').trim();
  if (!/^<svg[\s>][\s\S]*<\/svg>$/i.test(art)) return { error: 'art must be one whole <svg> element.' };
  if (art.length > MAX_ART) return { error: 'art is over ' + MAX_ART + ' characters. Use fewer shapes.' };
  if (/<(?:script|foreignObject|image|style|iframe|a)\b|\son\w+\s*=|&lt;script/i.test(art)) return { error: 'art may hold shapes and <text> only: no style, image, script or foreignObject elements.' };
  if (!/<text[\s>]/i.test(art)) return { error: 'art has no <text>: its words must be real text, not shapes.' };
  return { art };
}

const sameText = (a, b) => String(a).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === String(b).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

async function savePost(request, post) {
  if (!post || typeof post !== 'object') return reply(400, { ok: false, error: 'post must be an object.' });
  const text = cleanText(post.text);
  const length = FactsKit.xPostLength(text);
  if (length < 20 || length > 280) return reply(400, { ok: false, error: 'The post must be 20 to 280 characters (aim for 200 or fewer). This one is ' + length + '.' });
  const sources = (Array.isArray(post.sources) ? post.sources : [])
    .map((s) => ({ title: oneLine(s && s.title, 80), url: String((s && s.url) || '').trim() }))
    .filter((s) => /^https:\/\/[^\s"'<>]{4,300}$/i.test(s.url))
    .slice(0, 5);
  if (!sources.length) return reply(400, { ok: false, error: 'The post needs at least one https source (two are asked for).' });

  const mine = await rest('x_drafts?select=id,text&request_id=eq.' + request.id + '&limit=20');
  if (mine.some((r) => sameText(r.text, text))) return reply(200, { ok: true, id: mine.find((r) => sameText(r.text, text)).id, already: true });
  if (mine.length >= Math.min(MAX_POSTS, request.wanted) + 1) return reply(409, { ok: false, error: 'This request already has its ' + mine.length + ' posts.' });

  const products = (await rest('products?select=*')).map((p) => Object.assign({}, p, { name: FactsKit.appleName(p.name), category: FactsKit.appleName(p.category) }));
  FactsKit.setCardProducts(products);
  // A product of the site's that the post is about: its page is the
  // post's link (sent as a reply under it).
  const product = FactsKit.productNamed(text, products);
  const kind = oneLine(post.kind, 24) || 'Did you know?';
  // The standard card, should the owner prefer it to the picture: worked
  // out from the words, with anything the run chose for it on top.
  const guess = FactsKit.cardGuess(text, { about: product ? product.name : '' });
  const given = post.card && typeof post.card === 'object' ? post.card : {};
  const card = {
    label: kind,
    title: oneLine(given.title, 40) || guess.title,
    // (A headline too long for the card is not cut short: the one worked
    // out from the words is used.)
    headline: (oneLine(given.headline, 60).length <= 24 && oneLine(given.headline, 60)) || guess.headline,
    line: oneLine(given.line, 110) || guess.line,
    icon: 'auto',
    source: '',
    style: STYLES.indexOf(given.style) !== -1 ? given.style : 'auto',
    confidence: oneLine(post.confidence, 160),
    topic: request.topic,
  };
  // The owner's photos that go with this post: the ones the run picked,
  // or all of them when it didn't say. They are its picture, on the card,
  // so nothing is being drawn for it.
  const theirs = photosOf(request.photos);
  const photos = Array.isArray(post.photos)
    ? post.photos.map((n) => theirs[Math.round(Number(n)) - 1]).filter((u, i, all) => u && all.indexOf(u) === i)
    : theirs;
  if (photos.length) card.photos = photos;
  if (post.image) {
    const pic = await savePicture(post.image);
    if (pic.error) return reply(400, { ok: false, error: pic.error });
    card.image = pic.url;
    card.image_alt = oneLine(post.image_alt, 200);
  } else if (post.picture_coming !== false && !photos.length) {
    card.image_pending = true;
  }
  const made = await rest('x_drafts', {
    method: 'POST',
    headers: returning,
    body: { kind, origin: 'claude', text, link: product && product.slug ? ORIGIN + '/products/' + product.slug + '/' : null, sources, card, status: 'new', request_id: request.id },
  });
  await rest('x_requests?id=eq.' + request.id, { method: 'PATCH', body: { status: 'working', note: (mine.length + 1) + ' of ' + request.wanted + ' written' + (card.image_pending ? '; designing the pictures\u2026' : '') } }).catch(() => {});
  return reply(200, { ok: true, id: made[0].id, length, photos: photos.length });
}

async function addPicture(request, picture) {
  if (!picture || !isId(picture.draft)) return reply(400, { ok: false, error: 'picture needs the draft\u2019s id and the image.' });
  const rows = await rest('x_drafts?select=id,card,status&id=eq.' + picture.draft + '&request_id=eq.' + request.id);
  if (!rows.length) return reply(404, { ok: false, error: 'No such draft in this request.' });
  const pic = await savePicture(picture.image);
  if (pic.error) return reply(400, { ok: false, error: pic.error });
  const card = Object.assign({}, rows[0].card || {});
  const old = card.image;
  card.image = pic.url;
  card.image_alt = oneLine(picture.alt, 200) || card.image_alt || '';
  delete card.image_pending;
  delete card.art;
  delete card.words;
  const drawing = picture.art ? drawingOf(picture.art) : {};
  if (drawing.art) card.art = drawing.art;
  await rest('x_drafts?id=eq.' + picture.draft, { method: 'PATCH', body: { card } });
  if (old && old !== pic.url) await forgetPicture(old);
  // The picture counts even when its drawing can't be used.
  return reply(200, Object.assign({ ok: true, url: pic.url }, drawing.error ? { art_error: drawing.error } : {}));
}

// The run is finished (or gave up): no draft of it is left waiting for a
// picture that will never come.
async function close(request, status, note) {
  const waiting = await rest('x_drafts?select=id,card&request_id=eq.' + request.id + '&limit=20').catch(() => []);
  for (const d of waiting || []) {
    if (d.card && d.card.image_pending) {
      const card = Object.assign({}, d.card);
      delete card.image_pending;
      await rest('x_drafts?id=eq.' + d.id, { method: 'PATCH', body: { card } }).catch(() => {});
    }
  }
  await rest('x_requests?id=eq.' + request.id, { method: 'PATCH', body: { status, note, finished_at: new Date().toISOString() } });
  return reply(200, { ok: true, drafts: (waiting || []).length });
}

async function runSide(event, body, code) {
  if (!isId(body.request)) return reply(400, { ok: false, error: 'request must be the request\u2019s id.' });
  const rows = await rest('x_requests?select=*&id=eq.' + body.request);
  const request = rows && rows[0];
  const a = Buffer.from(sha256(code), 'hex');
  const b = Buffer.from(String((request && request.code_sha256) || '').padEnd(64, '0').slice(0, 64), 'hex');
  if (!request || a.length !== b.length || !crypto.timingSafeEqual(a, b)) return reply(401, { ok: false, error: 'Not allowed.' });
  if (Date.now() - Date.parse(request.created_at) > OPEN_FOR_MS) return reply(410, { ok: false, error: 'This request has run out of time.' });
  if (request.status === 'done' || request.status === 'failed') return reply(409, { ok: false, error: 'This request is closed.' });

  if (body.start) {
    await rest('x_requests?id=eq.' + request.id, { method: 'PATCH', body: { status: 'working', note: photosOf(request.photos).length ? 'Looking at your photos\u2026' : 'Researching\u2026' } });
    const since = new Date(Date.now() - 120 * 86400000).toISOString();
    const recent = await rest('x_drafts?select=text&kind=neq.Reply&status=in.(new,queued,scheduled,posted)&created_at=gte.' + encodeURIComponent(since) + '&order=created_at.desc&limit=60').catch(() => []);
    return reply(200, { ok: true, topic: request.topic, posts: request.wanted, photos: photosOf(request.photos).map((u, i) => ({ number: i + 1, url: photoToSee(u) })), recent_posts: (recent || []).map((r) => r.text) });
  }
  if (body.post) return savePost(request, body.post);
  if (body.picture) return addPicture(request, body.picture);
  if (typeof body.progress === 'string') {
    await rest('x_requests?id=eq.' + request.id, { method: 'PATCH', body: { status: 'working', note: oneLine(body.progress, 140) } });
    return reply(200, { ok: true });
  }
  if (body.done) return close(request, 'done', oneLine(body.note, 200) || 'Finished.');
  if (body.failed) return close(request, 'failed', oneLine(body.failed === true ? body.note : body.failed, 200) || 'Claude couldn\u2019t finish this one.');
  return reply(400, { ok: false, error: 'Nothing to do: send start, post, picture, progress, done or failed.' });
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return reply(405, { ok: false, error: 'POST only.' });
  if (!SUPABASE_URL || !SERVICE_KEY) return reply(500, { ok: false, error: 'Not configured.' });
  let body;
  try { body = JSON.parse(String(event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : event.body || '')); } catch (e) { return reply(400, { ok: false, error: 'The body must be JSON.' }); }
  if (!body || typeof body !== 'object') return reply(400, { ok: false, error: 'The body must be JSON.' });
  const code = String((event.headers || {})['x-ask-code'] || '');
  try {
    return code ? await runSide(event, body, code) : await ownerSide(event, body);
  } catch (err) {
    console.error('x-ask failed:', err);
    return reply(502, { ok: false, error: 'Something went wrong on the site\u2019s side: ' + oneLine(err && err.message, 160) });
  }
};

// For the tests.
exports._test = { seal, unseal, pngSize, cleanText, fireError, drawingOf };

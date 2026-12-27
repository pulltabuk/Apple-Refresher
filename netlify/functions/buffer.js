// Sends a post to Buffer, which publishes it to X: added to Buffer's queue
// (its next free slot) or scheduled for a set time, with the card attached
// as an image, and, when asked, a reply under it (the post's link, which
// keeps the link out of the post itself). Also lists the X posts waiting
// in Buffer, the ones that
// failed and the last few sent, for the X posts tab's "Scheduled on X",
// and deletes or moves (reschedules) one from there.
// Called from the admin's X posts tab, by the site owner only.
// The Buffer key lives in Netlify (BUFFER_API_KEY) and never reaches the
// browser.
//
// Buffer's API is GraphQL at https://api.buffer.com. Its exact shapes
// can't be tried from where this was written, so the post is attempted in
// the documented shape first and a couple of close variants after, and
// Buffer's own error is passed back word for word if none is accepted.

const { ownerCheck } = require('../lib/owner');

const BUFFER_URL = 'https://api.buffer.com';
const json = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
// A GraphQL string literal: JSON's escaping is valid GraphQL.
const lit = (s) => JSON.stringify(String(s));

// Buffer counts every request against a daily allowance (small on its
// free plan), so each one is counted here and the total is logged, and
// nothing is asked twice that can be asked once.
let calls = 0;
const LIMIT_ERROR = /rate.?limit|too many requests/i;
function limitReached(wait) {
  const mins = Number(wait) > 0 ? Math.ceil(Number(wait) / 60) : 0;
  return Object.assign(new Error('Buffer’s request limit is used up for now' + (mins ? ' (try again in about ' + mins + ' minute' + (mins === 1 ? '' : 's') + ')' : '') + '. Nothing was lost: it resets by itself, so try again later.'), { fatal: true, limit: true });
}
async function gql(query) {
  calls++;
  const res = await fetch(BUFFER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.BUFFER_API_KEY },
    body: JSON.stringify({ query }),
  });
  const body = await res.json().catch(() => null);
  if (res.status === 401 || res.status === 403) throw Object.assign(new Error('Buffer didn’t accept the API key (' + res.status + '). Check BUFFER_API_KEY in Netlify.'), { fatal: true });
  // Out of requests: stop here, so no further ones are spent retrying.
  if (res.status === 429 || (body && (body.errors || []).some((e) => LIMIT_ERROR.test(String((e && e.message) || ''))))) throw limitReached(res.headers && res.headers.get ? res.headers.get('retry-after') : 0);
  if (!body) throw Object.assign(new Error('Buffer answered ' + res.status + ' with nothing readable.'), { fatal: true });
  return { data: body.data || null, errors: body.errors || [], status: res.status };
}

// The X channel: BUFFER_CHANNEL_ID if set, else the first X/Twitter
// channel in the first organisation that has one.
let channelCache = null;
async function xChannel() {
  if (channelCache) return channelCache;
  channelCache = await findXChannel();
  return channelCache;
}
async function findXChannel() {
  if (process.env.BUFFER_CHANNEL_ID) return { id: process.env.BUFFER_CHANNEL_ID, name: 'set in Netlify' };
  const orgs = await gql('query { account { organizations { id name } } }');
  if (orgs.errors.length || !orgs.data) throw new Error('Couldn’t read your Buffer account: ' + orgs.errors.map((e) => e.message).join('; '));
  const list = (orgs.data.account && orgs.data.account.organizations) || [];
  const seen = [];
  for (const org of list) {
    const ch = await gql('query { channels(input: { organizationId: ' + lit(org.id) + ' }) { id name service } }');
    if (ch.errors.length) throw new Error('Couldn’t list your Buffer channels: ' + ch.errors.map((e) => e.message).join('; '));
    const channels = (ch.data && ch.data.channels) || [];
    channels.forEach((c) => seen.push(c.service + ' (' + c.name + ')'));
    const x = channels.find((c) => /twitter|^x$/i.test(String(c.service || '')));
    if (x) return Object.assign({ organizationId: org.id }, x);
  }
  throw new Error(seen.length ? 'No X channel found in Buffer. Channels there: ' + seen.join(', ') + '.' : 'No channels found in your Buffer account. Connect X in Buffer first.');
}

// Errors that mean "this shape isn't Buffer's", as opposed to Buffer
// refusing the post itself: try the next shape.
const SHAPE_ERROR = /unknown|not defined|cannot query|expected|undefined field|field .* (?:not|doesn)|argument|validat|syntax|type /i;

// imageUrls: the pictures to attach, in order (the card, or up to four
// of the writer's own photos).
// reply: a second post to go out as a reply under the first (the link).
// Buffer takes that as a thread: metadata.twitter.thread lists every
// post, the first included (it repeats the post's own text), and each
// carries its own pictures.
// videoUrl: one video instead of pictures.
function mutations(text, channelId, imageUrls, mode, dueAt, reply, videoUrl) {
  const base = 'text: ' + lit(text) + ', channelId: ' + lit(channelId) + ', schedulingType: automatic, ' +
    (mode === 'schedule' ? 'mode: customScheduled, dueAt: ' + lit(dueAt) : 'mode: addToQueue');
  const list = videoUrl ? '[{ video: { url: ' + lit(videoUrl) + ' } }]' : '[' + imageUrls.map((u) => '{ image: { url: ' + lit(u) + ' } }').join(', ') + ']';
  const assets = videoUrl ? ['assets: ' + list] : imageUrls.length
    ? ['assets: ' + list, 'assets: { images: [' + imageUrls.map((u) => '{ url: ' + lit(u) + ' }').join(', ') + '] }']
    : [''];
  const thread = (firstAssets) => 'metadata: { twitter: { thread: [{ text: ' + lit(text) + (firstAssets ? ', assets: ' + list : '') + ' }, { text: ' + lit(reply) + ' }] } }';
  // The pictures on the post and on the thread's first item (they are
  // the same post); failing that shape, on one or the other.
  const inputs = !reply
    ? assets.map((a) => base + (a ? ', ' + a : ''))
    : videoUrl || imageUrls.length
      ? [base + ', ' + assets[0] + ', ' + thread(true), base + ', ' + thread(true), base + ', ' + assets[0] + ', ' + thread(false)].concat(assets[1] ? [base + ', ' + assets[1] + ', ' + thread(false)] : [])
      : [base + ', ' + thread(false)];
  const results = [
    '... on PostActionSuccess { post { id dueAt } } ... on MutationError { message }',
    '... on PostActionSuccess { post { id } } ... on MutationError { message }',
    '__typename',
  ];
  const out = [];
  inputs.forEach((input) => results.forEach((r) => out.push('mutation { createPost(input: { ' + input + ' }) { ' + r + ' } }')));
  return out;
}

// --- Listing posts. Buffer's posts query takes the organisation, a filter
// (channel, status) and a sort; each post has its text, status, due time
// and images. Tried with every field first and fewer after, in case a
// field isn't Buffer's, and the shape that works is kept for the next list.
const THREAD_FIELDS = 'metadata { ... on TwitterPostMetadata { thread { text } } }';
const POST_FIELDS = [
  'id text status dueAt sentAt createdAt isCustomScheduled error { message } assets { thumbnail source type } ' + THREAD_FIELDS,
  'id text status dueAt sentAt createdAt isCustomScheduled error { message } assets { thumbnail source type }',
  'id text status dueAt sentAt createdAt isCustomScheduled assets { thumbnail source }',
  'id text status dueAt sentAt createdAt',
  'id text status dueAt',
];
let listShape = null;
function listQueries(orgId, channelId, statuses, direction, first) {
  const filter = 'filter: { channelIds: [' + lit(channelId) + '], status: [' + statuses.join(', ') + '] }';
  const sorts = [', sort: [{ field: dueAt, direction: ' + direction + ' }]', ''];
  const out = [];
  POST_FIELDS.forEach((f, fi) => sorts.forEach((sort, si) => out.push({
    key: fi + ':' + si,
    query: 'query { posts(first: ' + first + ', input: { organizationId: ' + lit(orgId) + ', ' + filter + sort + ' }) { edges { node { ' + f + ' } } } }',
  })));
  if (listShape) out.sort((a, b) => (b.key === listShape) - (a.key === listShape));
  return out;
}
// The post's card: the full image (sharp when shown large), or the
// thumbnail for a video.
const firstImage = (assets) => {
  const list = Array.isArray(assets) ? assets : assets ? [assets] : [];
  const a = list.find((x) => x && (x.thumbnail || x.source));
  if (!a) return '';
  return /video/i.test(String(a.type || '')) ? a.thumbnail || '' : a.source || a.thumbnail;
};
// A post's thread as Buffer lists it: every post, the first included.
// Empty for an ordinary post (or when Buffer wasn't asked).
const threadOf = (p) => {
  const t = p && p.metadata && p.metadata.thread;
  return Array.isArray(t) ? t.map((x) => ({ text: String((x && x.text) || ''), assets: x && Array.isArray(x.assets) ? x.assets : [] })) : [];
};
async function listPosts(orgId, channelId, statuses, direction, first) {
  let lastShapeError = '';
  for (const q of listQueries(orgId, channelId, statuses, direction, first)) {
    const r = await gql(q.query);
    if (r.errors.length) {
      const msg = r.errors.map((e) => e.message).join('; ');
      if (SHAPE_ERROR.test(msg)) { lastShapeError = msg; continue; }
      throw new Error('Buffer wouldn’t list the posts: ' + msg);
    }
    listShape = q.key;
    return mapPosts(r.data && r.data.posts);
  }
  throw new Error('Buffer didn’t accept the list’s format: ' + lastShapeError);
}
const mapPosts = (connection) => ((connection && connection.edges) || []).map((e) => e && e.node).filter(Boolean).map((p) => ({
  id: p.id,
  text: p.text || '',
  status: String(p.status || '').toLowerCase(),
  dueAt: p.dueAt || null,
  sentAt: p.sentAt || null,
  custom: p.isCustomScheduled == null ? null : !!p.isCustomScheduled,
  image: firstImage(p.assets),
  error: p.error && p.error.message ? p.error.message : '',
  // What follows as replies under it (a thread's later posts).
  replies: threadOf(p).slice(1).map((t) => t.text).filter(Boolean),
}));
// The three lists the admin shows (waiting, sent, failed) in ONE request
// to Buffer, each under its own name, in the shape that last worked.
// Returns null if Buffer doesn't take it that way; the lists are then
// asked for one at a time, as they always were.
const LISTS = [['upcoming', ['scheduled', 'sending'], 'asc', 60], ['sent', ['sent'], 'desc', 8], ['failed', ['error'], 'desc', 6]];
// noTogether: Buffer refused the three-in-one request even in a shape it
// takes one list at a time, so it isn't tried again.
let noTogether = false;
let togetherTried = '';
async function listTogether(orgId, channelId) {
  togetherTried = '';
  if (noTogether) return null;
  const key = listShape || '0:0';
  const parts = LISTS.map(([name, statuses, direction, first]) => {
    const q = listQueries(orgId, channelId, statuses, direction, first).find((x) => x.key === key);
    return q ? name + ': ' + q.query.replace(/^query \{ /, '').replace(/ \}$/, '') : '';
  });
  if (parts.some((p) => !p)) return null;
  const r = await gql('query { ' + parts.join(' ') + ' }');
  if (r.errors.length || !r.data || LISTS.some(([name]) => !r.data[name])) { togetherTried = key; return null; }
  listShape = key;
  const out = {};
  LISTS.forEach(([name]) => { out[name] = mapPosts(r.data[name]); });
  return out;
}
// The organisations to look in: the channel's own, else every one on the
// account (when the channel comes from BUFFER_CHANNEL_ID).
async function organisations(channel) {
  if (channel.organizationId) return [channel.organizationId];
  const orgs = await gql('query { account { organizations { id } } }');
  if (orgs.errors.length || !orgs.data) throw new Error('Couldn’t read your Buffer account: ' + orgs.errors.map((e) => e.message).join('; '));
  return ((orgs.data.account && orgs.data.account.organizations) || []).map((o) => o.id);
}
async function listAll(channel) {
  const orgIds = await organisations(channel);
  let lastError = null;
  for (const orgId of orgIds) {
    try {
      const together = await listTogether(orgId, channel.id);
      const one = ([, statuses, direction, first]) => listPosts(orgId, channel.id, statuses, direction, first);
      const upcoming = together ? together.upcoming : await one(LISTS[0]);
      if (togetherTried && togetherTried === listShape) noTogether = true;
      const sent = together ? together.sent : await one(LISTS[1]).catch((err) => { if (err.limit) throw err; return []; });
      const failed = together ? together.failed : await one(LISTS[2]).catch((err) => { if (err.limit) throw err; return []; });
      if (!upcoming.length && !sent.length && !failed.length && orgIds.length > 1) continue;
      const by = (field, dir) => (a, b) => dir * (Date.parse(a[field] || 0) - Date.parse(b[field] || 0));
      // Failed posts only from the last fortnight: older ones are history.
      const fortnight = Date.now() - 14 * 86400000;
      return {
        upcoming: upcoming.sort(by('dueAt', 1)),
        sent: sent.sort((a, b) => Date.parse(b.sentAt || b.dueAt || 0) - Date.parse(a.sentAt || a.dueAt || 0)).slice(0, 8),
        failed: failed.filter((p) => !p.dueAt || Date.parse(p.dueAt) >= fortnight).sort(by('dueAt', -1)),
      };
    } catch (err) {
      if (err.fatal) throw err;
      lastError = err;
    }
  }
  if (lastError) throw lastError;
  return { upcoming: [], sent: [], failed: [] };
}

// --- Deleting and moving a post. Buffer's deletePost takes the post's
// id. Moving is editPost with a new time, but Buffer checks the edit as a
// whole post: a new time by itself is refused ("Post must have either
// text or media"). So the post is read first, and its own text and media
// go back unchanged with the new time.
async function runMutation(variants, pick, what) {
  let lastShapeError = '';
  for (const m of variants) {
    const r = await gql(m);
    if (r.errors.length) {
      const msg = r.errors.map((e) => e.message).join('; ');
      if (SHAPE_ERROR.test(msg)) { lastShapeError = msg; continue; }
      throw new Error('Buffer refused to ' + what + ': ' + msg);
    }
    const result = pick(r.data);
    if (result && result.message) throw new Error('Buffer refused to ' + what + ': ' + result.message);
    if (result && result.__typename && /error/i.test(result.__typename)) throw new Error('Buffer refused to ' + what + ' (' + result.__typename + ').');
    return result || {};
  }
  throw new Error('Buffer didn’t accept the request’s format: ' + lastShapeError);
}
function deletePost(id) {
  const input = 'input: { id: ' + lit(id) + ' }';
  return runMutation([
    'mutation { deletePost(' + input + ') { __typename ... on DeletePostSuccess { id } ... on VoidMutationError { message } } }',
    'mutation { deletePost(' + input + ') { __typename } }',
  ], (d) => d && d.deletePost, 'delete the post');
}
// The post as Buffer has it: its text and its media, or null if Buffer
// won't say (then the admin's own copy of the text and card is used).
async function readPost(id) {
  const selections = [
    'id text assets { source thumbnail type mimeType } metadata { ... on TwitterPostMetadata { thread { text assets { source thumbnail type mimeType } } } }',
    'id text assets { source thumbnail type mimeType }', 'id text assets { source thumbnail }', 'id text'];
  for (const sel of selections) {
    const r = await gql('query { post(input: { id: ' + lit(id) + ' }) { ' + sel + ' } }');
    if (r.errors.length) {
      const msg = r.errors.map((e) => e.message).join('; ');
      if (SHAPE_ERROR.test(msg)) continue;
      throw new Error('Buffer wouldn’t open the post: ' + msg);
    }
    const p = r.data && r.data.post;
    if (!p) throw new Error('Buffer couldn’t find that post. It may have gone out already: refresh the list.');
    return { text: p.text || '', assets: p.assets === undefined ? null : Array.isArray(p.assets) ? p.assets : p.assets ? [p.assets] : [], thread: threadOf(p) };
  }
  return null;
}
// A post's media, as editPost takes it: [{ image: { url } }, ...].
// Throws for media that can't be handed back (a document, or one with no
// address), so a post never loses it by being moved from here.
function assetsInput(assets) {
  return assets.map((a) => {
    const kind = String((a && (a.type || a.mimeType)) || 'image');
    if (!a || !a.source || /pdf|document/i.test(kind)) {
      throw new Error('This post has an attachment that can’t be moved from here. Move it in Buffer instead.');
    }
    return '{ ' + (/video/i.test(kind) ? 'video' : 'image') + ': { url: ' + lit(a.source) + ' } }';
  });
}
// mode 'queue' puts it in the next queue slot; otherwise it goes out at
// dueAt. channel is only needed for the queue's fallback (below).
async function movePost(id, dueAt, hint, mode, channel) {
  const post = await readPost(id);
  // New words for the post, when it was edited on the way (hint.newText);
  // otherwise the words Buffer holds, or the ones the page was showing.
  const edited = hint && typeof hint.newText === 'string' ? hint.newText.trim().slice(0, 4000) : '';
  const text = edited || (post ? post.text : String((hint && hint.text) || ''));
  const assets = post && post.assets
    ? post.assets
    : hint && /^https:\/\//i.test(String(hint.imageUrl || '')) ? [{ source: String(hint.imageUrl), type: 'image' }] : [];
  const media = assetsInput(assets);
  if (!text.trim() && !media.length) throw new Error('Buffer has no text or image for this post, so it can’t be moved from here. Open it in Buffer.');
  // A thread (the post and the reply carrying its link) goes back whole,
  // so moving it doesn't cost it the reply.
  const thread = post && post.thread && post.thread.length > 1 ? post.thread : null;
  const threadInput = thread
    ? ', metadata: { twitter: { thread: [' + thread.map((t, i) => {
      const own = t.assets.length ? assetsInput(t.assets) : [];
      // The thread's first post is the post itself: it takes the new words.
      return '{ text: ' + lit(i === 0 && edited ? edited : t.text) + (own.length ? ', assets: [' + own.join(', ') + ']' : '') + ' }';
    }).join(', ') + '] } }'
    : '';
  const inputWith = (extra) => 'input: { id: ' + lit(id) +
    (text.trim() ? ', text: ' + lit(text) : '') +
    (media.length ? ', assets: [' + media.join(', ') + ']' : '') + extra +
    (mode === 'queue' ? ', mode: addToQueue }' : ', mode: customScheduled, dueAt: ' + lit(dueAt) + ' }');
  const errors = ['NotFoundError', 'UnauthorizedError', 'UnexpectedError', 'LimitReachedError', 'InvalidInputError'].map((t) => '... on ' + t + ' { message }').join(' ');
  const variants = (input) => [
    'mutation { editPost(' + input + ') { __typename ... on PostActionSuccess { post { id dueAt assets { source } } } ... on MutationError { message } } }',
    'mutation { editPost(' + input + ') { __typename ... on PostActionSuccess { post { id dueAt } } ... on MutationError { message } } }',
    'mutation { editPost(' + input + ') { __typename ... on PostActionSuccess { post { id dueAt } } ' + errors + ' } }',
    'mutation { editPost(' + input + ') { __typename } }',
  ];
  let result;
  let replyLost = false;
  try {
    if (threadInput) {
      try {
        result = await runMutation(variants(inputWith(threadInput)), (d) => d && d.editPost, 'move the post');
      } catch (err) {
        // Buffer wouldn't take the thread back in that form: the post still
        // moves, and the page says its reply may have gone.
        if (err.fatal || !/format/i.test(err.message)) throw err;
        replyLost = true;
      }
    }
    if (!result) result = await runMutation(variants(inputWith('')), (d) => d && d.editPost, 'move the post');
  } catch (err) {
    // Buffer may not put an existing post back in the queue by editing
    // it. Then the same post is added to the queue afresh, the way a new
    // one is, and the old copy deleted.
    const pictures = assets.every((a) => a && a.source && !/video|pdf|document/i.test(String(a.type || a.mimeType || 'image')));
    if (mode !== 'queue' || err.fatal || !channel || !pictures) throw err;
    const urls = assets.map((a) => a.source);
    const reply = thread ? String(thread[1].text || '') : '';
    let made = await createAttempt(channel, text, urls, 'queue', null, reply);
    if (reply && !made.ok) { replyLost = true; made = await createAttempt(channel, text, urls, 'queue', null, ''); }
    if (!made.ok) throw err;
    let oldLeft = false;
    try { await deletePost(id); } catch (e) { oldLeft = true; }
    return { post: made.post || null, imageLost: false, replyLost, oldLeft };
  }
  // Said, never silent: the card was sent with the move but isn't on the
  // post Buffer handed back.
  const after = result.post && result.post.assets;
  const imageLost = media.length > 0 && Array.isArray(after) && after.length === 0;
  return { post: result.post || null, imageLost, replyLost };
}

// Sends a new post one way: { ok, post } when Buffer took it, { refused }
// when Buffer said no to the post, { shape } when no form was accepted.
const createShape = {};
async function createAttempt(channel, text, imageUrls, mode, dueAt, reply, videoUrl) {
  let lastShapeError = '';
  // The form Buffer took last time for this kind of post (with or without
  // a reply, with or without pictures) is tried first.
  const kind = (reply ? 'r' : 'p') + (videoUrl ? 'v' : imageUrls.length ? 'i' : 'n');
  const all = mutations(text, channel.id, imageUrls, mode, dueAt, reply, videoUrl).map((m, i) => ({ m, i }));
  const known = createShape[kind];
  if (known > 0 && known < all.length) all.unshift(all.splice(known, 1)[0]);
  for (const { m, i } of all) {
    const r = await gql(m);
    if (r.errors.length) {
      const msg = r.errors.map((e) => e.message).join('; ');
      if (SHAPE_ERROR.test(msg)) { lastShapeError = msg; continue; }
      return { refused: msg };
    }
    const result = r.data && r.data.createPost;
    if (result && result.message) return { refused: result.message };
    if (result && result.__typename && /error/i.test(result.__typename)) return { refused: '(' + result.__typename + ')' };
    createShape[kind] = i;
    return { ok: true, post: result && result.post };
  }
  return { shape: lastShapeError };
}

// What worked last time, kept by the admin page between visits and sent
// back with each request, so a freshly started function doesn't spend
// requests finding it out again. Only shape numbers, nothing secret.
function takeHints(h) {
  if (!h || typeof h !== 'object') return;
  if (!listShape && typeof h.list === 'string' && /^[0-4]:[01]$/.test(h.list)) listShape = h.list;
  if (h.together === false) noTogether = true;
  const c = h.create && typeof h.create === 'object' ? h.create : {};
  ['pn', 'pi', 'pv', 'rn', 'ri', 'rv'].forEach((k) => { if (createShape[k] == null && Number.isInteger(c[k]) && c[k] >= 0 && c[k] < 12) createShape[k] = c[k]; });
}
const withHints = (out) => {
  try {
    const body = JSON.parse(out.body);
    if (body && typeof body === 'object') { body.hints = { list: listShape || '', together: !noTogether, create: Object.assign({}, createShape) }; body.bufferRequests = calls; out.body = JSON.stringify(body); }
  } catch (e) { /* left as it is */ }
  return out;
};
exports.handler = async (event) => {
  calls = 0;
  const out = withHints(await handle(event));
  let action = '';
  try { action = String(JSON.parse(event.body || '{}').action || 'send'); } catch (e) { action = '?'; }
  console.log('buffer ' + action + ': ' + calls + ' request' + (calls === 1 ? '' : 's') + ' to Buffer, answered ' + out.statusCode);
  return out;
};
async function handle(event) {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const denied = await ownerCheck(event);
  if (denied) return json(denied.statusCode, { error: denied.error });
  if (!process.env.BUFFER_API_KEY) {
    return json(500, { error: 'Buffer isn’t connected yet: add your Buffer API key in Netlify as BUFFER_API_KEY (Site configuration → Environment variables), then publish once.' });
  }

  let input;
  try { input = JSON.parse(event.body || '{}'); } catch (e) { return json(400, { error: 'Bad request.' }); }
  takeHints(input.hints);

  try {
    const channel = await xChannel();
    if (input.action === 'check') return json(200, { ok: true, channel: channel.name || channel.id });
    if (input.action === 'delete' || input.action === 'move') {
      const id = String(input.id || '').trim();
      if (!id) return json(400, { error: 'Which post? It has no id.' });
      if (input.action === 'delete') {
        await deletePost(id);
        return json(200, { ok: true, id });
      }
      // To the next queue slot, or to a time ("now" comes as a time a few
      // minutes off).
      const toQueue = input.mode === 'queue';
      let dueAt = null;
      if (!toQueue) {
        const t = Date.parse(input.dueAt);
        if (isNaN(t)) return json(400, { error: 'Pick a date and time to move it to.' });
        if (t < Date.now() + 60000) return json(400, { error: 'That time has passed. Pick a time in the future.' });
        dueAt = new Date(t).toISOString();
      }
      const result = await movePost(id, dueAt, { text: input.text, imageUrl: input.imageUrl, newText: input.newText }, toQueue ? 'queue' : 'schedule', channel);
      return json(200, { ok: true, id: result.post && result.post.id ? result.post.id : id, dueAt: result.post && result.post.dueAt ? result.post.dueAt : dueAt, imageLost: result.imageLost, replyLost: result.replyLost, oldLeft: !!result.oldLeft });
    }
    if (input.action === 'list') {
      const lists = await listAll(channel);
      return json(200, Object.assign({ ok: true, channel: channel.name || '', at: new Date().toISOString() }, lists));
    }

    const text = String(input.text || '').trim();
    if (!text) return json(400, { error: 'There’s no post text.' });
    const mode = input.mode === 'schedule' ? 'schedule' : 'queue';
    let dueAt = null;
    if (mode === 'schedule') {
      const t = Date.parse(input.dueAt);
      if (isNaN(t)) return json(400, { error: 'Pick a date and time to schedule it for.' });
      if (t < Date.now() + 60000) return json(400, { error: 'That time has passed. Pick a time in the future.' });
      dueAt = new Date(t).toISOString();
    }
    // The pictures: the writer's own photos (imageUrls, up to four, X's
    // limit), or the one card image (imageUrl).
    const isHttps = (u) => typeof u === 'string' && /^https:\/\//i.test(u);
    const imageUrls = (Array.isArray(input.imageUrls) ? input.imageUrls : []).filter(isHttps).slice(0, 4);
    if (!imageUrls.length && isHttps(input.imageUrl)) imageUrls.push(input.imageUrl);
    // Or a video (an MP4 made by film-kit.js), which goes by itself.
    const videoUrl = isHttps(input.videoUrl) ? input.videoUrl : '';
    if (videoUrl) imageUrls.length = 0;

    // The reply to go out under it (the post's link), if there is one.
    const reply = String(input.reply || '').trim().slice(0, 280);

    const attempt = (withReply) => createAttempt(channel, text, imageUrls, mode, dueAt, withReply ? reply : '', videoUrl);
    let sent = await attempt(!!reply);
    // With a reply it is a thread, which Buffer may not take (its free
    // plan allows one waiting at a time): the post still goes, by itself,
    // and the page is told the reply was left off and why.
    let replyDropped = '';
    if (reply && !sent.ok) {
      replyDropped = sent.refused || ('its format wasn’t accepted: ' + sent.shape);
      sent = await attempt(false);
    }
    if (sent.refused) return json(502, { error: 'Buffer refused the post: ' + sent.refused });
    if (!sent.ok) return json(502, { error: 'Buffer didn’t accept the post’s format: ' + sent.shape });
    const post = sent.post;
    return json(200, { ok: true, id: post ? post.id : null, dueAt: post && post.dueAt ? post.dueAt : dueAt, channel: channel.name || '', reply: reply && !replyDropped ? reply : '', replyDropped });
  } catch (err) {
    return json(502, { error: err.message });
  }
}

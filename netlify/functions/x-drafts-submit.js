// Lets the morning "Apple news brief" (a scheduled Claude task that
// researches and emails On this day in Apple history) file what it found
// as X post drafts. They land in the admin's "Drafts to review" like any
// other draft: nothing is posted until the owner sends one to Buffer.
//
// The brief has no login, so it carries a token of its own in the
// x-brief-token header. Only the token's SHA-256 is kept here, so the
// code can be read without giving the token away. The token can do one
// thing: add drafts for review, a few a day, in the fixed shape below.
//
// POST { "drafts": [ { "kind": "On this day", "text": "...",
//   "post_on": "2026-12-02", "sources": [ { "title": "...", "url": "https://..." } ] } ] }
//
// It can also hand over news stories to reply to ("Reply ideas" in the
// X posts tab): who posted the story and which product it is about. The
// reply itself is written here, from the site's own figures for that
// product, never by the brief; a story about a product the site has no
// figures for is skipped. Nothing is replied to from here either: the
// owner sends each reply by hand.
//   "replies": [ { "headline": "...", "url": "https://article",
//     "product": "iPad mini", "handle": "MacRumors",
//     "post_url": "https://x.com/MacRumors/status/123...",
//     "gist": "One sentence on what the story reports." } ]
// The answer lists each reply just saved with the site's figures for
// its product ("replies_to_write"), so the helper that called can write
// a reply for that particular story and send it back:
//   "reply_texts": [ { "id": "...", "text": "..." } ]
// A reply that passes the check (plain words, no number that is not the
// site's or the story's, at least one of the site's figures) takes the
// place of the set one; any other is refused and the set one stays.
//
// The day's top stories, to share as article posts ("In the news"):
// the headline as published, the article's address and a line of
// context in the brief's own words. The post, its credit and its card
// (with the site's own figure for the product, where it has one) are
// made here. Only from the outlets in NEWS_HOSTS (some three dozen:
// Apple's own newsroom, the Apple sites, the tech press and the big
// news desks), five a day.
//   "articles": [ { "headline": "...", "url": "https://article",
//     "context": "One sentence on what the story reports." } ]
//
// And the homepage's "Did you know?" of the day, in the brief's own
// words as a post (the fact itself is in /daily-fact.json):
//   "fact": { "text": "Did you know? ...", "headline": "3 features",
//     "line": "What the headline means, in a few words." }
// Which fact it is and its link are worked out here; the task supplies
// the wording, and the big headline and line for its card (worked out
// from the post when left out). It takes the place of the plainer draft
// x-drafts-background makes of the same fact.

const crypto = require('crypto');
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : [8, 4, 4, 4, 12].map((n) => crypto.randomBytes(n / 2).toString('hex')).join('-'));
const FactsKit = require('../../public/facts-kit.js');

const TOKEN_SHA256 = '3e75852ff20aed05bd8b422305e5b8f3b1c95413b785fcfc2f660af78607ba63';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ORIGIN = 'https://applesunset.com';
const KINDS = ['On this day', 'Did you know?', 'Coming soon'];
const MAX_PER_CALL = 6;
const MAX_PER_DAY = 12;
const MAX_REPLIES_PER_CALL = 8;
const MAX_REPLIES_PER_DAY = 10;
const NEWS_KIND = 'In the news';
const NEWS_HOSTS = [
  // Apple itself (the Newsroom) and the Apple-only sites.
  'apple.com', 'macrumors.com', '9to5mac.com', 'appleinsider.com', 'macworld.com', 'cultofmac.com', 'macstories.net',
  'sixcolors.com', 'daringfireball.net', 'macobserver.com', 'idownloadblog.com',
  // The tech press.
  'theverge.com', 'engadget.com', 'arstechnica.com', 'techcrunch.com', 'wired.com', 'cnet.com', 'techradar.com',
  'tomsguide.com', 'zdnet.com', 'theregister.com', 'gizmodo.com', 'pcmag.com', 'ifixit.com', 'theinformation.com',
  // News desks that break Apple stories.
  'bloomberg.com', 'reuters.com', 'cnbc.com', 'ft.com', 'wsj.com', 'nytimes.com', 'bbc.co.uk', 'bbc.com',
  'theguardian.com', 'nikkei.com', 'axios.com',
];
const MAX_ARTICLES_PER_CALL = 5;
const MAX_ARTICLES_PER_DAY = 6;

const reply = (statusCode, body) => ({ statusCode, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: JSON.stringify(body) });

function tokenOk(event) {
  const given = String((event.headers || {})['x-brief-token'] || '');
  if (!given) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = Buffer.from(TOKEN_SHA256, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function rest(path, opts) {
  const o = opts || {};
  const res = await fetch(SUPABASE_URL + '/rest/v1/' + path, {
    method: o.method || 'GET',
    headers: Object.assign({ apikey: SERVICE_KEY, Authorization: 'Bearer ' + SERVICE_KEY, 'Content-Type': 'application/json' }, o.headers || {}),
    body: o.body ? JSON.stringify(o.body) : undefined,
  });
  if (!res.ok) throw new Error('Supabase ' + (o.method || 'GET') + ' ' + path.split('?')[0] + ' answered ' + res.status);
  return res.status === 204 || o.method === 'POST' ? null : res.json();
}

const sameText = (a, b) => String(a).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() === String(b).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// The same anniversary told two ways: the same year and two or more of
// the same telling words ("imac", "21.5", "quicktime").
const tellingWords = (t) => String(t).toLowerCase().match(/[a-z0-9][a-z0-9.\-]{3,}/g) || [];
const COMMON = /^(?:this|that|with|from|apple|released|launched|announced|discontinued|years?|today|were|was|have|been|first|after|before|introduced|unveiled)$/;
function sameEvent(a, b) {
  const ya = (String(a).match(/\b(?:19|20)\d\d\b/) || [])[0];
  const yb = (String(b).match(/\b(?:19|20)\d\d\b/) || [])[0];
  if (!ya || ya !== yb) return false;
  const wa = tellingWords(a).filter((w) => !COMMON.test(w) && w !== ya);
  const wb = tellingWords(b).filter((w) => !COMMON.test(w) && w !== yb);
  return wa.filter((w) => wb.indexOf(w) !== -1).length >= 2;
}

// The same news told twice: by two outlets, or as several "X 27.3 is
// out" stories on one release day. Judged from the headline and the line
// of context. The brief is asked to hand each piece of news over once;
// this is the net under it, and it looks back a week.
const NEWS_COMMON = /^(?:apple|apples|the|and|for|with|from|that|this|these|those|its|it|has|have|had|will|would|could|may|might|are|was|were|been|being|new|now|more|most|some|all|out|not|but|you|your|can|how|why|what|when|who|says?|said|report|reports|reported|reportedly|according|rumou?rs?|rumou?red|claims?|leak|leaks|leaked|here|just|still|also|about|into|over|after|before|than|then|they|their|next|last|first|year|years|week|weeks|month|months|today|plans?|planned|planning|expects?|expected|aims?|set|get|gets|coming|come|comes|via|mark|ming-chi|update|updates|feature|features|both|yet|part|off|them|there|which|while|though|only|own|one|two|three|been|does|did|into|onto|ahead|during|until|under|between|across|using|use|used|make|makes|made|bring|brings|give|gives|gave|release|releases|released|launch|launches|launched|announce|announces|announced|confirm|confirms|confirmed)$/;
function newsWords(t) {
  const words = String(t || '').toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ').replace(/[@#]\w+/g, ' ').replace(/[‘’']s\b/g, '').replace(/[‘’']/g, '')
    .match(/[a-z0-9][a-z0-9.+\-]*[a-z0-9+]|[a-z0-9]/g) || [];
  const seen = {};
  words.forEach((w) => {
    // Short words say little ("to", "an", "is") unless they carry a
    // number ("m6", "18").
    if ((w.length < 3 && !/\d/.test(w)) || NEWS_COMMON.test(w)) return;
    // "macs" and "mac", "pros" and "pro" are one word here.
    seen[w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w] = true;
  });
  return Object.keys(seen);
}
// "Apple Releases macOS 27.3", "iOS 27.3 is out": the version a headline
// says has been released (with its beta, where it names one), or ''.
const ORDINALS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8 };
function releasedVersion(headline) {
  const h = String(headline || '').toLowerCase();
  const m = /\b(?:releases?|released|rolls? out|rolling out|seeds?|seeded|ships?|issues?)\s+(?:(?!(?:in|with|for|after|as|to|on)\b)[\w.\-’']+\s+){0,5}?(\d{1,2}\.\d{1,2}(?:\.\d{1,2})?)\b/.exec(h) ||
    /\b(\d{1,2}\.\d{1,2}(?:\.\d{1,2})?)\s+(?:(?:is|are)\s+)?(?:out\b|now available|now rolling out|released|arrives|lands|has arrived|is here)/.exec(h);
  if (!m) return '';
  let stage = '';
  if (/\brelease candidate\b|\brc\b/.test(h)) stage = ' rc';
  else if (/\bbeta\b/.test(h)) {
    const n = /\bbeta\s*(\d+)/.exec(h) || /\b(first|second|third|fourth|fifth|sixth|seventh|eighth)\s+(?:\w+\s+)?beta/.exec(h);
    stage = ' beta ' + (n ? (ORDINALS[n[1]] || n[1]) : '?');
  }
  return m[1] + stage;
}
function sameNews(a, b) {
  const va = releasedVersion(a.headline);
  const vb = releasedVersion(b.headline);
  if (va && vb) return va === vb;
  const wa = newsWords(a.headline + ' ' + (a.context || ''));
  const wb = newsWords(b.headline + ' ' + (b.context || ''));
  const shared = wa.filter((w) => wb.indexOf(w) !== -1).length;
  // Most of the shorter one's words, and half of the longer one's: a
  // story that only covers part of another (a list of Macs inside a list
  // of everything due by March) is its own news.
  return shared >= 4 && shared / Math.max(1, Math.min(wa.length, wb.length)) >= 0.6 &&
    shared / Math.max(1, wa.length, wb.length) >= 0.5;
}

// A post's words made safe to store: no links, hashtags or handles, no
// control characters, single spaces.
const cleanText = (value) => String(value || '')
  .replace(/https?:\/\/\S+/gi, '')
  .replace(/(^|\s)[#@][\w]+/g, '$1')
  .replace(/[\u0000-\u001f\u007f]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

// Today's homepage fact in the brief's wording, filed as a draft. Returns
// { saved: true } or { saved: false, why }.
async function fileFact(text, products, words) {
  const today = new Date().toISOString().slice(0, 10);
  let lock = null;
  try { lock = JSON.parse(((await rest('site_content?select=body&id=eq.daily_fact'))[0] || {}).body || 'null'); } catch (err) { /* none saved */ }
  if (!lock || lock.date !== today || !lock.key) return { saved: false, why: 'today\u2019s fact hasn\u2019t been chosen yet' };
  let facts = [];
  try { facts = await rest('facts?select=*'); } catch (err) { /* the products' own facts will do */ }
  const item = FactsKit.dailyFactPool(products, facts).find((i) => i.key === lock.key);
  if (!item) return { saved: false, why: 'today\u2019s fact is no longer on the site' };
  const about = item.slug ? products.find((p) => p.slug === item.slug) : null;
  const guess = FactsKit.cardGuess(text, { about: about ? about.name : '' });
  const row = {
    kind: 'Did you know?', origin: 'brief', text, sources: [],
    link: ORIGIN + (item.slug ? '/products/' + item.slug + '/' : '/facts/'),
    card: { label: 'Did you know?', title: guess.title || (about ? about.name : ''), headline: words && words.headline ? words.headline : guess.headline, line: words && words.line ? words.line : guess.line, icon: 'auto', source: '', fact_key: item.key },
  };
  const dayAgo = new Date(Date.now() - 20 * 3600000).toISOString();
  const todays = (await rest('x_drafts?select=id,origin,status,card&kind=eq.' + encodeURIComponent('Did you know?') + '&created_at=gte.' + encodeURIComponent(dayAgo)))
    .filter((r) => r.card && r.card.fact_key === item.key);
  if (todays.some((r) => r.origin === 'brief')) return { saved: false, why: 'already drafted' };
  // The site's own plainer draft of this fact, still waiting: reworded
  // in place. One already sent or rejected is left alone.
  const plain = todays.find((r) => r.status === 'new');
  if (plain) {
    await rest('x_drafts?id=eq.' + encodeURIComponent(plain.id), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { text: row.text, origin: row.origin, link: row.link, card: row.card } });
    return { saved: true };
  }
  if (todays.length) return { saved: false, why: 'today\u2019s fact has already been dealt with' };
  await rest('x_drafts', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: [Object.assign({ status: 'new' }, row)] });
  return { saved: true };
}

// One draft made safe to store: plain words of a sensible length, real
// https sources, a date within the next week. null when it isn't usable.
function clean(d, today) {
  if (!d || typeof d !== 'object') return null;
  const kind = KINDS.indexOf(d.kind) !== -1 ? d.kind : null;
  // No links, hashtags or handles of the brief's own: the admin adds the
  // link as a reply under the post, and offers tags from the sources.
  const text = cleanText(d.text);
  if (!kind || text.length < 25 || text.length > 240) return null;
  const sources = (Array.isArray(d.sources) ? d.sources : [])
    .map((s) => ({ title: String((s && s.title) || '').replace(/\s+/g, ' ').trim().slice(0, 80), url: String((s && s.url) || '').trim() }))
    .filter((s) => /^https:\/\/[^\s"'<>]{4,300}$/i.test(s.url))
    .slice(0, 5);
  if (!sources.length) return null;
  let postOn = /^\d{4}-\d{2}-\d{2}$/.test(String(d.post_on || '')) ? String(d.post_on) : today;
  const ahead = Math.round((Date.parse(postOn + 'T00:00:00Z') - Date.parse(today + 'T00:00:00Z')) / 86400000);
  if (!(ahead >= 0 && ahead <= 7)) postOn = today;
  return { kind, text, sources, postOn };
}

// One story made safe to store: a plain headline, the article's https
// address, the product's name, and (if given) the handle and the address
// of the source's own post on X. null when it isn't usable.
function cleanStory(r) {
  if (!r || typeof r !== 'object') return null;
  const plain = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  const headline = plain(r.headline, 160);
  const url = String(r.url || '').trim();
  const product = plain(r.product, 60);
  if (headline.length < 8 || !product || !/^https:\/\/[^\s"'<>]{4,300}$/i.test(url)) return null;
  const handle = (/^@?([A-Za-z0-9_]{1,15})$/.exec(String(r.handle || '').trim()) || [])[1] || '';
  const post = /^https:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status\/(\d{5,25})(?:[/?#].*)?$/i.exec(String(r.post_url || '').trim());
  // What the story reports, in the brief's words: for whoever writes
  // the reply, never posted itself.
  return { headline, url, product, handle, gist: cleanText(r.gist).slice(0, 240), post: post ? { handle: post[1], id: post[2] } : null };
}

// A reply written for one story (by the morning helper, from the story
// and the figures this function gave it), made safe and checked: plain
// words of a sensible length, and no number that is not one of the
// site's own figures for that product or in the story itself. A reply
// has to carry at least one of the site's figures: that is its point.
// { text } or { why }.
const numbersIn = (t) => (String(t || '').match(/\d[\d,]*(?:\.\d+)?/g) || []).map((m) => m.replace(/,/g, '').replace(/\.$/, ''));
function checkReplyText(given, facts, story) {
  const text = cleanText(given).replace(/\s*[\u2014\u2013]\s*/g, ', ');
  if (text.length < 30) return { why: 'too short to be a reply' };
  if (text.length > 240) return { why: 'longer than 240 characters' };
  const mine = facts.numbers;
  const theirs = numbersIn(story.headline + ' ' + (story.gist || '') + ' ' + facts.model + ' ' + facts.family);
  const used = numbersIn(text);
  const stray = used.filter((v) => mine.indexOf(v) === -1 && theirs.indexOf(v) === -1);
  if (stray.length) return { why: 'it gives a number (' + stray.join(', ') + ') that is in neither the site\u2019s figures nor the story' };
  if (!used.some((v) => mine.indexOf(v) !== -1)) return { why: 'it uses none of the site\u2019s figures' };
  return { text };
}

// One story to share, made safe to store: a plain headline, the
// article's https address on one of the outlets, and a line of context
// with no links, tags or handles. null when it isn't usable.
function cleanArticle(a) {
  if (!a || typeof a !== 'object') return null;
  const plain = (v, max) => String(v || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
  const headline = plain(a.headline, 160);
  const url = String(a.url || '').trim();
  if (headline.length < 12 || !/^https:\/\/[^\s"'<>]{4,300}$/i.test(url)) return null;
  let host = '';
  try { host = new URL(url).hostname.toLowerCase(); } catch (e) { return null; }
  if (!NEWS_HOSTS.some((h) => host === h || host.slice(-h.length - 1) === '.' + h)) return null;
  const handle = (/^@?([A-Za-z0-9_]{1,15})$/.exec(String(a.handle || '').trim()) || [])[1] || '';
  return { headline, url, context: cleanText(a.context).slice(0, 220), handle };
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'POST only.' });
  if (!tokenOk(event)) return reply(401, { error: 'Not allowed.' });
  if (!SUPABASE_URL || !SERVICE_KEY) return reply(500, { error: 'Not configured.' });
  let body;
  try { body = JSON.parse(String(event.body || '').slice(0, 30000)); } catch (e) { return reply(400, { error: 'The body must be JSON.' }); }
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const asked = (Array.isArray(body && body.drafts) ? body.drafts : []).slice(0, MAX_PER_CALL);
  const usable = asked.map((d) => clean(d, today)).filter(Boolean);
  const stories = (Array.isArray(body && body.replies) ? body.replies : []).slice(0, MAX_REPLIES_PER_CALL).map(cleanStory).filter(Boolean);
  const articles = (Array.isArray(body && body.articles) ? body.articles : []).slice(0, MAX_ARTICLES_PER_CALL).map(cleanArticle).filter(Boolean);
  const rewrites = (Array.isArray(body && body.reply_texts) ? body.reply_texts : []).slice(0, MAX_REPLIES_PER_CALL)
    .filter((r) => r && /^[0-9a-f-]{36}$/i.test(String(r.id || '')) && typeof r.text === 'string');
  const factText = cleanText(body && body.fact && body.fact.text);
  const factWords = {
    headline: cleanText(body && body.fact && body.fact.headline).slice(0, 28),
    line: cleanText(body && body.fact && body.fact.line).slice(0, 130),
  };
  const factUsable = factText.length >= 25 && factText.length <= 240;
  if (!usable.length && !stories.length && !articles.length && !factUsable && !rewrites.length) return reply(400, { error: 'Nothing usable. A draft needs a kind (' + KINDS.join(', ') + '), 25 to 240 characters of text and at least one https source. A reply needs a headline, the article\u2019s https url and a product. An article needs a headline and its https url on one of the ' + NEWS_HOSTS.length + ' news sites the scan covers.' });

  try {
    const since = new Date(Date.now() - 365 * 86400000).toISOString();
    const recent = await rest('x_drafts?select=kind,origin,text,created_at&created_at=gte.' + encodeURIComponent(since) + '&order=created_at.desc&limit=500');
    const dayAgo = Date.now() - 20 * 3600000;
    let room = MAX_PER_DAY - recent.filter((r) => r.origin === 'brief' && r.kind !== 'Reply' && r.kind !== NEWS_KIND && Date.parse(r.created_at) > dayAgo).length;
    const fortnight = Date.now() - 14 * 86400000;
    const products = (await rest('products?select=*')).map((p) => Object.assign({}, p, { name: FactsKit.appleName(p.name), category: FactsKit.appleName(p.category) }));
    FactsKit.setCardProducts(products);
    // Accounts taken off the list in the admin are left alone.
    let people = [];
    try { people = JSON.parse(((await rest('site_content?select=body&id=eq.x-accounts'))[0] || {}).body || '[]'); } catch (e) { /* the built-in list */ }
    FactsKit.xHideAccounts((Array.isArray(people) ? people : []).filter((a) => a && a.off).map((a) => a.handle));

    const saved = [];
    const skipped = [];
    usable.forEach((d) => {
      if (room <= 0) { skipped.push({ text: d.text, why: 'the day\u2019s limit of ' + MAX_PER_DAY + ' is reached' }); return; }
      const twin = recent.concat(saved).find((r) => sameText(r.text, d.text) || (Date.parse(r.created_at || new Date().toISOString()) > fortnight && sameEvent(r.text, d.text)));
      if (twin) { skipped.push({ text: d.text, why: 'already drafted' }); return; }
      // The page of the site that the post is about is its link; the
      // product it names has its icon on the card.
      const page = FactsKit.pageNamed(d.text, products);
      const product = FactsKit.productNamed(d.text, products);
      const guess = FactsKit.cardGuess(d.text, { about: product ? product.name : '' });
      const card = { label: d.kind, title: guess.title, headline: guess.headline, line: guess.line, icon: 'auto', source: '', post_on: d.postOn };
      // An anniversary's card is headed with its date: the day it is for,
      // not the day the brief happened to find it.
      const year = d.kind === 'On this day' ? (d.text.match(/\b((?:19|20)\d\d)\b/) || [])[1] : null;
      if (year) {
        const when = new Date(Date.UTC(Number(year), Number(d.postOn.slice(5, 7)) - 1, Number(d.postOn.slice(8, 10))));
        card.title = when.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).replace(/,/g, '');
        const ago = Number(d.postOn.slice(0, 4)) - Number(year);
        if (!/\d/.test(card.headline) && ago > 0) card.headline = ago + (ago === 1 ? ' year ago' : ' years ago');
      }
      saved.push({ kind: d.kind, origin: 'brief', text: d.text, link: page ? ORIGIN + page.path : null, sources: d.sources, card, status: 'new' });
      room -= 1;
    });
    // Stories to reply to. Each needs an account of the checked list
    // (the handle given, or the one whose site the article is on) and a
    // product line the site has figures for; the reply is those figures.
    const repliesSaved = [];
    const repliesSkipped = [];
    if (stories.length) {
      const threeDays = new Date(Date.now() - 3 * 86400000).toISOString();
      const earlier = await rest('x_drafts?select=card,created_at&kind=eq.Reply&created_at=gte.' + encodeURIComponent(threeDays) + '&order=created_at.desc&limit=200');
      const was = (row) => (row && row.card && row.card.reply) || {};
      let replyRoom = MAX_REPLIES_PER_DAY - earlier.filter((r) => Date.parse(r.created_at) > dayAgo).length;
      stories.forEach((s) => {
        const skip = (why) => repliesSkipped.push({ headline: s.headline, why });
        if (replyRoom <= 0) return skip('the day\u2019s limit of ' + MAX_REPLIES_PER_DAY + ' is reached');
        const account = FactsKit.xAccountFor(s.handle, s.url);
        if (!account) return skip('its source isn\u2019t one of the accounts the site replies to');
        const idea = FactsKit.xReplyIdea(s.product, products, today);
        if (!idea) return skip('the site has no figures for \u201c' + s.product + '\u201d');
        const all = earlier.concat(repliesSaved);
        // The same story again, or the same thing said to the same account today.
        if (all.find((r) => was(r).article_url === s.url)) return skip('already listed');
        if (all.find((r) => was(r).handle === account.handle && was(r).family === idea.family && Date.parse(r.created_at || new Date().toISOString()) > dayAgo)) return skip('a reply to ' + account.name + ' about the ' + idea.family + ' is already listed');
        // The source's own post, only when it really is that account's.
        const postUrl = s.post && s.post.handle.toLowerCase() === account.handle.toLowerCase() ? 'https://x.com/' + account.handle + '/status/' + s.post.id : '';
        repliesSaved.push({
          kind: 'Reply', origin: 'brief', text: idea.text, status: 'new',
          link: idea.product.slug ? ORIGIN + '/products/' + idea.product.slug + '/' : null,
          sources: [{ title: s.headline.slice(0, 80), url: s.url }],
          card: { reply: { handle: account.handle, name: account.name, headline: s.headline, article_url: s.url, post_url: postUrl, family: idea.family, product: idea.product.name, asked: s.product, gist: s.gist } },
        });
        replyRoom -= 1;
      });
    }
    // Replies written story by story. The reply saved above says the
    // site's figure in a set form; the helper is handed each story with
    // the figures (replies_to_write, below) and sends back a reply of
    // its own for each. One that passes the check takes the set form's
    // place; one that doesn't is refused and the set form stays.
    const rewritten = [];
    if (rewrites.length) {
      const mine = await rest('x_drafts?select=id,kind,origin,status,card,created_at&id=in.(' + rewrites.map((r) => encodeURIComponent(r.id)).join(',') + ')');
      for (const r of rewrites) {
        const row = (mine || []).find((m) => m.id === r.id);
        const was = (row && row.card && row.card.reply) || {};
        const say = (why) => rewritten.push(Object.assign({ id: r.id, saved: !why }, why ? { why } : {}));
        if (!row || row.kind !== 'Reply' || row.origin !== 'brief') { say('no such reply'); continue; }
        if (row.status !== 'new' || Date.parse(row.created_at) < dayAgo) { say('that reply has already been dealt with'); continue; }
        const facts = FactsKit.xReplyFacts(was.asked || was.family || was.product, products, today);
        if (!facts) { say('the site has no figures for it now'); continue; }
        const checked = checkReplyText(r.text, facts, { headline: was.headline, gist: was.gist });
        if (!checked.text) { say(checked.why); continue; }
        await rest('x_drafts?id=eq.' + encodeURIComponent(r.id), { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: { text: checked.text, card: Object.assign({}, row.card, { reply: Object.assign({}, was, { written: true }) }) } });
        say('');
      }
    }
    // Stories to share. The post is the headline, the brief's line of
    // context and the credit, with the article's link in it; the card is
    // the news card, carrying the site's own figure where it has one.
    const articlesSaved = [];
    const articlesSkipped = [];
    if (articles.length) {
      const month = new Date(Date.now() - 30 * 86400000).toISOString();
      const earlier = await rest('x_drafts?select=link,card,text,created_at&kind=eq.' + encodeURIComponent(NEWS_KIND) + '&created_at=gte.' + encodeURIComponent(month) + '&order=created_at.desc&limit=300');
      const weekAgo = Date.now() - 7 * 86400000;
      let newsRoom = MAX_ARTICLES_PER_DAY - earlier.filter((r) => Date.parse(r.created_at) > dayAgo).length;
      articles.forEach((a) => {
        const skip = (why) => articlesSkipped.push({ headline: a.headline, why });
        if (newsRoom <= 0) return skip('the day\u2019s limit of ' + MAX_ARTICLES_PER_DAY + ' is reached');
        if (earlier.concat(articlesSaved).find((r) => r.link === a.url || sameText((r.card && r.card.line) || '', a.headline))) return skip('already listed');
        // The same news from another outlet, or another angle on the same
        // release: one post is enough. Drafts of the last week count,
        // whatever became of them (one turned down should not come back).
        const twin = earlier.filter((r) => Date.parse(r.created_at) > weekAgo).concat(articlesSaved).find((r) => {
          const line = (r.card && r.card.line) || '';
          // A draft's words are its headline, the context, then the credit.
          const rest = String(r.text || '').replace(line, ' ').replace(/\bvia\s+@?\w+\s*$/i, ' ');
          return line && sameNews({ headline: a.headline, context: a.context }, { headline: line, context: rest });
        });
        if (twin) return skip('the same news as \u201c' + ((twin.card && twin.card.line) || '') + '\u201d, already drafted');
        const account = FactsKit.xAccountFor(a.handle, a.url);
        const site = FactsKit.linkSite(a.url);
        const fits = (t) => FactsKit.xPostLength(FactsKit.xPostText(t, { products, link: a.url })) <= 280;
        const text = FactsKit.articlePostText({ title: a.headline, site, via: account ? account.handle : '' }, { context: a.context, fits });
        const angle = FactsKit.articleAngle(a.headline, products, today);
        articlesSaved.push({
          kind: NEWS_KIND, origin: 'brief', status: 'new', text, link: a.url,
          sources: [{ title: site || 'Article', url: a.url }],
          card: { label: NEWS_KIND, layout: 'news', line: a.headline, headline: angle ? angle.figure + ' ' + angle.meaning : '', title: '', icon: 'auto', source: site ? 'Source: ' + site.charAt(0).toUpperCase() + site.slice(1) : '' },
        });
        newsRoom -= 1;
      });
    }
    const rows = saved.concat(repliesSaved, articlesSaved);
    // Each with an id of its own, so a reply can be found again when its
    // words come back. (Rows of one insert must share their columns,
    // which these do.)
    rows.forEach((r) => { r.id = newId(); });
    if (rows.length) await rest('x_drafts', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: rows });
    // The stories just listed, with what the site knows about each line.
    const toWrite = repliesSaved.map((r) => {
      const was = r.card.reply;
      const facts = FactsKit.xReplyFacts(was.asked, products, today);
      return facts ? { id: r.id, replying_to: was.name, headline: was.headline, gist: was.gist || '', product: facts.family, figures: facts.lines, plain_reply: r.text } : null;
    }).filter(Boolean);
    const fact = factUsable ? await fileFact(factText, products, factWords)
      : body && body.fact ? { saved: false, why: 'the fact post needs 25 to 240 characters of text' } : null;
    return reply(200, Object.assign({ saved: saved.length, skipped, replies_saved: repliesSaved.length, replies_skipped: repliesSkipped },
      toWrite.length ? { replies_to_write: toWrite } : {},
      rewrites.length ? { reply_texts_saved: rewritten.filter((r) => r.saved).length, reply_texts: rewritten } : {},
      articles.length || (body && body.articles) ? { articles_saved: articlesSaved.length, articles_skipped: articlesSkipped } : {},
      fact ? { fact_saved: fact.saved, fact_skipped: fact.saved ? '' : fact.why } : {}));
  } catch (err) {
    console.error('x-drafts-submit failed:', err);
    return reply(502, { error: 'Could not save the drafts: ' + err.message });
  }
};

// For the tests.
exports._sameNews = sameNews;
exports._checkReplyText = checkReplyText;
exports._releasedVersion = releasedVersion;

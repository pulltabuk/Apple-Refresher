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
//     "post_url": "https://x.com/MacRumors/status/123..." } ]

const crypto = require('crypto');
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

// One draft made safe to store: plain words of a sensible length, real
// https sources, a date within the next week. null when it isn't usable.
function clean(d, today) {
  if (!d || typeof d !== 'object') return null;
  const kind = KINDS.indexOf(d.kind) !== -1 ? d.kind : null;
  // No links, hashtags or handles of the brief's own: the admin adds the
  // link as a reply under the post, and offers tags from the sources.
  const text = String(d.text || '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/(^|\s)[#@][\w]+/g, '$1')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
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
  return { headline, url, product, handle, post: post ? { handle: post[1], id: post[2] } : null };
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
  if (!usable.length && !stories.length) return reply(400, { error: 'Nothing usable. A draft needs a kind (' + KINDS.join(', ') + '), 25 to 240 characters of text and at least one https source. A reply needs a headline, the article\u2019s https url and a product.' });

  try {
    const since = new Date(Date.now() - 365 * 86400000).toISOString();
    const recent = await rest('x_drafts?select=kind,origin,text,created_at&created_at=gte.' + encodeURIComponent(since) + '&order=created_at.desc&limit=500');
    const dayAgo = Date.now() - 20 * 3600000;
    let room = MAX_PER_DAY - recent.filter((r) => r.origin === 'brief' && r.kind !== 'Reply' && Date.parse(r.created_at) > dayAgo).length;
    const fortnight = Date.now() - 14 * 86400000;
    const products = (await rest('products?select=*')).map((p) => Object.assign({}, p, { name: FactsKit.appleName(p.name), category: FactsKit.appleName(p.category) }));
    FactsKit.setCardProducts(products);

    const saved = [];
    const skipped = [];
    usable.forEach((d) => {
      if (room <= 0) { skipped.push({ text: d.text, why: 'the day\u2019s limit of ' + MAX_PER_DAY + ' is reached' }); return; }
      const twin = recent.concat(saved).find((r) => sameText(r.text, d.text) || (Date.parse(r.created_at || new Date().toISOString()) > fortnight && sameEvent(r.text, d.text)));
      if (twin) { skipped.push({ text: d.text, why: 'already drafted' }); return; }
      // A product of the site's that the post is about: its page is the
      // post's link, and its icon is on the card.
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
      saved.push({ kind: d.kind, origin: 'brief', text: d.text, link: product && product.slug ? ORIGIN + '/products/' + product.slug + '/' : null, sources: d.sources, card, status: 'new' });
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
          card: { reply: { handle: account.handle, name: account.name, headline: s.headline, article_url: s.url, post_url: postUrl, family: idea.family, product: idea.product.name } },
        });
        replyRoom -= 1;
      });
    }
    const rows = saved.concat(repliesSaved);
    if (rows.length) await rest('x_drafts', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: rows });
    return reply(200, { saved: saved.length, skipped, replies_saved: repliesSaved.length, replies_skipped: repliesSkipped });
  } catch (err) {
    console.error('x-drafts-submit failed:', err);
    return reply(502, { error: 'Could not save the drafts: ' + err.message });
  }
};

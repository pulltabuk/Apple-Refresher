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

const crypto = require('crypto');
const FactsKit = require('../../public/facts-kit.js');

const TOKEN_SHA256 = '3e75852ff20aed05bd8b422305e5b8f3b1c95413b785fcfc2f660af78607ba63';
const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const ORIGIN = 'https://applesunset.com';
const KINDS = ['On this day', 'Did you know?', 'Coming soon'];
const MAX_PER_CALL = 6;
const MAX_PER_DAY = 12;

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

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return reply(405, { error: 'POST only.' });
  if (!tokenOk(event)) return reply(401, { error: 'Not allowed.' });
  if (!SUPABASE_URL || !SERVICE_KEY) return reply(500, { error: 'Not configured.' });
  let body;
  try { body = JSON.parse(String(event.body || '').slice(0, 30000)); } catch (e) { return reply(400, { error: 'The body must be JSON.' }); }
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const asked = (Array.isArray(body && body.drafts) ? body.drafts : []).slice(0, MAX_PER_CALL);
  const usable = asked.map((d) => clean(d, today)).filter(Boolean);
  if (!usable.length) return reply(400, { error: 'No usable drafts: each needs a kind (' + KINDS.join(', ') + '), 25 to 240 characters of text and at least one https source.' });

  try {
    const since = new Date(Date.now() - 365 * 86400000).toISOString();
    const recent = await rest('x_drafts?select=kind,origin,text,created_at&created_at=gte.' + encodeURIComponent(since) + '&order=created_at.desc&limit=500');
    const dayAgo = Date.now() - 20 * 3600000;
    let room = MAX_PER_DAY - recent.filter((r) => r.origin === 'brief' && Date.parse(r.created_at) > dayAgo).length;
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
    if (saved.length) await rest('x_drafts', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: saved });
    return reply(200, { saved: saved.length, skipped });
  } catch (err) {
    console.error('x-drafts-submit failed:', err);
    return reply(502, { error: 'Could not save the drafts: ' + err.message });
  }
};

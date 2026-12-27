// "Describe one" on the admin's X posts page: Claude draws a poster
// picture, or a short moving picture, from a few words. The drawing comes
// back as plain shapes, checked by public/film-kit.js here and again in
// the browser, which turns them into the PNG or MP4 that goes on the post.
//
// Claude is reached through Netlify's AI Gateway, as in the "Our
// Countdowns" app: Netlify supplies the key and takes the cost from the
// site's credits, so there is a daily limit. For the site owner only.

import FilmKit from '../../public/film-kit.js';
import owner from '../lib/owner.js';

const MODEL = 'claude-opus-5-5';
const MAX_A_DAY = 40;
const COUNT_ID = 'x-draw-count';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const oneLine = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const url = () => process.env.SUPABASE_URL;
const headers = () => ({ apikey: process.env.SUPABASE_SERVICE_ROLE_KEY, Authorization: 'Bearer ' + process.env.SUPABASE_SERVICE_ROLE_KEY, 'Content-Type': 'application/json' });
async function readRow(id) {
  const res = await fetch(url() + '/rest/v1/site_content?select=body&id=eq.' + id, { headers: headers() });
  if (!res.ok) throw new Error('the site\u2019s data answered ' + res.status);
  const rows = await res.json();
  try { return rows[0] ? JSON.parse(rows[0].body) : null; } catch (e) { return null; }
}
async function saveRow(id, body) {
  const res = await fetch(url() + '/rest/v1/site_content', { method: 'POST', headers: Object.assign({ Prefer: 'resolution=merge-duplicates,return=minimal' }, headers()), body: JSON.stringify({ id, body: JSON.stringify(body) }) });
  if (!res.ok) throw new Error('the site\u2019s data answered ' + res.status);
}

const WHY = {
  off: 'Drawing isn\u2019t switched on for this site yet: turn on AI features for the project in Netlify.',
  busy: 'Claude is busy just now. Try again in a minute.',
  slow: 'That one took too long. Try again, or describe something simpler.',
  refused: 'Claude wouldn\u2019t draw that one. Try describing it differently.',
  empty: 'The drawing came back empty. Try again, or describe it differently.',
  failed: 'The drawing didn\u2019t work. Try again in a minute.',
};

async function draw(words, moving) {
  if (!process.env.ANTHROPIC_API_KEY) return { why: 'off' };
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic();
  try {
    const stream = client.messages.stream({
      model: MODEL,
      max_tokens: 12000,
      output_config: { effort: 'low' }, // quick, well inside the function's time limit
      system: moving ? FilmKit.FILM_BRIEF : FilmKit.STILL_BRIEF,
      messages: [{ role: 'user', content: (moving ? 'Make a moving picture of: ' : 'Draw: ') + words }],
    }, { timeout: 52000, maxRetries: 0 });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') return { why: 'refused' };
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    const art = FilmKit.cleanArt(text, moving);
    if (FilmKit.countShapes(art) < 3) return { why: 'empty' };
    return { art, usage: { input: msg.usage.input_tokens, output: msg.usage.output_tokens } };
  } catch (e) {
    console.error('x-draw failed:', e && e.status, e && e.message);
    if (e instanceof Anthropic.APIConnectionTimeoutError) return { why: 'slow' };
    if (e instanceof Anthropic.RateLimitError || (e && (e.status === 529 || e.status === 503))) return { why: 'busy' };
    return { why: 'failed', said: oneLine(e && e.message, 160) };
  }
}

// A one-time check that drawing works on this site, taken out again once
// it has been read. Each of the two fixed scenes can be drawn once only.
const CHECKS = {
  still: 'the original Bondi Blue iMac G3 on a beach at sunrise, with palm trees',
  film: 'an orange sun setting behind the first iPod as it dances to music on a hill, with musical notes floating up',
};
async function selfCheck(kind) {
  const id = 'x-draw-check-' + kind;
  const had = await readRow(id);
  if (had) return json(200, had);
  await saveRow(id, { state: 'drawing' });
  const started = Date.now();
  const made = await draw(CHECKS[kind], kind === 'film');
  const out = Object.assign({ on: !!process.env.ANTHROPIC_API_KEY, seconds: Math.round((Date.now() - started) / 100) / 10 }, made);
  await saveRow(id, out);
  return json(200, out);
}

export default async (req) => {
  if (req.method === 'GET') {
    const kind = new URL(req.url).searchParams.get('check');
    if (kind === 'still' || kind === 'film') { try { return await selfCheck(kind); } catch (e) { return json(502, { error: e.message }); } }
    return json(200, { on: !!process.env.ANTHROPIC_API_KEY });
  }
  if (req.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed' });
  const denied = await owner.ownerCheck({ headers: { authorization: req.headers.get('authorization') || '' } });
  if (denied) return json(denied.statusCode, { ok: false, error: denied.error });
  const body = await req.json().catch(() => ({}));
  const words = oneLine(body.words, 400);
  if (words.length < 3) return json(400, { ok: false, error: 'Describe it first, in a few words or a sentence.' });
  try {
    const today = new Date().toISOString().slice(0, 10);
    const count = await readRow(COUNT_ID);
    const used = count && count.day === today ? Number(count.used) || 0 : 0;
    if (used >= MAX_A_DAY) return json(429, { ok: false, error: 'That\u2019s ' + MAX_A_DAY + ' drawings today, which is the limit. Try again tomorrow.' });
    await saveRow(COUNT_ID, { day: today, used: used + 1 });
  } catch (e) {
    return json(502, { ok: false, error: 'Couldn\u2019t check today\u2019s limit: ' + e.message + '.' });
  }
  const made = await draw(words, !!body.moving);
  if (!made.art) return json(200, { ok: false, error: WHY[made.why] || WHY.failed });
  return json(200, { ok: true, art: made.art, moving: !!body.moving });
};

export const config = { path: '/api/x-draw' };

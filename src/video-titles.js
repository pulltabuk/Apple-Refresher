// The titles of the videos on product pages, for the small video card.
// YouTube and Vimeo each give a video's title (and Vimeo its picture) to
// anyone who asks, with no key. Asked once per video: the answers are
// kept in site_content ("video_titles") so a build only asks about
// videos it has not seen. Nothing here can fail a build: a video with no
// answer is titled after its product.
const FactsKit = require('../public/facts-kit.js');

const MAX_NEW = 25; // asked about in one build
const WAIT_MS = 4000;

// The embed address without its start time: one entry per video.
function keyOf(src) {
  return String(src || '').split('?')[0];
}

function askUrl(key) {
  let m = /youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})$/.exec(key);
  if (m) return 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + m[1]);
  m = /player\.vimeo\.com\/video\/(\d+)$/.exec(key);
  if (m) return 'https://vimeo.com/api/oembed.json?url=' + encodeURIComponent('https://vimeo.com/' + m[1]);
  return '';
}

function tidy(text, max) {
  return String(text == null ? '' : text).replace(/\s+/g, ' ').trim().slice(0, max);
}

async function ask(key) {
  const url = askUrl(key);
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(WAIT_MS) });
    if (!res.ok) return null;
    const data = await res.json();
    const title = tidy(data && data.title, 140);
    if (!title) return null;
    const entry = { title };
    // Vimeo has no picture address that can be worked out from the video's own.
    const thumb = tidy(data.thumbnail_url, 400);
    if (/vimeo/.test(key) && /^https:\/\/[a-z0-9.-]+\.vimeocdn\.com\//i.test(thumb)) entry.thumb = thumb;
    return entry;
  } catch (err) {
    return null;
  }
}

// { "<embed address>": { title, thumb? } } for the products' videos.
async function load(products, supabaseUrl, serviceKey) {
  const keys = [];
  (products || []).forEach((p) => {
    const info = FactsKit.videoInfo(p.video_url);
    if (info && info.kind === 'embed' && keys.indexOf(keyOf(info.src)) === -1) keys.push(keyOf(info.src));
  });
  if (!keys.length || !(supabaseUrl && serviceKey)) return {};
  let known = {};
  let supabase = null;
  try {
    const { createClient } = require('@supabase/supabase-js');
    supabase = createClient(supabaseUrl, serviceKey);
    const { data } = await supabase.from('site_content').select('body').eq('id', 'video_titles').maybeSingle();
    const parsed = JSON.parse((data && data.body) || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) known = parsed;
  } catch (err) {
    known = {};
  }
  const fresh = keys.filter((k) => !(known[k] && known[k].title)).slice(0, MAX_NEW);
  if (!fresh.length) return known;
  const answers = await Promise.all(fresh.map(ask));
  let added = 0;
  fresh.forEach((k, i) => { if (answers[i]) { known[k] = answers[i]; added += 1; } });
  console.log('Video titles: asked about ' + fresh.length + ', got ' + added + '.');
  if (added && supabase) {
    try {
      const { error } = await supabase.from('site_content').upsert({ id: 'video_titles', body: JSON.stringify(known) });
      if (error) console.log('Could not save video titles: ' + error.message);
    } catch (err) {
      console.log('Could not save video titles.');
    }
  }
  return known;
}

module.exports = { load, keyOf };

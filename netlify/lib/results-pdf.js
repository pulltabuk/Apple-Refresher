// The Monday report as a one-page infographic: a complete A4 web page that
// the scheduled task prints to PDF and attaches to the email. It loads
// nothing itself; the task puts the site's font in place of FONT_HERE.

const SITE = 'https://applesunset.com';
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Millions in short, so they fit: 1.28m.
const n = (v) => (v >= 1e6 ? (v / 1e6).toFixed(2).replace(/\.?0+$/, '') + 'm' : whole(v));
const whole = (v) => Math.round(v || 0).toLocaleString('en-GB');
const day = (d, o) => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'UTC', day: 'numeric', month: 'long' }, o)).format(new Date(d + 'T00:00:00Z'));
const short = (d) => day(d, { month: 'short' });
const word = (v, one, many) => (v === 1 ? one : many || one + 's');

const SUN = '<svg class="sun" viewBox="0 0 46 23"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#ffd166"/><stop offset="1" stop-color="#f29a3b"/></linearGradient></defs><path d="M8 15.5a15 15 0 0 1 30 0z" fill="url(#s)"/><path d="M2 21h42" stroke="#fff" stroke-width="3" stroke-linecap="round"/></svg>';
const arrow = (way) => '<svg class="arrow" viewBox="0 0 12 12"><path d="' + (way === 'up' ? 'M6 1l5 6H8v4H4V7H1z' : way === 'down' ? 'M6 11L1 5h3V1h4v4h3z' : 'M1 5h10v2H1z') + '" fill="currentColor"/></svg>';

// Change since the week before: an arrow, words, and green or amber.
// "better" is which way is good; a better place in the results is a lower
// number, but the arrow still points up when it improves.
function change(now, was, better, say) {
  const same = now === was;
  const good = better === 'up' ? now > was : now < was;
  return '<span class="change ' + (same ? 'is-same' : good ? 'is-good' : 'is-bad') + '">' + arrow(same ? '' : (better === 'up') === (now > was) ? 'up' : 'down') + esc(same ? 'Same as last time' : say) + '</span>';
}

function tile(label, value, chip, note) {
  return '<div class="tile"><h2>' + label + '</h2><div class="big">' + value + '</div>' + chip + '<p>' + note + '</p></div>';
}

// Thirteen weeks of bars: the report's own week is dark, and the last and
// the best are the only ones with numbers on.
function chart(title, weeks, key, partial) {
  const W = 330; const H = 118; const top = 20; const gap = 5; const bar = (W - gap * (weeks.length - 1)) / weeks.length;
  const max = Math.max(1, ...weeks.map((w) => w[key]));
  const end = weeks.length - 1;
  const best = weeks.findIndex((w) => w[key] === max);
  const bars = weeks.map((w, i) => {
    const h = w[key] ? Math.max(2, (w[key] / max) * (H - top)) : 0; const x = i * (bar + gap); const r = Math.min(4, h / 2);
    const shape = h ? '<path d="M' + x.toFixed(1) + ' ' + H + 'v' + (-(h - r)).toFixed(1) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (bar - 2 * r).toFixed(1) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (h - r).toFixed(1) + 'z" fill="' + (i === end ? '#133f66' : '#7ba7c7') + '"/>' : '';
    // The best week's number would touch the last one's if side by side.
    const label = i === end || (i === best && end - best > 4 && w[key]);
    const at = i === end ? W : Math.max(14, x + bar / 2);
    // The last number is wider than its bar: it clears the ones beside it.
    const wide = i === end ? Math.ceil((n(w[key]).length * 7) / (bar + gap)) : 1;
    const tall = Math.max(...weeks.slice(i + 1 - wide, i + 1).map((v) => (v[key] / max) * (H - top)));
    return shape + (label ? '<text x="' + at.toFixed(1) + '" y="' + (H - tall - 6).toFixed(1) + '" text-anchor="' + (i === end ? 'end' : 'middle') + '" class="' + (i === end ? 'now' : '') + '">' + n(w[key]) + '</text>' : '');
  }).join('');
  return '<div class="card"><h2>' + title + '</h2><svg class="chart" viewBox="0 0 ' + W + ' ' + (H + 20) + '">' + bars
    + '<path d="M0 ' + (H + 0.5) + 'h' + W + '" stroke="#b9cbda"/><text x="0" y="' + (H + 16) + '">' + esc(short(weeks[0].start)) + '</text><text x="' + W + '" y="' + (H + 16) + '" text-anchor="end" class="now">This report' + (partial ? ', part of the week' : '') + '</text></svg></div>';
}

// Where a search sits in Google's results, from 1 to 20 (two pages).
function track(place) {
  const at = (p) => ((Math.min(20, Math.max(1, p)) - 1) / 19) * 100;
  const x = at(place);
  return '<div class="track"><div class="line"><i class="aim" style="width:' + at(3).toFixed(1) + '%"></i><i class="turn" style="left:' + at(10.5).toFixed(1) + '%"></i><b style="left:' + x.toFixed(1) + '%">' + Math.round(place) + '</b></div>'
    + '<div class="ends"><span>Top 3: aim here</span><span style="position:absolute;left:' + at(10.5).toFixed(1) + '%;padding-left:6px">Page 2</span></div></div>';
}

function resultsPage(data) {
  const g = data.google;
  if (!g || !g.total) return null;
  const { now, was, to } = g.total;
  const partial = to < data.end;
  const more = (a, b, w) => n(Math.abs(a - b)) + ' ' + (a > b ? 'more' : 'fewer') + ' than last time' + (w || '');
  const verdict = now.clicks > was.clicks ? 'More people came from Google this week' : now.clicks < was.clicks ? 'Fewer people came from Google this week' : 'As many people came from Google as last time';
  const place = now.place; const wasPlace = was.place;
  const moved = place && wasPlace ? Math.round((place - wasPlace) * 10) / 10 : 0;
  const per = now.shown ? Math.round(now.shown / Math.max(1, now.clicks)) : 0;

  const todo = g.todo.map((s, i) => {
    const win = g.wins.find((w) => w.path === s.path && s.title.includes('\u201c' + w.query + '\u201d'));
    const text = win ? 'Shown ' + n(win.shown) + ' ' + word(win.shown, 'time') + ' in 4 weeks. Use those exact words on the <a href="' + esc(SITE + s.path) + '">' + esc(win.name) + '</a> page.' : esc(s.text) + ' <a href="' + esc(SITE + s.path) + '">See page</a>';
    return '<li><span class="num">' + (i + 1) + '</span><div class="what"><strong>' + esc(s.title) + '</strong><p>' + text + '</p></div>' + (win ? track(win.place) : '') + '</li>';
  }).join('');

  const list = (title, rows, none) => {
    const most = Math.max(1, ...rows.map((r) => r.clicks));
    return '<div class="card"><h2>' + title + '</h2>' + (rows.length ? '<ul class="rows">' + rows.map((r) => '<li><span class="name">' + r.label + '</span><span class="meter"><i style="width:' + Math.max(6, (r.clicks / most) * 100).toFixed(0) + '%"></i></span><span class="count">' + n(r.clicks) + '</span></li>').join('') + '</ul>' : '<p class="none">' + none + '</p>') + '</div>';
  };
  const searches = g.searches.filter((r) => r.clicks).slice(0, 4).map((r) => ({ clicks: r.clicks, label: esc(r.key) }));
  const pages = g.pages.filter((r) => r.clicks).slice(0, 4).map((r) => ({ clicks: r.clicks, label: '<a href="' + esc(SITE + r.key) + '">' + esc(r.name) + '</a>' }));

  const a = data.added; const photos = a.albums.reduce((sum, x) => sum + x.photos, 0);
  const put = [[a.products.length, 'product'], [photos, 'photo'], [a.facts.length, 'fact'], [a.posts.length, 'X post']].map(([v, w]) => '<div><b>' + n(v) + '</b>' + word(v, w) + '</div>').join('');

  return '<!DOCTYPE html><html lang="en-GB"><head><meta charset="utf-8"><title>Apple Sunset results, ' + esc(day(data.week) + ' to ' + day(data.end)) + '</title><style>'
    + '@font-face{font-family:Inter;src:url(FONT_HERE) format("woff2");font-weight:100 900}'
    + '@page{size:210mm 297mm;margin:0}*{box-sizing:border-box;margin:0;padding:0}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}'
    + 'body{width:210mm;height:296.5mm;overflow:hidden;display:flex;flex-direction:column;gap:14px;font:13px/1.4 Inter,Helvetica,Arial,sans-serif;color:#0f2c48;background:#eef4f9}'
    + 'a{color:#1c6495}h1,h2,strong,b{font-weight:700}h2{font-size:14px}'
    + 'header{background:linear-gradient(100deg,#0e2740,#133f66 42%,#1c6495);color:#fff;padding:22px 32px 20px}.top{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px}'
    + '.brand{display:flex;align-items:center;gap:10px;font-size:16px;font-weight:700}.sun{width:34px}h1{font-size:27px;line-height:1.15;letter-spacing:-.02em}'
    + '.dates{text-align:right;font-size:14px;font-weight:600;white-space:nowrap}'
    + 'main{flex:1;padding:0 32px;display:flex;flex-direction:column;gap:14px;min-height:0}main>*{flex:none}'
    + '.tiles{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}.two{display:grid;grid-template-columns:1fr 1fr;gap:14px}'
    + '.tile,.card{background:#fff;border-radius:14px;padding:15px 18px;min-width:0}.big{font-size:46px;line-height:1.1;font-weight:800;letter-spacing:-.03em;margin:3px 0 7px}.tile p{margin-top:8px;color:#46627b;font-size:12.5px}'
    + '.change{display:inline-flex;align-items:center;gap:6px;border-radius:99px;padding:4px 11px;font-size:12.5px;font-weight:600}.arrow{width:10px;height:10px}.is-good{background:#dff1e6;color:#14532f}.is-bad{background:#fde9d2;color:#7a3a05}.is-same{background:#e4edf5;color:#0f2c48}'
    + '.chart{display:block;width:100%;margin-top:8px}.chart text{font:11px Inter,Arial,sans-serif;fill:#46627b}.chart .now{font-weight:700;fill:#0f2c48}'
    + '.todo{background:#fff;border-radius:14px;overflow:hidden}.todo>h2{background:#ffd166;padding:11px 18px;font-size:16px}.todo ol{list-style:none}.todo li{display:flex;align-items:center;gap:14px;padding:12px 18px}.todo li+li{border-top:1px solid #dfe9f1}'
    + '.num{flex:none;width:30px;height:30px;border-radius:50%;background:#133f66;color:#fff;font-weight:700;font-size:15px;display:grid;place-items:center}.what{flex:1;min-width:0}.what strong{font-size:14px;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}.what p{color:#46627b;font-size:12.5px;margin-top:2px}'
    + '.track{flex:none;width:236px;padding:10px 12px 0}.line{position:relative;height:6px;border-radius:3px;background:#d5e2ec}.line i{position:absolute;top:0;height:6px}.aim{left:0;background:#2e8b57;border-radius:3px}.line .turn{top:-5px;height:16px;width:1.5px;background:#46627b}.line b{position:absolute;top:-9px;width:24px;height:24px;margin-left:-12px;border-radius:50%;background:#133f66;box-shadow:0 0 0 2px #fff;color:#fff;font-size:12px;display:grid;place-items:center}.ends{position:relative;margin-top:11px;font-size:11px;color:#46627b}'
    + '.rows{list-style:none;margin-top:8px}.rows li{display:grid;grid-template-columns:1fr 70px 26px;align-items:center;gap:10px;padding:5px 0}.name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.name a{color:inherit;text-decoration:none}.meter{height:8px}.meter i{display:block;height:8px;background:#1c6495;border-radius:0 4px 4px 0}.count{text-align:right;font-weight:700}.none{margin-top:8px;color:#46627b}'
    + '.added{background:#133f66;color:#fff;border-radius:14px;padding:13px 20px;display:flex;align-items:center;justify-content:space-between}.added h2{font-size:15px}.added div{display:flex;align-items:baseline;gap:7px}.added b{font-size:25px;letter-spacing:-.02em}'
    + 'footer{padding:0 32px 16px;color:#46627b;font-size:11.5px;display:flex;justify-content:space-between;gap:20px}'
    + '</style></head><body><header><div class="top"><div class="brand">' + SUN + 'Apple Sunset</div><div class="dates">' + esc(day(data.week)) + ' to ' + esc(day(data.end)) + '</div></div><h1>' + verdict + '</h1></header><main>'
    + '<div class="tiles">'
    + tile('Visits from Google', n(now.clicks), change(now.clicks, was.clicks, 'up', more(now.clicks, was.clicks)), 'People who clicked through to your site.')
    + tile('Times you were shown', n(now.shown), change(now.shown, was.shown, 'up', more(now.shown, was.shown)), now.clicks ? 'About 1 in every ' + n(per) + ' led to a visit.' : 'None led to a visit.')
    + tile('Average place', place ? place.toFixed(1) : '-', place && wasPlace ? change(moved, 0, 'down', Math.abs(moved).toFixed(1) + (moved < 0 ? ' closer to the top' : ' further down')) : '', 'Place 1 is the top. A page of results has about 10.')
    + '</div><div class="two">' + chart('Visits, week by week', g.weeks, 'clicks', partial) + chart('Times shown, week by week', g.weeks, 'shown', partial) + '</div>'
    + (todo ? '<section class="todo"><h2>' + (g.todo.length === 1 ? 'Do this next' : 'Do these next') + '</h2><ol>' + todo + '</ol></section>' : '')
    + '<div class="two">' + list('What people searched for', searches, 'Google didn\u2019t name any searches that led to a visit.') + list('Pages they visited', pages, 'No visits from Google this week.') + '</div>'
    + '<section class="added"><h2>You added</h2>' + put + '</section></main>'
    + '<footer><span>' + (partial ? 'Google has only finished counting up to ' + esc(day(to)) + ', so changes compare the same days a week earlier.' : 'Changes are against the week before.') + '</span><a href="' + SITE + '/admin/#results">See it all in Results</a></footer></body></html>';
}

module.exports = { resultsPage };

// The Monday email: the Results page in short, as a ready-made message
// (subject, plain text and HTML). A scheduled Claude task fetches it and
// sends it on as it is, so everything it says is decided here. The report
// itself goes as a PDF (results-pdf.js) with "cover" as the message; "html"
// is the whole week in the message, for when there is no PDF.

const ADMIN = 'https://applesunset.com/admin/#results';
const SITE = 'https://applesunset.com';

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = (v) => Math.round(v || 0).toLocaleString('en-GB');
const count = (v, one, many) => n(v) + ' ' + (v === 1 ? one : many || one + 's');
const day = (d, o) => new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'UTC', day: 'numeric', month: 'long' }, o)).format(new Date(d + 'T00:00:00Z'));
const against = (now, was) => (now === was ? 'the same as' : now > was ? 'up from' : 'down from') + ' ' + n(was);

// data is what the report gives, with google.total for the finished days.
function weeklyEmail(data) {
  const g = data.google;
  const parts = []; // { title, lines: [{ text, href }] }
  const range = (from, to) => day(from) + ' to ' + day(to);
  let lead;
  if (g && g.total) {
    const t = g.total;
    lead = 'Google sent you ' + count(t.now.clicks, 'visit') + ', ' + against(t.now.clicks, t.was.clicks) + ' the week before. It showed the site ' + count(t.now.shown, 'time') + ', ' + against(t.now.shown, t.was.shown) + '.';
    if (t.to < data.end) lead += ' That covers ' + range(data.week, t.to) + ' against the same days the week before, as Google hasn\u2019t finished counting the rest.';
    if (g.todo.length) parts.push({ title: 'Worth doing', lines: g.todo.map((s) => ({ text: s.title + '. ' + s.text, href: SITE + s.path })) });
    const move = (r) => ({ text: r.name + ': ' + count(r.clicks, 'visit') + ', ' + against(r.clicks, r.was), href: SITE + r.key });
    if (g.up.length) parts.push({ title: 'Going up', lines: g.up.slice(0, 3).map(move) });
    if (g.down.length) parts.push({ title: 'Going down', lines: g.down.slice(0, 3).map(move) });
    const asked = g.searches.filter((r) => r.clicks).slice(0, 5);
    if (asked.length) parts.push({ title: 'What people searched for', lines: asked.map((r) => ({ text: '\u201c' + r.key + '\u201d: ' + count(r.clicks, 'visit') + ', around place ' + Math.round(r.place) })) });
  } else {
    lead = data.problem && data.problem.code !== 'user' ? 'Google\u2019s figures are missing this week. ' + data.problem.text : 'Google isn\u2019t connected yet, so there are no search figures. The last step is waiting on the Results page.';
  }
  const a = data.added;
  const photos = a.albums.reduce((sum, x) => sum + x.photos, 0);
  const put = [[a.products.length, 'product'], [photos, 'photo'], [a.facts.length, 'fact'], [a.posts.length, 'X post']].filter(([v]) => v).map(([v, w]) => count(v, w));
  parts.push({ title: 'What you added', lines: [{ text: put.length ? put.join(', ') + '.' : 'Nothing new that week.' }] });

  const title = 'Apple Sunset, ' + range(data.week, data.end);
  const subject = g && g.total ? title + ': ' + count(g.total.now.clicks, 'visit') + ' from Google' : title;
  const text = [title, '', lead, ''].concat(...parts.map((p) => [p.title].concat(p.lines.map((l) => '- ' + l.text), ''))).concat('See it all: ' + ADMIN).join('\n');
  const wrap = '<div style="max-width:600px;margin:0 auto;font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;color:#0f2c48">'
    + '<div style="background:#133f66;color:#ffffff;font-size:20px;font-weight:700;padding:16px 20px;border-radius:12px">' + esc(title) + '</div>'
    + '<p style="margin:20px">' + esc(lead) + '</p>';
  const button = '<p style="margin:28px 20px"><a href="' + ADMIN + '" style="display:inline-block;background:#1c6495;color:#ffffff;text-decoration:none;font-weight:600;padding:11px 20px;border-radius:10px">See it all in Results</a></p></div>';
  const cover = wrap + '<p style="margin:20px">Your one-page report is attached, with what to do next.</p>' + button;
  const html = wrap
    + parts.map((p) => '<h2 style="font-size:17px;margin:24px 20px 6px">' + esc(p.title) + '</h2><ul style="margin:0 20px;padding-left:20px">'
      + p.lines.map((l) => '<li style="margin:6px 0">' + esc(l.text) + (l.href ? ' <a href="' + esc(l.href) + '" style="color:#1c6495">See page</a>' : '') + '</li>').join('') + '</ul>').join('')
    + button;
  return { subject, text, html, cover };
}

module.exports = { weeklyEmail };

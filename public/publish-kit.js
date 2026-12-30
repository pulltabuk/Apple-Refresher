// What is waiting to go live, and publishing it: shared by the admin
// panel (admin.js) and the phone app (upload.js), so both always say the
// same. Pages are built from the database, so a save alone doesn't change
// the public site; Netlify has to rebuild it. Waiting is every product and
// album saved since the live site was built (live.json, written by
// build.js), and anything noted here that leaves no date on a record (a
// deletion, a pin, a featured tile).
(function () {
  const LIMIT = 8 * 60 * 1000;
  // Kept on the device, so a reload, or the admin shown inside the phone
  // app, knows it too. A private window that refuses: this page only.
  const memory = {};
  const stored = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return memory[key] || null; } };
  const store = (key, value) => {
    try { if (value) localStorage.setItem(key, JSON.stringify(value)); else localStorage.removeItem(key); } catch (e) { memory[key] = value; }
  };
  const clockText = (ms) => {
    const d = new Date(ms);
    const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
    const day = (n) => new Date(Date.now() - n * 86400000).toDateString();
    return d.toDateString() === day(0) ? 'today at ' + time : d.toDateString() === day(1) ? 'yesterday at ' + time
      : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' }) + ' at ' + time;
  };

  // client: the signed-in Supabase client.
  // draw({ state, title, line, count, button }): shows it. state is
  // waiting, busy, done (nothing waiting) or unknown.
  // onLive(): a publish asked for here has just gone live.
  function create({ client, draw, onLive }) {
    let failed = '';
    let timer = null;
    let look = 0;

    function show(state, title, line, count) {
      draw({ state, title, line: line || '', count: count || 0,
        button: state === 'busy' ? 'Publishing\u2026'
          : state === 'waiting' ? 'Publish ' + count + (count === 1 ? ' change' : ' changes')
            : state === 'done' ? 'Publish again' : 'Publish changes' });
    }

    function note(name) {
      store('admin-waiting', (stored('admin-waiting') || []).concat([{ name: String(name), at: Date.now() }]).slice(-50));
    }

    async function read() {
      const res = await fetch('/live.json?t=' + Date.now(), { cache: 'no-store' });
      const live = res.ok ? Date.parse((await res.json()).at) || 0 : 0;
      if (!live) return { live, names: null };
      try {
        const [products, albums, icons, about] = await Promise.all([
          client.from('products').select('name,created_at,updated_at'),
          client.from('gallery_photos').select('caption,created_at,updated_at'),
          // A family's icon and the About page keep their own dates.
          client.from('category_icons').select('category,icon_url,updated_at'),
          client.from('site_content').select('id,updated_at').eq('id', 'about'),
        ]);
        if (products.error || albums.error) return { live, names: null };
        const since = (r) => Math.max(Date.parse(r.updated_at) || 0, Date.parse(r.created_at) || 0) > live;
        const notes = (stored('admin-waiting') || []).filter((n) => n && n.at > live);
        store('admin-waiting', notes.length ? notes : null);
        const names = products.data.filter(since).map((p) => p.name)
          .concat(albums.data.filter(since).map((a) => a.caption || 'A photo album'),
            (icons.data || []).filter((i) => i.icon_url && since(i)).map((i) => i.category + ' icon'),
            (about.data || []).filter(since).map(() => 'About page'), notes.map((n) => n.name))
          .filter((n, k, all) => all.indexOf(n) === k);
        return { live, names };
      } catch (err) { return { live, names: null }; }
    }

    async function refresh(byTimer) {
      const mine = ++look;
      clearTimeout(timer);
      // The admin inside the phone app: its Publish button is the app's.
      if (byTimer !== true && window.parent !== window) {
        try { window.parent.dispatchEvent(new window.parent.Event('publish-changed')); } catch (e) { /* framed elsewhere */ }
      }
      let live = 0;
      let names = null;
      try { ({ live, names } = await read()); } catch (err) { /* offline */ }
      if (mine !== look) return;
      const asked = Number(stored('admin-publishing')) || 0;
      if (asked) {
        const finished = live >= asked;
        if (!finished && Date.now() - asked < LIMIT) {
          show('busy', 'Publishing your changes', 'Usually a minute or two. You can carry on: this will say when they\u2019re live.');
          timer = setTimeout(() => refresh(true), 8000);
          return;
        }
        store('admin-publishing', null);
        if (!finished) failed = 'The site hasn\u2019t updated after eight minutes. Try again, or check Netlify.';
        else if (onLive) onLive();
      }
      if (names && names.length) {
        const more = names.length - 3;
        const list = names.slice(0, 3).join(', ') + (more > 0 ? ' and ' + more + ' more' : '');
        show('waiting', failed || 'Ready to go live', failed ? 'Waiting: ' + list + '.' : list + '. Save as many as you like, then publish once.', names.length);
      } else if (names) {
        show(failed ? 'unknown' : 'done', failed || 'Your site is up to date', 'Last published ' + clockText(live) + '.');
      } else {
        show('unknown', failed || 'Publish your changes', 'Puts everything you\u2019ve saved on the site in a minute or two.');
      }
    }

    // Asks Netlify to rebuild the site with everything saved so far.
    async function publish() {
      const asked = Date.now();
      try {
        const { data } = await client.auth.getSession();
        const token = data && data.session ? data.session.access_token : null;
        if (!token) return { ok: false, error: 'signed out' };
        const res = await fetch('/.netlify/functions/publish', { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) return { ok: false, error: body.error || 'status ' + res.status };
        failed = '';
        store('admin-publishing', asked);
        refresh();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err.message };
      }
    }

    // The Publish button itself: says so in the same place if it fails.
    async function press() {
      show('busy', 'Publishing your changes', 'Asking for the site to be updated\u2026');
      const result = await publish();
      if (!result.ok) { failed = 'Couldn\u2019t publish: ' + result.error; refresh(); }
      return result;
    }

    // Something was saved that doesn't publish by itself.
    function saved(name) {
      if (name) note(name);
      failed = '';
      refresh();
    }

    return { refresh, publish, press, saved };
  }

  window.PublishKit = { create };
})();

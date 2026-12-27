// Pictures and moving pictures made from a description, for X posts (the
// admin's "Describe one"). Claude draws them as a handful of plain shapes
// (netlify/functions/x-draw.mjs asks for them); this file checks the
// shapes, draws them in a poster frame, plays the moving ones, and turns
// either into a file X takes: a PNG, or an MP4.
//
// The method and the look are the "Our Countdowns" app's: flat 1930s
// travel posters in a cream frame, and pop-up-book scenes that move.
//
// Nothing drawn is trusted: it is taken apart and rebuilt here from a
// fixed list of shapes, attributes and movements, on the server and again
// in the browser, and it is painted on a canvas, never put in the page.
(function () {
  const W = 320;
  const H = 180;
  const SECONDS = 10; // how long a moving picture lasts before it repeats
  const CREAM = '#FFF1D0';
  const NAVY = '#0F2C48';

  // --- Checking the shapes.
  const NUM = /^-?\d{1,4}(?:\.\d{1,3})?$/;
  const PAIR = /^-?\d{1,3}(?:\.\d{1,2})? -?\d{1,3}(?:\.\d{1,2})?$/;
  const CHECK = {
    d: /^[MmLlHhVvCcSsQqTtAaZz0-9eE\s,.+-]{1,2400}$/,
    points: /^[0-9\s,.-]{1,800}$/,
    transform: /^(?:\s*(?:translate|rotate|scale)\(\s*-?\d{1,4}(?:\.\d{1,3})?(?:[\s,]+-?\d{1,4}(?:\.\d{1,3})?){0,2}\s*\)){1,3}\s*$/,
    opacity: /^(?:0|1|0?\.\d{1,2})$/,
    fill: /^#[0-9a-fA-F]{6}$/,
  };
  ['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry'].forEach((k) => { CHECK[k] = NUM; });
  const MOVES = {
    from: PAIR,
    to: PAIR,
    turn: /^-?\d{1,3}$/,
    size: /^[0-3](?:\.\d{1,2})?$/,
    fade: /^(?:0|1|0?\.\d{1,2})$/,
    time: /^(?:[1-5]?\d(?:\.\d{1,2})?|60)$/,
    wait: /^[12]?\d(?:\.\d{1,2})?$/,
    way: /^(?:loop|back|once)$/,
  };
  const COMMON = ['fill', 'opacity', 'transform'];
  const SHAPES = {
    g: { allow: ['transform', 'opacity'], need: [] },
    path: { allow: COMMON.concat('d'), need: ['d'] },
    rect: { allow: COMMON.concat('x', 'y', 'width', 'height', 'rx', 'ry'), need: ['width', 'height'] },
    circle: { allow: COMMON.concat('cx', 'cy', 'r'), need: ['r'] },
    ellipse: { allow: COMMON.concat('cx', 'cy', 'rx', 'ry'), need: ['rx', 'ry'] },
    polygon: { allow: COMMON.concat('points'), need: ['points'] },
  };
  const MAX_SHAPES = 220;
  const MAX_LENGTH = 16000;

  // The drawing, rebuilt from only what is allowed; '' when nothing of it
  // is. moving: whether its groups may move.
  function cleanArt(raw, moving) {
    const src = String(raw == null ? '' : raw).slice(0, 50000);
    const tagRe = /<\s*(\/?)\s*([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-zA-Z_:][-a-zA-Z0-9_:.]*\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)\s*>/g;
    const open = []; // for each <g> met: was it kept?
    let out = '';
    let shapes = 0;
    let m;
    while ((m = tagRe.exec(src))) {
      const tag = m[2].toLowerCase();
      const spec = Object.prototype.hasOwnProperty.call(SHAPES, tag) ? SHAPES[tag] : null;
      if (!spec) continue;
      if (m[1]) {
        if (tag === 'g' && open.length && open.pop()) out += '</g>';
        continue;
      }
      const got = {};
      const attrRe = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
      let a;
      while ((a = attrRe.exec(m[3]))) {
        const name = a[1].toLowerCase();
        const value = (a[2] != null ? a[2] : a[3] || '').replace(/\s+/g, ' ').trim();
        if (Object.prototype.hasOwnProperty.call(got, name)) continue;
        if (tag === 'g' && Object.prototype.hasOwnProperty.call(MOVES, name)) {
          if (moving && MOVES[name].test(value)) got[name] = value;
          continue;
        }
        if (spec.allow.indexOf(name) !== -1 && CHECK[name].test(value)) got[name] = value;
      }
      const attrs = Object.keys(got).map((k) => ' ' + k + '="' + got[k] + '"').join('');
      if (tag === 'g') {
        if (m[4]) continue; // an empty group
        const keep = open.length < 5 && out.length + attrs.length + 8 < MAX_LENGTH;
        open.push(keep);
        if (keep) out += '<g' + attrs + '>';
        continue;
      }
      if (spec.need.some((n) => !(n in got))) continue;
      const piece = '<' + tag + (got.fill ? '' : ' fill="' + NAVY + '"') + attrs + '/>';
      if (shapes >= MAX_SHAPES || out.length + piece.length + open.length * 4 > MAX_LENGTH) break;
      out += piece;
      shapes += 1;
    }
    while (open.length) if (open.pop()) out += '</g>';
    return shapes ? out : '';
  }
  const countShapes = (art) => (String(art).match(/<(?:path|rect|circle|ellipse|polygon) /g) || []).length;

  // --- The drawing as a tree, ready to paint.
  function parse(art) {
    const root = { kids: [] };
    const stack = [root];
    const re = /<(\/?)([a-z]+)([^>]*?)(\/?)>/g;
    let m;
    while ((m = re.exec(art))) {
      if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
      const at = {};
      m[3].replace(/([a-z]+)="([^"]*)"/g, (t, k, v) => { at[k] = v; return t; });
      const node = { tag: m[2], at, kids: [], steps: steps(at.transform), alpha: at.opacity == null ? 1 : Number(at.opacity) };
      stack[stack.length - 1].kids.push(node);
      if (node.tag === 'g') {
        if (at.from || at.to || at.turn || at.size || at.fade) {
          const pair = (v) => (v || '0 0').split(' ').map(Number);
          node.move = { from: pair(at.from), to: pair(at.to), turn: Number(at.turn || 0), size: at.size == null ? 1 : Number(at.size), fade: at.fade == null ? 1 : Number(at.fade), time: Math.max(0.3, Number(at.time || 4)), wait: Number(at.wait || 0), way: at.way || 'back' };
        }
        if (!m[4]) stack.push(node);
      } else node.shape = shapeOf(node);
    }
    return root;
  }
  function steps(transform) {
    const out = [];
    String(transform || '').replace(/(translate|rotate|scale)\(([^)]*)\)/g, (t, kind, v) => { out.push([kind].concat(v.trim().split(/[\s,]+/).map(Number))); return t; });
    return out;
  }
  function shapeOf(node) {
    if (typeof Path2D === 'undefined') return null;
    const n = (k) => Number(node.at[k] || 0);
    if (node.tag === 'path') return new Path2D(node.at.d);
    const p = new Path2D();
    if (node.tag === 'circle') p.arc(n('cx'), n('cy'), Math.max(0, n('r')), 0, Math.PI * 2);
    else if (node.tag === 'ellipse') p.ellipse(n('cx'), n('cy'), Math.max(0, n('rx')), Math.max(0, n('ry')), 0, 0, Math.PI * 2);
    else if (node.tag === 'rect') {
      const w = Math.max(0, n('width'));
      const h = Math.max(0, n('height'));
      const rx = Math.min(w / 2, node.at.rx == null ? n('ry') : n('rx'));
      const ry = Math.min(h / 2, node.at.ry == null ? n('rx') : n('ry'));
      if (rx > 0 && ry > 0) roundRect(p, n('x'), n('y'), w, h, Math.min(rx, ry));
      else p.rect(n('x'), n('y'), w, h);
    } else if (node.tag === 'polygon') {
      const v = (node.at.points.match(/-?\d*\.?\d+/g) || []).map(Number);
      for (let i = 0; i + 1 < v.length; i += 2) { if (i) p.lineTo(v[i], v[i + 1]); else p.moveTo(v[i], v[i + 1]); }
      p.closePath();
    }
    return p;
  }
  function roundRect(p, x, y, w, h, r) {
    p.moveTo(x + r, y);
    p.arcTo(x + w, y, x + w, y + h, r);
    p.arcTo(x + w, y + h, x, y + h, r);
    p.arcTo(x, y + h, x, y, r);
    p.arcTo(x, y, x + w, y, r);
    p.closePath();
  }
  // Groups turn and grow about their own middle, which only the browser
  // can measure (the drawing is checked above, and taken out again).
  function measure(root) {
    const movers = [];
    const NS = 'http://www.w3.org/2000/svg';
    const build = (node, into) => node.kids.forEach((k) => {
      const el = document.createElementNS(NS, k.tag);
      Object.keys(k.at).forEach((a) => { if (CHECK[a] && a !== 'fill') el.setAttribute(a, k.at[a]); });
      into.appendChild(el);
      if (k.tag !== 'g') return;
      // (The group's own transform is outside its movement.)
      const inner = document.createElementNS(NS, 'g');
      el.appendChild(inner);
      build(k, inner);
      if (k.move && (k.move.turn || k.move.size !== 1)) movers.push([k, inner]);
    });
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.setAttribute('style', 'position:absolute;left:-9999px;top:0;width:320px;height:180px;visibility:hidden');
    build(root, svg);
    document.body.appendChild(svg);
    movers.forEach(([k, el]) => { const b = el.getBBox(); k.middle = [b.x + b.width / 2, b.y + b.height / 2]; });
    svg.remove();
    return root;
  }

  // --- Movement, the way the browser's own animations time it.
  function bezier(x1, y1, x2, y2) {
    const at = (a, b, t) => 3 * a * t * (1 - t) * (1 - t) + 3 * b * t * t * (1 - t) + t * t * t;
    return (x) => {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2; if (at(x1, x2, mid) < x) lo = mid; else hi = mid; }
      return at(y1, y2, (lo + hi) / 2);
    };
  }
  const EASE_BOTH = bezier(0.42, 0, 0.58, 1);
  const EASE_OUT = bezier(0, 0, 0.58, 1);
  // How far along its movement a group is at a moment, 0 to 1.
  function progress(move, t) {
    const run = t - move.wait;
    if (run <= 0) return 0;
    if (move.way === 'once') return EASE_OUT(Math.min(1, run / move.time));
    const turns = run / move.time;
    const part = turns - Math.floor(turns);
    if (move.way === 'loop') return part;
    return EASE_BOTH(Math.floor(turns) % 2 ? 1 - part : part);
  }

  function paint(ctx, node, t, alpha) {
    node.kids.forEach((k) => {
      const a = alpha * k.alpha;
      if (a <= 0) return;
      ctx.save();
      k.steps.forEach((s) => {
        if (s[0] === 'translate') ctx.translate(s[1], s[2] || 0);
        else if (s[0] === 'scale') ctx.scale(s[1], s.length > 2 ? s[2] : s[1]);
        else {
          ctx.translate(s[2] || 0, s[3] || 0);
          ctx.rotate(s[1] * Math.PI / 180);
          ctx.translate(-(s[2] || 0), -(s[3] || 0));
        }
      });
      if (k.tag !== 'g') {
        ctx.globalAlpha = a;
        ctx.fillStyle = k.at.fill;
        ctx.fill(k.shape);
      } else {
        let own = a;
        if (k.move) {
          const v = k.move;
          const p = progress(v, t);
          const mid = k.middle || [0, 0];
          ctx.translate(mid[0] + v.from[0] + (v.to[0] - v.from[0]) * p, mid[1] + v.from[1] + (v.to[1] - v.from[1]) * p);
          if (v.turn) ctx.rotate(v.turn * p * Math.PI / 180);
          if (v.size !== 1) { const z = Math.max(0.0001, 1 + (v.size - 1) * p); ctx.scale(z, z); }
          ctx.translate(-mid[0], -mid[1]);
          own *= 1 + (v.fade - 1) * p;
        }
        if (own > 0) paint(ctx, k, t, own);
      }
      ctx.restore();
    });
  }

  // --- The poster around it: a cream frame, and the title, when there is
  // one, in a cream band across the top.
  const FONT = '"Poster Display", "Inter", system-ui, sans-serif';
  let fontReady = null;
  function loadFont() {
    if (!fontReady) {
      fontReady = typeof FontFace === 'undefined' ? Promise.resolve()
        : new FontFace('Poster Display', 'url(/poster-font.woff2)', { weight: '200 800' }).load().then((f) => { document.fonts.add(f); }).catch(() => {});
    }
    return fontReady;
  }
  // The title on one line, or two of about the same length.
  function titleLines(ctx, title) {
    const text = String(title || '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 60);
    if (!text) return null;
    const room = W - 36;
    const fit = (lines, most) => {
      ctx.font = '800 100px ' + FONT;
      const widest = Math.max.apply(null, lines.map((l) => ctx.measureText(l).width));
      return Math.min(most, room / widest * 100);
    };
    const one = fit([text], 19);
    const words = text.split(' ');
    if (one >= 13 || words.length < 2) return { lines: [text], size: one };
    let best = null;
    for (let i = 1; i < words.length; i++) {
      const lines = [words.slice(0, i).join(' '), words.slice(i).join(' ')];
      const size = fit(lines, 14.5);
      if (!best || size > best.size) best = { lines, size };
    }
    return best;
  }
  function frame(ctx, width, film, t, title) {
    const s = width / W;
    ctx.save();
    ctx.setTransform(s, 0, 0, s, 0, 0);
    ctx.fillStyle = CREAM;
    ctx.fillRect(0, 0, W, H);
    const edge = 5;
    const words = titleLines(ctx, title);
    const band = words ? words.lines.length * (words.size + 2.4) + 7 : 0;
    const top = edge + band;
    const box = { x: edge, y: top, w: W - edge * 2, h: H - edge - top };
    ctx.save();
    ctx.beginPath();
    roundRect(ctx, box.x, box.y, box.w, box.h, 6);
    ctx.clip();
    // The picture fills its window; what doesn't fit is trimmed, mostly
    // off the sky.
    const z = Math.max(box.w / W, box.h / H);
    ctx.translate(box.x + (box.w - W * z) / 2, box.y + (box.h - H * z) * 0.75);
    ctx.scale(z, z);
    paint(ctx, film.tree, t, 1);
    ctx.restore();
    if (words) {
      ctx.fillStyle = NAVY;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'alphabetic';
      ctx.font = '800 ' + words.size + 'px ' + FONT;
      const line = words.size + 2.4;
      const first = edge + (band - 2 - words.lines.length * line) / 2 + words.size * 0.87;
      words.lines.forEach((l, i) => ctx.fillText(l, W / 2, first + i * line));
    }
    // Whose it is, always: the logo and the address, on a cream tab in
    // the bottom left corner.
    ctx.font = '700 8px ' + FONT;
    const name = 'applesunset.com';
    const mark = 19;
    const wide = 6 + mark + 5 + ctx.measureText(name).width + 7;
    ctx.fillStyle = CREAM;
    ctx.beginPath();
    roundRect(ctx, -8, H - edge - 14, wide + 8 + edge, 26, 6);
    ctx.fill();
    window.FactsKit.drawMark(ctx, edge + 2, H - edge - 9.6, mark, NAVY);
    ctx.fillStyle = NAVY;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(name, edge + 2 + mark + 5, H - edge - 2.2);
    ctx.restore();
  }

  // A drawing ready to show: { art, moving, tree }. null when none of it
  // is usable.
  function make(raw, moving) {
    const art = cleanArt(raw, moving);
    if (countShapes(art) < 3) return null;
    return { art, moving: !!moving, tree: measure(parse(art)) };
  }
  // The moment a still of it is taken at: the end of the moving one,
  // when everything has arrived.
  const stillAt = (film) => (film.moving ? SECONDS - 0.02 : 0);

  // Shows it on a canvas, moving if it moves. Returns stop().
  function play(canvas, film, title) {
    const ctx = canvas.getContext('2d');
    const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let on = true;
    const started = performance.now();
    const draw = () => {
      if (!on || !canvas.isConnected) return;
      if (film.moving && !calm && canvas.offsetParent === null) { setTimeout(() => requestAnimationFrame(draw), 400); return; }
      const t = film.moving && !calm ? ((performance.now() - started) / 1000) % SECONDS : stillAt(film);
      frame(ctx, canvas.width, film, t, typeof title === 'function' ? title() : title);
      if (film.moving && !calm) requestAnimationFrame(draw);
    };
    loadFont().then(draw);
    return () => { on = false; };
  }
  async function still(film, title, width) {
    await loadFont();
    const c = document.createElement('canvas');
    c.width = width || 1600;
    c.height = Math.round(c.width * H / W);
    frame(c.getContext('2d'), c.width, film, stillAt(film), title);
    return c;
  }
  async function toPng(film, title) {
    const c = await still(film, title);
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error('the picture couldn\u2019t be saved');
    return new File([blob], 'apple-sunset-poster.png', { type: 'image/png' });
  }

  // --- The MP4: H.264 at 1280 by 720, which X plays and repeats by
  // itself. Made in the browser, frame by frame, so every frame is there
  // however slow the computer.
  const VIDEO = { width: 1280, height: 720, fps: 30 };
  const videoConfig = (codec) => ({ codec, width: VIDEO.width, height: VIDEO.height, bitrate: 5000000, framerate: VIDEO.fps });
  let codecFound = null;
  function videoCodec() {
    if (!codecFound) {
      codecFound = (async () => {
        if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return '';
        for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42001f']) {
          try { if ((await VideoEncoder.isConfigSupported(videoConfig(codec))).supported) return codec; } catch (e) { /* the next one */ }
        }
        return '';
      })();
    }
    return codecFound;
  }
  let muxerReady = null;
  function loadMuxer() {
    if (!muxerReady) {
      muxerReady = new Promise((resolve, reject) => {
        if (window.Mp4Muxer) { resolve(); return; }
        const el = document.createElement('script');
        el.src = '/mp4-muxer.js';
        el.onload = resolve;
        el.onerror = () => { muxerReady = null; reject(new Error('part of the page didn\u2019t load: check your connection')); };
        document.head.appendChild(el);
      });
    }
    return muxerReady;
  }
  // onProgress(0 to 1).
  async function toMp4(film, title, onProgress) {
    const codec = await videoCodec();
    if (!codec) throw new Error('this browser can\u2019t make videos: use an up-to-date Chrome, Edge or Safari');
    await Promise.all([loadFont(), loadMuxer()]);
    const { Muxer, ArrayBufferTarget } = window.Mp4Muxer;
    const target = new ArrayBufferTarget();
    const muxer = new Muxer({ target, video: { codec: 'avc', width: VIDEO.width, height: VIDEO.height, frameRate: VIDEO.fps }, fastStart: 'in-memory', firstTimestampBehavior: 'offset' });
    let failed = null;
    const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { failed = e; } });
    encoder.configure(videoConfig(codec));
    const c = document.createElement('canvas');
    c.width = VIDEO.width;
    c.height = VIDEO.height;
    const ctx = c.getContext('2d', { alpha: false });
    const total = SECONDS * VIDEO.fps;
    for (let i = 0; i < total && !failed; i++) {
      frame(ctx, c.width, film, i / VIDEO.fps, title);
      const shot = new VideoFrame(c, { timestamp: Math.round(i * 1e6 / VIDEO.fps), duration: Math.round(1e6 / VIDEO.fps) });
      encoder.encode(shot, { keyFrame: i % 60 === 0 });
      shot.close();
      // Lets the page breathe, and the encoder keep up.
      if (i % 5 === 4 || encoder.encodeQueueSize > 8) {
        if (onProgress) onProgress(i / total);
        do { await new Promise((resolve) => setTimeout(resolve, 0)); } while (encoder.encodeQueueSize > 8 && !failed);
      }
    }
    if (!failed) await encoder.flush().catch((e) => { failed = failed || e; });
    if (failed) throw new Error('the video couldn\u2019t be made (' + failed.message + ')');
    encoder.close();
    muxer.finalize();
    if (onProgress) onProgress(1);
    return new File([target.buffer], 'apple-sunset-video.mp4', { type: 'video/mp4' });
  }

  // --- What Claude is asked. The rules are strict because cleanArt()
  // removes anything else.
  const STYLE = 'Style: a flat, bold 1930s travel poster. A few large simple shapes, strong silhouettes and layered depth (sky, distance, middle ground, foreground), often with broad sun rays fanning out behind the subject. No outlines, no gradients, no fine texture.\n' +
    'Colour: keep to one colour family, in four or five tones from pale to very dark, plus three accents used sparingly: cream #FFF1D0 (highlights, snow, screens), sunshine yellow #FFC93C (sun, lamps, lit windows) and red-orange #F2542D (one or two small things). Use the site\u2019s blues (#CFE6F5 #8FC1E3 #3F86BF #1F5C8F #0F2C48) unless the subject or the person asks for something else, such as green for a forest or violet for a concert.\n' +
    'Apple products: if one is named, draw its real shape and proportions so a fan would recognise it at once (an iMac G3 is a rounded translucent egg on small feet; a first iPod is a cream slab with a small screen and a round wheel; an iPhone 4 has a flat glass slab with a steel band). Give it a screen or a few true details. Never draw the Apple logo or any other logo.';
  const RULES = '- Reply with SVG elements only. No <svg> wrapper, no markdown fences, no words before or after.\n' +
    '- Elements you may use: <rect>, <circle>, <ellipse>, <polygon>, <path>, and <g> to group (at most 4 deep).\n' +
    '- Attributes on shapes: the geometry ones (x y width height rx ry cx cy r points d), transform (translate, rotate and scale only), opacity, and fill as a six-digit hex colour. Every shape needs a fill.\n' +
    '- No stroke, style, class, gradients, text, letters, numbers or images. Draw a line as a thin filled shape.\n' +
    '- Start with a full background: <rect width="320" height="180" .../>. Cover the canvas all the way to every edge.\n' +
    '- Keep the main subject large, between x=30 and x=290 and between y=35 and y=165. The top 35 units may be trimmed to make room for a title, so put only sky or wall there. A small label covers the bottom left corner (x under 105, y over 158): put nothing that matters there.\n' +
    '- Strong contrast between the subject and what is behind it. It must be recognisable when shown only 300 pixels wide.\n' +
    '- At most one decimal place in any number.';
  const STILL_BRIEF = 'You draw poster pictures for the X account of a website about Apple products and their history.\n\n' + STYLE + '\n\n' +
    'The person describes the picture they want. Draw that subject so it is recognisable at a glance, and include each thing they name.\n\n' +
    'Your output is placed directly inside an existing <svg viewBox="0 0 320 180"> (landscape: x runs 0 to 320, y runs 0 to 180, y grows downward). Anything that breaks the rules below is deleted, so follow them exactly:\n\n' + RULES + '\n' +
    '- About 30 to 80 shapes.\n\n' +
    'For a sense of the format only (do not reuse this scene), a lighthouse could begin:\n' +
    '<rect width="320" height="180" fill="#CFE6F5"/><path d="M90 90L40 0h40zM90 90L120 0h36zM90 90L320 10v40z" fill="#8FC1E3" opacity=".5"/><circle cx="90" cy="90" r="26" fill="#FFC93C"/><path d="M0 116h320v64H0z" fill="#1F5C8F"/><path d="M190 160l8-104h24l8 104z" fill="#FFF1D0"/><path d="M196 84h28l1.6 20h-31z" fill="#F2542D"/>';
  const FILM_BRIEF = 'You make short moving pictures for the X account of a website about Apple products and their history. Think of a pop-up picture book: a few bold shapes, clear layers and lively movement.\n\n' + STYLE + '\n\n' +
    'The person describes what they want to see. Draw that subject so it is recognisable at once, and make the thing they describe actually happen: if a train arrives, it travels in and stops; if people dance, they move.\n\n' +
    'The film lasts 10 seconds and then starts again. The first moment is also the still picture people see before it plays, so the scene must already look complete then, with the main subject in view or well on its way in.\n\n' +
    'Your output is placed directly inside an existing <svg viewBox="0 0 320 180"> (landscape: x runs 0 to 320, y runs 0 to 180, y grows downward). Anything that breaks the rules below is deleted, so follow them exactly:\n\n' + RULES + '\n' +
    '- Movement goes on <g> only, with these attributes:\n' +
    '    from="x y"   how far from its drawn place the group starts (two numbers with a space; default 0 0)\n' +
    '    to="x y"     how far from its drawn place it ends (default 0 0)\n' +
    '    turn="deg"   how far it turns about its own centre, -720 to 720\n' +
    '    size="n"     the size it grows or shrinks to about its own centre, 0 to 3\n' +
    '    fade="n"     the opacity it ends at, 0 to 1\n' +
    '    time="s"     how long one movement takes, in seconds, 0.3 to 10\n' +
    '    wait="s"     seconds before it starts, 0 to 8\n' +
    '    way="..."    loop (jump back and repeat), back (there and back, smoothly, for ever) or once (happens one time and stays at the end)\n' +
    '  A group with none of from, to, turn, size or fade does not move. To combine movements with different timings, put one moving group inside another, for example a car that travels across while its wheels turn.\n' +
    '- So that the repeat is not seen, use times that divide the 10 seconds: 1, 2, 2.5, 5 or 10 for loop, and 0.5, 1, 1.25, 2.5 or 5 for back, with no wait.\n' +
    '- For scenery that scrolls for ever, draw it twice as wide as the picture with the second half identical to the first, and move it by exactly minus one half with way="loop", so the join is never seen.\n' +
    '- A loop that does not travel off the picture will visibly jump; use back for bobbing, swaying, waving, pulsing and twinkling.\n' +
    '- Between 5 and 14 moving groups, about 30 to 80 shapes.\n\n' +
    'For a sense of the format only (do not reuse this scene), a boat at sea could be:\n' +
    '<rect width="320" height="180" fill="#CFE6F5"/><g to="0 -4" time="5" way="back"><circle cx="250" cy="58" r="22" fill="#FFC93C"/></g><g from="-90 0" time="6" way="once"><g turn="5" time="1.25" way="back"><path d="M110 126h90l-14 24h-62z" fill="#F2542D"/><path d="M152 56v66h44z" fill="#FFF1D0"/><rect x="148" y="50" width="4" height="78" fill="#0F2C48"/></g></g><g to="-160 0" time="5" way="loop"><path d="M0 146q20-10 40 0t40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0 40 0V180H0z" fill="#1F5C8F"/></g>';

  const FilmKit = { SECONDS, STILL_BRIEF, FILM_BRIEF, cleanArt, countShapes, make, play, still, toPng, toMp4, videoCodec, loadFont };
  if (typeof module !== 'undefined' && module.exports) module.exports = FilmKit;
  if (typeof window !== 'undefined') window.FilmKit = FilmKit;
})();

// The words on a picture Claude designed, made editable. Claude hands the
// picture over twice (netlify/functions/x-ask.js): as a finished PNG, and
// as the drawing it was made from (an SVG whose words are real text).
// This file lists those words, puts the owner's own in their place, and
// turns the result into a new PNG.
//
// The drawing is not trusted: it is taken apart and rebuilt from the
// lists below, so nothing in it can run or fetch anything.
(function () {
  const W = 1200;
  const H = 675;
  const NS = 'http://www.w3.org/2000/svg';
  const FONT = 'Inter, "Helvetica Neue", Arial, sans-serif';
  const TAGS = ['svg', 'g', 'defs', 'linearGradient', 'radialGradient', 'stop', 'clipPath', 'mask', 'pattern', 'symbol', 'use', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan',
    'filter', 'feGaussianBlur', 'feOffset', 'feFlood', 'feComposite', 'feMerge', 'feMergeNode', 'feDropShadow', 'feColorMatrix', 'feBlend'];
  const ATTRS = ['id', 'transform', 'opacity', 'fill', 'fill-opacity', 'fill-rule', 'clip-rule', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'stroke-dashoffset', 'stroke-opacity', 'stroke-miterlimit',
    'd', 'points', 'x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry', 'x1', 'y1', 'x2', 'y2', 'fx', 'fy', 'dx', 'dy', 'pathLength', 'viewBox', 'preserveAspectRatio',
    'offset', 'stop-color', 'stop-opacity', 'gradientUnits', 'gradientTransform', 'spreadMethod', 'clip-path', 'mask', 'filter', 'clipPathUnits', 'maskUnits', 'maskContentUnits', 'patternUnits', 'patternTransform', 'patternContentUnits',
    'font-size', 'font-weight', 'letter-spacing', 'text-anchor', 'dominant-baseline',
    'filterUnits', 'primitiveUnits', 'in', 'in2', 'result', 'stdDeviation', 'flood-color', 'flood-opacity', 'operator', 'type', 'values', 'mode', 'k1', 'k2', 'k3', 'k4'];
  const MAX_LENGTH = 90000;
  const MAX_NODES = 1500;

  // The drawing, rebuilt as an element for this page; null when it isn't
  // one that can be used. Its ids are renamed, so they never meet the
  // page's own.
  let used = 0;
  function read(raw) {
    const src = String(raw || '');
    if (!src || src.length > MAX_LENGTH || typeof DOMParser === 'undefined') return null;
    const doc = new DOMParser().parseFromString(src, 'image/svg+xml');
    const top = doc.documentElement;
    if (!top || top.localName !== 'svg' || doc.getElementsByTagName('parsererror').length) return null;
    used += 1;
    const pre = 'wk' + used + '-';
    let nodes = 0;
    const value = (name, v) => {
      if (v.length > 6000) return null;
      if (name === 'id') return /^[\w-]{1,60}$/.test(v) ? pre + v : null;
      if (/url\s*\(/i.test(v)) { const m = /^\s*url\(\s*["']?#([\w-]{1,60})["']?\s*\)\s*$/.exec(v); return m ? 'url(#' + pre + m[1] + ')' : null; }
      return /[<>\\]|&#|javascript|data:|https?:|@import|expression/i.test(v) ? null : v;
    };
    const build = (from) => {
      if (TAGS.indexOf(from.localName) === -1 || ++nodes > MAX_NODES) return null;
      const el = document.createElementNS(NS, from.localName);
      Array.from(from.attributes).forEach((a) => {
        const name = a.localName;
        if (name === 'href' && from.localName === 'use') {
          const m = /^#([\w-]{1,60})$/.exec(a.value.trim());
          if (m) el.setAttribute('href', '#' + pre + m[1]);
          return;
        }
        // Plain style="fill:#fff;font-size:20px" counts as attributes.
        if (name === 'style') {
          a.value.split(';').forEach((bit) => {
            const at = bit.indexOf(':');
            const k = bit.slice(0, at).trim();
            if (at > 0 && ATTRS.indexOf(k) !== -1 && k !== 'id') { const v = value(k, bit.slice(at + 1).trim()); if (v != null) el.setAttribute(k, v); }
          });
          return;
        }
        if (ATTRS.indexOf(name) === -1) return;
        const v = value(name, a.value);
        if (v != null && !(name !== 'id' && el.hasAttribute(name))) el.setAttribute(name, v);
      });
      const wordy = from.localName === 'text' || from.localName === 'tspan';
      Array.from(from.childNodes).forEach((k) => {
        if (k.nodeType === 1) { const kid = build(k); if (kid) el.appendChild(kid); } else if (wordy && k.nodeType === 3) el.appendChild(document.createTextNode(k.data.replace(/\s+/g, ' ')));
      });
      return el;
    };
    const svg = build(top);
    if (!svg || !svg.querySelector('text')) return null;
    svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
    svg.removeAttribute('width');
    svg.removeAttribute('height');
    svg.setAttribute('font-family', FONT);
    return svg;
  }

  // Inter (rsms.me/inter, SIL Open Font License: inter-license.txt), as
  // the pictures are set in: for this page, and (as data) for
  // the PNG, which can only use what is inside it.
  let fontReady = null;
  function loadFont() {
    if (!fontReady) {
      fontReady = (async () => {
        const res = await fetch('/inter.woff2');
        if (!res.ok) throw new Error('part of the page didn\u2019t load: check your connection');
        const buf = await res.arrayBuffer();
        const face = await new FontFace('Inter', buf.slice(0), { weight: '100 900' }).load();
        document.fonts.add(face);
        let bin = '';
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
        return btoa(bin);
      })();
      fontReady.catch(() => { fontReady = null; });
    }
    return fontReady;
  }

  const tidy = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const SITE = /^(?:www\.)?applesunset\.com$/i;
  const num = (el, name, or) => { const v = parseFloat(el.getAttribute(name)); return Number.isFinite(v) ? v : or; };

  // A drawing opened for editing, in `host` (an element that is showing).
  // { lines, set(i, words), svg() }. null when it has no words to change.
  async function open(raw, host) {
    await loadFont();
    const svg = read(raw);
    if (!svg) return null;
    host.innerHTML = '';
    host.appendChild(svg);
    const box = (el) => { const b = el.getBBox(); return { left: b.x, top: b.y, right: b.x + b.width, bottom: b.y + b.height, width: b.width, height: b.height }; };
    // What it is measured in: its own units, before any turning.
    const all = Array.from(svg.querySelectorAll('text')).filter((t) => !t.closest('defs, symbol, pattern, mask, clipPath'));
    const rects = Array.from(svg.querySelectorAll('rect')).filter((r) => !r.closest('defs, symbol, pattern, mask, clipPath'));
    const texts = all.map((el) => {
      const rows = Array.from(el.children).filter((t) => tidy(t.textContent));
      // One line to a tspan; words outside one, or two tspans on a line,
      // are one line.
      const stacked = rows.length > 1 && !Array.from(el.childNodes).some((n) => n.nodeType === 3 && tidy(n.data)) && rows.slice(1).every((t) => t.hasAttribute('y') || num(t, 'dy', 0) !== 0);
      const parts = stacked ? rows : [el];
      const size = num(el, 'font-size', 0) || num(parts[0], 'font-size', 0) || parseFloat(getComputedStyle(parts[0]).fontSize) || 30;
      const at = box(el);
      const anchor = el.getAttribute('text-anchor') || (parts[0] !== el && parts[0].getAttribute('text-anchor')) || getComputedStyle(el).textAnchor || 'start';
      const styles = parts.map((t) => {
        const keep = {};
        ['fill', 'font-size', 'font-weight', 'letter-spacing', 'opacity', 'fill-opacity'].forEach((k) => { if (t !== el && t.hasAttribute(k)) keep[k] = t.getAttribute(k); });
        return keep;
      });
      const x = num(parts[0], 'x', num(el, 'x', 0));
      const y = num(el, 'y', 0) + (parts[0] !== el ? (parts[0].hasAttribute('y') ? num(parts[0], 'y', 0) - num(el, 'y', 0) : num(parts[0], 'dy', 0)) : 0);
      let gap = size * 1.25;
      if (stacked) gap = parts[1].hasAttribute('y') ? num(parts[1], 'y', 0) - y : num(parts[1], 'dy', gap);
      return { el, words: parts.map((t) => tidy(t.textContent)).join('\n'), at, size, gap: gap > size * 0.6 ? gap : size * 1.1, x, y, anchor, styles, count: parts.length };
    });
    // The rounded label a line sits in grows and shrinks with it.
    texts.filter((t) => t.count === 1).forEach((t) => {
      const midX = (t.at.left + t.at.right) / 2;
      const midY = (t.at.top + t.at.bottom) / 2;
      const hit = rects.map((el) => ({ el, x: num(el, 'x', 0), y: num(el, 'y', 0), w: num(el, 'width', 0), h: num(el, 'height', 0) }))
        .filter((r) => r.el.parentNode === t.el.parentNode && midX > r.x && midX < r.x + r.w && midY > r.y && midY < r.y + r.h && r.h < t.at.height * 2.6 && r.w >= t.at.width && r.w < Math.min(W * 0.7, t.at.width + r.h * 3))
        .sort((a, b) => a.w * a.h - b.w * b.h)[0];
      if (hit) t.pill = hit;
    });
    const editable = texts.filter((t) => t.words && !SITE.test(t.words));
    if (!editable.length) return null;

    const widthOf = (t, words, size, style) => {
      const probe = document.createElementNS(NS, 'text');
      ['font-weight', 'letter-spacing'].forEach((k) => { const v = style[k] || t.el.getAttribute(k); if (v) probe.setAttribute(k, v); });
      probe.setAttribute('font-size', size);
      probe.textContent = words;
      t.el.parentNode.appendChild(probe);
      const w = probe.getComputedTextLength();
      probe.remove();
      return w;
    };
    // New words in a line's place: broken where they run past the room
    // the design gave its words, and made smaller only when they would
    // reach what is under them.
    function set(i, words) {
      const t = editable[i];
      const said = String(words || '').split('\n').map(tidy).filter(Boolean);
      const column = texts.filter((o) => o.anchor === t.anchor && Math.abs(o.x - t.x) < 60 && !SITE.test(o.words));
      const wide = Math.max(t.at.width, t.pill ? 420 : Math.max.apply(null, column.map((o) => o.at.width))) * 1.08;
      const room = t.pill || t.anchor !== 'start' ? wide : Math.min(wide, W - 40 - t.x);
      const below = texts.filter((o) => o !== t && o.at.top > t.at.top + 4 && o.at.left < t.at.right && o.at.right > t.at.left).map((o) => (o.pill ? o.pill.y : o.at.top));
      const floor = Math.max(t.at.bottom, Math.min.apply(null, below.concat(H - 36)) - 14);
      const styleOf = (n) => t.styles[Math.min(n, t.styles.length - 1)];
      let lines = said;
      let k = 1;
      for (;;) {
        lines = [];
        const sizeAt = (n) => (parseFloat(styleOf(n)['font-size']) || t.size) * k;
        said.forEach((line) => {
          let row = '';
          (t.pill ? [line] : line.split(' ')).forEach((word) => {
            const next = row ? row + ' ' + word : word;
            if (row && widthOf(t, next, sizeAt(lines.length), styleOf(lines.length)) > room) { lines.push(row); row = word; } else row = next;
          });
          if (row) lines.push(row);
        });
        const fits = lines.every((l, n) => widthOf(t, l, sizeAt(n), styleOf(n)) <= room);
        const bottom = t.y + (lines.length - 1) * t.gap * k + t.size * k * 0.3;
        if ((fits && bottom <= floor && (!t.pill || lines.length < 2)) || k < 0.42) break;
        k *= 0.95;
      }
      const el = t.el;
      while (el.firstChild) el.firstChild.remove();
      lines.forEach((line, n) => {
        const row = document.createElementNS(NS, 'tspan');
        const style = styleOf(n);
        Object.keys(style).forEach((a) => row.setAttribute(a, style[a]));
        row.setAttribute('font-size', (parseFloat(style['font-size']) || t.size) * k);
        row.setAttribute('x', t.x);
        // (The first line keeps its top where it was as it shrinks.)
        row.setAttribute('y', t.y - (t.pill ? t.size * 0.36 * (1 - k) : t.size * 0.72 * (1 - k)) + n * t.gap * k);
        row.textContent = line;
        el.appendChild(row);
      });
      if (t.pill) {
        const p = t.pill;
        const now = lines.length ? widthOf(t, lines[0], (parseFloat(styleOf(0)['font-size']) || t.size) * k, styleOf(0)) : 0;
        const w = lines.length ? now + p.w - t.at.width : 0;
        p.el.setAttribute('width', w);
        p.el.setAttribute('opacity', lines.length ? '1' : '0');
        // A label over the left edge of the words stays on it.
        const grow = w - p.w;
        if (t.anchor === 'middle' && lines.length) {
          const left = p.x < W / 4;
          p.el.setAttribute('x', left ? p.x : p.x - grow / 2);
          if (left) Array.from(el.children).forEach((r) => r.setAttribute('x', t.x + grow / 2));
        } else if (t.anchor === 'end') p.el.setAttribute('x', p.x - grow);
      }
    }
    return { lines: editable.map((t) => t.words), set, svg: () => new XMLSerializer().serializeToString(svg) };
  }

  // The drawing as a PNG file, 1200 by 675 (or `scale` times that).
  async function toPng(svgText, scale) {
    const font = await loadFont();
    const svg = read(svgText);
    if (!svg) throw new Error('the picture couldn\u2019t be redrawn');
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    const css = document.createElementNS(NS, 'style');
    css.textContent = '@font-face{font-family:Inter;font-weight:100 900;src:url(data:font/woff2;base64,' + font + ') format("woff2")}';
    svg.insertBefore(css, svg.firstChild);
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    try {
      const img = new Image();
      await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = () => reject(new Error('the picture couldn\u2019t be redrawn')); img.src = url; });
      const c = document.createElement('canvas');
      c.width = W * (scale || 1);
      c.height = H * (scale || 1);
      const ctx = c.getContext('2d');
      // Drawn three times over a moment: Safari only has the lettering
      // ready after the first.
      for (let i = 0; i < 3; i++) {
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.drawImage(img, 0, 0, c.width, c.height);
        if (i < 2) await new Promise((resolve) => setTimeout(resolve, 60));
      }
      const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('the picture couldn\u2019t be saved');
      return new File([blob], 'apple-sunset-post.png', { type: 'image/png' });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  window.WordsKit = { read, open, toPng, loadFont };
})();

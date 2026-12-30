// The photo editor on the admin's X posts page: straighten, turn and
// remove the background. Everything happens in the browser: no photo is
// sent anywhere for it. Removing a background uses a small open model
// (cut-model.onnx, run by cut-engine.js), fetched the first time only.
//
//   PhotoKit.edit(original, settings) -> Promise of { settings, file, cutout }
//       (or null when cancelled)
//   PhotoKit.render(original, settings) -> the same, with no window
//   PhotoKit.seeThrough(file) -> does a picture have a see-through part?
//   PhotoKit.onWhite(file) -> a JPG of it on white, for sending by itself
//
// settings: { turn: 0-3 quarter turns, angle: degrees, cut: bool }. They
// always start from the original, so any of them can be changed later.
(function () {
  const PLAIN = { turn: 0, angle: 0, cut: false };
  const MAX_ANGLE = 15;
  const WORK = 1600; // longest side the background is cut at
  const isPlain = (s) => !s.turn && !s.cut && Math.abs(s.angle) < 0.05;

  const newCanvas = (w, h) => {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w));
    c.height = Math.max(1, Math.round(h));
    return c;
  };
  const toBlob = (canvas, type, quality) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('the photo couldn\u2019t be saved'))), type, quality));
  async function open(file, edge) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('the photo couldn\u2019t be opened'));
        el.src = url;
      });
      const scale = Math.min(1, edge / Math.max(img.naturalWidth, img.naturalHeight));
      const c = newCanvas(img.naturalWidth * scale, img.naturalHeight * scale);
      const ctx = c.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, c.width, c.height);
      return c;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  function resized(from, w, h) {
    const c = newCanvas(w, h);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(from, 0, 0, c.width, c.height);
    return c;
  }

  // --- The background. ---
  let engine = null;
  function loadEngine() {
    if (!engine) {
      engine = (async () => {
        const ort = await import('/cut-engine.js');
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.wasmPaths = { wasm: '/cut-engine.wasm' };
        return { ort, session: await ort.InferenceSession.create('/cut-model.onnx', { executionProviders: ['wasm'] }) };
      })().catch((err) => {
        engine = null;
        console.error('The background remover did not load:', err);
        throw new Error('the background remover didn\u2019t load. Check your connection and try again');
      });
    }
    return engine;
  }
  // The mean of each value's neighbourhood (r either side), quickly.
  function boxMean(src, w, h, r) {
    const out = new Float32Array(src.length);
    const mid = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      let sum = 0;
      let n = 0;
      const row = y * w;
      for (let x = -r; x < w; x++) {
        if (x + r < w) { sum += src[row + x + r]; n++; }
        if (x - r - 1 >= 0) { sum -= src[row + x - r - 1]; n--; }
        if (x >= 0) mid[row + x] = sum / n;
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      let n = 0;
      for (let y = -r; y < h; y++) {
        if (y + r < h) { sum += mid[(y + r) * w + x]; n++; }
        if (y - r - 1 >= 0) { sum -= mid[(y - r - 1) * w + x]; n--; }
        if (y >= 0) out[y * w + x] = sum / n;
      }
    }
    return out;
  }
  // How much of each pixel is the subject (0 to 255), at the photo's own
  // size. The model answers on a 320px square; its soft edges are then
  // drawn in to the photo's real ones (a guided filter).
  async function findSubject(photo) {
    const { ort, session } = await loadEngine();
    const N = 320;
    const px = resized(photo, N, N).getContext('2d').getImageData(0, 0, N, N).data;
    let top = 1;
    for (let i = 0; i < px.length; i += 4) top = Math.max(top, px[i], px[i + 1], px[i + 2]);
    const input = new Float32Array(N * N * 3);
    const mean = [0.485, 0.456, 0.406];
    const dev = [0.229, 0.224, 0.225];
    for (let i = 0; i < N * N; i++) for (let k = 0; k < 3; k++) input[k * N * N + i] = (px[i * 4 + k] / top - mean[k]) / dev[k];
    const answer = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, N, N]) });
    const raw = answer[session.outputNames[0]].data;
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < N * N; i++) { lo = Math.min(lo, raw[i]); hi = Math.max(hi, raw[i]); }
    const small = newCanvas(N, N);
    const data = small.getContext('2d').createImageData(N, N);
    for (let i = 0; i < N * N; i++) { data.data[i * 4] = Math.round(255 * (raw[i] - lo) / (hi - lo || 1)); data.data[i * 4 + 3] = 255; }
    small.getContext('2d').putImageData(data, 0, 0);

    const w = photo.width;
    const h = photo.height;
    const soft = resized(small, w, h).getContext('2d').getImageData(0, 0, w, h).data;
    const own = photo.getContext('2d').getImageData(0, 0, w, h).data;
    const I = new Float32Array(w * h);
    const P = new Float32Array(w * h);
    const IP = new Float32Array(w * h);
    const II = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      I[i] = (0.299 * own[i * 4] + 0.587 * own[i * 4 + 1] + 0.114 * own[i * 4 + 2]) / 255;
      P[i] = soft[i * 4] / 255;
      IP[i] = I[i] * P[i];
      II[i] = I[i] * I[i];
    }
    const r = Math.max(2, Math.round(Math.max(w, h) / 160));
    const mI = boxMean(I, w, h, r);
    const mP = boxMean(P, w, h, r);
    const mIP = boxMean(IP, w, h, r);
    const mII = boxMean(II, w, h, r);
    const a = new Float32Array(w * h);
    const b = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      a[i] = (mIP[i] - mI[i] * mP[i]) / (mII[i] - mI[i] * mI[i] + 0.0025);
      b[i] = mP[i] - a[i] * mI[i];
    }
    const mA = boxMean(a, w, h, r);
    const mB = boxMean(b, w, h, r);
    const mask = new Uint8ClampedArray(w * h);
    let kept = 0;
    for (let i = 0; i < w * h; i++) {
      // Firmed up, a touch inside the edge, so no rim of carpet is left.
      const v = Math.min(1, Math.max(0, (mA[i] * I[i] + mB[i] - 0.42) / 0.34));
      mask[i] = Math.round(255 * v * v * (3 - 2 * v));
      if (mask[i] > 127) kept++;
    }
    const share = kept / (w * h);
    fillHoles(mask, w, h, kept * 0.06);
    if (share < 0.01) throw new Error('nothing stood out from the background in this photo, so it has been left as it was');
    return mask;
  }

  // A small gap right inside the subject (a dark screen, a shadow on a
  // stand) is the model's mistake, and is filled. A large one, like the
  // space inside a pair of headphones, is real and stays.
  function fillHoles(mask, w, h, most) {
    const seen = new Uint8Array(w * h);
    const list = new Int32Array(w * h);
    const flood = (start) => {
      let n = 0;
      let edge = false;
      list[n++] = start;
      seen[start] = 1;
      for (let at = 0; at < n; at++) {
        const i = list[at];
        const x = i % w;
        if (x === 0 || x === w - 1 || i < w || i >= w * (h - 1)) edge = true;
        if (x > 0 && !seen[i - 1] && mask[i - 1] < 250) { seen[i - 1] = 1; list[n++] = i - 1; }
        if (x < w - 1 && !seen[i + 1] && mask[i + 1] < 250) { seen[i + 1] = 1; list[n++] = i + 1; }
        if (i >= w && !seen[i - w] && mask[i - w] < 250) { seen[i - w] = 1; list[n++] = i - w; }
        if (i < w * (h - 1) && !seen[i + w] && mask[i + w] < 250) { seen[i + w] = 1; list[n++] = i + w; }
      }
      if (!edge && n < most) for (let at = 0; at < n; at++) mask[list[at]] = 255;
    };
    for (let i = 0; i < w * h; i++) if (!seen[i] && mask[i] < 250) flood(i);
  }

  // --- Straight. ---
  // The turn, in degrees, that would set the photo's strongest lines level
  // and upright; null when it has none to go by. mask: the subject's
  // outline is used rather than everything in the picture.
  function straightAngle(photo, mask) {
    const scale = Math.min(1, 640 / Math.max(photo.width, photo.height));
    const c = resized(photo, photo.width * scale, photo.height * scale);
    const w = c.width;
    const h = c.height;
    const d = c.getContext('2d').getImageData(0, 0, w, h).data;
    let g = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        g[i] = mask ? mask[Math.min(photo.height - 1, Math.round(y / scale)) * photo.width + Math.min(photo.width - 1, Math.round(x / scale))]
          : 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
      }
    }
    g = boxMean(boxMean(g, w, h, 1), w, h, 1);
    // Edge points, strongest first.
    const points = [];
    for (let y = 4; y < h - 4; y++) {
      for (let x = 4; x < w - 4; x++) {
        const i = y * w + x;
        const gx = g[i + 1] - g[i - 1] + 0.5 * (g[i + 1 - w] - g[i - 1 - w] + g[i + 1 + w] - g[i - 1 + w]);
        const gy = g[i + w] - g[i - w] + 0.5 * (g[i + w - 1] - g[i - w - 1] + g[i + w + 1] - g[i - w + 1]);
        const m = Math.hypot(gx, gy);
        if (m > 12) points.push([x - w / 2, y - h / 2, m, Math.atan2(gy, gx)]);
      }
    }
    if (points.length < 60) return null;
    points.sort((p, q) => q[2] - p[2]);
    const used = points.slice(0, 9000);
    // Turned by each angle in turn, how sharply do the edges line up in
    // rows and columns?
    const half = Math.ceil(Math.hypot(w, h) / 2) + 2;
    const score = (deg) => {
      const t = deg * Math.PI / 180;
      const cos = Math.cos(t);
      const sin = Math.sin(t);
      const rows = new Float32Array(half * 2);
      const cols = new Float32Array(half * 2);
      used.forEach(([x, y, , dir]) => {
        // Which way the edge would face once turned.
        const at = Math.abs(Math.cos(dir + t));
        if (at < 0.17) rows[Math.round(x * sin + y * cos) + half] += 1;
        else if (at > 0.985) cols[Math.round(x * cos - y * sin) + half] += 1;
      });
      let sum = 0;
      for (let i = 0; i < rows.length; i++) sum += rows[i] * rows[i] + cols[i] * cols[i];
      return sum;
    };
    let best = 0;
    let bestScore = -1;
    let total = 0;
    let n = 0;
    for (let deg = -MAX_ANGLE; deg <= MAX_ANGLE; deg += 0.5) {
      const s = score(deg);
      total += s;
      n++;
      if (s > bestScore) { bestScore = s; best = deg; }
    }
    if (bestScore < 1.6 * (total / n)) return null;
    const rough = best;
    for (let deg = rough - 0.5; deg <= rough + 0.5; deg += 0.1) {
      const s = score(deg);
      if (s > bestScore) { bestScore = s; best = deg; }
    }
    return Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, Math.round(best * 10) / 10));
  }

  // --- The finished photo, as a canvas. ---
  function drawn(photo, mask, s, edge) {
    let from = photo;
    if (s.cut && mask) {
      from = newCanvas(photo.width, photo.height);
      const ctx = from.getContext('2d');
      ctx.drawImage(photo, 0, 0);
      const px = ctx.getImageData(0, 0, from.width, from.height);
      for (let i = 0; i < mask.length; i++) px.data[i * 4 + 3] = Math.min(px.data[i * 4 + 3], mask[i]);
      ctx.putImageData(px, 0, 0);
    }
    const t = (s.turn * 90 + s.angle) * Math.PI / 180;
    const w = from.width;
    const h = from.height;
    const side = s.turn % 2 === 1;
    const a = Math.abs(s.angle) * Math.PI / 180;
    let ow;
    let oh;
    if (s.cut) {
      // All of it, with see-through corners; the spare is trimmed below.
      ow = Math.abs(w * Math.cos(t)) + Math.abs(h * Math.sin(t));
      oh = Math.abs(w * Math.sin(t)) + Math.abs(h * Math.cos(t));
    } else {
      // As much as can be shown with no blank corners, same shape.
      const k = 1 / (Math.cos(a) + Math.max(w / h, h / w) * Math.sin(a));
      ow = (side ? h : w) * k;
      oh = (side ? w : h) * k;
    }
    const scale = Math.min(1, edge / Math.max(ow, oh));
    let c = newCanvas(ow * scale, oh * scale);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(t);
    ctx.scale(scale, scale);
    ctx.drawImage(from, -w / 2, -h / 2);
    if (s.cut) c = trimmed(c);
    return c;
  }
  function trimmed(c) {
    const { width: w, height: h } = c;
    const d = c.getContext('2d').getImageData(0, 0, w, h).data;
    let [l, t, r, b] = [w, h, -1, -1];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 24) { l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y); }
    if (r < l) return c;
    const out = newCanvas(r - l + 5, b - t + 5);
    out.getContext('2d').drawImage(c, 2 - l, 2 - t);
    return out;
  }
  const masks = new WeakMap(); // original file -> its subject, once found
  async function subjectOf(file) {
    if (!masks.has(file)) masks.set(file, await findSubject(await open(file, WORK)));
    return masks.get(file);
  }
  async function render(file, settings) {
    const s = Object.assign({}, PLAIN, settings);
    if (isPlain(s)) return { settings: Object.assign({}, PLAIN), file, cutout: await seeThrough(file) };
    const photo = await open(file, s.cut ? WORK : 2400);
    const c = drawn(photo, s.cut ? await subjectOf(file) : null, s, s.cut ? 1400 : 2400);
    const cutout = s.cut || await seeThrough(file);
    const blob = await toBlob(c, cutout ? 'image/png' : 'image/jpeg', 0.92);
    const name = String(file.name || 'photo').replace(/\.[^.]*$/, '');
    return { settings: s, file: new File([blob], name + (cutout ? '.png' : '.jpg'), { type: blob.type }), cutout };
  }
  async function seeThrough(file) {
    if (!/^image\/(png|webp|gif)$/.test(file.type || '')) return false;
    const c = await open(file, 80);
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let clear = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 128) clear++;
    return clear > d.length / 4 * 0.01;
  }
  async function onWhite(file) {
    const c = await open(file, 2400);
    const margin = Math.round(Math.max(c.width, c.height) * 0.05);
    const out = newCanvas(c.width + margin * 2, c.height + margin * 2);
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(c, margin, margin);
    return new File([await toBlob(out, 'image/jpeg', 0.92)], String(file.name || 'photo').replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' });
  }

  // --- The window. ---
  function edit(file, settings) {
    const s = Object.assign({}, PLAIN, settings);
    const box = document.createElement('dialog');
    box.className = 'photo-edit';
    box.setAttribute('aria-label', 'Edit photo');
    box.innerHTML =
      '<div class="photo-edit-stage"><canvas></canvas><div class="photo-edit-grid"></div><p class="photo-edit-busy" hidden></p></div>' +
      '<div class="photo-edit-row">' +
        '<button type="button" class="admin-btn" data-do="straight">Straighten</button>' +
        '<label class="photo-edit-angle"><input type="range" min="-' + MAX_ANGLE + '" max="' + MAX_ANGLE + '" step="0.1" aria-label="Tilt, in degrees"><output></output></label>' +
      '</div>' +
      '<div class="photo-edit-row">' +
        '<button type="button" class="admin-btn" data-do="turn">Turn</button>' +
        '<button type="button" class="admin-btn" data-do="cut"></button>' +
      '</div>' +
      '<p class="photo-edit-note" aria-live="polite"></p>' +
      '<div class="photo-edit-row photo-edit-end">' +
        '<button type="button" class="x-link-btn" data-do="reset">Undo all</button>' +
        '<button type="button" class="admin-btn" data-do="cancel">Cancel</button>' +
        '<button type="button" class="admin-btn admin-btn--primary" data-do="save">Save</button>' +
      '</div>';
    document.body.appendChild(box);
    const at = (what) => box.querySelector('[data-do="' + what + '"]');
    const stage = box.querySelector('.photo-edit-stage');
    const canvas = box.querySelector('canvas');
    const slider = box.querySelector('input');
    const note = box.querySelector('.photo-edit-note');
    const busyText = box.querySelector('.photo-edit-busy');
    let photo = null;
    let mask = null;
    let small = null;
    let smallMask = null;
    let working = '';
    let frame = 0;
    const tell = (text, bad) => { note.textContent = text || ''; note.classList.toggle('is-bad', !!bad); };
    // Drawn from a smaller copy while the slider moves, to keep up.
    function shrink() {
      small = resized(photo, photo.width * Math.min(1, 900 / Math.max(photo.width, photo.height)), photo.height * Math.min(1, 900 / Math.max(photo.width, photo.height)));
      smallMask = null;
      if (!mask) return;
      smallMask = new Uint8ClampedArray(small.width * small.height);
      for (let y = 0; y < small.height; y++) for (let x = 0; x < small.width; x++) smallMask[y * small.width + x] = mask[Math.min(photo.height - 1, Math.floor((y + 0.5) * photo.height / small.height)) * photo.width + Math.min(photo.width - 1, Math.floor((x + 0.5) * photo.width / small.width))];
    }
    function paint() {
      slider.value = String(s.angle);
      box.querySelector('output').textContent = (s.angle > 0 ? '+' : s.angle < 0 ? '\u2212' : '') + Math.abs(s.angle).toFixed(1) + '\u00b0';
      at('cut').textContent = s.cut ? 'Put background back' : 'Remove background';
      at('cut').setAttribute('aria-pressed', s.cut ? 'true' : 'false');
      at('reset').hidden = isPlain(s);
      stage.classList.toggle('is-cut', s.cut);
      busyText.hidden = !working;
      busyText.textContent = working;
      ['straight', 'turn', 'cut', 'reset', 'save'].forEach((k) => { at(k).disabled = !!working || !photo; });
      slider.disabled = !!working || !photo;
      if (!small || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const c = drawn(small, smallMask, s, 900);
        canvas.width = c.width;
        canvas.height = c.height;
        canvas.getContext('2d').drawImage(c, 0, 0);
      });
    }
    async function busy(text, job) {
      working = text;
      tell('');
      paint();
      // (A moment for the words to show before the work starts.)
      await new Promise((r) => setTimeout(r, 40));
      try { await job(); } catch (err) { tell('That didn\u2019t work: ' + err.message + '.', true); }
      working = '';
      paint();
    }
    return new Promise((resolve) => {
      let over = false;
      const finish = (result) => {
        if (over) return;
        over = true;
        cancelAnimationFrame(frame);
        box.close();
        box.remove();
        resolve(result);
      };
      box.addEventListener('cancel', (e) => { e.preventDefault(); if (!working) finish(null); });
      slider.addEventListener('input', () => { s.angle = Math.abs(Number(slider.value)) < 0.05 ? 0 : Number(slider.value); tell(''); paint(); });
      box.addEventListener('click', (e) => {
        const b = e.target.closest('[data-do]');
        if (!b || (working && b.getAttribute('data-do') !== 'cancel')) return;
        const what = b.getAttribute('data-do');
        if (what === 'cancel') finish(null);
        if (what === 'turn') { s.turn = (s.turn + 1) % 4; tell(''); paint(); }
        if (what === 'reset') { Object.assign(s, PLAIN); tell(''); paint(); }
        if (what === 'straight') {
          const angle = straightAngle(photo, s.cut ? mask : null);
          if (angle === null) tell('No clear straight line to go by: use the slider.');
          else { tell(Math.abs(angle - s.angle) < 0.05 ? 'Already straight.' : ''); s.angle = angle; paint(); }
        }
        if (what === 'cut') {
          if (s.cut) { s.cut = false; tell(''); paint(); return; }
          busy('Removing the background\u2026', async () => { mask = await subjectOf(file); shrink(); s.cut = true; });
        }
        if (what === 'save') busy('Saving\u2026', async () => finish(await render(file, s)));
      });
      box.showModal();
      busy('Opening\u2026', async () => {
        photo = await open(file, WORK);
        if (s.cut) mask = await subjectOf(file);
        shrink();
      });
    });
  }

  window.PhotoKit = { PLAIN, isPlain, edit, render, seeThrough, onWhite, _test: { straightAngle, open, subjectOf } };
})();

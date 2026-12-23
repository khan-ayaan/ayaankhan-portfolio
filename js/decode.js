/* ============================================================
   Images that decode
   An <img data-decode> starts out as characters, in the same ramp as
   the backdrop, and resolves into the photo when it scrolls into view.

   It's a canvas laid over the image. The ASCII version is drawn once;
   after that each cell is cleared exactly once as it resolves, so the
   whole effect costs a few hundred small rects per frame for a second,
   and then the canvas is gone.

   Preparing a cover must never hold up scrolling: the browser reads
   the image in the background, and the characters are drawn a few
   milliseconds per frame, one image after the other.

   This is a one-off reveal like the ones in main.js, not a running
   effect, so phones get it too. Reduced motion skips it.
   ============================================================ */
(() => {
  "use strict";
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!("IntersectionObserver" in window)) return;

  const RAMP = " .:~rciunzyhkaAKZHN@";
  const CELL_W = 8, CELL_H = 13;
  const DURATION = 1150;
  const SLICE = 4;        // ms of drawing per frame while preparing

  // One glyph sheet for every image
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.round(CELL_W * dpr), ch = Math.round(CELL_H * dpr);
  let sheet = null;
  function glyphs() {
    if (sheet) return sheet;
    sheet = document.createElement("canvas");
    sheet.width = cw * RAMP.length;
    sheet.height = ch;
    const x = sheet.getContext("2d");
    x.fillStyle = "#0b0b0e";
    x.fillRect(0, 0, sheet.width, ch);
    x.font = `600 ${Math.round(ch * 0.9)}px Consolas, ui-monospace, "SF Mono", Menlo, monospace`;
    x.textAlign = "center";
    x.textBaseline = "middle";
    [...RAMP].forEach((g, i) => {
      x.fillStyle = `rgba(233, 233, 236, ${0.35 + 0.6 * (i / RAMP.length)})`;
      x.fillText(g, (i + 0.5) * cw, ch * 0.54);
    });
    return sheet;
  }

  const nextFrame = () => new Promise((done) => {
    // rAF stops in covered windows; don't leave the queue hanging there
    const timer = setTimeout(done, 200);
    requestAnimationFrame(() => { clearTimeout(timer); done(); });
  });

  async function cover(img) {
    const box = img.closest(".frame").getBoundingClientRect();
    if (!box.width || !img.naturalWidth) return null;
    const cols = Math.ceil(box.width / CELL_W), rows = Math.ceil(box.height / CELL_H);

    // Read the image at one pixel per character, cropped like object-fit: cover
    const small = document.createElement("canvas");
    small.width = cols;
    small.height = rows;
    const sx = small.getContext("2d", { willReadFrequently: true });
    const scale = Math.max(box.width / img.naturalWidth, box.height / img.naturalHeight);
    const w = box.width / scale, h = box.height / scale;
    const bitmap = await createImageBitmap(img, (img.naturalWidth - w) / 2, (img.naturalHeight - h) / 2, w, h,
      { resizeWidth: cols, resizeHeight: rows, resizeQuality: "medium" });
    sx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const px = sx.getImageData(0, 0, cols, rows).data;

    // Stretch to the full ramp, so dark screenshots don't come out empty
    const lum = new Float32Array(cols * rows);
    for (let i = 0; i < lum.length; i++) lum[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
    const sorted = [...lum].sort((a, b) => a - b);
    const lo = sorted[Math.floor(sorted.length * 0.03)], hi = sorted[Math.floor(sorted.length * 0.97)];
    const dim = img.closest(".project__thumb--light") ? 0.62 : 1;

    const canvas = document.createElement("canvas");
    canvas.className = "decode";
    canvas.setAttribute("aria-hidden", "true");
    canvas.width = cols * cw;
    canvas.height = rows * ch;
    canvas.style.width = `${canvas.width / dpr}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
    const ctx = canvas.getContext("2d");
    const g = glyphs();
    const order = new Float32Array(cols * rows);
    let until = performance.now() + SLICE;
    for (let y = 0; y < rows; y++) {
      if (performance.now() > until) {
        await nextFrame();
        until = performance.now() + SLICE;
      }
      for (let x = 0; x < cols; x++) {
        const i = y * cols + x;
        const v = Math.min(Math.max((lum[i] - lo) / Math.max(hi - lo, 1), 0), 1) * dim;
        const k = Math.min(Math.floor(v * RAMP.length), RAMP.length - 1);
        ctx.drawImage(g, k * cw, 0, cw, ch, x * cw, y * ch, cw, ch);
        // Top to bottom with a ragged edge
        order[i] = 0.62 * (y / rows) + 0.38 * Math.random();
      }
    }
    return { canvas, ctx, g, cols, rows, order };
  }

  function resolve(c) {
    const { canvas, ctx, g, cols, order } = c;
    const queue = [...order.keys()].sort((a, b) => order[a] - order[b]);
    let lit = 0, cleared = 0;
    const from = performance.now();
    const cell = (i) => [(i % cols) * cw, Math.floor(i / cols) * ch];
    const tick = (now) => {
      const t = Math.min((now - from) / DURATION, 1);
      const edge = t * t * (3 - 2 * t) * 1.12;
      // Just ahead of the edge, cells flash a random character…
      for (; lit < queue.length && order[queue[lit]] < edge; lit++) {
        const [x, y] = cell(queue[lit]);
        ctx.drawImage(g, (8 + Math.floor(Math.random() * 12)) * cw, 0, cw, ch, x, y, cw, ch);
      }
      // …and behind it they open onto the photo
      for (; cleared < lit && order[queue[cleared]] < edge - 0.09; cleared++) {
        const [x, y] = cell(queue[cleared]);
        ctx.clearRect(x, y, cw, ch);
      }
      if (t < 1) requestAnimationFrame(tick); else canvas.remove();
    };
    requestAnimationFrame(tick);
    // Throttled windows: never leave a photo covered
    setTimeout(() => canvas.remove(), DURATION + 900);
  }

  const seen = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      seen.unobserve(e.target);
      const c = covers.get(e.target);
      if (c) resolve(c);
      covers.delete(e.target);
    });
  }, { threshold: 0.3 });

  const covers = new Map();       // img -> its finished cover, waiting to be seen
  // Already well on screen (reload halfway down, a jump): leave it alone
  const onScreen = (img) => {
    const r = img.getBoundingClientRect();
    return r.top < window.innerHeight * 0.7 && r.bottom > 0;
  };
  async function attach(img) {
    if (onScreen(img)) return;
    const c = await cover(img);
    if (!c || onScreen(img)) return;     // it scrolled in while we were drawing
    covers.set(img, c);
    img.closest(".frame").appendChild(c.canvas);
    seen.observe(img);
  }
  // One at a time. A cover that can't be made just means a normal photo.
  let queue = Promise.resolve();
  const prepare = (img) => { queue = queue.then(() => attach(img)).catch(() => {}); };

  // Images still waiting get a new cover when their box changes size
  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      [...covers].forEach(([img, c]) => {
        c.canvas.remove();
        covers.delete(img);
        seen.unobserve(img);
        prepare(img);
      });
    }, 120);
  });

  document.querySelectorAll("img[data-decode]").forEach((img) => {
    if (img.complete) prepare(img);
    else img.addEventListener("load", () => prepare(img), { once: true });
  });
})();

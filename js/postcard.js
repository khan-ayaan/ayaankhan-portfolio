/* ============================================================
   The picture side of the contact postcard: Zürich, right now
   The scene is painted in greys onto a tiny canvas, one pixel per
   character, and every pixel is then written as a letter of the
   same ramp the ring uses. The sky follows the real time in
   Zürich, St. Peter's clock shows it, and the figure on the quay
   acts out what the visitor writes.

   js/contact.js tells it what's going on with a "postcard" event:
   { mood: "idle" | "wave" | "website" | "idea" | "run" | "read" | "sent" }
   It draws about 15 times a second, only while it is on screen.
   Reduced motion and no graphics chip get a still picture per mood.
   ============================================================ */
(() => {
  "use strict";
  const canvas = document.getElementById("postcard-scene");
  if (!canvas) return;
  const low = document.createElement("canvas");
  const g = low.getContext("2d", { willReadFrequently: true });
  const mirror = document.createElement("canvas");      // the town, for its reflection
  const m = mirror.getContext("2d");
  if (!g || !m) return;

  let still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const RAMP = " .:~rciunzyhkaAKZHN@";
  const SHADES = 7;               // greys the letters are written in
  const FRAME = 66;               // ms
  const TAU = Math.PI * 2;

  /* ---------- Small helpers ---------- */
  const clamp = (v, a = 0, b = 1) => Math.min(Math.max(v, a), b);
  const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  const mix = (a, b, k) => a + (b - a) * k;
  const rand = (n) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };
  const grey = (v, a = 1) => { const c = Math.round(clamp(v) * 255); return `rgba(${c},${c},${c},${a})`; };
  const rad = (deg) => deg * Math.PI / 180;

  function shape(fill, ...points) {
    g.fillStyle = fill;
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.fill();
  }
  function box(fill, x, y, w, h) { g.fillStyle = fill; g.fillRect(x, y, w, h); }
  function disc(fill, x, y, r) { g.fillStyle = fill; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
  function line(stroke, width, ...points) {
    g.strokeStyle = stroke;
    g.lineWidth = width;
    g.lineCap = g.lineJoin = "round";
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  }

  /* ---------- Time in Zürich ---------- */
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const label = document.getElementById("zurich-time");
  let hour = 12, night = 0, light = null;       // light: the sun or moon, 0..1 along its arc
  function readClock() {
    const now = new Date();
    const text = clock.format(now);
    const [h, m] = text.split(":").map(Number);
    hour = h + m / 60;
    if (label) label.textContent = `, ${text} right now`;
    // Sunrise and sunset in Zürich over the year, good to a few minutes
    const day = (now - new Date(now.getFullYear(), 0, 1)) / 864e5;
    const season = Math.cos((day + 10) / 365 * TAU);
    const rise = 6.85 + 1.35 * season, set = 19 - 2.4 * season;
    night = 1 - smooth((hour - rise + 0.6) / 1.2) * smooth((set + 0.6 - hour) / 1.2);
    light = hour > rise && hour < set ? (hour - rise) / (set - rise)
      : ((hour < rise ? hour + 24 : hour) - set) / (24 - set + rise);
  }

  /* ---------- Layout ---------- */
  let w = 0, h = 0, cols = 0, rows = 0, cw = 0, ch = 0, s = 1, sea = 0, quay = 0;
  function resize() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = w < 420 ? 7.5 : 9;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    cw = Math.round(size * dpr * 0.55);
    ch = Math.round(size * dpr * 1.02);
    cols = low.width = mirror.width = Math.ceil(canvas.width / cw);
    rows = low.height = mirror.height = Math.ceil(canvas.height / ch);
    if (gl && !gl.isContextLost()) drawAtlas(size * dpr);
    s = Math.min(w / 600, h / 620);
    sea = h * 0.57;
    quay = h - 34 * s;
    return true;
  }

  /* ---------- Scenery ---------- */
  function sky(t) {
    const glow = g.createLinearGradient(0, 0, 0, sea);
    glow.addColorStop(0, grey(0));
    glow.addColorStop(1, grey(mix(0.13, 0, night)));
    box(glow, 0, 0, w, sea);
    for (let i = 0; i < 70 && night > 0.05; i++) {
      const twinkle = 0.5 + 0.5 * Math.sin(t * (0.6 + rand(i) * 2) + i * 9);
      box(grey(0.9, night * (0.15 + 0.75 * twinkle * rand(i + 40))), rand(i + 1) * w, rand(i + 90) * sea * 0.8, 1.6 * s + 3, 1.6 * s + 5);
    }
    const x = w * (0.10 + 0.80 * light), y = sea - Math.sin(Math.PI * light) * sea * 0.55 - 40 * s;
    const r = 30 * s;
    const halo = g.createRadialGradient(x, y, r * 0.8, x, y, r * mix(4, 2.4, night));
    halo.addColorStop(0, grey(0.8, mix(0.5, 0.16, night)));
    halo.addColorStop(1, grey(0.8, 0));
    box(halo, x - r * 4, y - r * 4, r * 8, r * 8);
    disc(grey(1), x, y, r);
    if (night > 0.5) disc(grey(0.06), x + r * 0.45, y - r * 0.2, r * 0.85);
    // Clouds
    for (let i = 0; i < 3; i++) {
      const cx = ((rand(i + 5) * 1.6 + t * 0.004 * (i + 1)) % 1.6 - 0.3) * w, cy = sea * (0.42 + 0.13 * i);
      for (let k = 0; k < 5; k++) {
        g.fillStyle = grey(0.6, mix(0.20, 0, night));
        g.beginPath();
        g.ellipse(cx + (k - 2) * 26 * s, cy - (k % 2) * 8 * s, 30 * s, 9 * s, 0, 0, TAU);
        g.fill();
      }
    }
    return x;
  }

  const PEAKS = [[-0.04, 0.42], [0.07, 0.70], [0.15, 0.50], [0.27, 0.94], [0.36, 0.62], [0.49, 1], [0.60, 0.66], [0.71, 0.90], [0.82, 0.58], [0.93, 0.80], [1.05, 0.45]];
  function alps() {
    const top = 190 * s, dim = mix(1, 0.6, night);
    const at = PEAKS.map(([x, y]) => [x * w, sea - y * top]);
    shape(grey(0), [-20, sea], ...at, [w + 20, sea]);
    line(grey(0.30 * dim), 5 * s, ...at);
    // Snow: the light side of each summit, with a torn lower edge
    for (let i = 1; i < at.length - 1; i += 2) {
      const [x, y] = at[i], [lx, ly] = at[i - 1], [rx, ry] = at[i + 1];
      const on = (ax, ay, k) => [mix(x, ax, k), mix(y, ay, k)];
      const tall = sea - y;
      shape(grey(0.62 * dim), [x, y], on(lx, ly, 0.55), [x - 12 * s, y + tall * 0.20], [x - 4 * s, y + tall * 0.34], [x + 3 * s, y + tall * 0.18]);
      shape(grey(0.34 * dim), [x, y], on(rx, ry, 0.5), [x + 14 * s, y + tall * 0.26], [x + 3 * s, y + tall * 0.18]);
    }
  }

  // One window is exactly one character, so it stays crisp
  function windows(x, y, nx, ny, dx, dy, seed) {
    const px = w / cols, py = h / rows;
    for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) {
      const lit = rand(seed + i * 7 + j * 13) < 0.62;
      box(grey(night > 0.5 ? (lit ? 1 : 0.05) : 0), Math.round((x + i * dx) / px) * px, Math.round((y + j * dy) / py) * py, px, py);
    }
  }
  function spire(x, y, half, tall, fill) { shape(fill, [x - half, y], [x, y - tall], [x + half, y]); }

  function city() {
    const wall = mix(0.34, 0.15, night), roof = mix(0.20, 0.09, night), bright = mix(0.72, 0.46, night);
    const cutout = (x, half, tall) => box(grey(0), x - half - 7 * s, sea - tall, 2 * half + 14 * s, tall);   // air around the towers
    // Rows of old town houses, gable to the lake
    for (let i = 0, x = -14 * s; x < w + 10; i++) {
      const wide = (34 + 20 * rand(i + 300)) * s, tall = (44 + 30 * rand(i + 330)) * s;
      box(grey(wall * (0.72 + 0.5 * rand(i + 360))), x, sea - tall, wide - 2, tall);
      shape(grey(roof), [x - 3 * s, sea - tall], [x + wide / 2, sea - tall - 20 * s], [x + wide + 1 * s, sea - tall]);
      windows(x + 7 * s, sea - tall + 10 * s, Math.floor((wide - 6 * s) / (16 * s)), Math.floor((tall - 12 * s) / (20 * s)), 16 * s, 20 * s, i * 50);
      x += wide;
    }
    // Fraumünster: one slender needle
    const f = w * 0.15;
    cutout(f, 14 * s, 124 * s);
    box(grey(bright), f - 14 * s, sea - 118 * s, 28 * s, 118 * s);
    spire(f, sea - 118 * s, 17 * s, 96 * s, grey(roof + 0.12));
    windows(f - 3 * s, sea - 104 * s, 1, 3, 0, 26 * s, 900);
    // St. Peter: the big clock, with the real time on it
    const p = w * 0.45, face = sea - 118 * s;
    cutout(p, 25 * s, 150 * s);
    box(grey(bright * 0.9), p - 25 * s, sea - 148 * s, 50 * s, 148 * s);
    spire(p, sea - 148 * s, 28 * s, 74 * s, grey(roof + 0.12));
    disc(grey(0.05), p, face, 23 * s);
    disc(grey(1), p, face, 20 * s);
    const hand = (turn, length, width) => line(grey(0), width * s, [p, face], [p + Math.sin(turn * TAU) * length * s, face - Math.cos(turn * TAU) * length * s]);
    hand(hour / 12, 10, 5);
    hand(hour % 1, 17, 3.5);
    // Grossmünster: the twin towers
    [0.755, 0.865].forEach((at, i) => {
      const x = w * at;
      cutout(x, 19 * s, 172 * s);
      box(grey(bright), x - 19 * s, sea - 168 * s, 38 * s, 168 * s);
      box(grey(roof), x - 21 * s, sea - 124 * s, 42 * s, 4 * s);
      windows(x - 12 * s, sea - 158 * s, 2, 4, 17 * s, 26 * s, 950 + i * 40);
      g.fillStyle = grey(bright + 0.12);
      g.beginPath();
      g.ellipse(x, sea - 168 * s, 19 * s, 27 * s, 0, Math.PI, TAU);
      g.fill();
      line(grey(bright), 3 * s, [x, sea - 192 * s], [x, sea - 214 * s]);
    });
    box(grey(wall), w * 0.755, sea - 86 * s, w * 0.11, 86 * s);
    spire(w * 0.81, sea - 86 * s, w * 0.055, 26 * s, grey(roof));
  }

  function lake(t, shineX) {
    // The town upside down, each row pushed sideways by the waves
    const top = Math.floor(sea / h * rows);
    m.clearRect(0, 0, cols, rows);
    m.drawImage(low, 0, 0);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = grey(0);
    g.fillRect(0, top, cols, rows - top);
    for (let r = 0; top + r < rows; r++) {
      const from = top - 1 - Math.round(r * 1.15);
      if (from < 0) break;
      g.globalAlpha = 0.34 * Math.exp(-r / (rows * 0.09));
      g.drawImage(mirror, 0, from, cols, 1, Math.sin(r * 0.9 + t * 1.7) * (0.4 + r * 0.10), top + r, cols, 1);
    }
    g.restore();
    // Sun or moon on the water, then loose glints
    const deep = h - sea;
    for (let i = 0; i < 26; i++) {
      const k = rand(i + 500), y = sea + k * deep;
      const x = shineX + Math.sin(t * 1.3 + i * 5) * (6 + 34 * k) * s;
      box(grey(0.85, 0.25 + 0.45 * Math.abs(Math.sin(t * 1.1 + i * 3))), x - (8 + 14 * k) * s, y, (16 + 28 * k) * s, 4 * s + 2);
    }
    for (let i = 0; i < 30; i++) {
      const k = rand(i + 600), y = sea + (0.05 + 0.95 * k) * deep;
      const x = ((rand(i + 650) + t * 0.006 * (1 + k)) % 1.1 - 0.05) * w;
      const a = Math.max(0, Math.sin(t * (0.5 + rand(i + 700)) + i * 4));
      box(grey(0.34, a), x, y, (14 + 40 * k) * s, 3 * s + 2);
    }
  }

  function steamer(t) {
    const x = ((t * 9 * s + w * 0.62) % (w + 260 * s)) - 130 * s, y = sea + 26 * s + Math.sin(t * 1.4) * 1.5 * s;
    shape(grey(0.9), [x - 54 * s, y - 8 * s], [x + 62 * s, y - 8 * s], [x + 48 * s, y + 8 * s], [x - 46 * s, y + 8 * s]);
    box(grey(0.6), x - 34 * s, y - 20 * s, 66 * s, 11 * s);
    for (let i = 0; i < 5; i++) box(grey(night > 0.5 ? 1 : 0.1), x - 29 * s + i * 13 * s, y - 17 * s, 6 * s, 5 * s);
    box(grey(0.8), x - 4 * s, y - 40 * s, 10 * s, 20 * s);
    for (let i = 0; i < 5; i++) {
      const age = (t * 0.45 + i / 5) % 1;
      disc(grey(0.6, 0.4 * (1 - age)), x + 1 * s - age * 46 * s, y - 44 * s - age * 34 * s, (4 + 11 * age) * s);
    }
  }

  /* ---------- The figure ---------- */
  // Angles in degrees from hanging straight down, positive to the right.
  // a = arm, l = leg; 1 = left, 2 = right; u = upper half, d = lower half
  const BASE = { hip: 92, lean: 0, a1u: -15, a1d: -6, a2u: 15, a2d: 6, l1u: -6, l1d: -3, l2u: 6, l2d: 3, nod: 0, jump: 0 };
  const ACTS = {
    idle: (t) => ({ hip: 92 + Math.sin(t * 1.8) * 0.8 }),
    wave: (t) => ({ a2u: 128, a2d: 172 + 26 * Math.sin(t * 8), nod: 3 }),
    website: (t) => ({ hip: 52, lean: 7, a1u: 24, a1d: 78 + 5 * Math.sin(t * 17), a2u: 34, a2d: 86 + 5 * Math.sin(t * 13 + 2), l1u: 72, l1d: 2, l2u: 82, l2d: 4, nod: 5 }),
    idea: (t) => ({ a1u: -32, a1d: 38, a2u: 150, a2d: 172 + 3 * Math.sin(t * 3), nod: -4 }),
    run: (t) => {
      const p = t * 8.5, a = Math.sin(p);
      const knee = (q) => 12 + 74 * Math.max(0, Math.sin(q - 1.2));
      return { hip: 88 + 5 * Math.abs(Math.cos(p)), lean: 11, l1u: 42 * a, l1d: 42 * a - knee(p + Math.PI), l2u: -42 * a, l2d: -42 * a - knee(p),
        a1u: -44 * a, a1d: -44 * a + 86, a2u: 44 * a, a2d: 44 * a + 86 };
    },
    read: (t) => ({ a1u: 22, a1d: 112, a2u: 34, a2d: 118, nod: 7 + 2 * Math.sin(t * 1.2) }),
    happy: (t) => ({ a1u: -152, a1d: -168, a2u: 152, a2d: 168, jump: 30 * Math.abs(Math.sin(t * 5.2)), nod: 0 }),
  };
  let mood = "idle", sentAt = -99;
  const pose = { ...BASE };
  const props = { website: 0, idea: 0, run: 0, read: 0 };   // how far each prop has faded in

  function figure(t, x) {
    const q = 1.42 * s;
    const go = (from, angle, length) => [from[0] + Math.sin(rad(angle)) * length * q, from[1] + Math.cos(rad(angle)) * length * q];
    const base = quay - pose.jump * q;
    const hip = [x, base - pose.hip * q];
    const neck = go(hip, 180 - pose.lean, 62);
    const head = go(neck, 180 - pose.lean - pose.nod, 25);
    const limb = (from, up, down, a, b, width, tone) => {
      const mid = go(from, up, a), end = go(mid, down, b);
      line(grey(0), (width + 9) * q, from, mid, end);         // a dark edge keeps limbs apart
      line(grey(tone), width * q, from, mid, end);
      return end;
    };
    const foot = (at) => line(grey(1), 9 * q, at, [at[0] + 9 * q, at[1] - 1 * q]);

    foot(limb([hip[0] - 6 * q, hip[1]], pose.l1u, pose.l1d, 45, 44, 14, 0.50));
    limb([neck[0] - 11 * q, neck[1] + 7 * q], pose.a1u, pose.a1d, 32, 30, 11, 0.85);
    foot(limb([hip[0] + 6 * q, hip[1]], pose.l2u, pose.l2d, 45, 44, 14, 0.62));
    line(grey(0), 45 * q, [hip[0], hip[1] - 8 * q], [neck[0], neck[1] + 12 * q]);
    line(grey(0.92), 32 * q, [hip[0], hip[1] - 10 * q], [neck[0], neck[1] + 14 * q]);
    // Head: curls, face, glasses
    disc(grey(0), head[0], head[1], 26 * q);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (0.92 + 1.16 * i / 6);
      disc(grey(0.30 + 0.16 * (i % 2)), head[0] + Math.cos(a) * 16 * q, head[1] - 4 * q + Math.sin(a) * 16 * q, 9 * q);
    }
    g.fillStyle = grey(1);
    g.beginPath();
    g.ellipse(head[0] + 2 * q, head[1] + 7 * q, 15 * q, 14 * q, 0, 0, TAU);
    g.fill();
    const look = mood === "read" || mood === "website" ? 3 : 0;
    const ex = head[0] + look * q, ey = head[1] + (4 + look * 0.6) * q;
    box(grey(0.35), head[0] - 13 * q, ey, 30 * q, 3 * q);                 // the frame
    if (t % 4.3 > 0.14) [-7, 5].forEach((e) => box(grey(0), ex + e * q, ey - 1 * q, 6 * q, 7 * q));
    const hand = limb([neck[0] + 11 * q, neck[1] + 7 * q], pose.a2u, pose.a2d, 32, 30, 11, 1);
    return { hip, neck, head, hand, q };
  }

  /* ---------- What he does ---------- */
  function website(k, t, f) {
    const { hip, q } = f;
    // Laptop on the knees
    const lx = hip[0] + 34 * q, ly = hip[1] - 12 * q;
    line(grey(0.7, k), 5 * q, [lx - 6 * q, ly], [lx + 28 * q, ly + 2 * q]);
    line(grey(1, k), 5 * q, [lx + 28 * q, ly + 2 * q], [lx + 40 * q, ly - 28 * q]);
    // The site he is building, piece by piece, over the lake
    const x = w * 0.50, y = sea - 6 * s, W = Math.min(w * 0.45, 270 * s), H = 176 * s;
    const step = (t * 0.9) % 9;
    const piece = (n) => k * smooth((step - n) * 2.5) * (1 - smooth((step - 8.3) * 2));
    box(grey(0.02, k), x - 6 * s, y - 6 * s, W + 12 * s, H + 12 * s);
    g.strokeStyle = grey(0.85, k);
    g.lineWidth = 4 * s + 1;
    g.strokeRect(x, y, W, H);
    box(grey(0.5, k), x, y, W, 17 * s);
    for (let i = 0; i < 3; i++) disc(grey(1, k), x + (12 + i * 13) * s, y + 9 * s, 4 * s);
    box(grey(1, piece(0.4)), x + 14 * s, y + 32 * s, W * 0.50 * smooth((step - 0.4) * 1.2), 15 * s);
    box(grey(0.55, piece(1.6)), x + 14 * s, y + 58 * s, W * 0.40, 6 * s);
    box(grey(0.55, piece(2.0)), x + 14 * s, y + 71 * s, W * 0.34, 6 * s);
    box(grey(0.95, piece(2.9)), x + 14 * s, y + 88 * s, W * 0.24, 16 * s);
    const px = x + W * 0.60, pw = W * 0.34;
    box(grey(0.22, piece(3.8)), px, y + 32 * s, pw, 72 * s);
    shape(grey(0.7, piece(4.3)), [px, y + 104 * s], [px + pw * 0.38, y + 58 * s], [px + pw * 0.60, y + 84 * s], [px + pw * 0.75, y + 70 * s], [px + pw, y + 104 * s]);
    for (let i = 0; i < 3; i++) box(grey(0.42, piece(5.1 + i * 0.5)), x + 14 * s + i * (W - 28 * s) / 3, y + 120 * s, (W - 28 * s) / 3 - 9 * s, 42 * s);
  }
  function idea(k, t, f) {
    const { hand, q } = f, x = hand[0] + 2 * q, y = hand[1] - 40 * q;
    const on = k * (0.75 + 0.25 * Math.sin(t * 7));
    const halo = g.createRadialGradient(x, y, 8 * q, x, y, 74 * q);
    halo.addColorStop(0, grey(1, 0.55 * on));
    halo.addColorStop(1, grey(1, 0));
    box(halo, x - 74 * q, y - 74 * q, 148 * q, 148 * q);
    disc(grey(1, k), x, y, 18 * q);
    box(grey(0.6, k), x - 8 * q, y + 17 * q, 16 * q, 10 * q);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU + t * 0.25, r = (29 + 4 * Math.sin(t * 6 + i * 2)) * q;
      if (Math.cos(a - Math.PI / 2) > 0.8) continue;           // not through his hand
      line(grey(1, on), 4 * q, [x + Math.cos(a) * r, y + Math.sin(a) * r], [x + Math.cos(a) * (r + 15 * q), y + Math.sin(a) * (r + 15 * q)]);
    }
  }
  function letter(k, f) {
    const { hand, q } = f;
    g.save();
    g.translate(hand[0] + 3 * q, hand[1] - 13 * q);
    g.rotate(0.16);
    box(grey(0, k), -20 * q, -24 * q, 40 * q, 50 * q);
    box(grey(1, k), -16 * q, -20 * q, 32 * q, 42 * q);
    for (let i = 0; i < 4; i++) box(grey(0.15, k), -11 * q, (-13 + i * 8) * q, (i === 3 ? 12 : 22) * q, 3.5 * q);
    g.restore();
  }
  // The visitor's letter comes in from the right (js/flight.js folds it and
  // throws it, at this size and height), loops once and lands in his hand
  function plane(t, f) {
    const k = clamp((t - sentAt) / 2.2);
    if (k >= 1 || sentAt < 0) return;
    const path = (v) => {
      const e = 1 - (1 - v) ** 2, loop = smooth((v - 0.35) / 0.4) * TAU;
      return [mix(w + 40 * s, f.hand[0], e) + Math.sin(loop) * 62 * s,
        mix(h * 0.42, f.hand[1] - 8 * s, e) - (1 - Math.cos(loop)) * 46 * s - Math.sin(Math.PI * v) * 26 * s];
    };
    for (let i = 1; i < 26; i++) {
      const v = k - i * 0.012;
      if (v > 0 && i % 2) { const [x, y] = path(v); disc(grey(0.8, 0.7 * (1 - i / 26)), x, y, 2.6 * s + 1); }
    }
    const [x, y] = path(k), [x2, y2] = path(Math.min(k + 0.01, 1));
    g.save();
    g.translate(x, y);
    g.rotate(Math.atan2(y2 - y, x2 - x || -1));
    const r = 2 * s;
    shape(grey(0), [38 * r, 0], [-32 * r, -27 * r], [-22 * r, 3 * r], [-30 * r, 25 * r]);
    shape(grey(1), [26 * r, 0], [-20 * r, -15 * r], [-10 * r, 0]);
    shape(grey(0.6), [26 * r, 0], [-10 * r, 1 * r], [-18 * r, 13 * r]);
    g.restore();
  }

  function promenade(run) {
    box(grey(0.02), 0, quay - 1 * s, w, h);
    box(grey(0.55), 0, quay + 3 * s, w, 5 * s);
    // Joints in the stone; they pass by while he runs
    for (let i = 0; i < 9; i++) box(grey(0.30), (((i * 90 * s - run) % (810 * s)) + 810 * s) % (810 * s) - 60 * s, quay + 11 * s, 44 * s, 6 * s);
  }
  function lamp(x) {
    line(grey(0), 16 * s, [x, quay], [x, quay - 206 * s]);
    line(grey(0.45), 6 * s, [x, quay], [x, quay - 206 * s]);
    if (night > 0.3) {
      const halo = g.createRadialGradient(x, quay - 214 * s, 4 * s, x, quay - 214 * s, 60 * s);
      halo.addColorStop(0, grey(1, 0.5 * night));
      halo.addColorStop(1, grey(1, 0));
      box(halo, x - 60 * s, quay - 274 * s, 120 * s, 120 * s);
    }
    disc(grey(mix(0.55, 1, night)), x, quay - 214 * s, 10 * s);
  }

  /* ---------- One frame ---------- */
  let ran = 0;
  function draw(t, dt) {
    const landed = sentAt >= 0 && t - sentAt > 2.1;
    const act = sentAt >= 0 ? (landed ? (t - sentAt < 6 ? "happy" : "wave") : "wave") : mood;
    const want = { ...BASE, ...ACTS[act](t) };
    const ease = still ? 1 : 1 - Math.exp(-dt * (act === "run" || act === "happy" ? 16 : 9));
    for (const key in pose) pose[key] += (want[key] - pose[key]) * ease;
    for (const key in props) props[key] += ((act === key ? 1 : 0) - props[key]) * (still ? 1 : 1 - Math.exp(-dt * 7));
    ran += dt * 235 * s * props.run;

    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, cols, rows);
    g.setTransform(cols / w, 0, 0, rows / h, 0, 0);
    const shineX = sky(t);
    alps();
    city();
    lake(t, shineX);
    steamer(t);
    const lamps = 470 * s;
    for (let i = 0; i < 3; i++) lamp((((w * 0.90 + i * lamps - ran) % (3 * lamps)) + 3 * lamps) % (3 * lamps) - 40 * s);
    promenade(ran);
    const x = w * mix(0.27, 0.33, props.run);
    if (props.website > 0.02) {       // a bench for the laptop
      box(grey(0.4, props.website), x - 40 * s, quay - 46 * s, 74 * s, 9 * s);
      box(grey(0.4, props.website), x - 34 * s, quay - 40 * s, 7 * s, 40 * s);
      box(grey(0.4, props.website), x + 22 * s, quay - 40 * s, 7 * s, 40 * s);
    }
    const f = figure(t, x);
    if (props.website > 0.02) website(props.website, t, f);
    if (props.idea > 0.02) idea(props.idea, t, f);
    if (props.read > 0.02 || landed) letter(landed ? 1 : props.read, f);
    plane(t, f);
    write();
  }

  /* ---------- From pixels to letters ----------
     On the GPU: writing 8,000 letters a frame with fillText took over
     20 ms and made scrolling stutter. Without WebGL2 the small picture is
     simply shown enlarged. */
  const options = { alpha: false, antialias: false, depth: false };
  let gl = canvas.getContext("webgl2", { ...options, failIfMajorPerformanceCaveat: true });
  if (!gl) {
    gl = canvas.getContext("webgl2", options);
    if (gl) still = true;   // no graphics chip: a still picture, like reduced motion
  }
  const flat = gl ? null : canvas.getContext("2d");
  let uniforms = {};
  function setup() {
    const program = gl.createProgram();
    [[gl.VERTEX_SHADER, `#version 300 es
      in vec2 at;
      void main() { gl_Position = vec4(at, 0.0, 1.0); }`],
    [gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      uniform sampler2D uPicture, uAtlas;
      uniform ivec2 uCell;
      uniform int uHeight;
      out vec4 result;
      float hash(vec2 p) {
        vec3 q = fract(vec3(p.xyx) * 0.1031);
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      void main() {
        ivec2 px = ivec2(gl_FragCoord.x, uHeight - 1 - int(gl_FragCoord.y));
        ivec2 cell = px / uCell, inside = px - cell * uCell;
        vec3 paper = vec3(11.0, 11.0, 14.0) / 255.0;
        float v = texelFetch(uPicture, cell, 0).r;
        result = vec4(paper, 1.0);
        if (v < 0.06) return;
        // A little unevenness, so flat areas aren't one letter repeated
        v = clamp(v + (hash(vec2(cell)) - 0.5) * 0.07, 0.05, 1.0);
        int glyph = clamp(int(pow(v, 0.85) * ${RAMP.length - 1}.0 + 0.5), 1, ${RAMP.length - 1});
        float ink = texelFetch(uAtlas, ivec2(glyph * uCell.x + inside.x, inside.y), 0).r;
        float shade = min(floor(v * ${SHADES}.0), ${SHADES - 1}.0) / ${SHADES - 1}.0;
        result = vec4(mix(paper, vec3(mix(62.0, 245.0, shade) / 255.0), ink), 1.0);
      }`]].forEach(([type, source]) => {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    });
    gl.bindAttribLocation(program, 0, "at");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) console.warn("Postcard:", gl.getProgramInfoLog(program));
    gl.useProgram(program);
    ["uPicture", "uAtlas", "uCell", "uHeight"].forEach((n) => { uniforms[n] = gl.getUniformLocation(program, n); });
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    [0, 1].forEach((unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST));
      [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
    });
  }
  function upload(unit, image) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  }
  // The letters at exactly the size of a cell, side by side
  function drawAtlas(size) {
    const atlas = document.createElement("canvas");
    atlas.width = cw * RAMP.length;
    atlas.height = ch;
    const x = atlas.getContext("2d");
    x.fillStyle = "#000";
    x.fillRect(0, 0, atlas.width, ch);
    x.fillStyle = "#fff";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.font = `600 ${size}px Consolas, ui-monospace, "SF Mono", Menlo, monospace`;
    [...RAMP].forEach((c, i) => x.fillText(c, (i + 0.5) * cw, ch * 0.52));
    upload(1, atlas);
    gl.uniform1i(uniforms.uPicture, 0);
    gl.uniform1i(uniforms.uAtlas, 1);
    gl.uniform2i(uniforms.uCell, cw, ch);
    gl.uniform1i(uniforms.uHeight, canvas.height);
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  function write() {
    if (flat) {
      flat.imageSmoothingEnabled = false;
      flat.drawImage(low, 0, 0, canvas.width, canvas.height);
      return;
    }
    if (gl.isContextLost()) return;
    upload(0, low);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  if (gl) {
    setup();
    canvas.addEventListener("webglcontextlost", (e) => e.preventDefault());
    canvas.addEventListener("webglcontextrestored", () => { setup(); if (resize()) draw(time, 0); });
  }

  /* ---------- Running it ---------- */
  let raf = 0, last = 0, time = 3, shown = false;
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < FRAME - 4 || document.body.classList.contains("game-open")) return;
    const dt = Math.min((now - last) / 1000, 0.15);
    last = now;
    time += dt;
    draw(time, dt);
  }
  function wake() {
    cancelAnimationFrame(raf);
    if (still) { if (cols) draw(time, 1); return; }
    if (shown && !document.hidden && cols) { last = performance.now(); raf = requestAnimationFrame(loop); }
  }

  window.addEventListener("postcard", ({ detail }) => {
    if (detail.mood === "sent") sentAt = still ? time - 3 : time;
    else { sentAt = -99; mood = ACTS[detail.mood] ? detail.mood : "idle"; }
    if (still) wake();
  });
  readClock();
  setInterval(() => { readClock(); if (still) wake(); }, 20000);
  // Resizing clears the canvas, so draw right away
  new ResizeObserver(() => { if (resize()) { draw(time, 0); wake(); } }).observe(canvas);
  new IntersectionObserver(([e]) => { shown = e.isIntersecting; wake(); }, { rootMargin: "80px" }).observe(canvas);
  document.addEventListener("visibilitychange", wake);
})();

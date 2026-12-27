/* ============================================================
   The letter flies
   After a message has been accepted, the letter lifts off the postcard,
   folds itself into a paper plane and flies into the picture next to it,
   where js/postcard.js carries on with the same plane in ASCII.

   It is a real sheet: what the visitor wrote is copied onto a texture, cut
   along the creases of a classic dart, and every piece is turned about its
   crease in 3D. The words it was made of trail behind it.

   One WebGL2 canvas over the page, alive for about four seconds.
   js/contact.js loads this file when someone starts to write.
   ============================================================ */

const PAPER = [237, 237, 240];                      // --bg of the postcard
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/* The score, in seconds. Folds overlap a little, the way two hands do. */
export const SCORE = {
  lift: [0, 0.6],
  corners: [[0.34, 0.80], [0.46, 0.92]],            // right, left
  sides: [[0.90, 1.30], [1.00, 1.40]],
  body: [1.36, 1.84],                               // keel down, wings out
  flip: [1.42, 2.06],
  aim: [1.92, 2.24],                                // pulls back before it goes
  fly: [2.24, 3.70],
};

/* ---------- Small helpers ---------- */
const clamp = (v, a = 0, b = 1) => Math.min(Math.max(v, a), b);
const mix = (a, b, k) => a + (b - a) * k;
const span = (t, [from, to]) => clamp((t - from) / (to - from));
const inOut = (k) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const out = (k) => 1 - (1 - k) ** 3;
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((n) => n / l); };

/* ---------- The folding pattern ----------
   Paper coordinates: x across from the middle, y from the tail to the nose.
   Both halves are the same, so only the right one is worked out.
   Two folds bring the edges to the middle (45, then 22.5 degrees off the
   nose), a third one makes the keel. */
const C1 = { x: Math.SQRT1_2, y: -Math.SQRT1_2 };                       // along the first crease
const C2 = { x: Math.sin(22.5 * DEG), y: -Math.cos(22.5 * DEG) };       // along the second

function mirrored([x, y], c, L) {
  const along = x * c.x + (y - L) * c.y;
  return [2 * along * c.x - x, 2 * along * c.y - (y - L) + L];
}
// How far outside a crease a point lies, positive = the part that folds over
const outside = ([x, y], c, L) => x * -c.y + (y - L) * c.x;

/** The right half of a sheet (half width a, length L, keel k), cut into the pieces that move together. */
export function pieces(a, L, k) {
  const cut = (list, value) => list.flatMap((piece) => {
    const v = piece.pts.map((p) => value(piece, p));
    if (v.every((n) => n <= 1e-6) || v.every((n) => n >= -1e-6)) return [piece];
    const parts = [[], []];
    piece.pts.forEach((p, i) => {
      const j = (i + 1) % piece.pts.length, q = piece.pts[j];
      if (v[i] <= 0) parts[0].push(p);
      if (v[i] >= 0) parts[1].push(p);
      if (v[i] * v[j] < 0) {
        const s = v[i] / (v[i] - v[j]);
        const m = [mix(p[0], q[0], s), mix(p[1], q[1], s)];
        parts[0].push(m);
        parts[1].push(m);
      }
    });
    return parts.filter((pts) => pts.length > 2).map((pts) => ({ ...piece, pts }));
  });
  const middle = (pts) => pts.reduce((m, p) => [m[0] + p[0] / pts.length, m[1] + p[1] / pts.length], [0, 0]);
  const flat = (piece, p) => {
    if (piece.corner) p = mirrored(p, C1, L);
    if (piece.side) p = mirrored(p, C2, L);
    return p;
  };
  let list = [{ pts: [[0, 0], [a, 0], [a, L], [0, L]] }];
  // A grid as well, so the sheet can bend
  for (let i = 1; i < 6; i++) list = cut(list, (_, p) => p[0] - a * i / 6);
  for (let i = 1; i < 8; i++) list = cut(list, (_, p) => p[1] - L * i / 8);
  list = cut(list, (_, p) => outside(p, C1, L));
  list.forEach((p) => { p.corner = outside(middle(p.pts), C1, L) > 0; });
  list = cut(list, (piece, p) => outside(flat(piece, p), C2, L));
  list.forEach((p) => { p.side = outside(flat(p, middle(p.pts)), C2, L) > 0; });
  list = cut(list, (piece, p) => flat(piece, p)[0] - k);
  list.forEach((p) => { p.wing = flat(p, middle(p.pts))[0] > k; });
  return list;
}

// Turns a point about a crease through the nose, at height h above the sheet
function turn([x, y, z], c, L, h, angle) {
  const px = x, py = y - L, pz = z - h;
  const cs = Math.cos(angle), sn = Math.sin(angle);
  const along = (px * c.x + py * c.y) * (1 - cs);
  return [px * cs + c.y * pz * sn + c.x * along,
    py * cs - c.x * pz * sn + c.y * along + L,
    pz * cs + (c.x * py - c.y * px) * sn + h];
}

/** Where a point of the right half is. s: { corner, side, body 0..1, lift: the wings' angle, bend } */
export function folded([x, y], piece, s, a, L, k) {
  const thick = 0.7;                              // px between two layers of paper
  let p = [x, y, s.bend * ((x / a) ** 2) * (0.6 + 0.4 * y / L)];
  if (piece.corner) p = turn(p, C1, L, thick / 2, s.corner * Math.PI);
  if (piece.side) p = turn(p, C2, L, thick * 1.5, s.side * Math.PI);
  if (!s.body) return p;
  const down = s.body * 83 * DEG, cs = Math.cos(down), sn = Math.sin(down);
  if (!piece.wing) return [p[0] * cs + p[2] * sn, p[1], (k - p[0]) * sn + p[2] * cs];
  const up = s.lift * s.body, x2 = p[0] - k;
  return [k * cs + x2 * Math.cos(up) + p[2] * Math.sin(up), p[1], p[2] * Math.cos(up) - x2 * Math.sin(up)];
}

/* ---------- The visitor's letter as a picture ---------- */
function copyLetter(form, dpr) {
  const box = form.getBoundingClientRect();
  const c = document.createElement("canvas");
  c.width = Math.round(box.width * dpr);
  c.height = Math.round(box.height * dpr);
  const g = c.getContext("2d");
  g.scale(dpr, dpr);
  g.translate(-box.left, -box.top);
  g.fillStyle = `rgb(${PAPER})`;
  g.fillRect(box.left, box.top, box.width, box.height);
  const pen = (el) => {
    const cs = getComputedStyle(el);
    g.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    if ("letterSpacing" in g) g.letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing;
    g.fillStyle = cs.color;
    const m = g.measureText("x");
    return { cs, up: m.fontBoundingBoxAscent, down: m.fontBoundingBoxDescent };
  };
  const outline = (el, fill) => {
    const r = el.getBoundingClientRect();
    g.beginPath();
    g.roundRect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1, Math.min(r.height / 2, parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0));
    if (fill) { g.fillStyle = "#0b0b0e"; g.fill(); } else { g.strokeStyle = "rgba(11,11,14,0.5)"; g.stroke(); }
  };

  const filled = (el) => el.matches("[type=submit]:not(.is-hot), :checked, :checked + .ink");
  form.querySelectorAll(".letter__topics .ink, [type=checkbox], [type=submit]").forEach((el) => outline(el, filled(el)));
  // Text, word by word, exactly where the browser has put it
  const walk = document.createTreeWalker(form, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walk.nextNode()) {
    const node = walk.currentNode, el = node.parentElement;
    if (!node.data.trim() || el.closest(".stamp, .roll, textarea, [role=status]")) continue;
    const button = el.closest("[type=submit], .ink");
    if (el.closest(".sr-only") && !button) continue;
    const { up, down } = pen(button || el);
    if (button) {                                 // its label may be cut into letters (buttons.js)
      const r = button.getBoundingClientRect(), text = node.data.trim();
      g.fillStyle = filled(button) ? `rgb(${PAPER})` : "#0b0b0e";
      g.fillText(text, r.left + (r.width - g.measureText(text).width) / 2, r.top + (r.height + up - down) / 2);
      continue;
    }
    for (const word of node.data.matchAll(/\S+/g)) {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const r = range.getBoundingClientRect();
      if (r.width) g.fillText(word[0], r.left, r.top + up);
    }
    if (el.matches("a")) {
      range.selectNodeContents(el);
      for (const r of range.getClientRects()) g.fillRect(r.left, r.top + up + 2, r.width, 1);
    }
  }
  // What was typed
  form.querySelectorAll("input:not([type=radio], [type=checkbox]), textarea").forEach((el) => {
    if (el.closest(".sr-only")) return;           // the robot trap
    const r = el.getBoundingClientRect(), { cs, up, down } = pen(el);
    g.save();
    g.globalAlpha = 0.5;
    g.fillRect(r.left, r.bottom - 1, r.width, 1);
    g.globalAlpha = 1;
    g.beginPath();
    g.rect(r.left, r.top, r.width, r.height);
    g.clip();
    if (el.matches("input")) g.fillText(el.value, r.left, r.top + (r.height + up - down) / 2);
    else {
      const row = parseFloat(cs.lineHeight) || (up + down);
      let y = r.top + parseFloat(cs.paddingTop) + (row + up - down) / 2 - el.scrollTop;
      el.value.split("\n").forEach((line) => {
        let text = "";
        line.split(" ").forEach((word) => {
          if (text && g.measureText(`${text} ${word}`).width > r.width) { g.fillText(text, r.left, y); y += row; text = word; }
          else text = text ? `${text} ${word}` : word;
        });
        g.fillText(text, r.left, y);
        y += row;
      });
    }
    g.restore();
  });
  const tick = form.querySelector("[type=checkbox]:checked");
  if (tick) {
    const r = tick.getBoundingClientRect(), at = (x, y) => [r.left + r.width * x, r.top + r.height * y];
    g.strokeStyle = `rgb(${PAPER})`;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(...at(0.26, 0.48));
    g.lineTo(...at(0.43, 0.66));
    g.lineTo(...at(0.76, 0.30));
    g.stroke();
  }
  // The stamp goes along; a new one is stuck on once the letter is gone
  const stamp = form.querySelector(".stamp");
  if (stamp) {
    const sw = stamp.offsetWidth, sh = stamp.offsetHeight;
    g.save();
    g.translate(box.left + stamp.offsetLeft + sw / 2, box.top + stamp.offsetTop + sh / 2);
    g.rotate(3 * DEG);
    g.fillStyle = "#0b0b0e";
    g.fillRect(-sw / 2 - 4, -sh / 2 - 4, sw + 8, sh + 8);
    g.fillStyle = `rgb(${PAPER})`;                // the torn edge
    const hole = (x, y) => { g.beginPath(); g.arc(x, y, 2.8, 0, TAU); g.fill(); };
    for (let x = -sw / 2 - 4; x <= sw / 2 + 5; x += 10) { hole(x, -sh / 2 - 4); hole(x, sh / 2 + 4); }
    for (let y = -sh / 2 - 4; y <= sh / 2 + 5; y += 10) { hole(-sw / 2 - 4, y); hole(sw / 2 + 4, y); }
    pen(stamp);
    g.textAlign = "center";
    g.fillStyle = `rgb(${PAPER})`;
    g.fillText("Zürich", 0, sh * 0.29);
    const s = sw * 0.62 / 64;
    g.translate(-32 * s, -42 * s);
    g.scale(s, s);
    g.strokeStyle = `rgb(${PAPER})`;
    g.lineWidth = 5.5;
    g.stroke(new Path2D("M15 50 L31 14 L31 50 M20.8 37 H31 L49 14 M38.2 27.8 L49 50"));
    g.restore();
  }
  return c;
}

/* ---------- WebGL ---------- */
const PAPER_VS = `#version 300 es
  in vec3 aAt; in vec2 aSheet; in vec3 aNormal;
  out vec2 vSheet; flat out vec3 vNormal;
  uniform vec3 uShift;                 // shadow: offset in clip space, depth
  uniform bool uShade;
  void main() {
    vSheet = aSheet; vNormal = aNormal;
    gl_Position = uShade ? vec4(aAt.xy + uShift.xy, uShift.z, 1.0) : vec4(aAt, 1.0);
  }`;
const PAPER_FS = `#version 300 es
  precision highp float;
  in vec2 vSheet; flat in vec3 vNormal;
  uniform bool uShade;
  uniform float uDark;
  uniform sampler2D uLetter;
  uniform vec4 uSize;                  // half width, length, keel, 1 = nose to the right
  uniform vec3 uCrease;                // how sharp the creases are: corners, sides, body
  uniform vec4 uFrame;                 // the picture; the plane goes behind its edge
  uniform vec4 uCard;
  out vec4 color;
  float crease(float d, float on) { return on * (1.0 - smoothstep(0.0, 2.2, abs(d))); }
  void main() {
    if (all(greaterThan(gl_FragCoord.xy, uFrame.xy)) && all(lessThan(gl_FragCoord.xy, uFrame.zw))) discard;
    if (uShade) {                      // it falls on the card, not on the page behind
      if (any(lessThan(gl_FragCoord.xy, uCard.xy)) || any(greaterThan(gl_FragCoord.xy, uCard.zw))) discard;
      color = vec4(0.0, 0.0, 0.0, uDark);
      return;
    }
    vec3 n = normalize(vNormal);
    bool front = n.z > 0.0;
    if (!front) n = -n;
    vec2 at = uSize.w > 0.5 ? vec2(vSheet.y / uSize.y, 0.5 + 0.5 * vSheet.x / uSize.x)
                            : vec2(0.5 + 0.5 * vSheet.x / uSize.x, 1.0 - vSheet.y / uSize.y);
    vec3 paper = vec3(${PAPER.map((v) => (v / 255).toFixed(4)).join(", ")});
    vec3 c = front ? texture(uLetter, at).rgb : paper * 0.985;
    // Facing the reader it has exactly the postcard's own white
    float light = dot(n, normalize(vec3(-0.38, 0.52, 0.76)));
    c *= clamp(1.0 + 0.52 * (light - 0.76), 0.55, 1.05);
    vec2 p = vec2(abs(vSheet.x), uSize.y - vSheet.y);
    float fold = crease(p.x * 0.7071 - p.y * 0.7071, uCrease.x);
    fold = max(fold, crease(p.x * 0.9239 - p.y * 0.3827, uCrease.y));
    fold = max(fold, crease(p.x * 0.3827 - p.y * 0.9239, uCrease.y));
    fold = max(fold, max(crease(p.x, uCrease.z), crease(p.x - uSize.z, uCrease.z)));
    color = vec4(c * (1.0 - 0.20 * fold), 1.0);
  }`;
const WORD_VS = `#version 300 es
  in vec4 aWord; in float aFade;
  out vec2 vAt; out float vFade;
  void main() { vAt = aWord.zw; vFade = aFade; gl_Position = vec4(aWord.xy, 0.0, 1.0); }`;
const WORD_FS = `#version 300 es
  precision highp float;
  in vec2 vAt; in float vFade;
  uniform sampler2D uType;
  uniform vec4 uCard;                  // ink on the postcard, white on the page
  uniform vec4 uFrame;
  out vec4 color;
  void main() {
    vec2 p = gl_FragCoord.xy;
    if (all(greaterThan(p, uFrame.xy)) && all(lessThan(p, uFrame.zw))) discard;
    bool ink = all(greaterThan(p, uCard.xy)) && all(lessThan(p, uCard.zw));
    float a = texture(uType, vAt).a * vFade;
    color = vec4(vec3(ink ? 0.043 : 0.914) * a, a);
  }`;

function build(gl, vs, fs) {
  const p = gl.createProgram();
  [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(([type, src]) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  });
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "program");
  return new Proxy({ p }, { get: (o, n) => (n in o ? o[n] : (o[n] = gl.getUniformLocation(p, n))) });
}
function picture(gl, unit, source) {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
}

/* ---------- Attitude: rotations as quaternions ---------- */
// Columns: where the paper's x, nose and front point
function quat(x, y, z) {
  const t = x[0] + y[1] + z[2];
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2; return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s]; }
  if (y[1] > z[2]) { const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2; return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s]; }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2;
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}
function slerp(a, b, k) {
  let d = a.reduce((s, v, i) => s + v * b[i], 0);
  if (d < 0) { b = b.map((v) => -v); d = -d; }
  if (d > 0.9995) return a.map((v, i) => mix(v, b[i], k));
  const w = Math.acos(d), s = Math.sin(w);
  return a.map((v, i) => (v * Math.sin((1 - k) * w) + b[i] * Math.sin(k * w)) / s);
}
function rotate([x, y, z, w], v) {
  const t = cross([x, y, z], v).map((n) => 2 * n), u = cross([x, y, z], t);
  return [v[0] + w * t[0] + u[0], v[1] + w * t[1] + u[1], v[2] + w * t[2] + u[2]];
}
// Flying along f (y up), belly down: we look at it from above and a little
// from the side. bank leans it into the curve.
function flying(f, bank) {
  f = unit(f);
  let up = [0, 0.55, 0.84];
  const along = dot(up, f);
  up = unit(up.map((v, i) => v - along * f[i]));
  const side = cross(f, up);
  up = unit(up.map((v, i) => v * Math.cos(bank) + side[i] * Math.sin(bank)));
  const front = up.map((v) => -v);                // the written side is underneath
  return quat(cross(f, front), f, front);
}

/* ---------- The way ----------
   A smooth curve through a few points, walked at even speed. */
function route(points) {
  const at = (i) => points[clamp(i, 0, points.length - 1)];
  const curve = (u) => {
    const i = Math.min(Math.floor(u), points.length - 2), t = u - i;
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    return [0, 1].map((n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t ** 3));
  };
  const steps = [[0, 0]];
  let last = curve(0), length = 0;
  for (let i = 1; i <= 240; i++) {
    const u = i / 240 * (points.length - 1), p = curve(u);
    length += Math.hypot(p[0] - last[0], p[1] - last[1]);
    steps.push([length, u]);
    last = p;
  }
  return {
    length,
    at(far) {
      far = clamp(far, 0, length);
      let i = 1;
      while (i < 240 && steps[i][0] < far) i++;
      const [l0, u0] = steps[i - 1], [l1, u1] = steps[i];
      return curve(mix(u0, u1, l1 > l0 ? (far - l0) / (l1 - l0) : 0));
    },
  };
}

/**
 * Folds the letter and flies it into the picture.
 * onGone: the letter has left the card. onEnter: its nose touches the picture.
 * Resolves when it is over; rejects (before anything moved) without WebGL2.
 */
export function fly({ form, frame, card, text, onStart, onGone, onEnter, pace = 1 }) {
  return new Promise((resolve, reject) => {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:400;pointer-events:none";
    const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, failIfMajorPerformanceCaveat: true });
    if (!gl) { reject(new Error("no WebGL2")); return; }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    let paper, words;
    try {
      paper = build(gl, PAPER_VS, PAPER_FS);
      words = build(gl, WORD_VS, WORD_FS);
    } catch (err) { reject(err); return; }

    /* ---- Where everything is, in page coordinates ---- */
    const place = (el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top + scrollY, w: r.width, h: r.height };
    };
    const sheet = place(form), pic = place(frame), whole = place(card);
    const lying = sheet.w > sheet.h;              // nose to the right, else up
    const wide = (lying ? sheet.h : sheet.w) / 2, long = lying ? sheet.w : sheet.h;
    // Too wide for its length and the tail gets stubs, too long and the plane
    // is a box with a point. The sheet corrects that while it is folded, too
    // slowly to notice.
    const a = Math.min(wide, long / 2.6), L = Math.min(long, a * 3.3);
    const keel = a * 0.26;
    const half = pieces(a, L, keel);
    const middle = [sheet.x + sheet.w / 2, sheet.y + sheet.h / 2];

    picture(gl, 0, copyLetter(form, dpr));
    const letters = [...text.replace(/\s+/g, "").slice(0, 90)];
    if (!letters.length) letters.push("A", "K");
    const type = document.createElement("canvas"), TYPE = 32;
    type.width = TYPE * letters.length;
    type.height = TYPE;
    const pen = type.getContext("2d");
    pen.font = `500 ${TYPE * 0.72}px "Space Grotesk", sans-serif`;
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    letters.forEach((c, i) => pen.fillText(c, (i + 0.5) * TYPE, TYPE * 0.54));
    picture(gl, 1, type);

    /* ---- The way: up and over, then back into the picture from its right ---- */
    const s = Math.min(pic.w / 600, pic.h / 620);           // the picture's own scale
    const end = 108 * s / L;                                // the size it has in there
    const door = [pic.x + pic.w, pic.y + pic.h * 0.42];
    const beside = door[0] < sheet.x + sheet.w * 0.3;       // picture and letter side by side
    const roof = Math.max(sheet.y - sheet.h * 0.10, scrollY + 90);
    const way = route(beside
      ? [middle, [sheet.x + sheet.w * 0.80, middle[1] - sheet.h * 0.16], [sheet.x + sheet.w * 0.86, mix(roof, middle[1], 0.38)],
        [sheet.x + sheet.w * 0.62, roof], [sheet.x + sheet.w * 0.28, mix(roof, door[1], 0.42)], door, [door[0] - 170 * s, door[1] + 14 * s]]
      : [middle, [middle[0] - sheet.w * 0.06, middle[1] - sheet.h * 0.22], [middle[0] + sheet.w * 0.10, mix(middle[1], door[1], 0.55)],
        [innerWidth + 70, mix(middle[1], door[1], 0.80)], [innerWidth + 90, door[1] + 30], door, [door[0] - 170 * s, door[1] + 14 * s]]);
    // Its nose touches the frame here; from there on both are drawn
    let touch = way.length;
    for (let d = way.length * 0.6; d < way.length; d += 4) {
      const p = way.at(d);
      if (p[0] < door[0] + 40 * s && Math.abs(p[1] - door[1]) < pic.h * 0.3) { touch = d; break; }
    }

    /* ---- Buffers ---- */
    const corners = half.reduce((n, p) => n + (p.pts.length - 2) * 3, 0) * 2;
    const mesh = new Float32Array(corners * 8);
    const meshBuffer = gl.createBuffer(), meshArray = gl.createVertexArray();
    gl.bindVertexArray(meshArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, meshBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.byteLength, gl.DYNAMIC_DRAW);
    [["aAt", 3, 0], ["aSheet", 2, 12], ["aNormal", 3, 20]].forEach(([name, size, from]) => {
      const l = gl.getAttribLocation(paper.p, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, 32, from);
    });
    const trail = [];                             // { x, y, a, born, i, vx, vy }
    const TRAIL = 70, dust = new Float32Array(TRAIL * 6 * 5);
    const dustBuffer = gl.createBuffer(), dustArray = gl.createVertexArray();
    gl.bindVertexArray(dustArray);
    gl.bindBuffer(gl.ARRAY_BUFFER, dustBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, dust.byteLength, gl.DYNAMIC_DRAW);
    [["aWord", 4, 0], ["aFade", 1, 16]].forEach(([name, size, from]) => {
      const l = gl.getAttribLocation(words.p, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, size, gl.FLOAT, false, 20, from);
    });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    let w = 0, h = 0;
    const size = () => {
      w = canvas.clientWidth;                     // without the scrollbar
      h = canvas.clientHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      gl.viewport(0, 0, canvas.width, canvas.height);
    };
    document.body.append(canvas);
    size();
    window.addEventListener("resize", size);

    const resting = lying ? quat([0, -1, 0], [1, 0, 0], [0, 0, 1]) : quat([1, 0, 0], [0, 1, 0], [0, 0, 1]);
    const heading = (d) => { const p = way.at(d - 5), q = way.at(d + 5); return [q[0] - p[0], p[1] - q[1], 0]; };
    const launch = flying(heading(6), 0);
    const box = (r) => [r.x * dpr, (h - (r.y - scrollY + r.h)) * dpr, (r.x + r.w) * dpr, (h - (r.y - scrollY)) * dpr];

    /* ---- One frame ---- */
    let spawned = 0, gone = false, entered = false, bank = 0;
    function draw(t, dt) {
      const lift = out(span(t, SCORE.lift));
      const fold = (pair, side) => inOut(span(t, pair[side]));
      const body = inOut(span(t, SCORE.body)), trim = inOut(span(t, [0, SCORE.body[0]]));
      const flip = inOut(span(t, SCORE.flip));
      const aim = Math.sin(Math.PI * span(t, SCORE.aim));
      const go = span(t, SCORE.fly);
      // Off with a push, level flight, a little slower at the door
      const far = way.length * (go < 0.35 ? 0.35 * (go / 0.35) ** 1.7 * 0.72 : mix(0.252, 1, ((go - 0.35) / 0.65)));
      const folding = span(t, [SCORE.corners[0][0], SCORE.body[1]]);

      /* Attitude and size */
      const f = heading(Math.max(far, 6));
      let q = resting;
      if (flip > 0 && go === 0) q = slerp(resting, launch, flip);
      if (go > 0) {
        const f2 = heading(Math.min(far + 40, way.length));
        const curve = Math.atan2(f[0] * f2[1] - f[1] * f2[0], f[0] * f2[0] + f[1] * f2[1]);
        bank += (clamp(-curve * 1.5, -0.9, 0.9) - bank) * (1 - Math.exp(-dt * 9));
        q = flying(f, bank);
      }
      // In the hands: tipped back a little, never quite still
      const hold = Math.sin(Math.PI * clamp(folding * 1.05)) * (1 - flip);
      const tip = (v) => {
        const tx = -0.30 * hold, tz = 0.05 * hold * Math.sin(t * 2.4);
        const y = v[1] * Math.cos(tx) - v[2] * Math.sin(tx), z = v[1] * Math.sin(tx) + v[2] * Math.cos(tx);
        return [v[0] * Math.cos(tz) - y * Math.sin(tz), v[0] * Math.sin(tz) + y * Math.cos(tz), z];
      };
      let zoom = mix(mix(1, 0.74, lift), 0.50, flip);
      if (go > 0) zoom = mix(0.50, end, inOut(clamp(go * 1.02)) * 0.55 + go * 0.45);
      const height = (90 * lift * (1 - 0.25 * aim) + 60 * flip) * Math.min(1, w / 800);
      const p = way.at(far);
      const nose = unit(f);
      const cx = p[0] - nose[0] * 38 * aim, cy = p[1] + nose[1] * 38 * aim - 14 * lift * (1 - go);

      /* Paper */
      const pose = (side) => ({
        corner: fold(SCORE.corners, side), side: fold(SCORE.sides, side), body,
        // Wings give way when it is pulled back, and beat once as it leaves
        lift: (11 + 9 * aim - 14 * Math.sin(Math.PI * clamp(go * 5)) + 3 * Math.sin(t * 13) * clamp(go * 3)) * DEG,
        bend: 26 * Math.sin(Math.PI * span(t, [0, 0.72])),
      });
      let n = 0;
      [1, -1].forEach((sign) => {
        const st = pose(sign > 0 ? 0 : 1);
        half.forEach((piece) => {
          const v = piece.pts.map((pt) => {
            const o = folded(pt, piece, st, a, L, keel);
            return tip(rotate(q, [o[0] * sign * zoom * mix(wide / a, 1, lift), (o[1] - L / 2) * zoom * mix(long / L, 1, trim), o[2] * zoom]));
          });
          const e1 = v[1].map((c, i) => c - v[0][i]);
          let normal = [0, 0, 0];
          for (let i = 2; i < v.length; i++) normal = cross(e1, v[i].map((c, m) => c - v[0][m])).map((c, m) => c * sign + normal[m]);
          normal = unit(normal);
          for (let i = 2; i < v.length; i++) [0, i - 1, i].forEach((j) => {
            const near = 1500 / (1500 - v[j][2]);
            mesh.set([(cx + v[j][0] * near) / w * 2 - 1, 1 - (cy - scrollY - v[j][1] * near) / h * 2, -v[j][2] / 4000,
              piece.pts[j][0] * sign, piece.pts[j][1], ...normal], n);
            n += 8;
          });
        });
      });

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const behind = far > way.length * 0.6 || beside ? box(pic) : [0, 0, 0, 0];

      /* The words it leaves behind */
      if (go > 0.03 && far < touch) {
        while (spawned < far - 30) {
          spawned = Math.max(spawned + 19, far - 120);
          const at = way.at(spawned), d = unit(heading(spawned));
          trail.push({ x: at[0], y: at[1], a: Math.atan2(-d[1], d[0]), born: t, i: trail.length % letters.length, side: Math.sin(trail.length * 2.4) });
        }
      }
      const flying2 = trail.filter((c) => t - c.born < 1.05).slice(-TRAIL);
      if (flying2.length) {
        let m = 0;
        flying2.forEach((c) => {
          const age = (t - c.born) / 1.05, big = mix(13, 8, age) * (beside ? 1 : 0.85);
          const x = c.x + c.side * 12 * out(age), y = c.y - scrollY + 26 * age * age + c.side * 5;
          const turnBy = c.a + c.side * age * 1.2;
          const cs = Math.cos(turnBy) * big, sn = Math.sin(turnBy) * big;
          const fade = Math.min(1, age * 9) * (1 - age) ** 1.4;
          [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(([ux, uy]) => {
            dust.set([(x + ux * cs - uy * sn) / w * 2 - 1, 1 - (y + ux * sn + uy * cs) / h * 2,
              (c.i + 0.5 + ux * 0.5) / letters.length, 0.5 + uy * 0.5, fade], m);
            m += 5;
          });
        });
        gl.disable(gl.DEPTH_TEST);
        gl.useProgram(words.p);
        gl.uniform1i(words.uType, 1);
        gl.uniform4fv(words.uCard, box(whole));
        gl.uniform4fv(words.uFrame, behind);
        gl.bindVertexArray(dustArray);
        gl.bindBuffer(gl.ARRAY_BUFFER, dustBuffer);
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, dust.subarray(0, m));
        gl.drawArrays(gl.TRIANGLES, 0, m / 5);
      }

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.useProgram(paper.p);
      gl.uniform1i(paper.uLetter, 0);
      gl.uniform4f(paper.uSize, a, L, keel, lying ? 1 : 0);
      gl.uniform3f(paper.uCrease, span(t, SCORE.corners[0]), span(t, SCORE.sides[0]), body);
      gl.uniform4fv(paper.uFrame, behind);
      gl.uniform4fv(paper.uCard, box(whole));
      gl.bindVertexArray(meshArray);
      gl.bindBuffer(gl.ARRAY_BUFFER, meshBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh);
      /* Its shadow on the card: the same shape a few times, spread out. Every
         copy lies a little closer, so within one nothing counts twice. */
      const soft = 28, reach = 4 + height * 0.22;
      gl.uniform1i(paper.uShade, 1);
      gl.uniform1f(paper.uDark, 0.34 * clamp(height / 40) * (1 - go * 0.7) / soft);
      for (let i = 0; i < soft; i++) {
        const r = reach * Math.sqrt((i + 0.5) / soft), th = i * 2.39996;
        gl.uniform3f(paper.uShift, (height * 0.16 + Math.cos(th) * r) / w * 2, -(height * 0.34 + Math.sin(th) * r) / h * 2, 0.95 - i * 0.001);
        gl.drawArrays(gl.TRIANGLES, 0, corners);
      }
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1i(paper.uShade, 0);
      gl.drawArrays(gl.TRIANGLES, 0, corners);

      if (!gone && t >= SCORE.fly[0]) { gone = true; onGone?.(); }
      if (!entered && far >= touch) { entered = true; onEnter?.(); }
    }

    /* ---- Running it ---- */
    let raf = 0, t = 0, last = 0;
    const finish = () => {
      cancelAnimationFrame(raf);
      clearTimeout(guard);
      window.removeEventListener("resize", size);
      document.body.classList.remove("letter-flies");
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      if (!gone) onGone?.();
      if (!entered) onEnter?.();
      resolve();
    };
    // Hidden tabs draw no frames: the form must come back all the same
    const guard = setTimeout(finish, 9000 / pace);
    canvas.addEventListener("webglcontextlost", finish, { once: true });
    const loop = (now) => {
      const dt = last ? Math.min((now - last) / 1000, 0.05) * pace : 0;
      last = now;
      t += dt;
      if (t > SCORE.fly[1] + 0.5) { finish(); return; }
      raf = requestAnimationFrame(loop);
      draw(t, dt);
    };
    draw(0, 0);
    document.body.classList.add("letter-flies");
    onStart?.();
    raf = requestAnimationFrame(loop);
    // For checking a single moment: fly.at(1.2) in the console
    fly.at = (moment) => { cancelAnimationFrame(raf); clearTimeout(guard); trail.length = 0; spawned = 0; for (let k = 0; k <= moment; k += 1 / 60) draw(k, 1 / 60); t = moment; last = 0; };
    fly.go = () => { last = 0; raf = requestAnimationFrame(loop); };
  });
}

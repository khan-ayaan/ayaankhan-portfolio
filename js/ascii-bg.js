/* ============================================================
   ASCII engine
   One WebGL2 canvas draws the whole backdrop out of characters:
   an armillary sphere (nested astronomical rings around a lit core)
   standing over slow contour lines, like a topographic map.

   Two passes. Everything expensive happens in pass 1, which runs
   once per CHARACTER, not per pixel (about 20,000 fragments on a
   1440x900 screen instead of 2.9 million), so ray-marching a lit 3D object costs almost
   nothing. Pass 2 covers the screen and only copies glyph pixels.

   Pass 1 writes into a ping-pong pair, so every frame can read the
   last one: that gives the soft afterglow and the cursor's wake.

   The glyph ramp is the letters of "Ayaan Khan, Zürich" plus some
   punctuation, sorted by how much ink each really puts down in the
   visitor's own monospace font, so the shading steps are even.

   Text always wins. The ring is placed from the real boxes of the hero
   text, and everything fades out behind [data-quiet] elements.

   Desktop-class: behind the whole page, changing with every section.
   Phones and tablets: a lighter version (30 fps, fewer cells) that lives
   in the hero and the closing scene only, and stops when off screen.
   Reduced motion: one still frame in the hero. No WebGL2 at all:
   body.no-field, and CSS shows a plain gradient.
   ============================================================ */
(() => {
  "use strict";

  // Chrome on Windows touchscreen laptops reports `pointer: coarse` even
  // with a touchpad, so a non-mobile browser (UA-CH) also counts.
  const desktopClass = window.matchMedia("(pointer: fine)").matches ||
    (navigator.userAgentData && navigator.userAgentData.mobile === false);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const live = !reducedMotion;            // it moves
  const roams = desktopClass && live;     // it covers the page and follows the scroll

  const RAMP = " .:~rciunzyhkaAKZHN@";
  const LINES = "-/|\\";          // contour glyphs: 0, 45, 90, 135 degrees
  const LUT = 64;                 // brightness steps in the ink lookup
  const RINGS = 4;
  const QUIET = 10;               // max text areas the field steps back from
  const RIPPLES = 3;
  const INTRO = 2.2;              // seconds for the field to come up

  const canvas = document.createElement("canvas");
  canvas.id = "ascii-bg";
  canvas.setAttribute("aria-hidden", "true");
  const hero = document.querySelector(".hero");
  const finale = document.getElementById("finale");
  // Where the canvas sits. A roaming one is fixed behind the page; the
  // others live inside the hero (or the closing scene) and scroll with it.
  let host = hero;
  if (roams) document.body.prepend(canvas);
  else { canvas.className = "is-hosted"; host.prepend(canvas); }

  const gl = canvas.getContext("webgl2", {
    alpha: false, antialias: false, depth: false, stencil: false,
    powerPreference: "low-power",
  });
  const giveUp = (why) => {
    if (why) console.warn("ascii-bg disabled:", why);
    canvas.remove();
    document.body.classList.add("no-field");
  };
  if (!gl) { giveUp(); return; }

  /* ---------------- Shaders ---------------- */
  const vertexSrc = `#version 300 es
    in vec2 position;
    void main() { gl_Position = vec4(position, 0.0, 1.0); }
  `;

  // Pass 1: one fragment per character. All positions are CSS px, y up.
  // Out: r = brightness, g = contour direction (0 = use the ramp), b = heat.
  const fieldSrc = `#version 300 es
    precision highp float;
    #define RINGS ${RINGS}
    #define QUIET ${QUIET}
    #define RIPPLES ${RIPPLES}

    uniform sampler2D uPrev;
    uniform vec2  uView;
    uniform vec2  uCell;
    uniform float uTime;
    uniform float uDt;
    uniform float uReveal;
    uniform float uScroll;
    uniform float uTerrain;
    uniform vec4  uPointer;          // last xy, current xy
    uniform float uStir;             // how fast the cursor is moving, 0..1
    uniform vec3  uObject;           // centre xy, radius
    uniform float uGlow;
    uniform vec3  uLight;
    uniform mat3  uRing[RINGS];
    uniform vec4  uQuiet[QUIET];
    uniform float uMargin;           // how far around text the field fades
    uniform vec3  uRipple[RIPPLES];  // xy, age in seconds
    out vec4 result;

    float hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * 0.1031);
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    float noise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x),
                 mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
    }

    /* ---- Terrain ---- */
    float height(vec2 p) {
      vec2 q = p / 520.0 + vec2(uTime * 0.012, uTime * 0.007);
      float h = 0.62 * noise(q) + 0.28 * noise(q * 2.1 + 7.3) + 0.10 * noise(q * 4.3 - 3.1);
      return h;
    }

    /* ---- Armillary sphere ---- */
    const float RADIUS[4] = float[4](1.00, 0.79, 0.585, 0.385);
    const float WIDTH[4]  = float[4](0.060, 0.050, 0.043, 0.036);

    float band(vec3 p, float r, float w) {
      vec2 d = abs(vec2(length(p.xz) - r, p.y)) - vec2(0.012, w);
      return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.006;
    }
    // Distance to the nearest part; id 0..3 = ring, 9 = core
    float scene(vec3 p, out float id) {
      float d = length(p) - 0.095;
      id = 9.0;
      for (int i = 0; i < RINGS; i++) {
        vec3 q = uRing[i] * p;
        float b = band(q, RADIUS[i], WIDTH[i]);
        // One bead rides on each ring, so its spin is visible
        b = min(b, length(q - vec3(RADIUS[i], 0.0, 0.0)) - WIDTH[i] * 1.5);
        if (b < d) { d = b; id = float(i); }
      }
      return d;
    }
    vec3 normalAt(vec3 p) {
      vec2 e = vec2(0.004, -0.004);
      float k;
      return normalize(e.xyy * scene(p + e.xyy, k) + e.yyx * scene(p + e.yyx, k) +
                       e.yxy * scene(p + e.yxy, k) + e.xxx * scene(p + e.xxx, k));
    }

    // Brightness of the object along this cell's ray, or -1 for a miss
    float sphere(vec2 uv) {
      vec3 ro = vec3(0.0, 0.0, 4.2);
      vec3 rd = normalize(vec3(uv, 0.0) - ro);
      float b = dot(ro, rd);
      float disc = b * b - dot(ro, ro) + 1.21;    // bounding sphere, r = 1.1
      if (disc < 0.0) return -1.0;
      disc = sqrt(disc);
      float t = -b - disc, far = -b + disc, id = 0.0;
      // graze: how closely the ray slipped past something in front
      float graze = 1.0, before = 1.0;
      for (int i = 0; i < 56; i++) {
        float d = scene(ro + rd * t, id);
        if (d < 0.003) break;
        if (d > before) graze = min(graze, before);
        before = d;
        t += d;
        if (t > far) return -1.0;
      }
      if (id > 8.5) return 1.0;

      vec3 p = ro + rd * t;
      vec3 n = normalAt(p);
      float key  = max(dot(n, uLight), 0.0);
      float spec = pow(max(dot(reflect(-uLight, n), -rd), 0.0), 14.0);
      float core = max(dot(n, -normalize(p)), 0.0) * 1.1 / (1.0 + 5.0 * dot(p, p));
      float rim  = pow(1.0 - abs(dot(n, rd)), 3.0);
      float lum  = 0.07 + 0.72 * key + 0.60 * spec + 1.2 * core + 0.20 * rim;

      // Graduation marks, like the degree scale on the real instrument
      int k = int(id + 0.5);
      vec3 q = uRing[k] * p;
      float mark = fract(atan(q.z, q.x) * 5.7296);
      lum *= mix(1.0, 0.45, step(0.72, mark) * step(q.y, 0.0));

      // Far side falls into the dark, and whatever passes behind a nearer
      // ring gets a dark edge, so the crossings read clearly
      return lum * mix(0.16, 1.0, smoothstep(-0.9, 0.7, p.z)) * smoothstep(0.004, 0.05, graze);
    }

    void main() {
      ivec2 at = ivec2(gl_FragCoord.xy);
      vec2 P = gl_FragCoord.xy * uCell;
      vec4 prev = texelFetch(uPrev, at, 0);
      float seed = hash(gl_FragCoord.xy);

      /* Cursor wake: heat along the path since the last frame */
      vec2 a = uPointer.xy, ab = uPointer.zw - a;
      float along = clamp(dot(P - a, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
      float reach = distance(P, a + ab * along);
      float around = (texelFetch(uPrev, max(at - ivec2(1, 0), ivec2(0)), 0).b +
                      texelFetch(uPrev, at + ivec2(1, 0), 0).b +
                      texelFetch(uPrev, max(at - ivec2(0, 1), ivec2(0)), 0).b +
                      texelFetch(uPrev, at + ivec2(0, 1), 0).b) * 0.25;
      float heat = mix(prev.b, around, 0.35) * exp(-uDt * 1.5) - 0.0025;
      heat = max(heat, uStir * exp(-reach * reach / 2600.0));

      /* Click: a ring travels out and lifts the terrain on its way */
      float wave = 0.0;
      for (int i = 0; i < RIPPLES; i++) {
        float age = uRipple[i].z;
        if (age > 2.4) continue;
        float w = distance(P, uRipple[i].xy) - age * 620.0;
        wave += exp(-w * w / 3200.0) * exp(-age * 1.5);
      }

      /* Contour lines */
      vec2 T = P + vec2(0.0, -uScroll * 0.22);
      float lift = heat * 0.10 + wave * 0.12;
      float LEVELS = 13.0;
      float h  = (height(T) + lift) * LEVELS;
      float hx = (height(T + vec2(6, 0)) + lift) * LEVELS;
      float hy = (height(T + vec2(0, 6)) + lift) * LEVELS;
      vec2 grad = vec2(hx - h, hy - h) / 6.0;
      float slope = max(length(grad), 1e-4);
      // Exactly one cell wide in every direction, so lines don't break up
      float reachPx = 0.5 * (abs(grad.x) * uCell.x + abs(grad.y) * uCell.y) / slope;
      float line = 1.0 - smoothstep(reachPx * 0.85, reachPx * 1.15, abs(fract(h + 0.5) - 0.5) / slope);
      line *= smoothstep(0.0008, 0.006, slope);
      // Every fifth line is heavier, as on a real map
      float major = 1.0 - step(0.5, mod(floor(h + 0.5), 5.0));
      float land = line * mix(0.13, 0.32, major) * uTerrain;
      float angle = atan(grad.x, -grad.y);               // along the line
      float dir = mod(floor(angle / 0.7853982 + 0.5), 4.0) + 1.0;

      /* Step back from text */
      float hush = 1.0;
      for (int i = 0; i < QUIET; i++) {
        vec4 q = uQuiet[i];
        if (q.z <= q.x) continue;
        vec2 d = max(max(q.xy - P, P - q.zw), 0.0);
        hush = min(hush, smoothstep(0.0, uMargin, length(d)));
      }
      land *= mix(0.12, 1.0, hush);

      /* Object */
      vec2 uv = (P - uObject.xy) / uObject.z;
      float r = length(uv);
      float body = -1.0;
      if (uGlow > 0.01 && r < 1.2) {
        body = sphere(uv + (heat * 0.05) * normalize(uv + 1e-4));
      }
      land *= mix(1.0, smoothstep(0.75, 1.5, r), min(uGlow, 1.0));
      float lum = land;
      if (body >= 0.0) {
        lum = max(body * uGlow, 0.04) * hush;
        dir = 0.0;
      } else {
        float halo = 0.34 * exp(-r * 6.5) * uGlow * hush;
        if (halo > land) { lum = halo; dir = 0.0; }
      }

      /* Where the cursor passed, characters flicker and brighten */
      float spark = max(heat * (0.10 + 0.55 * hash(gl_FragCoord.xy + floor(uTime * 14.0))), wave * 0.5);
      spark *= hush;
      if (spark > lum) { dir = 0.0; }
      lum = max(lum, spark) + 0.12 * heat * hush * step(0.0, body);

      /* Intro: cells switch on outwards from the object, a few at a time */
      float due = 0.62 * clamp(r / 3.2, 0.0, 1.0) + 0.30 * seed;
      float on = smoothstep(due, due + 0.08, uReveal);
      lum *= on;
      lum = max(lum, 0.55 * hush * on * (1.0 - smoothstep(due + 0.08, due + 0.16, uReveal)) * step(0.55, seed));

      /* Afterglow: quick to light up, slower to fade */
      float follow = lum > prev.r ? 1.0 - exp(-uDt * 26.0) : 1.0 - exp(-uDt * 9.0);
      follow = max(follow, 1.0 - hush);       // no afterglow behind text
      lum = mix(prev.r, lum, follow);
      if (land < 0.02 && body < 0.0) dir = 0.0;

      result = vec4(lum, dir / 8.0, max(heat, 0.0), 1.0);
    }
  `;

  // Pass 2: every screen pixel. The atlas holds each glyph at exactly the
  // cell's device-pixel size, so characters stay sharp (no filtering).
  const glyphSrc = `#version 300 es
    precision highp float;
    uniform sampler2D uField;
    uniform sampler2D uAtlas;
    uniform sampler2D uInk;
    uniform ivec2 uCellPx;
    uniform vec3 uPaper;
    uniform vec3 uType;
    out vec4 result;
    void main() {
      ivec2 px = ivec2(gl_FragCoord.xy);
      ivec2 cell = px / uCellPx;
      ivec2 inside = px - cell * uCellPx;
      vec4 f = texelFetch(uField, cell, 0);
      // Most of the screen is empty: stop before the glyph lookups
      if (f.r < 0.02) { result = vec4(uPaper, 1.0); return; }
      int dir = int(f.g * 8.0 + 0.5);
      float lum = min(f.r, 1.0);
      int glyph = dir > 0
        ? ${RAMP.length - 1} + dir
        : int(texelFetch(uInk, ivec2(int(lum * ${LUT - 1}.0 + 0.5), 0), 0).r * 255.0 + 0.5);
      float ink = texelFetch(uAtlas, ivec2(glyph * uCellPx.x + inside.x, inside.y), 0).r;
      float shade = dir > 0 ? lum * 1.25 : 0.22 + 0.78 * lum;
      result = vec4(mix(uPaper, uType, ink * shade), 1.0);
    }
  `;

  function program(fragmentSrc, names) {
    const p = gl.createProgram();
    [[gl.VERTEX_SHADER, vertexSrc], [gl.FRAGMENT_SHADER, fragmentSrc]].forEach(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    gl.bindAttribLocation(p, 0, "position");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const out = { program: p };
    names.forEach((n) => { out[n] = gl.getUniformLocation(p, n); });
    return out;
  }

  let field, glyphs;
  try {
    field = program(fieldSrc, ["uPrev", "uView", "uCell", "uTime", "uDt", "uReveal", "uScroll", "uTerrain",
      "uPointer", "uStir", "uObject", "uGlow", "uLight", "uRing", "uQuiet", "uMargin", "uRipple"]);
    glyphs = program(glyphSrc, ["uField", "uAtlas", "uInk", "uCellPx", "uPaper", "uType"]);
  } catch (err) { giveUp(err); return; }

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  /* ---------------- Textures ---------------- */
  // Units: 0 previous field, 1 atlas, 2 ink lookup
  function texture(unit) {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE));
    return tex;
  }
  const atlasTex = texture(1);
  const inkTex = texture(2);
  const buffers = [0, 1].map(() => ({ tex: texture(0), fbo: gl.createFramebuffer() }));

  // Draw every glyph at cell size, measure its ink, and build the lookup
  // from brightness to the glyph whose real coverage is closest.
  function buildAtlas(cw, ch) {
    const chars = [...RAMP, ...LINES];
    const c = document.createElement("canvas");
    c.width = cw * chars.length;
    c.height = ch;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.fillStyle = "#000";
    x.fillRect(0, 0, c.width, ch);
    x.fillStyle = "#fff";
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.font = `600 ${Math.round(ch * 0.86)}px Consolas, ui-monospace, "SF Mono", Menlo, monospace`;
    chars.forEach((g, i) => {
      x.save();
      x.beginPath();
      x.rect(i * cw, 0, cw, ch);
      x.clip();
      x.fillText(g, (i + 0.5) * cw, ch * 0.52);
      x.restore();
    });
    const data = x.getImageData(0, 0, c.width, ch).data;
    const coverage = [...RAMP].map((_, i) => {
      let sum = 0;
      for (let yy = 0; yy < ch; yy++) {
        for (let xx = i * cw; xx < (i + 1) * cw; xx++) sum += data[(yy * c.width + xx) * 4];
      }
      return sum;
    });
    const most = Math.max(...coverage);
    const ink = new Uint8Array(LUT);
    for (let i = 0; i < LUT; i++) {
      const want = Math.pow(i / (LUT - 1), 1.15);
      let best = 0;
      coverage.forEach((v, k) => {
        if (Math.abs(v / most - want) < Math.abs(coverage[best] / most - want)) best = k;
      });
      ink[i] = i < 2 ? 0 : best;
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.activeTexture(gl.TEXTURE2);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, LUT, 1, 0, gl.RED, gl.UNSIGNED_BYTE, ink);
  }

  /* ---------------- Size ---------------- */
  let maxDpr = 2;                 // lowered if the GPU can't keep up
  let viewW = 0, viewH = 0, cols = 0, rows = 0;
  // Character cell in CSS px: finer on small screens, coarser on huge ones,
  // so the ring always has enough characters to read as a ring
  const cellFor = (w) => (w < 600 ? [4, 7] : w < 2200 ? [6, 11] : [8, 14]);
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    viewW = roams ? window.innerWidth : canvas.clientWidth;
    viewH = roams ? window.innerHeight : canvas.clientHeight;
    const [CELL_W, CELL_H] = cellFor(viewW);
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);
    const cw = Math.round(CELL_W * dpr);
    const ch = Math.round(CELL_H * dpr);
    cols = Math.ceil(canvas.width / cw);
    rows = Math.ceil(canvas.height / ch);
    buildAtlas(cw, ch);
    gl.activeTexture(gl.TEXTURE0);
    buffers.forEach(({ tex, fbo }) => {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    });
    gl.useProgram(field.program);
    gl.uniform1i(field.uPrev, 0);
    gl.uniform2f(field.uView, viewW, viewH);
    gl.uniform2f(field.uCell, cw / dpr, ch / dpr);
    gl.uniform1f(field.uMargin, viewW < 600 ? 28 : viewW < 1100 ? 60 : 90);
    gl.useProgram(glyphs.program);
    gl.uniform1i(glyphs.uField, 0);
    gl.uniform1i(glyphs.uAtlas, 1);
    gl.uniform1i(glyphs.uInk, 2);
    gl.uniform2i(glyphs.uCellPx, cw, ch);
    gl.uniform3f(glyphs.uPaper, 11 / 255, 11 / 255, 14 / 255);    // --bg
    gl.uniform3f(glyphs.uType, 233 / 255, 233 / 255, 236 / 255);  // --text
  }

  /* ---------------- Scroll journey ----------------
     One pose per section. x and y are fractions of the viewport (y down),
     r is a fraction of its height. align 0 = armillary sphere, 1 = all
     rings in one plane (an orrery); pitch tips that plane to the viewer.
     top's x, y and r are only a start: heroPose() fits them to the text. */
  const POSES = {
    top:      { x: 0.70, y: 0.30, r: 0.28, glow: 1.0,  align: 0,    pitch: 0.42, terrain: 1.0 },
    about:    { x: 1.02, y: 0.62, r: 0.46, glow: 0.5,  align: 0.15, pitch: 0.30, terrain: 0.8 },
    timeline: { x: 0.80, y: 0.52, r: 0.56, glow: 0.8,  align: 1,    pitch: 0.98, terrain: 0.55 },
    projects: { x: 0.50, y: 1.30, r: 0.60, glow: 0.0,  align: 1,    pitch: 1.20, terrain: 0.6 },
    skills:   { x: 0.96, y: 0.30, r: 0.34, glow: 0.45, align: 0.5,  pitch: 0.60, terrain: 0.8 },
    contact:  { x: 0.50, y: 1.22, r: 0.60, glow: 0.35, align: 1,    pitch: 1.30, terrain: 0.9 },
    finale:   { x: 0.50, y: 0.46, r: 0.38, glow: 1.0,  align: 0,    pitch: 0.42, terrain: 1.0 },
  };
  const SPREAD = 1.1;             // the ring's outline, in units of its radius

  // The hero ring gets the space the text leaves: beside the kicker and
  // above the name if that fits, otherwise between the nav and the kicker.
  function heroPose() {
    // Layout offsets, not client rects: the text is still sliding in when
    // this first runs, and transforms would throw the numbers off
    const top = (el) => (el ? el.offsetTop + top(el.offsetParent) : 0);
    const kicker = hero.querySelector(".hero__kicker");
    const kickerRight = kicker.offsetLeft + kicker.offsetWidth + kicker.offsetParent.offsetLeft;
    let bottom = top(hero.querySelector(".hero__name")) - 24;
    let r = (bottom - 40) / 2;                    // its top edge tucks under the nav
    let cx = Math.min(viewW * 0.71, viewW - r - 24);
    let cy = bottom - r;
    if (cx - r < kickerRight + 48) {
      const nav = 64;
      bottom = top(kicker) - 24;
      r = Math.min((bottom - nav) / 2, viewW * 0.46);
      cx = viewW * 0.5;
      cy = (nav + bottom) / 2;
    }
    // Very short screens (a phone on its side) have no room for it: a scrap of
    // ring behind the nav looks broken, so it waits above the page instead
    if (r < 60) { r = 60; cy = -viewH; }
    return { x: cx / viewW, y: cy / viewH, r: r / SPREAD / viewH };
  }
  // Closing scene inside the footer: centred in the space above its text
  function finalePose() {
    const text = finale.querySelector("p").getBoundingClientRect().top - canvas.getBoundingClientRect().top;
    return { ...POSES.finale, y: text * 0.5 / viewH, r: Math.min(text * 0.40, viewW * 0.44) / SPREAD / viewH };
  }

  let keys = [];                  // [{ at: scrollY, pose }]
  let quiet = [];                 // text areas in page coordinates
  let maxScroll = 0;
  let hosted = null;              // the one pose of a canvas that doesn't roam
  function measure() {
    const y = roams ? window.scrollY : -canvas.getBoundingClientRect().top;
    Object.assign(POSES.top, heroPose());
    hosted = host === finale ? finalePose() : POSES.top;
    maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    keys = [];
    Object.entries(POSES).forEach(([id, pose]) => {
      const el = document.getElementById(id);
      if (!el) return;
      // #top is the whole <main>: its pose belongs to the hero
      const r = (id === "top" ? el.firstElementChild : el).getBoundingClientRect();
      const start = r.top + y - viewH * 0.25;
      const end = r.bottom + y - viewH * 0.95;
      keys.push({ at: start, pose }, { at: Math.max(end, start + 1), pose });
    });
    quiet = [...document.querySelectorAll("[data-quiet]")].map((el) => {
      const r = el.getBoundingClientRect();
      return { x0: r.left, x1: r.right, y0: r.top + y, y1: r.bottom + y };
    });
  }

  const smooth = (t) => t * t * (3 - 2 * t);
  function poseAt(y) {
    if (!roams) return hosted;
    let i = 0;
    while (i < keys.length - 1 && y > keys[i + 1].at) i++;
    const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)];
    if (!a) return POSES.top;
    const t = b.at > a.at ? smooth(Math.min(Math.max((y - a.at) / (b.at - a.at), 0), 1)) : 0;
    const out = {};
    for (const k in a.pose) out[k] = a.pose[k] + (b.pose[k] - a.pose[k]) * t;
    return out;
  }

  /* ---------------- Ring orientation ---------------- */
  // Row-major 3x3 helpers
  const mul = (a, b) => {
    const o = new Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    }
    return o;
  };
  const rx = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, c, -s, 0, s, c]; };
  const ry = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
  const rz = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, s, c, 0, 0, 0, 1]; };

  // The outer ring always faces the visitor enough to read as a ring; the
  // others tumble inside it. That's why the whole thing sways instead of
  // turning full circle: edge on, it collapses into a knot.
  const TILT = [
    { x: 0.92,  z: 0.26,  swing: 0.10, pace: 0.21, spin: 0.16 },
    { x: 0.95,  z: -0.80, swing: 0.20, pace: 0.27, spin: -0.24 },
    { x: 0.25,  z: 1.05,  swing: 0.28, pace: 0.33, spin: 0.36 },
    { x: 1.25,  z: -0.20, swing: 0.45, pace: 0.41, spin: -0.52 },
  ];
  const ringData = new Float32Array(9 * RINGS);
  function orient(t, pose, leanX, leanY) {
    const whole = mul(rx(pose.pitch + leanY), mul(ry(leanX + 0.30 * Math.sin(t * 0.13) * (1 - pose.align)), rz(0.18 * (1 - pose.align))));
    TILT.forEach((r, i) => {
      const loose = 1 - pose.align;
      const m = mul(whole, mul(rx((r.x + Math.sin(t * r.pace + i) * r.swing) * loose),
        mul(rz((r.z + Math.cos(t * r.pace * 0.8 + i * 2) * r.swing) * loose), ry(t * r.spin + i * 1.9))));
      // GLSL wants columns, and we want world -> ring (the transpose), so
      // the row-major local -> world matrix goes up exactly as it is.
      ringData.set(m, i * 9);
    });
  }

  /* ---------------- Input ---------------- */
  const pointer = { x: -9999, y: -9999, lastX: -9999, lastY: -9999, stir: 0, leanX: 0, leanY: 0, seen: false };
  const ripples = Array.from({ length: RIPPLES }, () => ({ x: 0, y: 0, at: -99 }));
  let nextRipple = 0;
  let awakeUntil = 0;             // full frame rate until then, 30 fps after

  /* ---------------- Frame ---------------- */
  let time = 0, reveal = 0, front = 0;
  let current = null;
  const quietData = new Float32Array(4 * QUIET);
  const rippleData = new Float32Array(3 * RIPPLES);

  function render(dt) {
    const y = roams ? window.scrollY : 0;
    time += dt;
    const want = poseAt(y);
    if (!current) current = { ...want };
    const ease = 1 - Math.exp(-dt / 0.28);
    for (const k in want) current[k] += (want[k] - current[k]) * ease;

    // Hero radius also depends on the width, so the sphere never outgrows
    // a narrow window.
    const radius = Math.min(current.r * viewH, viewW * 0.42);
    const cx = current.x * viewW;
    const cy = (1 - current.y) * viewH;

    const px = pointer.seen ? (pointer.x - cx) / viewW : 0;
    const py = pointer.seen ? (viewH - pointer.y - cy) / viewH : 0;
    const lean = 1 - Math.exp(-dt / 0.35);
    pointer.leanX += (px * 0.35 - pointer.leanX) * lean;
    pointer.leanY += (-py * 0.2 - pointer.leanY) * lean;
    orient(time, current, pointer.leanX, pointer.leanY);

    // The key light sits up left and leans towards the cursor
    let lx = -0.45 + pointer.leanX * 5, ly = 0.75 - pointer.leanY * 6, lz = 0.85;
    const ll = Math.hypot(lx, ly, lz);

    let n = 0;
    for (const q of quiet) {
      if (n === QUIET) break;
      if (q.y1 < y - 120 || q.y0 > y + viewH + 120) continue;
      quietData.set([q.x0, viewH - (q.y1 - y), q.x1, viewH - (q.y0 - y)], n++ * 4);
    }
    quietData.fill(0, n * 4);
    ripples.forEach((r, i) => rippleData.set([r.x, viewH - r.y, time - r.at], i * 3));

    const back = buffers[1 - front];
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, buffers[front].tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, back.fbo);
    gl.viewport(0, 0, cols, rows);
    gl.useProgram(field.program);
    gl.uniform1f(field.uTime, time);
    gl.uniform1f(field.uDt, live ? dt : 1);
    gl.uniform1f(field.uReveal, reveal);
    gl.uniform1f(field.uScroll, y);
    gl.uniform1f(field.uTerrain, current.terrain);
    gl.uniform4f(field.uPointer, pointer.lastX, viewH - pointer.lastY, pointer.x, viewH - pointer.y);
    gl.uniform1f(field.uStir, pointer.stir);
    gl.uniform3f(field.uObject, cx, cy, radius);
    gl.uniform1f(field.uGlow, current.glow);
    gl.uniform3f(field.uLight, lx / ll, ly / ll, lz / ll);
    gl.uniformMatrix3fv(field.uRing, false, ringData);
    gl.uniform4fv(field.uQuiet, quietData);
    gl.uniform3fv(field.uRipple, rippleData);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindTexture(gl.TEXTURE_2D, back.tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(glyphs.program);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    front = 1 - front;
    pointer.lastX = pointer.x;
    pointer.lastY = pointer.y;
    pointer.stir *= Math.exp(-dt * 9);
  }

  canvas.addEventListener("webglcontextlost", () => { cancelAnimationFrame(raf); giveUp("context lost"); });

  let raf = 0;
  // A hosted canvas follows its host's box: rotation, late fonts, an opened
  // Legal section. The address bar moving doesn't change svh, so it's quiet.
  const fits = () => canvas.clientWidth === viewW && canvas.clientHeight === viewH;

  /* ---------------- Reduced motion: one still frame ---------------- */
  if (!live) {
    const still = () => {
      if (!fits()) resize();
      measure();
      reveal = 2;
      current = null;
      time = 8;
      render(0);
      render(0);
    };
    still();
    new ResizeObserver(still).observe(hero);
    if (document.fonts) document.fonts.ready.then(still);
    return;
  }

  /* ---------------- Live loop ---------------- */
  resize();
  measure();

  // Pointer positions are relative to the canvas, which scrolls when hosted
  const offsetY = () => (roams ? 0 : canvas.getBoundingClientRect().top);
  window.addEventListener("pointermove", (e) => {
    const x = e.clientX, y = e.clientY - offsetY();
    if (!pointer.seen) {
      pointer.x = pointer.lastX = x;
      pointer.y = pointer.lastY = y;
      pointer.seen = true;
    }
    pointer.stir = Math.min(1, pointer.stir + Math.hypot(x - pointer.x, y - pointer.y) / 90);
    pointer.x = x;
    pointer.y = y;
    awakeUntil = performance.now() + 2500;
  }, { passive: true });
  // A lifted finger is gone: let the ring straighten up again
  ["pointerup", "pointercancel"].forEach((type) => window.addEventListener(type, (e) => {
    if (e.pointerType !== "mouse") pointer.seen = false;
  }, { passive: true }));
  window.addEventListener("pointerdown", (e) => {
    ripples[nextRipple] = { x: e.clientX, y: e.clientY - offsetY(), at: time };
    nextRipple = (nextRipple + 1) % RIPPLES;
    awakeUntil = performance.now() + 2500;
  }, { passive: true });
  window.addEventListener("scroll", () => { awakeUntil = performance.now() + 1200; }, { passive: true });

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    // Snap to the new layout: positions are shares of the viewport, so
    // easing over from the old one would drift the ring across the text
    resizeTimer = setTimeout(() => { resize(); measure(); current = null; }, 80);
  });
  // Accordions, late fonts and images all move the sections
  new ResizeObserver(() => {
    const refit = !roams && !fits();
    if (refit) resize();
    measure();
    if (refit) current = null;
  }).observe(document.body);

  let last = performance.now();
  let born = last;
  awakeUntil = born + 4000;
  let slow = 0, counted = 0;
  let onScreen = true;

  function frame(now) {
    raf = requestAnimationFrame(frame);
    // The game dialog covers the page: leave the GPU to it
    if (!onScreen || document.body.classList.contains("game-open")) { last = now; return; }

    // About 60 fps is plenty here, and 30 once nothing is happening. The
    // limits sit well under 16.7 and 33.3 ms, so jitter never drops a frame.
    const gap = now - last;
    const awake = roams && now < awakeUntil;
    const budget = awake ? 12 : 28;
    if (gap < budget) return;
    last = now;

    // Mostly dropped frames for 120 in a row: draw at a lower resolution.
    // Gaps over 100 ms are a throttled window, not a slow GPU.
    if ((awake || !roams) && now - born > 3000 && gap < 100) {
      counted++;
      if (gap > budget * 2) slow++;
      if (counted >= 120) {
        if (slow > 60 && maxDpr > 1) { maxDpr = maxDpr > 1.5 ? 1.5 : 1; resize(); }
        slow = counted = 0;
      }
    }

    reveal = Math.min((now - born) / 1000 / INTRO, 1) * 1.1;
    render(Math.min(gap / 1000, 0.05));
  }
  raf = requestAnimationFrame(frame);

  // Phones and tablets: one canvas, two scenes. It moves into whichever of
  // them is on screen, builds up again there, and stops in between.
  if (!roams) {
    const scenes = new IntersectionObserver((entries) => {
      entries.forEach((e) => { e.target.inView = e.isIntersecting; });
      const next = [hero, finale].find((el) => el.inView);
      onScreen = !!next;
      cancelAnimationFrame(raf);
      if (!next) return;
      if (next !== host) {
        host = next;
        host.prepend(canvas);
        resize();
        measure();
        current = null;
        pointer.seen = false;
        born = performance.now();
        reveal = 0;
      }
      last = performance.now();
      raf = requestAnimationFrame(frame);
    });
    scenes.observe(hero);
    scenes.observe(finale);
  }

  document.addEventListener("visibilitychange", () => {
    cancelAnimationFrame(raf);
    if (document.hidden || !onScreen) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  });
})();

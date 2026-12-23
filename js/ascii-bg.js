/* ============================================================
   ASCII engine
   One WebGL2 canvas draws the whole backdrop out of characters:
   an armillary sphere (nested astronomical rings around a lit core) as
   big as a building. On load, characters stream in and build it ring by
   ring behind a line of dunes; scrolling flies through it, over contour
   lines like a topographic map; in the footer it is built once more.

   Two passes. Everything expensive happens in pass 1, which runs
   once per CHARACTER, not per pixel (about 20,000 fragments on a
   1440x900 screen instead of 2.9 million), so ray-marching a lit 3D object costs almost
   nothing. Pass 2 covers the screen and only copies glyph pixels.

   Pass 1 writes into a ping-pong pair, so every frame can read the
   last one: that gives the soft afterglow and the cursor's wake.

   The glyph ramp is the letters of "Ayaan Khan, Zürich" plus some
   punctuation, sorted by how much ink each really puts down in the
   visitor's own monospace font, so the shading steps are even.

   Text always wins. The dunes' horizon is placed from the real boxes of
   the hero text, and everything fades out behind [data-quiet] elements.

   Desktop-class: behind the whole page, changing with every section.
   Phones and tablets: a lighter version (30 fps, fewer cells) that lives
   in the hero and the closing scene only, and stops when off screen.
   Reduced motion or no graphics chip: one still frame in the hero. No WebGL2 at all:
   body.no-field, and CSS shows a plain gradient.
   ============================================================ */
(() => {
  "use strict";

  // Chrome on Windows touchscreen laptops reports `pointer: coarse` even
  // with a touchpad, so a non-mobile browser (UA-CH) also counts.
  const desktopClass = window.matchMedia("(pointer: fine)").matches ||
    (navigator.userAgentData && navigator.userAgentData.mobile === false);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const RAMP = " .:~rciunzyhkaAKZHN@";
  const LINES = "-/|\\";          // contour glyphs: 0, 45, 90, 135 degrees
  const NAME_MAX = 25;            // letters of a visitor's name, plus a gap
  const LUT = 64;                 // brightness steps in the ink lookup
  const RINGS = 4;
  const QUIET = 10;               // max text areas the field steps back from
  const RIPPLES = 3;
  const INTRO = 0.6;              // seconds for the field to come up
  const CONSTRUCTION = 1.9;       // seconds to build the ring on arrival

  // The intro (html.intro, set in the head of index.html): the name is typed
  // in huge letters, then the camera pulls back and the name turns out to be
  // one line of the ring, which is being built around it.
  const TITLE = "Ayaan Khan";
  const TYPING = 0.6, HOLD = 0.35, PULL = 1.8;   // seconds

  const canvas = window.asciiCanvas || document.createElement("canvas");   // made in the head for the intro
  canvas.id = "ascii-bg";
  canvas.setAttribute("aria-hidden", "true");
  const options = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power" };
  // Without a graphics chip the processor has to draw every frame, which
  // blocks the whole page. Those visitors get a finished picture instead
  // (STILL). Only the templates in og/ let the processor do it.
  let gl = canvas.getContext("webgl2", { ...options, failIfMajorPerformanceCaveat: true });
  const noChip = !gl;
  if (noChip) {
    document.documentElement.classList.remove("fx", "fx-lite", "intro");
    if (window.asciiByProcessor) gl = canvas.getContext("webgl2", options);
  }
  const live = !reducedMotion && !noChip; // it moves
  const roams = desktopClass && live;     // it covers the page and follows the scroll

  const hero = document.querySelector(".hero");
  const finale = document.getElementById("finale");
  // Where the canvas sits. A roaming one is fixed behind the page; the
  // others live inside the hero (or the closing scene) and scroll with it.
  let host = hero;
  if (roams) document.body.prepend(canvas);
  else { canvas.className = "is-hosted"; host.prepend(canvas); }

  // The great ring as a picture, made with og/ring.html. In the picture's CSS
  // px: its horizon, where the ring's centre is, the ring's radius.
  const STILL = {
    wide: { src: "/img/ring-wide.webp", w: 1700, h: 620, horizon: 527, x: 952, r: 474.3 },
    tall: { src: "/img/ring-tall.webp", w: 412, h: 560, horizon: 476, x: 230.7, r: 280.2 },
  };
  function hangPicture() {
    const still = STILL[window.innerWidth / window.innerHeight > 0.9 ? "wide" : "tall"];
    const picture = new Image();
    const paper = canvas.getContext("2d", { alpha: false });
    const place = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      paper.scale(dpr, dpr);
      paper.fillStyle = "rgb(11, 11, 14)";        // --bg
      paper.fillRect(0, 0, w, h);
      // The same fit as colossal() below: horizon just above the text
      const top = (el) => (el ? el.offsetTop + top(el.offsetParent) : 0);
      const skyline = top(hero.querySelector(".hero__kicker")) - h * 0.05;
      const s = Math.min(skyline * 0.90, w * 0.68) / still.r;
      const x = w * 0.56 - still.x * s, y = skyline - still.horizon * s;
      paper.drawImage(picture, x, y, still.w * s, still.h * s);
      // Where the picture ends it melts into the page
      const melt = (x0, y0, x1, y1) => {
        const g = paper.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, "rgb(11, 11, 14)");
        g.addColorStop(1, "rgba(11, 11, 14, 0)");
        paper.fillStyle = g;
        paper.fillRect(0, 0, w, h);
      };
      melt(0, skyline + h * 0.05, 0, skyline);
      if (x > 0) melt(x, 0, x + 120, 0);
      if (x + still.w * s < w) melt(x + still.w * s, 0, x + still.w * s - 120, 0);
      if (y > 0) melt(0, y, 0, y + 60);
    };
    picture.onload = () => {
      place();
      new ResizeObserver(place).observe(hero);
    };
    picture.src = still.src;
  }

  const giveUp = (why) => {
    document.documentElement.classList.remove("intro");
    if (why) console.warn("ascii-bg disabled:", why);
    canvas.remove();
    document.body.classList.add("no-field");
  };
  if (!gl) { hangPicture(); return; }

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
    uniform vec3  uCam;              // distance (may be inside), lens, height
    uniform vec3  uUnroll;           // rings opened into lines 0..1, drift, logo 0..1
    uniform vec3  uShift[RINGS];
    uniform vec4  uWide;             // half width of each ring's band
    uniform vec4  uCore;             // the core: ends of a segment (x only), y, radius
    uniform vec4  uBuild;            // how much of each ring stands, 0..1
    uniform vec2  uSwarm;            // characters flying in: strength, target
    uniform float uDune;             // horizon height in px, 0 = no dunes
    uniform vec3  uLight;
    uniform mat3  uRing[RINGS];
    uniform vec4  uQuiet[QUIET];
    uniform float uMargin;           // how far around text the field fades
    uniform sampler2D uWord;         // the visitor's name, one texel per cell
    uniform float uBanner;           // how much of it stands, 0..1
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

    float band(vec3 p, float r, float w) {
      vec2 d = abs(vec2(length(p.xz) - r, p.y)) - vec2(0.018, w);
      return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.006;
    }
    // Distance to the nearest part; id 0..3 = ring, 9 = core
    float scene(vec3 p, out float id) {
      vec3 c = p - vec3(clamp(p.x, uCore.x, uCore.y), uCore.z, 0.0);
      float d = length(c) - uCore.w;
      id = 9.0;
      // Opening a ring: its radius grows while its length stays the same, so
      // it straightens out around the bead
      float bend = max(1.0 - uUnroll.x, 0.02);
      for (int i = 0; i < RINGS; i++) {
        vec3 q = uRing[i] * (p - uShift[i]);
        float wide = RADIUS[i] / bend;
        q.x += wide - RADIUS[i];
        float b = band(q, wide, uWide[i]);
        // One bead rides on each ring, so its spin is visible
        if (uUnroll.z < 0.5) b = min(b, length(q - vec3(wide, 0.0, 0.0)) - uWide[i] * 1.25 * (1.0 - 2.0 * uUnroll.z));
        // Under construction: only the arc that already stands, growing both
        // ways from the bead. Outside it, the distance to the arc's end.
        if (uBuild[i] * bend < 1.0) {
          float over = abs(atan(q.z, q.x)) - 3.1416 * uBuild[i] * bend;
          if (over > 0.0) b = max(b, length(q.xz) * sin(min(over, 1.5708)) + 0.004);
        }
        // The mark's strokes end level, top and bottom
        if (uUnroll.z > 0.0) b = max(b, abs(p.y) - mix(4.0, 0.75, uUnroll.z));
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
      vec3 ro = vec3(0.0, uCam.z, uCam.x);
      vec3 rd = normalize(vec3(uv / uCam.y, -1.0));
      float b = dot(ro, rd);
      float bound = mix(1.15, 3.5, uUnroll.x);    // bounding sphere
      float disc = b * b - dot(ro, ro) + bound * bound;
      if (disc < 0.0) return -1.0;
      disc = sqrt(disc);
      float t = max(-b - disc, 0.10), far = -b + disc, id = 0.0;
      if (far < t) return -1.0;                   // all of it is behind us
      // graze: how closely the ray slipped past something in front
      float graze = 1.0, before = 1.0;
      for (int i = 0; i < 64; i++) {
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
      vec3 q = uRing[k] * (p - uShift[k]);
      float bend = max(1.0 - uUnroll.x, 0.02);
      q.x += RADIUS[k] / bend - RADIUS[k];
      float along = atan(q.z, q.x) / bend;        // -pi..pi along the band
      float arc = along + uUnroll.y;
      if (uObject.z * uCam.y / uCam.x < 330.0 && uCam.x > 1.5) {
        float mark = fract(arc * 5.7296);
        lum *= mix(1.0, 0.45, step(0.72, mark) * step(q.y, 0.0));
      } else {
        // Up close it is a building: courses of plates with joints between
        // them, no two equally bright, and a few lit windows
        float plates = floor(RADIUS[k] * 44.0);
        vec2 plate = vec2(arc * plates / 6.28318, (q.y / uWide[k] * 0.5 + 0.5) * 3.0);
        vec2 joint = fract(plate);
        float tone = hash(floor(plate) + float(k) * 17.0);
        lum *= 0.62 + 0.55 * tone;
        lum *= mix(0.35, 1.0, step(0.13, joint.x) * step(0.10, joint.y));
        if (tone > 0.93) lum = max(lum, 0.85 * step(0.35, joint.x) * step(joint.x, 0.75));
      }
      // The end that is being built right now glows white
      if (uBuild[k] < 1.0 && uUnroll.z < 1.0) {
        float gap = 3.1416 * uBuild[k] - abs(along);
        lum += (1.0 - uUnroll.z) * 1.1 * (exp(-gap * 9.0) + 0.32 * exp(-gap * 2.5) * hash(uv * 91.0 + floor(uTime * 18.0)));
      }
      lum *= smoothstep(0.08, 0.55, t);           // parts sweeping past the lens

      // Far side falls into the dark, and whatever passes behind a nearer
      // ring gets a dark edge, so the crossings read clearly
      return lum * mix(0.16, 1.0, smoothstep(-0.9, 0.7, p.z)) * smoothstep(0.004, 0.05, graze);
    }

    /* ---- Dunes ---- */
    float ridge(float x, float j) {
      float s = uView.x > 900.0 ? 1.0 : 0.6;
      float n = noise(vec2(x / (410.0 * s) + j * 5.7 + 1.3, j * 3.1));
      float m = noise(vec2(x / (120.0 * s) + j * 2.9, j * 7.7 + 4.0));
      return uDune * (1.0 - 0.21 * j) + (n - 0.5) * uDune * 0.42 + (m - 0.5) * uDune * 0.06;
    }
    // Light on the sand at P (0 = dark sand), or -1 for sky. The sun stands
    // behind the crests, so only their edges catch it.
    float dunes(vec2 P, out float dir) {
      dir = 0.0;
      // Someone stands on the crest, two and a half characters tall
      float fx = (floor((uObject.x - uObject.z * 0.42) / uCell.x) + 0.5) * uCell.x;
      float up = (P.y - max(max(ridge(fx, 0.0), ridge(fx, 1.0)), ridge(fx, 2.0))) / uCell.y;
      float beside = abs(P.x - fx) / uCell.x;
      if (up > 0.0 && up < 3.0 && beside < 1.6) return beside < 0.5 ? (up > 2.0 ? 0.55 : 1.0) : 0.0;
      for (float j = 2.0; j >= 0.0; j -= 1.0) {
        float y = ridge(P.x, j);
        float deep = y - P.y;
        if (deep < 0.0) continue;
        float slope = (ridge(P.x + 8.0, j) - y) / 8.0;
        float side = (P.x - uObject.x) / uView.x;
        float sun = exp(-side * side * 7.0) * (1.0 - 0.24 * j);
        float toward = clamp(0.5 - slope * sign(side) * 1.6, 0.0, 1.0);
        float crest = exp(-deep / (uCell.y * 0.8));
        float face = exp(-deep / (uDune * 0.16)) * toward;
        // Wind ripples run along the slope
        float ripple = step(0.62, fract((deep + 5.0 * noise(P / 60.0)) / (uCell.y * 3.0)));
        if (crest > 0.3 || ripple > 0.5) dir = mod(floor(atan(slope) / 0.7853982 + 0.5), 4.0) + 1.0;
        return sun * (1.05 * crest + 0.62 * face * (0.30 + ripple)) + 0.07 * ripple * exp(-deep / (uDune * 0.35));
      }
      return -1.0;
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
      float sandDir = 0.0;
      float sand = uDune > 1.0 ? dunes(P, sandDir) : -1.0;
      if (uGlow > 0.01 && sand < 0.0) {
        body = sphere(uv + (heat * 0.05) * normalize(uv + 1e-4));
        // Haze over the sand: the lower the paler, which is what makes it far
        if (uDune > 1.0) body *= mix(0.36, 1.0, max(smoothstep(0.0, uDune * 0.8, P.y - uDune), smoothstep(0.17, 0.10, r)));
      }
      land *= mix(1.0, smoothstep(0.75, 1.5, r), min(uGlow, 1.0));
      float lum = land;
      if (body >= 0.0) {
        lum = max(body * uGlow, 0.04) * hush;
        dir = 0.0;
      } else {
        float halo = 0.34 * exp(-r * 6.5) * uGlow * hush * (1.0 - uUnroll.x);
        if (halo > land) { lum = halo; dir = 0.0; }
      }
      if (sand >= 0.0) { lum = max(sand * hush, land * 0.5); dir = sandDir; }

      /* A visitor's name in front of the ring: solid letters with a side
         wall, in a dark clearing. They come up from left to right. */
      float solid = 0.0;
      if (uBanner > 0.0) {
        float go = smoothstep(0.0, 0.12, uBanner * 1.35 - 0.95 * P.x / uView.x - 0.25 * seed);
        ivec2 last = textureSize(uWord, 0) - 1;
        float word = texelFetch(uWord, min(at, last), 0).r;
        float wall = 0.0, near = 0.0;
        for (int i = 1; i < 3; i++) wall = max(wall, texelFetch(uWord, clamp(at + ivec2(-i, i), ivec2(0), last), 0).r);
        for (int i = -4; i < 5; i++) for (int j = -2; j < 3; j++) near = max(near, texelFetch(uWord, clamp(at + ivec2(i, j), ivec2(0), last), 0).r);
        lum *= mix(1.0, 0.55, uBanner) * (1.0 - 0.97 * near * go);
        lum = max(lum, 0.24 * wall * go);
        float shine = exp(-pow((P.x + P.y * 0.5) / uView.x * 6.0 - mod(uTime * 1.1, 14.0), 2.0) * 3.0);
        lum = mix(lum, 0.80 + 0.35 * shine, word * go);
        // White hot while it is being set
        lum += word * go * (1.0 - go) * 2.0;
        if (max(word, wall) * go > 0.1) dir = 0.0;
        solid = word * go;
      }

      /* Construction: loose characters stream in from everywhere and
         speed up towards the ring that is being built */
      if (uSwarm.x > 0.01 && sand < 0.0 && body < 0.0) {
        float turn = atan(uv.y, uv.x) / 6.28318 + 0.5;
        for (float k = 0.0; k < 3.0; k += 1.0) {
          float lanes = 90.0 + 47.0 * k;
          float lane = floor(turn * lanes);
          float h1 = hash(vec2(lane, k + 3.0)), h2 = hash(vec2(k + 9.0, lane));
          float go = fract(h1 + uTime * (0.45 + 0.45 * h2));
          float reachR = mix(3.0, uSwarm.y, go * go);
          float off = abs(turn - (lane + 0.2 + 0.6 * h2) / lanes) * 6.28318 * r * uObject.z;
          if (off < uCell.x * 0.7 && abs(r - reachR) * uObject.z < uCell.y * (0.7 + 2.0 * go)) {
            lum = max(lum, (0.25 + 0.65 * go * hash(vec2(lane, floor(uTime * 12.0)))) * uSwarm.x * hush);
            dir = 0.0;
          }
        }
      }

      /* Where the cursor passed, characters flicker and brighten */
      float spark = max(heat * (0.10 + 0.55 * hash(gl_FragCoord.xy + floor(uTime * 14.0))), wave * 0.5);
      spark *= hush;
      if (spark > lum) { dir = 0.0; }
      lum = max(lum, spark) + 0.12 * heat * hush * step(0.0, body);

      /* Intro: cells switch on outwards from the object, a few at a time */
      float due = 0.62 * clamp(r / 3.2, 0.0, 1.0) * step(uDune, 1.0) + 0.30 * seed;
      float on = smoothstep(due, due + 0.08, uReveal);
      lum *= on;
      lum = max(lum, 0.55 * hush * on * (1.0 - smoothstep(due + 0.08, due + 0.16, uReveal)) * step(0.55, seed));

      /* Afterglow: quick to light up, slower to fade */
      float follow = lum > prev.r ? 1.0 - exp(-uDt * 26.0) : 1.0 - exp(-uDt * 9.0);
      follow = max(follow, 1.0 - hush);       // no afterglow behind text
      lum = mix(prev.r, lum, follow);
      if (land < 0.02 && body < 0.0 && sand < 0.0) dir = 0.0;
      if (solid > 0.45) dir = 5.0;            // always the heaviest letter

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
    uniform int uName;               // letters in the visitor's name, 0 = none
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
      int glyph = dir == 5 ? ${RAMP.length - 1} : dir > 0
        ? ${RAMP.length - 1} + dir
        : int(texelFetch(uInk, ivec2(int(lum * ${LUT - 1}.0 + 0.5), 0), 0).r * 255.0 + 0.5);
      // Written in a visitor's name: it runs along every row, shifted a
      // little from row to row, and brightness comes from the shade alone
      if (uName > 0 && dir == 0 && lum > 0.2) glyph = ${RAMP.length + LINES.length} + (cell.x + cell.y * 3) % uName;
      float ink = texelFetch(uAtlas, ivec2(glyph * uCellPx.x + inside.x, inside.y), 0).r;
      float shade = dir == 5 ? lum : dir > 0 ? lum * 1.25 : 0.22 + 0.78 * lum;
      result = vec4(mix(uPaper, uType, ink * shade), 1.0);
    }
  `;

  // Pass 2 during the intro: the same characters through a camera that can go
  // close enough for one of them to fill the screen. They come from bigger
  // drawings (uBig, one layer per glyph) and turn into the sharp ones at the end.
  const zoomSrc = `#version 300 es
    precision highp float;
    precision highp sampler2DArray;
    uniform sampler2D uField;
    uniform sampler2D uAtlas;
    uniform sampler2D uInk;
    uniform sampler2DArray uBig;
    uniform vec2 uCellPx;
    uniform vec2 uCells;
    uniform vec4 uView;              // the point it looks at, where that is on screen
    uniform float uZoom;
    uniform float uLod;
    uniform float uEdge;             // how far out from the name characters are lit
    uniform float uDiagonal;
    uniform ivec2 uTitle;            // first cell of the name
    uniform int uLetters[${TITLE.length}];
    uniform float uTyped;
    uniform float uCaret;
    uniform vec3 uPaper;
    uniform vec3 uType;
    out vec4 result;
    float hash(vec2 p) {
      vec3 q = fract(vec3(p.xyx) * 0.1031);
      q += dot(q, q.yzx + 33.33);
      return fract((q.x + q.y) * q.z);
    }
    void main() {
      vec2 at = (uView.xy + (gl_FragCoord.xy - uView.zw) / uZoom) / uCellPx;
      ivec2 cell = ivec2(floor(at));
      vec2 inside = fract(at);
      result = vec4(uPaper, 1.0);
      if (any(lessThan(at, vec2(0.0))) || any(greaterThanEqual(at, uCells))) return;

      // The name keeps its cells until the camera is almost back
      int nth = cell.x - uTitle.x;
      bool named = cell.y == uTitle.y && nth >= 0 && nth < ${TITLE.length};
      float mine = named ? smoothstep(1.05, 2.4, uZoom) : 0.0;
      if (cell.y == uTitle.y && nth == int(uTyped) && uCaret > 0.0) {
        vec2 box = step(vec2(0.10, 0.12), inside) * step(inside, vec2(0.90, 0.90));
        result.rgb = mix(uPaper, uType, box.x * box.y * uCaret);
        return;
      }
      vec3 color = uPaper;
      if (mine < 1.0) {
        vec4 f = texelFetch(uField, cell, 0);
        float seed = hash(vec2(cell));
        float away = length(((vec2(cell) + 0.5) * uCellPx - uView.xy) * uZoom) / uDiagonal + 0.22 * seed;
        float on = smoothstep(uEdge, uEdge - 0.10, away);
        // White hot where the light has just arrived
        float lum = min(f.r * on + 0.5 * on * (1.0 - smoothstep(uEdge - 0.30, uEdge - 0.10, away)) * step(0.4, seed) * step(0.02, f.r), 1.0);
        if (lum > 0.02) {
          int dir = int(f.g * 8.0 + 0.5);
          int glyph = dir == 5 ? ${RAMP.length - 1} : dir > 0 ? ${RAMP.length - 1} + dir
            : int(texelFetch(uInk, ivec2(int(lum * ${LUT - 1}.0 + 0.5), 0), 0).r * 255.0 + 0.5);
          float ink = textureLod(uBig, vec3(inside, float(glyph)), uLod).r;
          float sharp = texelFetch(uAtlas, ivec2(vec2(glyph, 0) * uCellPx + inside * uCellPx), 0).r;
          ink = mix(sharp, ink, smoothstep(1.0, 1.2, uZoom));
          float shade = dir == 5 ? lum : dir > 0 ? lum * 1.25 : 0.22 + 0.78 * lum;
          color = mix(uPaper, uType, ink * shade * mix(1.0, 0.62, smoothstep(2.0, 9.0, uZoom)));
        }
      }
      if (mine > 0.0 && float(nth) < uTyped) {
        color = mix(color, mix(uPaper, vec3(1.0), textureLod(uBig, vec3(inside, float(uLetters[nth])), uLod).r), mine);
      }
      result = vec4(color, 1.0);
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
      "uPointer", "uStir", "uObject", "uGlow", "uCam", "uUnroll", "uShift", "uWide", "uCore", "uBuild", "uSwarm", "uDune", "uLight", "uRing", "uQuiet", "uMargin", "uRipple", "uWord", "uBanner"]);
    glyphs = program(glyphSrc, ["uField", "uAtlas", "uInk", "uCellPx", "uName", "uPaper", "uType"]);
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
  const wordTex = texture(3);
  const buffers = [0, 1].map(() => ({ tex: texture(0), fbo: gl.createFramebuffer() }));

  // Draw every glyph at cell size, measure its ink, and build the lookup
  // from brightness to the glyph whose real coverage is closest.
  let visitor = [];               // a name from js/contact.js, one glyph per entry
  let atlasCell = [0, 0];
  function buildAtlas(cw, ch) {
    atlasCell = [cw, ch];
    const chars = [...RAMP, ...LINES, ...visitor];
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
      x.fillText(g, (i + 0.5) * cw, ch * 0.52, cw * 1.25);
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
    gl.uniform1i(field.uWord, 3);
    gl.uniform2f(field.uView, viewW, viewH);
    gl.uniform2f(field.uCell, cw / dpr, ch / dpr);
    gl.uniform1f(field.uMargin, viewW < 600 ? 28 : viewW < 1100 ? 60 : 90);
    gl.useProgram(glyphs.program);
    gl.uniform1i(glyphs.uField, 0);
    gl.uniform1i(glyphs.uAtlas, 1);
    gl.uniform1i(glyphs.uInk, 2);
    gl.uniform2i(glyphs.uCellPx, cw, ch);
    gl.uniform1i(glyphs.uName, visitor.length);
    gl.uniform3f(glyphs.uPaper, 11 / 255, 11 / 255, 14 / 255);    // --bg
    gl.uniform3f(glyphs.uType, 233 / 255, 233 / 255, 236 / 255);  // --text
  }

  /* ---------------- Scroll journey ----------------
     One pose per section. x and y are fractions of the viewport (y down),
     r is a fraction of its height. align 0 = armillary sphere, 1 = all
     rings in one plane (an orrery); pitch tips that plane to the viewer.
     cam is the camera's distance from the core in ring radii, below 1 means
     inside the rings; lens is its focal length. build 0..1 is how much of
     it stands, dune the height of the sand (share of the viewport).
     top's and finale's y, r and dune are fitted to the text by colossal().

     unroll 0..1 opens the rings into straight strands, turn shows their
     faces, logo moves the strands onto the strokes of the AK mark.

     The journey: it is built, you fly into it and read About from inside, it
     folds flat and opens into a line for the timeline, forms the AK mark
     after Contact, and is rebuilt around you as the great ring.
     strand, mark and gather are waypoints between sections, see measure(). */
  const POSES = {
    top:      { x: 0.56, y: 0.40, r: 0.60, glow: 1.35, align: 0,    pitch: 0.34, terrain: 0,    cam: 2.5,  lens: 2.5, rise: 0,     build: 1, dune: 0.38, unroll: 0, turn: 0, logo: 0 },
    about:    { x: 0.66, y: 0.50, r: 0.60, glow: 0.55, align: 0.1,  pitch: 0.30, terrain: 0.7,  cam: 0.15, lens: 2.0, rise: -0.24, build: 1, dune: 0, unroll: 0, turn: 0, logo: 0 },
    timeline: { x: 0.80, y: 0.52, r: 0.62, glow: 0.8,  align: 1,    pitch: 0.98, terrain: 0.55, cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 0, turn: 0, logo: 0 },
    strand:   { x: 0.62, y: 0.50, r: 0.66, glow: 0.95, align: 1,    pitch: 1.57, terrain: 0.55, cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 1, turn: 0.75, logo: 0 },
    projects: { x: 0.50, y: 1.30, r: 0.60, glow: 0.0,  align: 1,    pitch: 1.20, terrain: 0.6,  cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 0, turn: 0, logo: 0 },
    skills:   { x: 0.94, y: 0.34, r: 0.46, glow: 0.55, align: 0.4,  pitch: 0.60, terrain: 0.8,  cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 0, turn: 0, logo: 0 },
    contact:  { x: 0.50, y: 0.50, r: 0.44, glow: 0.2,  align: 1,    pitch: 1.57, terrain: 0.7,  cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 1, turn: 0.75, logo: 0 },
    mark:     { x: 0.50, y: 0.50, r: 0.50, glow: 1.7,  align: 1,    pitch: 1.57, terrain: 0.4,  cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 1, turn: 0, logo: 1 },
    gather:   { x: 0.50, y: 0.46, r: 0.60, glow: 1.0,  align: 0,    pitch: 0.34, terrain: 0.3,  cam: 1.1,  lens: 2.0, rise: -0.20, build: 0.6, dune: 0, unroll: 0, turn: 0, logo: 0 },
    finale:   { x: 0.50, y: 0.46, r: 0.60, glow: 1.45, align: 0,    pitch: 0.34, terrain: 0,    cam: 2.3,  lens: 2.3, rise: 0,     build: 1, dune: 0.2, unroll: 0, turn: 0, logo: 0 },
  };
  // The great ring rises out of the dunes like an arch: its top touches the
  // top of the screen, its lower half is buried. On tall screens the sides
  // run off the edges. The horizon sits just above the text, so the text
  // always stands on dark sand, on every screen shape.
  const closing = document.getElementById("ring-form") || finale?.querySelector("p");
  const colossal = (skyline) => {
    const r = Math.min(skyline * 0.90, viewW * 0.68);
    const y = Math.max(skyline * 0.90, skyline - r * 0.55);
    return { y: Math.min(y, skyline - r * 0.10) / viewH, r: r / viewH, dune: 1 - skyline / viewH };
  };
  function heroPose() {
    // Layout offsets, not client rects: the text is still sliding in when
    // this first runs, and transforms would throw the numbers off
    const top = (el) => (el ? el.offsetTop + top(el.offsetParent) : 0);
    return colossal(top(hero.querySelector(".hero__kicker")) - viewH * 0.05);
  }
  // Closing scene inside the footer: the same, over the footer's text
  function finalePose() {
    const text = closing.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
    return { ...POSES.finale, ...colossal(text - viewH * 0.10) };
  }

  let keys = [];                  // [{ at: scrollY, pose }]
  let quiet = [];                 // text areas in page coordinates
  let maxScroll = 0;
  let hosted = null;              // the one pose of a canvas that doesn't roam
  function measure() {
    const y = roams ? window.scrollY : -canvas.getBoundingClientRect().top;
    Object.assign(POSES.top, heroPose());
    if (roams) {
      // The footer's text ends up at the bottom of the last screen
      const text = closing.getBoundingClientRect().top;
      Object.assign(POSES.finale, colossal(viewH - (finale.getBoundingClientRect().bottom - text) - viewH * 0.10));
    }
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
      if (id === "finale") {      // no holding: it builds until the last pixel
        const from = keys[keys.length - 1].at;
        // In screens of scrolling: the mark forms, stays for more than one
        // screen, then becomes the ring (.footer's padding makes the room)
        const at = (screens) => from + viewH * screens;
        keys.push({ at: at(0.85), pose: POSES.mark }, { at: at(2.05), pose: POSES.mark },
          { at: at(2.65), pose: POSES.gather }, { at: maxScroll - 40, pose });
        return;
      }
      // The timeline opens the rings while you read down it
      keys.push({ at: start, pose }, { at: Math.max(end, start + 1), pose: id === "timeline" ? POSES.strand : pose });
    });
    quiet = [...document.querySelectorAll("[data-quiet]")].map((el) => {
      const r = el.getBoundingClientRect();
      return { x0: r.left, x1: r.right, y0: r.top + y, y1: r.bottom + y };
    });
    drawWord();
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
  const RADII = [1.00, 0.79, 0.585, 0.385];     // same as RADIUS in the shader
  const WIDTHS = [0.105, 0.072, 0.055, 0.042];
  const spun = TILT.map((_, i) => i * 1.9);     // each ring's own rotation
  const shiftData = new Float32Array(3 * RINGS);
  const wideData = new Float32Array(RINGS);
  let drift = 0;

  // The AK mark, in the coordinates of its 64x64 SVG in the nav: one stroke
  // per ring, from -> to. The core stretches into the A's crossbar.
  const MARK = 1.5 / 36;                        // SVG units to ring radii
  const STROKES = [
    [31, 54, 31, 10], [13.2, 54, 32.8, 10], [38.2, 27.8, 51, 54], [31, 37, 52.1, 10],
  ].map(([x0, y0, x1, y1], i) => {
    const length = Math.hypot(x1 - x0, y1 - y0) * MARK;
    const dx = (x1 - x0) * MARK / length, dy = (y0 - y1) * MARK / length;
    return {
      // Columns: band normal to the viewer, band width across, length along
      m: [0, dy, dx, 0, -dx, dy, 1, 0, 0],
      shift: [((x0 + x1) / 2 - 32) * MARK, (32 - (y0 + y1) / 2) * MARK, -RADII[i]],
      build: length / (2 * Math.PI * RADII[i]),
    };
  });
  // Between two rotations: blend, then square the axes up again
  function blend(a, b, k) {
    const m = a.map((v, i) => v + (b[i] - v) * k);
    const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((n) => n / l); };
    const z = unit([m[2], m[5], m[8]]);
    const dot = m[0] * z[0] + m[3] * z[1] + m[6] * z[2];
    const x = unit([m[0] - dot * z[0], m[3] - dot * z[1], m[6] - dot * z[2]]);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  }

  function orient(t, dt, pose, leanX, leanY) {
    // Strands glide along themselves instead of spinning
    drift = (drift + dt * 0.12 * pose.unroll) % (2 * Math.PI);
    const settle = 1 - Math.exp(-dt * 9 * pose.unroll);
    const whole = mul(mul(ry(pose.turn), rx(pose.pitch + leanY)), mul(ry(leanX + 0.30 * Math.sin(t * 0.13) * (1 - pose.align)), rz(0.18 * (1 - pose.align))));
    TILT.forEach((r, i) => {
      const loose = 1 - pose.align;
      spun[i] += dt * r.spin * (1 - pose.unroll);
      spun[i] += (Math.round(spun[i] / (2 * Math.PI)) * 2 * Math.PI - spun[i]) * settle;
      let m = mul(whole, mul(rx((r.x + Math.sin(t * r.pace + i) * r.swing) * loose),
        mul(rz((r.z + Math.cos(t * r.pace * 0.8 + i * 2) * r.swing) * loose), ry(spun[i]))));
      if (pose.logo > 0) m = blend(m, STROKES[i].m, pose.logo);
      for (let k = 0; k < 3; k++) shiftData[i * 3 + k] = STROKES[i].shift[k] * pose.logo;
      wideData[i] = WIDTHS[i] + (2.75 * MARK - WIDTHS[i]) * pose.logo;
      // GLSL wants columns, and we want world -> ring (the transpose), so
      // the row-major local -> world matrix goes up exactly as it is.
      ringData.set(m, i * 9);
    });
  }

  /* ---------------- Input ---------------- */
  const pointer = { x: -9999, y: -9999, lastX: -9999, lastY: -9999, stir: 0, leanX: 0, leanY: 0, seen: false };
  const ripples = Array.from({ length: RIPPLES }, () => ({ x: 0, y: 0, at: -99 }));
  let nextRipple = 0;

  /* ---------------- A name in the sky ---------------- */
  let word = "", banner = 0;      // the text, and how much of it stands
  function drawWord() {
    if (!word) return;
    const skyline = (1 - (roams ? POSES.finale : hosted).dune) * viewH;
    const c = document.createElement("canvas");
    c.width = cols;
    c.height = rows;
    const x = c.getContext("2d");
    x.fillStyle = "#000";
    x.fillRect(0, 0, cols, rows);
    x.setTransform(cols / viewW, 0, 0, rows / viewH, 0, 0);
    // One line, or one word per line, whichever gets bigger letters
    const font = (size) => { x.font = `700 ${size}px "Space Grotesk", sans-serif`; };
    font(100);
    const fit = (lines) => Math.min(viewW * 0.86 / Math.max(...lines.map((l) => x.measureText(l).width)) * 100,
      skyline * 0.58 / (lines.length * 0.86));
    // A hair space between the letters keeps them apart at this resolution
    const airy = (l) => [...l].join("\u200a");
    const lines = [[airy(word)], word.split(" ").map(airy)].sort((a, b) => fit(b) - fit(a))[0];
    const size = fit(lines);
    font(size);
    x.fillStyle = "#fff";
    x.textAlign = "center";
    x.textBaseline = "alphabetic";
    lines.forEach((l, i) => x.fillText(l, viewW / 2, skyline * 0.55 + size * (0.35 + (i - (lines.length - 1) / 2) * 0.86)));
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, wordTex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  }
  let awakeUntil = 0;             // full frame rate until then, 30 fps after

  /* ---------------- The intro ---------------- */
  let intro = null;               // { clock, back 0..1, x, y, zoom, ... } while it runs
  let outward = false;            // the ring is built from the name outwards
  const root = document.documentElement;
  // Where the name goes. Also called again if the page is laid out anew (late
  // fonts, a turned phone) while the name is still being typed.
  function aimIntro() {
    const [cw, ch] = atlasCell;
    // Turn the great ring so that the spot where its construction begins
    // faces the visitor, high above the sand
    const pose = poseAt(0), radius = pose.r * viewH;
    const wide = TITLE.length / 2 * viewW / cols;
    let best = { score: -9, a: 0, sx: viewW / 2, sy: viewH * 0.3 };
    for (let a = 0; a < 2 * Math.PI; a += 0.05) {
      spun[0] = a;
      orient(0, 0, pose, 0, 0);
      const [px, py, pz] = [ringData[0], ringData[3], ringData[6]];
      const depth = pose.lens / (pose.cam - pz);
      const sx = pose.x * viewW + px * depth * radius, sy = pose.y * viewH - (py - pose.rise) * depth * radius;
      if (sx < wide * 1.6 || sx > viewW - wide * 1.6 || sy < viewH * 0.08 || sy > viewH * (1 - pose.dune) - viewH * 0.12) continue;
      const score = pz + 0.5 * py;
      if (score > best.score) best = { score, a, sx, sy };
    }
    spun[0] = best.a;
    const cx = Math.round(best.sx / viewW * canvas.width / cw - TITLE.length / 2);
    const cy = Math.floor((1 - best.sy / viewH) * canvas.height / ch);
    Object.assign(intro, {
      cell: [cx, cy],
      at: [(cx + TITLE.length / 2) * cw, (cy + 0.5) * ch],
      close: (viewW < 700 ? 0.80 : 0.70) * canvas.width / (TITLE.length * cw),
      size: [cw, ch],
    });
  }
  // The page was laid out anew. Once the camera moves there is no way back to
  // aim again, so then the page simply shows.
  function refitIntro() {
    if (!intro) return;
    if (intro.back) endIntro();
    else aimIntro();
  }
  function startIntro() {
    const lens = program(zoomSrc, ["uField", "uAtlas", "uInk", "uBig", "uCellPx", "uCells", "uView", "uZoom", "uLod", "uEdge",
      "uDiagonal", "uTitle", "uLetters", "uTyped", "uCaret", "uPaper", "uType"]);
    const [cw, ch] = atlasCell;

    // Every glyph once more, big. Same drawing as buildAtlas.
    const H = 320, W = Math.round(H * cw / ch), chars = [...RAMP, ...LINES];
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const x = c.getContext("2d", { willReadFrequently: true });
    x.textAlign = "center";
    x.textBaseline = "middle";
    x.font = `600 ${Math.round(H * 0.86)}px Consolas, ui-monospace, "SF Mono", Menlo, monospace`;
    const big = gl.createTexture();
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, big);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 7, gl.RGBA8, W, H, chars.length);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    chars.forEach((g, i) => {
      x.fillStyle = "#000";
      x.fillRect(0, 0, W, H);
      x.fillStyle = "#fff";
      x.fillText(g, W / 2, H * 0.52, W * 1.25);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, W, H, 1, gl.RGBA, gl.UNSIGNED_BYTE, c);
    });
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach((k) => gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, gl.CLAMP_TO_EDGE));

    intro = { lens, clock: 0, back: 0, pace: 1, big: W };
    aimIntro();
    outward = true;
    root.classList.add("intro-runs");
    gl.useProgram(lens.program);
    gl.uniform1i(lens.uField, 0);
    gl.uniform1i(lens.uAtlas, 1);
    gl.uniform1i(lens.uInk, 2);
    gl.uniform1i(lens.uBig, 4);
    gl.uniform1iv(lens.uLetters, [...TITLE].map((l) => Math.max(RAMP.indexOf(l), 0)));
    gl.uniform3f(lens.uPaper, 11 / 255, 11 / 255, 14 / 255);
    gl.uniform3f(lens.uType, 233 / 255, 233 / 255, 236 / 255);
    gl.activeTexture(gl.TEXTURE0);
    // Whatever happens to the animation, the page must not stay covered. A tab
    // opened in the background waits until someone looks at it.
    const watch = () => setTimeout(() => {
      if (!intro) return;
      if (document.hidden) document.addEventListener("visibilitychange", watch, { once: true });
      else endIntro();
    }, 5000);
    watch();
    // Anything the visitor does means: get on with it
    ["pointerdown", "keydown", "wheel", "touchmove", "scroll"].forEach((type) =>
      window.addEventListener(type, () => { if (intro) intro.pace = 5; }, { once: true, passive: true }));
  }
  // Text and nav come in while the camera is still settling
  function uncover() {
    if (!root.classList.contains("intro")) return;
    if (intro) root.classList.add("intro-done");
    root.classList.remove("intro", "intro-runs");
  }
  function endIntro() {
    uncover();
    if (!intro) return;
    gl.deleteProgram(intro.lens.program);
    gl.activeTexture(gl.TEXTURE4);
    gl.deleteTexture(gl.getParameter(gl.TEXTURE_BINDING_2D_ARRAY));
    gl.activeTexture(gl.TEXTURE0);
    intro = null;
  }
  function lookThrough() {
    const { lens, clock, back, size: [cw, ch], at, close, big, cell } = intro;
    // Even speed on a zoom is even in the logarithm: slow off, slow in
    const k = 1 - (back < 0.5 ? 4 * back ** 3 : 1 - (-2 * back + 2) ** 3 / 2);
    const typed = Math.min(clock / TYPING, 1);
    const zoom = Math.exp(Math.log(close) * k) * (1 + 0.07 * (1 - smooth(typed)) * k);
    const mid = [canvas.width / 2, canvas.height * 0.5];
    gl.useProgram(lens.program);
    gl.uniform2f(lens.uCellPx, cw, ch);
    gl.uniform2f(lens.uCells, cols, rows);
    gl.uniform2i(lens.uTitle, ...cell);
    gl.uniform4f(lens.uView, ...at, at[0] + (mid[0] - at[0]) * k, at[1] + (mid[1] - at[1]) * k);
    gl.uniform1f(lens.uZoom, zoom);
    gl.uniform1f(lens.uLod, Math.max(0, Math.log2(big / (cw * zoom))));
    gl.uniform1f(lens.uEdge, 1.9 * smooth(back * 1.15) - 0.02);
    gl.uniform1f(lens.uDiagonal, Math.hypot(canvas.width, canvas.height));
    gl.uniform1f(lens.uTyped, Math.floor(typed * TITLE.length + 0.001));
    gl.uniform1f(lens.uCaret, back > 0 ? 0 : 1);
  }

  /* ---------------- Frame ---------------- */
  let time = 0, reveal = 0, front = 0;
  let current = null;
  let buildClock = 0;             // 0..1 over CONSTRUCTION seconds after loading
  const buildData = new Float32Array(RINGS);
  const quietData = new Float32Array(4 * QUIET);
  const rippleData = new Float32Array(3 * RIPPLES);

  function render(dt) {
    const y = roams ? window.scrollY : 0;
    time += dt;
    const want = poseAt(y);
    if (!current) current = { ...want };
    const ease = 1 - Math.exp(-dt / 0.28);
    for (const k in want) current[k] += (want[k] - current[k]) * ease;

    // Phones have no scroll journey, so there the mark opens the closing
    // scene and turns into the ring by itself
    if (!roams && host === finale && !rebuilt) {
      const k = 1 - smooth(Math.min(Math.max((buildClock - 0.45) / 0.30, 0), 1));
      current.logo = current.unroll = k;
      current.dune = want.dune * (1 - k);
      current.y = want.y + (0.42 - want.y) * k;
      current.r = want.r + (Math.min(0.42 * viewW / viewH, 0.4) - want.r) * k;
    }

    // Inner rings first, the great one last, each overlapping the next. After
    // the intro the other way round: the great one grows out of the name.
    const built = Math.min(current.build, buildClock);
    for (let i = 0; i < RINGS; i++) {
      const t = Math.min(Math.max(built * 1.9 - (outward ? i : RINGS - 1 - i) * 0.3, 0), 1);
      buildData[i] = t >= 1 ? 1 : smooth(t);
      buildData[i] += (STROKES[i].build * (roams ? 1 : Math.min(buildClock * 8, 1)) - buildData[i]) * current.logo;
    }
    const swarm = Math.min(1, built * 8, (1 - built) * 5) * Math.min(current.glow, 1) * (1 - current.logo);
    const radius = current.r * viewH;
    const cx = current.x * viewW;
    const cy = (1 - current.y) * viewH;

    const px = pointer.seen ? (pointer.x - cx) / viewW : 0;
    const py = pointer.seen ? (viewH - pointer.y - cy) / viewH : 0;
    const lean = 1 - Math.exp(-dt / 0.35);
    pointer.leanX += (px * 0.35 - pointer.leanX) * lean;
    pointer.leanY += (-py * 0.2 - pointer.leanY) * lean;
    orient(time, intro ? dt * smooth(intro.back) : dt, current, pointer.leanX, pointer.leanY);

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
    // The name only stands in the closing scene, once the mark is gone
    const there = word && current.logo < 0.05 && (roams ? y > maxScroll - viewH * 0.4 : host === finale);
    banner = Math.min(Math.max(banner + (there ? dt / 1.6 : -dt / 0.4), 0), 1);
    gl.uniform1f(field.uBanner, banner);
    gl.uniform1f(field.uScroll, y);
    gl.uniform1f(field.uTerrain, current.terrain);
    gl.uniform4f(field.uPointer, pointer.lastX, viewH - pointer.lastY, pointer.x, viewH - pointer.y);
    gl.uniform1f(field.uStir, pointer.stir);
    gl.uniform3f(field.uObject, cx, cy, radius);
    gl.uniform1f(field.uGlow, current.glow);
    gl.uniform3f(field.uCam, current.cam, current.lens, current.rise);
    gl.uniform4fv(field.uBuild, buildData);
    gl.uniform3f(field.uUnroll, current.unroll, drift, current.logo);
    gl.uniform3fv(field.uShift, shiftData);
    gl.uniform4fv(field.uWide, wideData);
    const bar = current.logo * MARK;            // the crossbar, x 20.8 to 31 at y 37
    gl.uniform4f(field.uCore, -11.2 * bar, -1 * bar, -5 * bar,
      0.095 * (1 - current.unroll) + 2.6 * MARK * current.logo);
    gl.uniform2f(field.uSwarm, swarm, 0.3 + 0.7 * built);
    gl.uniform1f(field.uDune, Math.max(0, current.dune * viewH));
    gl.uniform3f(field.uLight, lx / ll, ly / ll, lz / ll);
    gl.uniformMatrix3fv(field.uRing, false, ringData);
    gl.uniform4fv(field.uQuiet, quietData);
    gl.uniform3fv(field.uRipple, rippleData);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindTexture(gl.TEXTURE_2D, back.tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (intro) lookThrough();
    else gl.useProgram(glyphs.program);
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

  /* ---------------- Reduced motion, no graphics chip: one still frame ---------------- */
  if (!live) {
    const still = () => {
      if (!fits()) resize();
      measure();
      reveal = 2;
      buildClock = 1;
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
    resizeTimer = setTimeout(() => { resize(); measure(); current = null; refitIntro(); }, 80);
  });
  // Accordions, late fonts and images all move the sections
  new ResizeObserver(() => {
    const refit = !roams && !fits();
    if (refit) resize();
    measure();
    if (refit) { current = null; refitIntro(); }
  }).observe(document.body);

  if (root.classList.contains("intro")) {
    try {
      // Later than that the CSS has given up waiting and shows the page
      if (window.scrollY < 10 && performance.now() < 2400) startIntro();
    } catch (err) { console.warn("intro skipped:", err); }
    if (!intro) endIntro();
  }

  let last = performance.now();
  let born = last;
  awakeUntil = born + CONSTRUCTION * 1000 + 2500;
  let slow = 0, counted = 0;
  let onScreen = true;
  let rebuilt = false;            // built again from a visitor's name: skip the mark
  let arrived = 0;                // when the footer came to fill most of the screen

  function frame(now) {
    raf = requestAnimationFrame(frame);
    // The game dialog covers the page, or the letter is flying (js/flight.js):
    // leave the GPU to them
    if (!onScreen || document.body.matches(".game-open, .letter-flies")) { last = now; return; }

    // About 60 fps is plenty here, and 30 once nothing is happening. The
    // limits sit well under 16.7 and 33.3 ms, so jitter never drops a frame.
    const gap = now - last;
    const awake = (roams && now < awakeUntil) || !!intro;
    const budget = awake ? 12 : 28;
    if (gap < budget) return;
    last = now;

    // Mostly dropped frames for 120 in a row: draw at a lower resolution.
    // Gaps over 250 ms are a throttled window, not a slow GPU.
    if ((awake || !roams) && now - born > 3000 && gap < 250) {
      counted++;
      if (gap > budget * 2) slow++;
      if (counted >= 120) {
        if (slow > 60 && maxDpr > 1) { maxDpr = maxDpr > 1.5 ? 1.5 : 1; resize(); }
        slow = counted = 0;
      }
    }

    if (intro) {
      intro.clock += Math.min(gap / 1000, 0.05) * intro.pace;
      const since = Math.max(intro.clock - TYPING - HOLD, 0);
      intro.back = Math.min(since / PULL, 1);
      // The field itself is lit from the start, the construction follows the camera
      born = now - Math.max(INTRO, since * 0.82) * 1000;
      if (!since) born = now - INTRO * 1000;
      buildClock = 0;
      awakeUntil = now + 3500;
      if (intro.back > 0.72) uncover();
      if (intro.back === 1) endIntro();
    }

    // On phones the mark waits until the footer fills most of the screen,
    // then stays for two more seconds
    if (host === finale && (!arrived || now - arrived < 2000)) born = Math.max(born, now - CONSTRUCTION * 290);
    reveal = Math.min((now - born) / 1000 / INTRO, 1) * 1.1;
    if (buildClock < 1) {
      buildClock = Math.min((now - born) / 1000 / CONSTRUCTION, 1);
      // Closed: the shock runs out over the sand
      if (buildClock === 1 && current) ripples[0] = { x: current.x * viewW, y: current.y * viewH, at: time };
    }
    render(Math.min(gap / 1000, 0.05));
  }
  raf = requestAnimationFrame(frame);

  // A visitor's name (js/contact.js): the whole field is written in it
  window.addEventListener("ring:name", ({ detail }) => {
    const letters = [...detail.name.normalize("NFC").toUpperCase()]
      .filter((c) => /[\p{L}\p{N} '-]/u.test(c)).join("").trim().replace(/\s+/g, " ");
    visitor = letters ? [...letters].slice(0, NAME_MAX - 1).concat(" ") : [];
    gl.useProgram(glyphs.program);
    gl.uniform1i(glyphs.uName, visitor.length);
    buildAtlas(...atlasCell);
    awakeUntil = performance.now() + 2500;
    if (detail.build || detail.show || !letters) { word = visitor.join("").trim(); drawWord(); }
    if (!detail.build) return;
    banner = 0;
    rebuilt = true;
    buildClock = 0;
    born = performance.now() - INTRO * 1000;    // the backdrop itself stays lit
    awakeUntil = born + CONSTRUCTION * 1000 + 2500;
  });

  // Phones and tablets: one canvas, two scenes. It moves into whichever of
  // them is on screen, builds up again there, and stops in between.
  if (!roams) {
    const scenes = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        e.target.inView = e.isIntersecting;
        if (e.target !== finale) return;
        if (e.intersectionRect.height <= window.innerHeight * 0.6) arrived = 0;
        else arrived = arrived || performance.now();
      });
      const next = [hero, finale].find((el) => el.inView);
      onScreen = !!next;
      cancelAnimationFrame(raf);
      if (next !== hero) endIntro();
      if (!next) return;
      if (next !== host) {
        host = next;
        host.prepend(canvas);
        resize();
        measure();
        current = null;
        pointer.seen = false;
        rebuilt = false;
        born = performance.now();
        reveal = buildClock = 0;
      }
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }, { threshold: Array.from({ length: 21 }, (_, i) => i / 20) });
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

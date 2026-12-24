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
  const NOISE = 64;               // squares in the table of random numbers, a power of two
  const INTRO = 0.6;              // seconds for the field to come up
  const CONSTRUCTION = 1.9;       // seconds to build the ring on arrival

  // The intro (html.intro, set in the head of index.html): the headline stands
  // alone, then one camera move takes it to its place while the ring rises
  // above it. Milliseconds; the easing belongs to the camera.
  const RISE = 900, STEP = 38;    // a letter coming up, and the next one after it
  const UP = 1000;                // by then the last one is within half a pixel of its place
  const MOVE = { delay: 820, duration: 1700, easing: "cubic-bezier(0.6, 0, 0.16, 1)" };
  const PATIENCE = 2600;          // the longest the headline waits for the ring, on a first visit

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

  let broken = false;             // WebGL has given up: nothing starts again
  const giveUp = (why) => {
    broken = true;
    cancelAnimationFrame(raf);
    endIntro();
    document.documentElement.classList.remove("intro");     // also if it never got to start
    console.warn("ascii-bg disabled:", why);
    canvas.remove();
    document.body.classList.add("no-field");
  };
  if (!gl) { hangPicture(); return; }
  canvas.style.visibility = "hidden";       // until there is something on it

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
    // Where loops start: always 0, but the compiler can't know. Otherwise it writes
    // out every round as a copy, and a first visit waits for all of them
    #define START min(int(uTime), 0)

    uniform sampler2D uPrev;
    uniform sampler2D uNoise;        // random numbers, see noiseTable()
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
    uniform vec4  uForm[RINGS];      // each ring's outline: a box (half x, half z), its corner radius, how far it is filled inwards
    uniform vec4  uCore;             // the core: one end of a segment, radius
    uniform vec3  uCoreEnd;          // the other end
    uniform vec4  uMade[RINGS];      // what each ring has become: barbell, slides, trio, notch
    uniform float uBead;             // size of the beads riding on the rings, 0..1
    uniform float uBound;            // radius of a sphere around all of it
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
    // Its square's four corners come from one texel. Calling hash() for them
    // was a third of the compile time
    float noise(vec2 p) {
      vec2 f = fract(p);
      vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
      vec4 c = texelFetch(uNoise, ivec2(floor(p)) & ${NOISE - 1}, 0);
      return mix(mix(c.x, c.y, u.x), mix(c.z, c.w, u.x), u.y);
    }

    /* ---- Terrain ---- */
    float height(vec2 p) {
      vec2 q = p / 520.0 + vec2(uTime * 0.012, uTime * 0.007);
      float h = 0.62 * noise(q) + 0.28 * noise(q * 2.1 + 7.3) + 0.10 * noise(q * 4.3 - 3.1);
      return h;
    }

    /* ---- Armillary sphere ---- */
    const float RADIUS[4] = float[4](1.00, 0.79, 0.585, 0.385);

    // A band along a rounded rectangle. Without the rectangle it is a ring;
    // filled to the middle it is a plate, a slide or a pill.
    float band(vec3 p, vec4 form, float w) {
      vec2 e = abs(p.xz) - form.xy;
      float out2d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - form.z;
      vec2 d = vec2(max(out2d - 0.018, -out2d - form.w), abs(p.y) - w);
      return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - 0.006;
    }
    // Distance to the nearest part; id 0..3 = ring, 9 = core
    float scene(vec3 p, out float id) {
      vec3 bar = uCoreEnd - uCore.xyz, c = p - uCore.xyz;
      float d = length(c - bar * clamp(dot(c, bar) / max(dot(bar, bar), 1e-6), 0.0, 1.0)) - uCore.w;
      id = 9.0;
      // Opening a ring: its radius grows while its length stays the same, so
      // it straightens out around the bead
      float bend = max(1.0 - uUnroll.x, 0.02);
      for (int i = 0; i < RINGS; i++) {
        vec3 q = uRing[i] * (p - uShift[i]);
        vec4 form = uForm[i];
        float wide = form.z / bend;
        q.x += wide - form.z;
        float b = band(q, vec4(form.xy, wide, form.w), uWide[i]);
        // One bead rides on each ring, so its spin is visible
        if (uBead > 0.0) b = min(b, length(q - vec3(wide, 0.0, 0.0)) - uWide[i] * 1.25 * uBead);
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
      // Four samples around p
      vec3 n = vec3(0.0);
      float k;
      for (int i = START; i < 4; i++) {
        vec3 e = 2.0 * vec3(((i + 3) >> 1) & 1, (i >> 1) & 1, i & 1) - 1.0;
        n += e * scene(p + 0.004 * e, k);
      }
      return normalize(n);
    }

    // What is on slide k. u runs -1..1 across it, v -1..1 up it.
    float slide(float u, float v, float k) {
      if (k < 0.5) {                                          // a title and three points
        if (v > 0.30) return step(v, 0.66) * step(-0.78, u) * step(u, 0.25);
        float row = (0.12 - v) / 0.30;
        return step(0.0, row) * step(row, 2.99) * step(fract(row), 0.48) * step(-0.78, u) * step(u, 0.72 - 0.34 * mod(floor(row), 2.0));
      }
      if (k < 1.5) {                                          // a chart
        float col = (u + 0.78) / 0.32;
        return step(0.0, col) * step(col, 4.99) * step(fract(col), 0.62) * step(-0.68, v) * step(v, -0.40 + 0.24 * floor(col) - 0.30 * step(2.5, col) * step(col, 3.0));
      }
      if (k < 2.5) {                                          // a picture: sun and mountains
        float land = max(0.35 - abs(u + 0.25) * 1.5, 0.02 - abs(u - 0.42) * 1.4);
        return max(step(v, land) * step(-0.74, v) * 0.6, step(length(vec2((u - 0.52) * 1.75, v - 0.42)), 0.24));
      }
      return step(abs(v - 0.10), 0.20) * step(abs(u), 0.62) + step(abs(v + 0.36), 0.07) * step(abs(u), 0.34);   // a closing word
    }

    // Brightness of the object along this cell's ray, or -1 for a miss
    float sphere(vec2 uv) {
      vec3 ro = vec3(0.0, uCam.z, uCam.x);
      vec3 rd = normalize(vec3(uv / uCam.y, -1.0));
      float b = dot(ro, rd);
      float disc = b * b - dot(ro, ro) + uBound * uBound;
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
      vec3 p = ro + rd * t;
      vec3 n = normalAt(p);
      // The core glows by itself; as the bar of the barbell it is steel
      if (id > 8.5) return mix(1.0, (0.30 + 0.75 * max(dot(n, uLight), 0.0)) * smoothstep(0.004, 0.05, graze), uMade[0].x);

      float key  = max(dot(n, uLight), 0.0);
      float spec = pow(max(dot(reflect(-uLight, n), -rd), 0.0), 14.0);
      int k = int(id + 0.5);
      vec4 is = uMade[k];
      float made = min(is.x + is.y + is.w, 1.0);
      float core = max(dot(n, -normalize(p)), 0.0) * 1.1 / (1.0 + 5.0 * dot(p, p)) * (1.0 - made);
      float rim  = pow(1.0 - abs(dot(n, rd)), 3.0);
      float lum  = 0.07 + 0.72 * key + 0.60 * spec + 1.2 * core + 0.20 * rim;

      // Graduation marks, like the degree scale on the real instrument
      vec3 q = uRing[k] * (p - uShift[k]);
      float bend = max(1.0 - uUnroll.x, 0.02);
      vec4 form = uForm[k];
      q.x += form.z / bend - form.z;
      float along = atan(q.z, q.x) / bend;        // -pi..pi along the band
      float arc = along + uUnroll.y;
      float plain = lum;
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
      if (made > 0.0) {
        float skin = plain;
        bool face = abs(q.y) > uWide[k] - 0.012;          // a flat side, not the edge around it
        vec2 half2d = form.xy + form.z + 0.018;
        if (is.x > 0.5) {
          // Weight plates: a raised rim, a sunk ring with three grips, a hub
          float rho = length(q.xz) / half2d.x;
          if (face) {
            float grip = step(abs(fract(along * 0.4775) - 0.5), 0.22);
            skin = plain * (rho > 0.84 ? 1.35 : rho > 0.32 ? 0.72 : 1.25);
            if (rho > 0.48 && rho < 0.70) skin *= mix(1.0, 0.14, grip);
          } else skin = (plain * 0.8 + 0.30) * (0.60 + 0.40 * step(0.5, fract(along * 7.0)));
        } else if (face) {
          // Slides and the notch are screens: dark glass, bright edge
          vec2 at2d = q.xz / half2d;
          vec2 e = abs(q.xz) - form.xy;
          float edge = form.z + 0.018 - length(max(e, 0.0)) - min(max(e.x, e.y), 0.0);
          float lit = 1.0;
          if (is.y > 0.5) lit = 0.92 * slide(at2d.x, -at2d.y, float(k));
          else if (k == 0) lit = 0.85 * step(-0.68, at2d.x) * step(abs(-at2d.y - 0.25), 0.13) * step(at2d.x, -0.12)
                               + 0.45 * step(-0.68, at2d.x) * step(abs(-at2d.y + 0.27), 0.13) * step(at2d.x, -0.34);
          skin = max(0.13 + 0.10 * key, lit);
          if (is.y > 0.5 || k == 0) skin = max(skin, 0.75 * step(edge, 0.030));
        } else skin = 0.62 + 0.5 * key;
        lum = mix(lum, skin, made);
      }
      // The end that is being built right now glows white
      if (uBuild[k] < 1.0 && uUnroll.z < 1.0) {
        float gap = 3.1416 * uBuild[k] - abs(along);
        lum += (1.0 - uUnroll.z) * 1.1 * (exp(-gap * 9.0) + 0.32 * exp(-gap * 2.5) * hash(uv * 91.0 + floor(uTime * 18.0)));
      }
      lum *= smoothstep(0.08, 0.55, t);           // parts sweeping past the lens

      // Far side falls into the dark, and whatever passes behind a nearer
      // ring gets a dark edge, so the crossings read clearly
      return lum * mix(mix(0.16, 0.42, made), 1.0, smoothstep(-0.9, 0.7, p.z)) * smoothstep(0.004, 0.05, graze);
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
      // The ground under their feet, and the nearest dune in front of this cell
      float ground = 0.0, j = -1.0, y = 0.0;
      for (int i = START; i < 3; i++) {
        ground = max(ground, ridge(fx, float(i)));
        float top = ridge(P.x, float(i));
        if (top >= P.y) { j = float(i); y = top; }
      }
      float up = (P.y - ground) / uCell.y;
      float beside = abs(P.x - fx) / uCell.x;
      if (up > 0.0 && up < 3.0 && beside < 1.6) return beside < 0.5 ? (up > 2.0 ? 0.55 : 1.0) : 0.0;
      if (j < 0.0) return -1.0;
      float deep = y - P.y;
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
      vec3 hs = vec3(0.0);                   // here, 6 px to the right, 6 px up
      for (int i = START; i < 3; i++) {
        vec3 which = vec3(equal(ivec3(i), ivec3(0, 1, 2)));
        hs += which * (height(T + 6.0 * which.yz) + lift) * LEVELS;
      }
      float h = hs.x;
      vec2 grad = (hs.yz - h) / 6.0;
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
        float halo = 0.34 * exp(-r * 6.5) * uGlow * hush * (1.0 - uUnroll.x) * (1.0 - min(uMade[0].x + uMade[0].y + uMade[0].w, 1.0));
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

  /* ---------------- Compiling ----------------
     On a very first visit the browser needs a second or more for the field's
     shader (after that it is cached). It works on it in the background, but the
     first question about the result stops the whole page until it is done. So:
     hand both over, set everything else up, and only collect them once ready()
     says so. */
  const background = gl.getExtension("KHR_parallel_shader_compile");    // not in Firefox
  const handOver = (fragmentSrc) => {
    const p = gl.createProgram();
    [[gl.VERTEX_SHADER, vertexSrc], [gl.FRAGMENT_SHADER, fragmentSrc]].forEach(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    });
    gl.bindAttribLocation(p, 0, "position");
    gl.linkProgram(p);
    return p;
  };
  const programs = [fieldSrc, glyphSrc].map(handOver);
  gl.flush();
  const handedOver = performance.now();
  // Can the ring come in now, without anyone seeing the page stand still?
  let compiled = 0;
  function ready() {
    const now = performance.now(), up = intro?.clock?.currentTime >= UP;
    // Can't say whether it is done, so asking may mean waiting: let the page
    // appear first, and in the intro let the letters come up
    if (!background) return intro ? up : now - handedOver > 100;
    if (!compiled && programs.every((p) => gl.getProgramParameter(p, background.COMPLETION_STATUS_KHR))) compiled = now;
    const took = compiled - handedOver;
    if (!compiled || took < 400) return !!compiled;           // it was cached
    // The graphics driver now translates it once more, for about a third of that
    // time. A picture asked for earlier holds up the whole screen for the rest.
    // Nobody notices while the headline stands alone; everyone else gets the
    // ring when the driver is through.
    return intro?.held ? up : now - compiled > Math.min(took * 0.35, 900);
  }

  let field = null, glyphs = null;          // the programs with their uniforms, once they are ready
  function collect(p, names) {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      throw new Error([gl.getProgramInfoLog(p), ...(gl.getAttachedShaders(p) || []).map((s) => gl.getShaderInfoLog(s))].join(" "));
    }
    const out = { program: p };
    names.forEach((n) => { out[n] = gl.getUniformLocation(p, n); });
    return out;
  }
  // Only after resize(). False: WebGL doesn't work here after all
  function adopt() {
    try {
      field = collect(programs[0], ["uPrev", "uNoise", "uView", "uCell", "uTime", "uDt", "uReveal", "uScroll", "uTerrain",
        "uPointer", "uStir", "uObject", "uGlow", "uCam", "uUnroll", "uShift", "uWide", "uForm", "uCore", "uCoreEnd", "uMade", "uBead", "uBound", "uBuild", "uSwarm", "uDune", "uLight", "uRing", "uQuiet", "uMargin", "uRipple", "uWord", "uBanner"]);
      glyphs = collect(programs[1], ["uField", "uAtlas", "uInk", "uCellPx", "uName", "uPaper", "uType"]);
    } catch (err) { giveUp(err); return false; }
    tellSize();
    canvas.style.visibility = "";
    return true;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  /* ---------------- Textures ---------------- */
  // Units: 0 previous field, 1 atlas, 2 ink lookup, 3 the visitor's name, 4 noise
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
  texture(4);
  noiseTable();
  const buffers = [0, 1].map(() => ({ tex: texture(0), fbo: gl.createFramebuffer() }));

  // One texel per square of the grid, with hash() of its four corners: all that
  // noise() needs. The middle of the table is 0, 0
  function noiseTable() {
    const table = new Uint8Array(NOISE * NOISE * 4), last = NOISE - 1;
    const fract = (v) => v - Math.floor(v), signed = (i) => (i < NOISE / 2 ? i : i - NOISE);
    for (let y = 0; y < NOISE; y++) for (let x = 0; x < NOISE; x++) {
      const a = fract(signed(x) * 0.1031), b = fract(signed(y) * 0.1031);
      const d = a * (b + 33.33) + (a + b) * (a + 33.33);
      const value = fract((a + b + 2 * d) * (a + d)) * 255 + 0.5;
      // Every corner belongs to four squares
      for (let k = 0; k < 4; k++) table[4 * (((y - (k >> 1)) & last) * NOISE + ((x - (k & 1)) & last)) + k] = value;
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, NOISE, NOISE, 0, gl.RGBA, gl.UNSIGNED_BYTE, table);
  }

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
  let dpr = 1, maxDpr = 2;        // the limit is lowered if the GPU can't keep up
  let viewW = 0, viewH = 0, cols = 0, rows = 0;
  // Character cell in CSS px: finer on small screens, coarser on huge ones,
  // so the ring always has enough characters to read as a ring
  const cellFor = (w) => (w < 600 ? [4, 7] : w < 2200 ? [6, 11] : [8, 14]);
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    // Not innerWidth: that includes the scrollbar, and the browser would squeeze
    // the canvas beside it
    viewW = canvas.clientWidth;
    viewH = canvas.clientHeight;
    const [CELL_W, CELL_H] = cellFor(viewW);
    // From the unrounded box: at 125 % scaling, whole CSS px miss the screen's
    // pixels by one, and every character comes out slightly blurred
    const shown = canvas.getBoundingClientRect();
    canvas.width = Math.round(shown.width * dpr);
    canvas.height = Math.round(shown.height * dpr);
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
    if (field) tellSize();
  }
  function tellSize() {
    const [cw, ch] = atlasCell;
    gl.useProgram(field.program);
    gl.uniform1i(field.uPrev, 0);
    gl.uniform1i(field.uWord, 3);
    gl.uniform1i(field.uNoise, 4);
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
     strand, mark and gather are waypoints between sections, see measure().

     In between, at Projects, the same rings become the projects themselves:
     see FORMS and STAGES. The pose below is the title's: the barbell, big. */
  const POSES = {
    top:      { x: 0.56, y: 0.40, r: 0.60, glow: 1.35, align: 0,    pitch: 0.34, terrain: 0,    cam: 2.5,  lens: 2.5, rise: 0,     build: 1, dune: 0.38, unroll: 0, turn: 0, logo: 0 },
    about:    { x: 0.66, y: 0.50, r: 0.60, glow: 0.55, align: 0.1,  pitch: 0.30, terrain: 0.7,  cam: 0.15, lens: 2.0, rise: -0.24, build: 1, dune: 0, unroll: 0, turn: 0, logo: 0 },
    timeline: { x: 0.80, y: 0.52, r: 0.62, glow: 0.8,  align: 1,    pitch: 0.98, terrain: 0.55, cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 0, turn: 0, logo: 0 },
    strand:   { x: 0.62, y: 0.50, r: 0.66, glow: 0.95, align: 1,    pitch: 1.57, terrain: 0.55, cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 1, turn: 0.75, logo: 0 },
    projects: { x: 0.76, y: 0.46, r: 0.50, glow: 1.1,  align: 1,    pitch: 1.57, terrain: 0.6,  cam: 3.0,  lens: 3.0, rise: 0,     build: 1, dune: 0, unroll: 0, turn: 0.75, logo: 0, gym: 1 },
    skills:   { x: 0.94, y: 0.34, r: 0.46, glow: 0.55, align: 0.4,  pitch: 0.60, terrain: 0.8,  cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 0, turn: 0, logo: 0 },
    contact:  { x: 0.50, y: 0.50, r: 0.44, glow: 0.2,  align: 1,    pitch: 1.57, terrain: 0.7,  cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 1, turn: 0.75, logo: 0 },
    mark:     { x: 0.50, y: 0.50, r: 0.50, glow: 1.7,  align: 1,    pitch: 1.57, terrain: 0.4,  cam: 4.2,  lens: 4.2, rise: 0,     build: 1, dune: 0, unroll: 1, turn: 0, logo: 1 },
    gather:   { x: 0.50, y: 0.46, r: 0.60, glow: 1.0,  align: 0,    pitch: 0.34, terrain: 0.3,  cam: 1.1,  lens: 2.0, rise: -0.20, build: 0.6, dune: 0, unroll: 0, turn: 0, logo: 0 },
    finale:   { x: 0.50, y: 0.46, r: 0.60, glow: 1.45, align: 0,    pitch: 0.34, terrain: 0,    cam: 2.3,  lens: 2.3, rise: 0,     build: 1, dune: 0.2, unroll: 0, turn: 0, logo: 0 },
  };
  // Narrow windows have no room beside the cards: there it hides, as on phones
  const HIDDEN = { ...POSES.projects, x: 0.50, y: 1.30, r: 0.60, glow: 0, gym: 0 };
  // What stands next to each card, by its data-form. x and y are shares of the
  // free space there, r is a share of what would fill it.
  const STAGES = {
    gym:    { ...POSES.projects, x: 0.45, y: 0.46, r: 0.92 },
    slides: { ...POSES.projects, x: 0.46, y: 0.50, r: 0.90, cam: 4.6, lens: 4.6, gym: 0, slides: 1 },
    trio:   { ...POSES.projects, x: 0.47, y: 0.50, r: 0.68, cam: 4.6, lens: 4.6, gym: 0, trio: 1 },
    notch:  { ...POSES.projects, x: 0.50, y: 0.54, r: 1.00, cam: 4.6, lens: 4.6, gym: 0, notch: 1 },
  };
  // Every pose has every number, so any two of them can be blended. ride: how
  // much it scrolls along with the page, page: where it stands there (px).
  [...Object.values(POSES), HIDDEN, ...Object.values(STAGES)].forEach((pose) => {
    for (const k of ["gym", "slides", "trio", "notch", "ride", "page"]) pose[k] ??= 0;
  });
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
      if (id === "projects") { keys.push(...stages(el)); return; }
      // The timeline opens the rings while you read down it
      keys.push({ at: start, pose }, { at: Math.max(end, start + 1), pose: id === "timeline" ? POSES.strand : pose });
    });
    quiet = [...document.querySelectorAll("[data-quiet]")].map((el) => {
      const r = el.getBoundingClientRect();
      if (intro && hero.contains(el)) {           // on the move: ask the layout
        const { left, right, top, bottom } = flat(el);
        return { x0: left, x1: right, y0: top, y1: bottom };
      }
      return { x0: r.left, x1: r.right, y0: r.top + y, y1: r.bottom + y };
    });
    drawWord();
  }

  // Projects: the title's pose, then one for every card with a data-form. It
  // stands in the free space under the card's text and scrolls with it, then
  // travels to the next card while it changes shape. In a tall window several
  // cards are on screen at once: everything goes by where the title and the
  // cards are, so the keys always stay in order.
  function stages(section) {
    const cards = [...section.querySelectorAll(".project[data-form]")];
    const boxes = cards.map((card) => card.getBoundingClientRect()), y = window.scrollY;
    const room = (i) => parseFloat(getComputedStyle(cards[i]).minHeight) || 0;
    if (!room(0)) {
      return [{ at: section.getBoundingClientRect().top + y - viewH * 0.25, pose: HIDDEN },
        { at: boxes[boxes.length - 1].bottom + y - viewH * 0.5, pose: HIDDEN }];
    }
    const out = [];
    cards.forEach((card, i) => {
      const { x, y: down, r, ...stage } = STAGES[card.dataset.form], box = boxes[i];
      const top = box.top + y, high = room(i) || box.height;
      // Beside a big card it has the space under the text; the notch has the
      // space above the small ones, like at the top of a screen
      const text = card.querySelector(".project__head").getBoundingClientRect();
      const beside = !!room(i), left = beside ? text.left : 0;
      const from = beside ? text.bottom + y : top;
      const free = (beside ? top + high : card.querySelector(".project__thumb").getBoundingClientRect().top + y) - from;
      const fill = beside ? Math.min((viewW - left) / 2, free * 0.72) : Math.min(viewW * 0.24, free * 1.75);
      const pose = { ...stage, x: (left + (viewW - left) * x) / viewW, y: 0, ride: 1, page: from + free * down, r: fill * r / viewH };
      const middle = top + high / 2 - viewH / 2, hold = Math.min(viewH * 0.16, high * 0.25);
      out.push({ at: middle - hold, pose, card: beside ? card : null }, { at: middle + hold, pose, card: beside ? card : null });
    });
    // The title's barbell stands beside the word, until it sets off for the first card
    const title = section.querySelector("h2").getBoundingClientRect();
    const level = title.top + title.height / 2 + y - viewH * POSES.projects.y;
    const pose = { ...POSES.projects, r: Math.min(POSES.projects.r, 0.255 * viewW / viewH) };
    return [{ at: level - viewH * 0.25, pose }, { at: level + Math.min(viewH * 0.12, (out[0].at - level) * 0.35), pose }, ...out];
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
    const mix = (of) => of(a) + (of(b) - of(a)) * t;
    out.y = mix(({ pose }) => pose.y + pose.ride * (pose.page - y) / viewH);
    // An open card's text takes the place of its shape
    out.glow = mix(({ pose, card }) => (card?.classList.contains("is-open") ? 0 : pose.glow));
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
  const formData = new Float32Array(4 * RINGS);
  const madeData = new Float32Array(4 * RINGS);
  const coreData = new Float32Array(7);         // one end, radius, the other end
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
      form: [0, 0, RADII[i], 0.018],
      wide: 2.75 * MARK,
    };
  });

  /* What the four rings and the core turn into. Each part says how its ring
     lies (m), where (shift), its outline (form: see band() in the shader) and
     how thick it is (wide). A ring's own axis is y. Nothing is swapped for
     something else: the same five pieces are always on screen. */
  const FACING = rx(Math.PI / 2);               // the ring faces the visitor
  const AXLE = rz(-Math.PI / 2);                // the ring sits on a bar along x
  const at = (m, [x, y, z]) => [m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z];
  const FORMS = {
    logo: () => ({ parts: STROKES, core: [[-11.2 * MARK, -5 * MARK, 0], [-1 * MARK, -5 * MARK, 0], 2.6 * MARK], bead: -1 }),

    // Escape the Gym: two plates a side on a bar, rolling back and forth
    gym(t, leanX, leanY) {
      const w = mul(rx(0.16 + leanY), mul(ry(-0.66 + 0.12 * Math.sin(t * 0.5) + leanX), rz(0.03 * Math.sin(t * 0.8))));
      const plates = [[-0.62, 0.48, 0.060], [0.62, 0.48, 0.060], [-0.77, 0.36, 0.045], [0.77, 0.36, 0.045]];
      return {
        parts: plates.map(([x, r, wide]) => ({
          m: mul(w, mul(AXLE, ry(1.4 * Math.sin(t * 0.5)))), shift: at(w, [x, 0, 0]), form: [0, 0, r - 0.018, 1], wide,
        })),
        core: [at(w, [-1.02, 0, 0]), at(w, [1.02, 0, 0]), 0.036],
      };
    },

    // Oratis: a deck of slides. Every few seconds the front one goes to the back.
    slides(t, leanX, leanY) {
      const w = mul(rx(0.16 + leanY), ry(-0.42 + 0.08 * Math.sin(t * 0.4) + leanX));
      const turn = t / 3.2, turned = Math.floor(turn) + smooth(Math.min(Math.max((turn % 1) * 2.4 - 1.4, 0), 1));
      return {
        parts: RADII.map((_, i) => {
          let place = (((i - turned) % 4) + 4) % 4, lift = 0;       // 0 = front, 3 = back
          if (place > 3) { lift = Math.sin((4 - place) * Math.PI); place = (4 - place) * 3; }
          return { m: mul(w, FACING), shift: at(w, [-0.16 + place * 0.10, -0.12 + place * 0.10 + 0.95 * lift, 0.40 - place * 0.26]), form: [0.70, 0.38, 0.012, 1], wide: 0.012 };
        }),
        core: [at(w, [0, 0, 0]), at(w, [0, 0, 0]), 0.01],
      };
    },

    // Trio: three rings, each linked with the other two, around the one job
    trio(t, leanX, leanY) {
      const w = mul(rx(0.20 * Math.sin(t * 0.31) + leanY), mul(ry(0.30 * Math.sin(t * 0.37) + leanX), rz(Math.PI / 2 + t * 0.07)));
      return {
        parts: RADII.map((_, i) => {
          if (i === 3) return { m: w, shift: [0, 0, 0], form: [0, 0, 0.03, 0.018], wide: 0.02 };      // inside the core
          const turn = rz(i * Math.PI * 2 / 3);
          return { m: mul(w, mul(turn, mul(rx(0.62), mul(FACING, ry(t * 0.8 + i * 2.1))))), shift: at(w, at(turn, [0.36, 0, 0])), form: [0, 0, 0.62, 0.085], wide: 0.030 };
        }),
        core: [[0, 0, 0], [0, 0, 0], 0.095],
        bead: 2.6,
      };
    },

    // Holm: a notch at the top of the screen, playing a song
    notch(t, leanX, leanY) {
      const w = mul(rx(0.10 + leanY * 0.6), ry(0.05 * Math.sin(t * 0.5) + leanX * 0.6));
      const bars = [0.62, 0.72, 0.82].map((x, i) => ({
        m: mul(w, FACING), shift: at(w, [x, 0, 0.07]), wide: 0.03,
        form: [0, 0.02 + 0.075 * Math.abs(Math.sin(t * (2.3 + i * 0.7) + i * 1.9)), 0.012, 1],
      }));
      return {
        parts: [{ m: mul(w, FACING), shift: [0, 0, 0], form: [0.80, 0, 0.18, 1], wide: 0.05 }, ...bars],
        core: [at(w, [-0.80, 0, 0.07]), at(w, [-0.80, 0, 0.07]), 0.095],
      };
    },
  };

  const MADE = ["gym", "slides", "trio", "notch"];      // their order in uMade

  // Square the axes of a blended rotation up again
  function squared(m) {
    const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((n) => n / l); };
    const z = unit([m[2], m[5], m[8]]);
    const dot = m[0] * z[0] + m[3] * z[1] + m[6] * z[2];
    const x = unit([m[0] - dot * z[0], m[3] - dot * z[1], m[6] - dot * z[2]]);
    const y = [z[1] * x[2] - z[2] * x[1], z[2] * x[0] - z[0] * x[2], z[0] * x[1] - z[1] * x[0]];
    return [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  }

  let ring = 1;                   // how much of it is still the ring itself
  let bead = 1;
  function orient(t, dt, pose, leanX, leanY) {
    // Strands glide along themselves instead of spinning
    drift = (drift + dt * 0.12 * pose.unroll) % (2 * Math.PI);
    const forms = Object.keys(FORMS).filter((k) => pose[k] > 0.001).map((k) => ({ name: k, weight: pose[k], ...FORMS[k](t, leanX, leanY) }));
    ring = Math.max(0, 1 - forms.reduce((sum, f) => sum + f.weight, 0));
    const still = Math.max(pose.unroll, 1 - ring);              // no spinning while it is something else
    const settle = 1 - Math.exp(-dt * 9 * still);
    const whole = mul(mul(ry(pose.turn), rx(pose.pitch + leanY)), mul(ry(leanX + 0.30 * Math.sin(t * 0.13) * (1 - pose.align)), rz(0.18 * (1 - pose.align))));
    madeData.fill(0);
    TILT.forEach((r, i) => {
      const loose = 1 - pose.align;
      spun[i] += dt * r.spin * (1 - still);
      spun[i] += (Math.round(spun[i] / (2 * Math.PI)) * 2 * Math.PI - spun[i]) * settle;
      let m = mul(whole, mul(rx((r.x + Math.sin(t * r.pace + i) * r.swing) * loose),
        mul(rz((r.z + Math.cos(t * r.pace * 0.8 + i * 2) * r.swing) * loose), ry(spun[i]))));
      const form = [0, 0, RADII[i], 0.018], shift = [0, 0, 0];
      let wide = WIDTHS[i];
      if (forms.length) {
        // The weighted average of the ring and everything it is turning into.
        // One piece sets off after the other, so you can watch them move; only
        // the mark is drawn by all of them at once.
        const later = (share) => (pose.logo > 0.001 ? share : smooth(Math.min(Math.max(share * 1.75 - i * 0.25, 0), 1)));
        let left = forms.reduce((sum, f) => sum + f.weight, 0), gone = later(left);
        const mine = 1 - gone;
        forms.forEach((f) => {
          left -= f.weight;
          f.share = gone - (gone = later(left));
          const kind = MADE.indexOf(f.name);
          if (kind >= 0) madeData[i * 4 + kind] = f.share;
        });
        const all = (own, of) => own.map((v, k) => v * mine + forms.reduce((sum, f) => sum + of(f.parts[i])[k] * f.share, 0));
        m = squared(all(m, (p) => p.m));
        shift.splice(0, 3, ...all(shift, (p) => p.shift));
        form.splice(0, 4, ...all(form, (p) => p.form));
        // A ring that is still open cannot be a plate yet: it closes, then fills
        form[3] = 0.018 + (form[3] - 0.018) * (1 - pose.unroll) ** 6;
        [wide] = all([wide], (p) => [p.wide]);
      }
      shiftData.set(shift, i * 3);
      formData.set(form, i * 4);
      wideData[i] = wide;
      // GLSL wants columns, and we want world -> ring (the transpose), so
      // the row-major local -> world matrix goes up exactly as it is.
      ringData.set(m, i * 9);
    });
    // The core: a ball in the middle, or a bar from one end to the other
    coreData.fill(0);
    coreData[3] = 0.095 * (1 - pose.unroll) * ring;
    bead = ring;
    forms.forEach(({ core: [a, b, r], weight, bead: rides = 0 }) => {
      [...a, r, ...b].forEach((v, k) => { coreData[k] += v * weight; });
      bead += rides * weight;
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

  /* ---------------- The intro ----------------
     One headline, one camera, one clock. The name on the title card is the
     real <h1>, only moved. `move` takes it home, and render() puts the ring,
     the sand and the dimmed areas through the very same movement, so the
     picture and the type cannot drift apart. */
  let intro = null;               // { name, parts, move, from } while it runs
  const root = document.documentElement;
  // Layout offsets again: they don't notice that the name is being moved
  function flat(el) {
    let x = 0, y = 0;
    for (let e = el; e; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
    return { left: x, top: y, right: x + el.offsetWidth, bottom: y + el.offsetHeight };
  }
  // Where the camera starts: the name in the middle of the screen, larger if
  // there is room. From there everything goes to "none".
  function aim() {
    const { name, ink } = intro, home = flat(name);
    const w = root.clientWidth, scale = Math.min(Math.max(0.84 * w / ink.width, 1), 1.4);
    intro.from = {
      x: w / 2 - (ink.left + ink.width / 2) * scale - home.left,
      y: viewH * 0.48 - (ink.top + ink.height / 2) * scale - home.top,
      scale, home,
    };
    return [{ transform: `translate(${intro.from.x}px, ${intro.from.y}px) scale(${scale})` }, { transform: "translate(0px, 0px) scale(1)" }];
  }
  // A point of the finished picture, seen through the camera of this moment
  function through(k) {
    const { x, y, scale, home } = intro.from, s = scale + (1 - scale) * k;
    return { s, x: (px) => home.left + (px - home.left) * s + x * (1 - k), y: (py) => home.top + (py - home.top) * s + y * (1 - k) };
  }
  function startIntro() {
    const name = hero.querySelector(".hero__name"), box = name.getBoundingClientRect();
    // The letters one by one, each exactly where the headline has it. Drawn by
    // CSS: the words themselves stay in the <h1> once.
    const range = document.createRange(), text = name.firstChild;
    range.selectNodeContents(text);
    const all = range.getBoundingClientRect();
    const size = parseFloat(getComputedStyle(name).fontSize);     // in em they survive a turned phone
    const letters = document.createElement("span");
    letters.className = "hero__letters";
    letters.setAttribute("aria-hidden", "true");
    [...text.data].forEach((letter, i) => {
      if (!letter.trim()) return;
      range.setStart(text, i);
      range.setEnd(text, i + 1);
      const span = document.createElement("span");
      span.dataset.letter = letter;
      span.style.left = `${(range.getBoundingClientRect().left - box.left) / size}em`;
      letters.append(span);
    });
    name.append(letters);
    intro.name = name;
    intro.letters = letters;
    intro.ink = { left: all.left - box.left, top: all.top - box.top, width: all.width, height: all.height };

    intro.move = name.animate(aim(), { ...MOVE, fill: "both" });
    // The rest of the page comes in with the last of the movement, from the
    // side the camera comes from. The kicker last: the name passes over it.
    const late = [".hero__foot", ".nav", ".hero__kicker"].map((part, i) => document.querySelector(part).animate(
      [{ opacity: 0, transform: "translateY(-0.9rem)" }, { opacity: 1, transform: "none" }],
      { delay: MOVE.delay + MOVE.duration * 0.56 + i * 90, duration: 700, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both" }));
    const rise = [...letters.children].map((span, i) => span.animate(
      [{ transform: "translateY(118%)" }, { transform: "none" }],
      { delay: i * STEP, duration: RISE, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both", pseudoElement: "::before" }));
    // The landscape fades in as one, without the sparks it has on a normal visit
    const dawn = canvas.animate([{ opacity: 0 }, { opacity: 1 }], { delay: MOVE.delay, duration: 700, easing: "ease-out", fill: "both" });
    intro.parts = [intro.move, dawn, ...late, ...rise];
    root.classList.add("intro-runs");
    // On a first visit the ring may still be compiling. The camera waits for
    // it, with the headline alone on the screen
    if (!field) {
      intro.clock = rise[rise.length - 1];
      intro.held = [intro.move, dawn, ...late];
      intro.held.forEach((a) => a.pause());
      setTimeout(() => { if (!field) setOff(true); }, PATIENCE);
    }
    // Anything the visitor does means: get on with it
    ["pointerdown", "keydown", "wheel", "touchmove", "scroll"].forEach((type) => window.addEventListener(type, () => {
      intro?.parts?.forEach((a) => a.updatePlaybackRate(5));
      setOff(true);
    }, { once: true, passive: true }));
  }
  // The camera may go. Alone if the ring takes too long or the visitor is in a
  // hurry: then the ring builds itself up after the name has landed.
  function setOff(alone) {
    if (!intro?.held) return;
    const at = Math.min(intro.clock.currentTime, MOVE.delay);
    intro.held.forEach((a) => { a.currentTime = at; a.play(); });
    intro.held = null;
    intro.alone = alone;
  }
  function endIntro(landed) {
    if (!intro) return;
    const { parts = [], letters } = intro;
    intro = null;
    root.classList.remove("intro", "intro-runs");
    root.classList.add("intro-done");
    letters?.remove();
    // No animation may stay behind: a finished one still counts as a transform
    // on the nav, and its phone menu would no longer cover the screen
    parts.forEach((a) => {
      if (landed && a.playState === "running") a.onfinish = () => a.cancel();
      else a.cancel();
    });
    window.dispatchEvent(new Event("intro:done"));
  }
  // The page was laid out anew (late fonts, a turned phone): take aim again
  function refitIntro() {
    if (!intro?.move) return;
    const { name, ink } = intro, range = document.createRange();
    intro.move.effect.setKeyframes([]);
    range.selectNodeContents(name.firstChild);
    const all = range.getBoundingClientRect(), box = name.getBoundingClientRect();
    Object.assign(ink, { left: all.left - box.left, top: all.top - box.top, width: all.width, height: all.height });
    intro.move.effect.setKeyframes(aim());
  }

  /* ---------------- Frame ---------------- */
  let time = 0, reveal = 0, front = 0;
  let current = null, lastY = 0;
  let buildClock = 0;             // 0..1 over CONSTRUCTION seconds after loading
  const buildData = new Float32Array(RINGS);
  const quietData = new Float32Array(4 * QUIET);
  const rippleData = new Float32Array(3 * RIPPLES);

  function render(dt) {
    const y = roams ? window.scrollY : 0;
    time += dt;
    const want = poseAt(y);
    if (!current) current = { ...want };
    // What stands next to a card moves with the page, without the easing below
    // (a jump across the page would throw it off the screen)
    if (Math.abs(y - lastY) < viewH * 0.6) current.y -= current.ride * (y - lastY) / viewH;
    lastY = y;
    const ease = 1 - Math.exp(-dt / 0.28);
    for (const k in want) current[k] += (want[k] - current[k]) * ease;

    // During the intro the whole picture goes through the headline's camera
    const camera = intro?.move && through(intro.move.effect.getComputedTiming().progress ?? 0);
    if (camera) {
      current = { ...want };
      current.x = camera.x(want.x * viewW) / viewW;
      current.y = camera.y(want.y * viewH) / viewH;
      current.r = want.r * camera.s;
      current.dune = 1 - camera.y((1 - want.dune) * viewH) / viewH;
    }

    // Phones have no scroll journey, so there the mark opens the closing
    // scene and turns into the ring by itself
    if (!roams && host === finale && !rebuilt) {
      const k = 1 - smooth(Math.min(Math.max((buildClock - 0.45) / 0.30, 0), 1));
      current.logo = current.unroll = k;
      current.dune = want.dune * (1 - k);
      current.y = want.y + (0.42 - want.y) * k;
      current.r = want.r + (Math.min(0.42 * viewW / viewH, 0.4) - want.r) * k;
    }

    // Inner rings first, the great one last, each overlapping the next
    const built = Math.min(current.build, buildClock);
    for (let i = 0; i < RINGS; i++) {
      const t = Math.min(Math.max(built * 1.9 - (RINGS - 1 - i) * 0.3, 0), 1);
      buildData[i] = t >= 1 ? 1 : smooth(t);
      buildData[i] += (STROKES[i].build * (roams ? 1 : Math.min(buildClock * 8, 1)) - buildData[i]) * current.logo;
    }
    // No loose characters in the intro: with the camera moving as well, only
    // the arcs themselves stay readable
    const swarm = intro ? 0 : Math.min(1, built * 8, (1 - built) * 5) * Math.min(current.glow, 1) * (1 - current.logo);
    const radius = current.r * viewH;
    const cx = current.x * viewW;
    const cy = (1 - current.y) * viewH;

    const px = pointer.seen ? (pointer.x - cx) / viewW : 0;
    const py = pointer.seen ? (viewH - pointer.y - cy) / viewH : 0;
    const lean = 1 - Math.exp(-dt / 0.35);
    pointer.leanX += (px * 0.35 - pointer.leanX) * lean;
    pointer.leanY += (-py * 0.2 - pointer.leanY) * lean;
    orient(time, dt, current, pointer.leanX, pointer.leanY);

    // The key light sits up left and leans towards the cursor
    // (the barbell's plates face the other way, so there it comes from the right)
    let lx = -0.45 + 0.9 * current.gym + pointer.leanX * 5, ly = 0.75 - pointer.leanY * 6, lz = 0.85;
    const ll = Math.hypot(lx, ly, lz);

    let n = 0;
    for (const q of quiet) {
      if (n === QUIET) break;
      if (q.y1 < y - 120 || q.y0 > y + viewH + 120) continue;
      const { x0, x1, y0, y1 } = !camera ? q : { x0: camera.x(q.x0), x1: camera.x(q.x1), y0: camera.y(q.y0), y1: camera.y(q.y1) };
      quietData.set([x0, viewH - (y1 - y), x1, viewH - (y0 - y)], n++ * 4);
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
    // A moving camera would drag the afterglow behind everything it shows
    gl.uniform1f(field.uDt, !live ? 1 : intro ? dt * 6 : dt);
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
    gl.uniform4fv(field.uForm, formData);
    gl.uniform4fv(field.uCore, coreData.subarray(0, 4));
    gl.uniform3fv(field.uCoreEnd, coreData.subarray(4));
    gl.uniform4fv(field.uMade, madeData);
    gl.uniform1f(field.uBead, bead);
    gl.uniform1f(field.uBound, Math.max(1.15 + 0.35 * (1 - ring), 1.15 + 2.35 * current.unroll));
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
    gl.useProgram(glyphs.program);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    front = 1 - front;
    pointer.lastX = pointer.x;
    pointer.lastY = pointer.y;
    pointer.stir *= Math.exp(-dt * 9);
  }

  canvas.addEventListener("webglcontextlost", () => giveUp("context lost"));

  let raf = 0;
  // A hosted canvas follows its host's box: rotation, late fonts, an opened
  // Legal section. The address bar moving doesn't change svh, so it's quiet.
  const fits = () => canvas.clientWidth === viewW && canvas.clientHeight === viewH;
  resize();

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
    const hang = () => {
      // og/ needs its picture straight away
      if (!window.asciiByProcessor && !ready()) { setTimeout(hang, 30); return; }
      if (!adopt()) return;
      still();
      // Late, on a first visit: come in softly instead of popping up
      if (performance.now() - handedOver > 400) canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: "ease-out" });
      new ResizeObserver(still).observe(hero);
      if (document.fonts) document.fonts.ready.then(still);
    };
    hang();
    return;
  }

  /* ---------------- Live loop ---------------- */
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
  const refitSoon = () => {
    clearTimeout(resizeTimer);
    // Snap to the new layout: positions are shares of the viewport, so
    // easing over from the old one would drift the ring across the text
    resizeTimer = setTimeout(() => { resize(); measure(); current = null; refitIntro(); }, 80);
  };
  window.addEventListener("resize", refitSoon);
  // Accordions, late fonts and images all move the sections
  new ResizeObserver(() => {
    // A scrollbar that comes or goes changes the canvas without a resize event
    if (roams && !fits()) refitSoon();
    const refit = !roams && !fits();
    if (refit) resize();
    measure();
    if (refit) { current = null; refitIntro(); }
  }).observe(document.body);

  if (root.classList.contains("intro")) {
    intro = {};
    // Space Grotesk first, or the name would change its shape on the way. After
    // 2.4 s the CSS has given up waiting and shows the page.
    const { fontWeight, fontFamily } = getComputedStyle(hero.querySelector(".hero__name"));
    const go = () => {
      if (!intro) return;                 // WebGL has given up meanwhile
      try {
        if (window.scrollY < 10) startIntro();
        else endIntro();
      } catch (err) { console.warn("intro skipped:", err); endIntro(); }
      // Whatever happens to the animation, the page must not stay empty
      setTimeout(() => endIntro(), 5000);
    };
    const waited = new Promise((_, no) => setTimeout(no, 2400 - performance.now()));
    Promise.race([document.fonts.load(`${fontWeight} 100px ${fontFamily}`, "Ayaan Khan"), waited])
      .then(() => {
        // A tab opened in the background waits until someone looks at it
        if (!document.hidden) return go();
        root.classList.add("intro-runs");
        document.addEventListener("visibilitychange", go, { once: true });
      }, () => endIntro());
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

    // Compiled: from now on there is a ring, and it starts from nothing. If the
    // camera is waiting, it sets off as soon as the first picture is really
    // drawn (the canvas is still see-through then).
    if (!field && ready() && !intro?.alone) {
      if (!adopt()) return;
      born = now;
      awakeUntil = now + CONSTRUCTION * 1000 + 2500;
    } else if (field && intro?.held) {
      if (gl.getSyncParameter(intro.first, gl.SYNC_STATUS) !== gl.SIGNALED) return;
      setOff(false);
    }

    // The ring starts with the camera and closes when the name lands
    if (intro) {
      const at = Math.min(Math.max(((intro.move?.currentTime ?? 0) - MOVE.delay) / MOVE.duration, 0), 1);
      born = now - at * CONSTRUCTION * 1000;
      buildClock = 0;
      awakeUntil = now + 3500;
      if (at === 1) endIntro(true);
    }
    if (!field) return;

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

    // On phones the mark waits until the footer fills most of the screen,
    // then stays for two more seconds
    if (host === finale && (!arrived || now - arrived < 2000)) born = Math.max(born, now - CONSTRUCTION * 290);
    reveal = intro ? (intro.move ? 1.1 : 0) : Math.min((now - born) / 1000 / INTRO, 1) * 1.1;
    if (buildClock < 1) {
      buildClock = Math.min((now - born) / 1000 / CONSTRUCTION, 1);
      // Closed: the shock runs out over the sand
      if (buildClock === 1 && current) ripples[0] = { x: current.x * viewW, y: current.y * viewH, at: time };
    }
    render(Math.min(gap / 1000, 0.05));
    if (intro?.held) { intro.first = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); }
  }
  raf = requestAnimationFrame(frame);

  // A visitor's name (js/contact.js): the whole field is written in it
  window.addEventListener("ring:name", ({ detail }) => {
    const letters = [...detail.name.normalize("NFC").toUpperCase()]
      .filter((c) => /[\p{L}\p{N} '-]/u.test(c)).join("").trim().replace(/\s+/g, " ");
    visitor = letters ? [...letters].slice(0, NAME_MAX - 1).concat(" ") : [];
    if (field) {
      gl.useProgram(glyphs.program);
      gl.uniform1i(glyphs.uName, visitor.length);
    }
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
      if (broken) return;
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
    if (document.hidden || !onScreen || broken) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  });
})();

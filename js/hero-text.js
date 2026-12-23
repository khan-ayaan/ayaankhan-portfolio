/* ============================================================
   Ayaan Khan — hero name
   The heading is cut into small square tiles. Each tile shows its
   own piece of the rendered text, so with every tile at home the
   name is pixel-identical to normal type. On load the tiles fly
   into place; near the cursor they scatter, then spring back.

   Drawn as WebGL points on a canvas over the <h1>. The real text
   stays in the DOM for layout and screen readers.
   Desktop-class devices without reduced motion only: phones and
   tablets keep the plain static <h1>.
   ============================================================ */
(() => {
  "use strict";

  // Chrome on Windows touchscreen laptops reports `pointer: coarse` even
  // with a touchpad, so a non-mobile browser (UA-CH) also counts.
  const desktopClass = window.matchMedia("(pointer: fine)").matches ||
    (navigator.userAgentData && navigator.userAgentData.mobile === false);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const heading = document.querySelector(".hero__name");
  if (!heading) return;

  // html.fx (set in the head of index.html) keeps the plain text hidden until
  // the tiles take over. Without the effect, show it straight away.
  const showPlainText = () => heading.classList.add("is-plain");
  if (!desktopClass || reducedMotion) { showPlainText(); return; }

  const TILE = 4;         // tile size (CSS px)
  const RADIUS = 120;     // cursor influence radius
  const PUSH = 2600;      // scatter strength (px/s²) at the cursor's centre
  const STIFF = 95;       // spring back home
  const DAMP = 13;        // just under critical, so tiles settle with a hint of life
  const PAD = 140;        // canvas bleed, so scattered tiles don't clip
  const INTRO = 1.1;      // seconds until the last tile lands

  const canvas = document.createElement("canvas");
  canvas.className = "hero__name-canvas";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, depth: false, premultipliedAlpha: true });
  if (!gl) { showPlainText(); return; }

  const vertexSrc = `
    attribute vec2 home;    // device px, y down
    attribute vec4 state;   // offset xy (device px), opacity, unused
    uniform vec2 uSize;
    uniform float uTile;
    varying vec2 vHome;
    varying float vAlpha;
    varying float vSize;
    void main() {
      float away = min(length(state.xy) / (uTile * 14.0), 1.0);
      vSize = uTile * (1.0 - 0.45 * away);
      vHome = home;
      vAlpha = state.z * (1.0 - 0.35 * away);
      vec2 p = (home + state.xy) / uSize * 2.0 - 1.0;
      gl_Position = vec4(p.x, -p.y, 0.0, 1.0);
      gl_PointSize = vSize;
    }
  `;
  const fragmentSrc = `
    precision highp float;
    uniform sampler2D uText;
    uniform vec2 uSize;
    uniform vec3 uColor;
    varying vec2 vHome;
    varying float vAlpha;
    varying float vSize;
    void main() {
      vec2 at = vHome + (gl_PointCoord - 0.5) * vSize;
      float a = texture2D(uText, at / uSize).a * vAlpha;
      gl_FragColor = vec4(uColor * a, a);
    }
  `;

  const program = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vertexSrc], [gl.FRAGMENT_SHADER, fragmentSrc]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(program, s);
  }
  gl.bindAttribLocation(program, 0, "home");
  gl.bindAttribLocation(program, 1, "state");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn("hero-text disabled:", gl.getProgramInfoLog(program));
    showPlainText();
    return;
  }
  gl.useProgram(program);
  const at = (n) => gl.getUniformLocation(program, n);
  const uSize = at("uSize"), uTile = at("uTile"), uColor = at("uColor");
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const homeBuffer = gl.createBuffer();
  const stateBuffer = gl.createBuffer();
  gl.enableVertexAttribArray(0);
  gl.enableVertexAttribArray(1);

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  heading.appendChild(canvas);

  let dpr = 1, tile = TILE, count = 0;
  let home = new Float32Array(0);    // x, y
  let state = new Float32Array(0);   // offset x, y, opacity, -
  let speed = new Float32Array(0);   // velocity x, y
  let intro = new Float32Array(0);   // start offset x, y, delay
  let introAt = 0;                   // seconds into the intro
  let inIntro = false;
  let introDone = false;
  let raf = null;
  let lastTime = 0;
  let clientX = -1e4, clientY = -1e4;

  function build() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const box = heading.getBoundingClientRect();
    const cs = getComputedStyle(heading);
    const w = Math.ceil(box.width) + PAD * 2;
    const h = Math.ceil(box.height) + PAD * 2;
    canvas.style.left = canvas.style.top = `${-PAD}px`;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    const W = canvas.width = Math.round(w * dpr);
    const H = canvas.height = Math.round(h * dpr);
    tile = Math.max(3, Math.round(TILE * dpr));

    // Redraw the heading at the exact place of every character, so the tiles
    // line up with the real text whatever the kerning and line breaks do.
    const off = document.createElement("canvas");
    off.width = W;
    off.height = H;
    const ctx = off.getContext("2d", { willReadFrequently: true });
    ctx.font = `${cs.fontWeight} ${parseFloat(cs.fontSize) * dpr}px ${cs.fontFamily}`;
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "alphabetic";
    const ascent = ctx.measureText("A").fontBoundingBoxAscent;
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      for (let i = 0; i < node.length; i++) {
        if (!node.data[i].trim()) continue;
        range.setStart(node, i);
        range.setEnd(node, i + 1);
        const r = range.getBoundingClientRect();
        ctx.fillText(node.data[i], (r.left - box.left + PAD) * dpr, (r.top - box.top + PAD) * dpr + ascent);
      }
    }

    const pixels = ctx.getImageData(0, 0, W, H).data;
    const homes = [];
    for (let y = 0; y + tile <= H; y += tile) {
      for (let x = 0; x + tile <= W; x += tile) {
        let inked = false;
        for (let j = 0; j < tile && !inked; j++) {
          for (let i = 0; i < tile; i++) {
            if (pixels[((y + j) * W + x + i) * 4 + 3] > 4) { inked = true; break; }
          }
        }
        if (inked) homes.push(x + tile / 2, y + tile / 2);
      }
    }
    count = homes.length / 2;
    if (!count) {   // nothing rendered: never swap the name for an empty canvas
      heading.classList.remove("has-tiles");
      showPlainText();
      return;
    }
    home = new Float32Array(homes);
    state = new Float32Array(count * 4);
    speed = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) state[i * 4 + 2] = 1;

    gl.viewport(0, 0, W, H);
    gl.uniform2f(uSize, W, H);
    gl.uniform1f(uTile, tile);
    gl.uniform3f(uColor, 1, 1, 1);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, off);
    gl.bindBuffer(gl.ARRAY_BUFFER, homeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, home, gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    if (!introDone && !document.hidden) startIntro(W);
    draw();
    heading.classList.add("has-tiles");
  }

  function draw() {
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindBuffer(gl.ARRAY_BUFFER, stateBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, state, gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.POINTS, 0, count);
  }

  /* ---- Intro: tiles rain in from above, left to right ---- */
  function startIntro(W) {
    introDone = inIntro = true;
    introAt = 0;
    intro = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const across = home[i * 2] / W;
      const r = Math.random();
      intro[i * 3] = (Math.random() - 0.35) * 150 * dpr;
      intro[i * 3 + 1] = -(40 + 110 * r * r) * dpr;
      intro[i * 3 + 2] = across * 0.28 + Math.random() * 0.17;
      state[i * 4 + 2] = 0;
    }
    wake();
    // Throttled or occluded windows barely run rAF: never leave the name
    // half-built there.
    setTimeout(() => { if (inIntro) finishIntro(); }, INTRO * 1000 + 700);
  }
  function stepIntro(dt) {
    introAt += dt;
    for (let i = 0; i < count; i++) {
      const t = Math.min(Math.max((introAt - intro[i * 3 + 2]) / 0.65, 0), 1);
      const left = Math.pow(1 - t, 4);
      state[i * 4] = intro[i * 3] * left;
      state[i * 4 + 1] = intro[i * 3 + 1] * left;
      state[i * 4 + 2] = Math.min(t * 3.5, 1);
    }
    if (introAt >= INTRO) finishIntro();
  }
  function finishIntro() {
    inIntro = false;
    state.fill(0);
    speed.fill(0);
    for (let i = 0; i < count; i++) state[i * 4 + 2] = 1;
    draw();
  }

  /* ---- Cursor: push out with a slight swirl, spring back ---- */
  function step(dt, mx, my) {
    const reach = RADIUS * dpr;
    const push = PUSH * dpr;
    let moving = false;
    for (let i = 0; i < count; i++) {
      const s = i * 4, v = i * 2;
      let ox = state[s], oy = state[s + 1], vx = speed[v], vy = speed[v + 1];
      const dx = home[v] + ox - mx, dy = home[v + 1] + oy - my;
      const d2 = dx * dx + dy * dy;
      let ax = -STIFF * ox - DAMP * vx, ay = -STIFF * oy - DAMP * vy;
      if (d2 < reach * reach && d2 > 0.25) {
        const d = Math.sqrt(d2);
        const f = (1 - d / reach);
        const k = f * f * push * 3 / d;
        ax += (dx - dy * 0.45) * k;
        ay += (dy + dx * 0.45) * k;
        moving = true;
      } else if (ox === 0 && oy === 0 && vx === 0 && vy === 0) {
        continue;
      }
      vx += ax * dt; vy += ay * dt;
      ox += vx * dt; oy += vy * dt;
      if (d2 >= reach * reach && Math.abs(ox) + Math.abs(oy) < 0.15 && Math.abs(vx) + Math.abs(vy) < 4) {
        ox = oy = vx = vy = 0;
      } else {
        moving = true;
      }
      state[s] = ox; state[s + 1] = oy; speed[v] = vx; speed[v + 1] = vy;
    }
    return moving;
  }

  const near = (r) => clientX > r.left + PAD - RADIUS && clientX < r.right - PAD + RADIUS &&
    clientY > r.top + PAD - RADIUS && clientY < r.bottom - PAD + RADIUS;

  function loop(now) {
    // The first frame's timestamp can lie before the performance.now() that
    // wake() stored, so clamp at 0 too
    const dt = Math.min(Math.max((now - lastTime) / 1000, 0), 0.032);
    lastTime = now;
    let moving = true;
    if (inIntro) {
      stepIntro(dt);
    } else {
      const r = canvas.getBoundingClientRect();
      moving = step(dt, (clientX - r.left) * dpr, (clientY - r.top) * dpr) || near(r);
    }
    draw();
    // Stop completely once everything is home and the cursor is elsewhere
    raf = moving ? requestAnimationFrame(loop) : null;
  }
  function wake() {
    if (raf !== null) return;
    lastTime = performance.now();
    raf = requestAnimationFrame(loop);
  }

  window.addEventListener("mousemove", (e) => {
    clientX = e.clientX;
    clientY = e.clientY;
    if (raf === null && count && near(canvas.getBoundingClientRect())) wake();
  }, { passive: true });

  let resizeTimer;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (raf !== null) { cancelAnimationFrame(raf); raf = null; }
      inIntro = false;
      build();
    }, 150);
  });

  canvas.addEventListener("webglcontextlost", () => {
    if (raf !== null) cancelAnimationFrame(raf);
    heading.classList.remove("has-tiles");
    showPlainText();
    canvas.remove();
  });

  // Build only once Space Grotesk is in, or the tiles trace the fallback font.
  // fonts.ready only covers fonts already requested, so ask for this one by
  // name and wait for it (2 s at most, then use whatever there is).
  // Build directly, not via rAF, which never fires in occluded tabs.
  const cs = getComputedStyle(heading);
  const loaded = document.fonts.load(`${cs.fontWeight} 100px ${cs.fontFamily}`, heading.textContent);
  Promise.race([loaded, new Promise((done) => setTimeout(done, 2000))])
    .catch(() => {})
    .then(() => document.fonts.ready)
    .then(build);
})();

/* ============================================================
   ASCII field background
   A full-page WebGL layer of monospace glyphs (" .,:;=+*#%@") whose
   density follows a slowly drifting, domain-warped noise field.
   The cursor swells the field and sends ripples out of it; scrolling
   drags the field and lifts its density.

   Two passes. The noise is expensive but constant across a glyph cell,
   so pass 1 computes it once per cell into a tiny texture (one texel
   per cell); pass 2 covers the screen and only looks up texel + glyph.

   Raw WebGL (no Three.js) so it costs nothing to load. Desktop-class
   devices without reduced-motion only, same gate as hero3d.js.
   ============================================================ */
(() => {
  // Chrome on Windows touchscreen laptops reports `pointer: coarse` even
  // with a touchpad, so a non-mobile browser (UA-CH) also counts.
  const desktopClass = window.matchMedia("(pointer: fine)").matches ||
    (navigator.userAgentData && navigator.userAgentData.mobile === false);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!desktopClass || reducedMotion) return;

  const GLYPHS = " .,:;=+*#%@";
  const CELL = 13;          // glyph cell size in CSS px
  const INTENSITY = 0.92;   // max brightness of the field (0–1)
  const POINTER_EASE = 0.06;

  const canvas = document.createElement("canvas");
  canvas.id = "ascii-bg";
  canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);

  const gl = canvas.getContext("webgl", { alpha: true, antialias: false, premultipliedAlpha: true });
  if (!gl) { canvas.remove(); return; }

  const vertexSrc = `
    attribute vec2 position;
    void main() { gl_Position = vec4(position, 0.0, 1.0); }
  `;

  // Pass 1: one fragment per glyph cell. Density goes out as 16 bits over
  // two channels (8 would shift some cells to a neighbouring glyph).
  const fieldSrc = `
    precision highp float;

    uniform vec2      uResolution;
    uniform float     uTime;
    uniform vec2      uPointer;
    uniform float     uScroll;
    uniform float     uCell;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }

    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(hash(i),                 hash(i + vec2(1.0, 0.0)), u.x),
        mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
        u.y
      );
    }

    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 5; i++) {
        v += a * noise(p);
        p *= 2.02;
        a *= 0.5;
      }
      return v;
    }

    void main() {
      // gl_FragCoord is the cell's index + 0.5 here, so this is its centre
      // in screen pixels.
      vec2 cellCentre = gl_FragCoord.xy * uCell;
      vec2 p = cellCentre / uResolution.y;

      float t = uTime * 0.05;

      // Two rounds of domain warping give the slow marbled drift.
      vec2 q = vec2(fbm(p * 2.1 + t), fbm(p * 2.1 + vec2(5.2, 1.3) - t));
      vec2 r = vec2(
        fbm(p * 2.1 + 2.6 * q + vec2(1.7, 9.2) + t * 1.3),
        fbm(p * 2.1 + 2.6 * q + vec2(8.3, 2.8) - t * 1.1)
      );
      float f = fbm(p * 2.1 + 2.6 * r);

      // Scroll drags the field. (No density lift: further down the page it
      // turned into a busy carpet behind the Skills and Contact text.)
      f += sin(p.y * 3.0 - uScroll * 6.2) * 0.10;

      // Cursor swell plus ripples travelling out of it.
      float d = distance(cellCentre, uPointer) / uResolution.y;
      float halo = exp(-d * d * 6.0);
      f += 0.34 * halo;
      f += 0.12 * sin(d * 26.0 - uTime * 3.0) * halo;

      // Quieter towards the edges.
      vec2 ndc = cellCentre / uResolution;
      float vignette = smoothstep(0.0, 0.42, ndc.x) * smoothstep(1.0, 0.58, ndc.x)
                     * smoothstep(0.0, 0.38, ndc.y) * smoothstep(1.0, 0.62, ndc.y);
      vignette = 0.55 + 0.45 * vignette;

      float density = pow(clamp(f, 0.0, 1.0), 1.15) * 255.0;
      gl_FragColor = vec4(floor(density) / 255.0, fract(density), vignette, 1.0);
    }
  `;

  // Pass 2: every screen pixel, two texture reads.
  const glyphSrc = `
    precision highp float;

    uniform float     uCell;
    uniform vec2      uGrid;
    uniform float     uGlyphCount;
    uniform float     uIntensity;
    uniform sampler2D uField;
    uniform sampler2D uAtlas;

    void main() {
      vec2 cell   = floor(gl_FragCoord.xy / uCell);
      vec2 inCell = fract(gl_FragCoord.xy / uCell);
      vec4 field  = texture2D(uField, (cell + 0.5) / uGrid);
      float density  = field.r + field.g / 255.0;
      float vignette = field.b;

      float index = min(floor(density * uGlyphCount), uGlyphCount - 1.0);
      vec2 atlasUv = vec2((index + inCell.x) / uGlyphCount, 1.0 - inCell.y);
      float glyph = texture2D(uAtlas, atlasUv).r;

      float shade = glyph * (0.38 + 0.62 * density) * vignette * uIntensity;
      // Premultiplied white at alpha = shade.
      gl_FragColor = vec4(vec3(shade * shade), shade);
    }
  `;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  // Returns { program, <uniform name>: location, … }
  function link(fragmentSrc, uniforms) {
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertexSrc));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragmentSrc));
    gl.bindAttribLocation(program, 0, "position");   // shared by both passes
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    const pass = { program };
    uniforms.forEach((name) => { pass[name] = gl.getUniformLocation(program, name); });
    return pass;
  }

  let field, glyphs;
  try {
    field = link(fieldSrc, ["uResolution", "uTime", "uPointer", "uScroll", "uCell"]);
    glyphs = link(glyphSrc, ["uCell", "uGrid", "uGlyphCount", "uIntensity", "uField", "uAtlas"]);
  } catch (err) {
    console.warn("ascii-bg disabled:", err);
    canvas.remove();
    return;
  }

  // One triangle that covers the whole viewport.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // Glyph atlas: one 32x32 tile per character, white on black.
  const atlas = document.createElement("canvas");
  atlas.width = 32 * GLYPHS.length;
  atlas.height = 32;
  const actx = atlas.getContext("2d");
  actx.fillStyle = "#000";
  actx.fillRect(0, 0, atlas.width, atlas.height);
  actx.font = '23px ui-monospace, "SF Mono", Menlo, Consolas, monospace';
  actx.fillStyle = "#fff";
  actx.textAlign = "center";
  actx.textBaseline = "middle";
  for (let i = 0; i < GLYPHS.length; i++) actx.fillText(GLYPHS[i], 32 * i + 16, 17);

  function texture(unit, filter) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  // Unit 0: glyph atlas. Unit 1: the field, which stays the active unit so
  // resize() can reallocate it directly.
  texture(0, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  const fieldTex = texture(1, gl.NEAREST);
  const fieldBuffer = gl.createFramebuffer();

  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  const cell = CELL * dpr;
  gl.useProgram(field.program);
  gl.uniform1f(field.uCell, cell);
  gl.useProgram(glyphs.program);
  gl.uniform1f(glyphs.uCell, cell);
  gl.uniform1f(glyphs.uGlyphCount, GLYPHS.length);
  gl.uniform1i(glyphs.uAtlas, 0);
  gl.uniform1i(glyphs.uField, 1);

  let cols = 0;
  let rows = 0;
  function resize() {
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    cols = Math.max(1, Math.ceil(canvas.width / cell));
    rows = Math.max(1, Math.ceil(canvas.height / cell));
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fieldBuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fieldTex, 0);
    gl.useProgram(field.program);
    gl.uniform2f(field.uResolution, canvas.width, canvas.height);
    gl.useProgram(glyphs.program);
    gl.uniform2f(glyphs.uGrid, cols, rows);
  }
  resize();
  window.addEventListener("resize", resize);

  // Pointer in GL pixel space (origin bottom-left), eased towards the target.
  const pointer = { x: canvas.width / 2, y: canvas.height / 2, tx: canvas.width / 2, ty: canvas.height / 2 };
  window.addEventListener("pointermove", (e) => {
    pointer.tx = e.clientX * dpr;
    pointer.ty = (window.innerHeight - e.clientY) * dpr;
  }, { passive: true });

  const start = performance.now();
  let intensity = 0;
  let raf = 0;

  function frame() {
    raf = requestAnimationFrame(frame);
    // The game dialog covers the page: leave the GPU to it
    if (document.body.classList.contains("game-open")) return;

    pointer.x += (pointer.tx - pointer.x) * POINTER_EASE;
    pointer.y += (pointer.ty - pointer.y) * POINTER_EASE;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const scroll = maxScroll > 0 ? window.scrollY / maxScroll : 0;

    // Fade in on load; calmer further down, where there's more text to read
    const target = INTENSITY * (1 - 0.45 * scroll);
    intensity += (target - intensity) * 0.02;

    gl.bindFramebuffer(gl.FRAMEBUFFER, fieldBuffer);
    gl.viewport(0, 0, cols, rows);
    gl.useProgram(field.program);
    gl.uniform2f(field.uPointer, pointer.x, pointer.y);
    gl.uniform1f(field.uScroll, scroll);
    gl.uniform1f(field.uTime, (performance.now() - start) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(glyphs.program);
    gl.uniform1f(glyphs.uIntensity, intensity);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  raf = requestAnimationFrame(frame);

  // Don't burn GPU in hidden tabs.
  document.addEventListener("visibilitychange", () => {
    cancelAnimationFrame(raf);
    if (!document.hidden) raf = requestAnimationFrame(frame);
  });
})();

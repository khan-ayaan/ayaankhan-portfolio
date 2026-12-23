# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Personal portfolio for ayaankhan.dev — a one-page static site (hero, about, timeline, projects, skills, contact). No build step, no package manager. Plain HTML/CSS/JS; GSAP + ScrollTrigger and Three.js come from the jsDelivr CDN.

## Developing

Open `index.html` directly in a browser, or serve the folder:

```
python -m http.server 8000
```

Tests (Node's built-in runner, no dependencies): `node --test`. They cover the agent-facing files, `edge/worker.js` and the rules of the browser game.

Deployed via GitHub Pages from `main` / root, with the custom domain in `CNAME`. Pushing to `main` publishes the site.

## Architecture

- `index.html` — all content and markup. Sections are anchored (`#about`, `#timeline`, `#projects`, `#skills`, `#contact`) and numbered in their titles (01–05).
- `js/main.js` — one IIFE: custom cursor + magnetic hover, scroll reveals (see below), project accordions, AJAX Formspree submission.
- `js/hero-text.js` — particle text for the hero name (see below).
- `js/hero3d.js` — the 3D rings object and its scroll-driven journey (see below). Dynamically imports Three.js as an ES module only on desktop-class devices; otherwise adds `no-3d` to `<body>`, which shows a CSS gradient fallback instead.
- `js/ascii-bg.js` — full-page WebGL ASCII-glyph noise field behind everything (`#ascii-bg`, `z-index: -2`); swells and ripples around the cursor, drifts with scroll. Raw WebGL, self-contained, same motion gates. Two passes: the noise renders once per glyph cell into a tiny texture, then a cheap full-screen pass looks up the glyphs. Keep per-cell maths in the first pass; doing it per pixel cost about 11× the GPU time.
- `js/gym.js` — Escape the Gym, playable in a `<dialog>` (see below). Loaded on demand.
- `css/style.css` — dark monochrome theme, custom cursor, tooltips, reveal/accordion styles.
- `img/` — 16:9 project thumbnails (real screenshots of each project). Escape the Gym's is a lossless animated WebP of gameplay (`project-escape-the-gym-play.webp`, 768×432, recorded headless from the real game by a scripted bot, pillarboxed onto `--bg-soft`) inside a `<picture>` whose `prefers-reduced-motion: reduce` source swaps in a still `.webp` frame.
- `downloads/` — files visitors can download. `escape-the-gym.zip` is the pygame game (code, assets, README, requirements, the font's `OFL.txt`; no `leaderboard.json`, which holds classmates' names). Its size is quoted in the card's link text and in `index.html.md`; update both if the zip changes.
- `og-image.png` — 1200×630 link-preview image referenced by the `og:`/`twitter:` meta tags (absolute URLs). It's a headless-Chrome screenshot of `og/template.html`; edit the template and regenerate with the command in its header comment rather than editing the PNG.

Conventions that span files:

- **Monochrome palette**: strictly black/white/grey — `--accent` is light grey, not a color. Deliberate exceptions: the red Swiss-flag SVGs (national flag, content not accent), the Devicon skill logos (brand colors), and project thumbnails — which are held to the palette by a `grayscale(1)` filter at rest that releases to full color on card hover. Don't introduce color accents.
- **Motion gates**: every effect (custom cursor, particle text, 3D, ASCII field) is gated behind a "desktop-class" check — `(pointer: fine)` **or** `navigator.userAgentData.mobile === false` — plus no `prefers-reduced-motion`; the 3D additionally requires `innerWidth >= 768` at load. Keep new effects behind the same gates. The UA-CH half exists because Chrome on Windows touchscreen laptops reports `pointer: coarse` and `any-pointer: fine` = false even with a touchpad, which hid every effect on the owner's own laptop. Don't narrow it back to `(pointer: fine)` alone.
- **Behavior classes**: `.magnetic` / `.magnetic-card` opt into magnetic hover, `.reveal` into scroll-triggered fade-in, `.tooltip` + `data-tip` renders a CSS tooltip.
- Script order in `index.html` matters: GSAP + ScrollTrigger CDN scripts, then `main.js`, then `hero-text.js`, then `hero3d.js` (hero3d assumes GSAP globals exist; hero-text is self-contained).

## Project accordions

Each card follows the "custom accordion" pattern from modern-web-guidance (`accordion`, `search-hidden-content`): a `<button class="project__toggle">` *inside* the `<h3>` (a heading inside a button is invalid and screen readers drop it), and the collapsed `.project__body-inner` carries `hidden="until-found"` so find-in-page and `#:~:text=` links can still open it. `main.js` removes `hidden` before adding `.is-open` (so the grid-rows expand animates), restores it on the body's `transitionend` after closing, and listens for `beforematch` to sync `.is-open`/`aria-expanded`. The toggle's `::after` stretches over the whole `.project`, so the image and the head are one click target; the custom cursor frames the card for it. `.project__body` (`z-index: 1`) and `.project__play` (`z-index: 2`) sit above that overlay; anything else clickable added to a card needs the same. Never put `display`/`visibility` rules on `.project__body-inner`. In Safari (no `until-found`) it degrades to plain `hidden`: the accordion still works, the text just isn't findable while collapsed.

## Escape the Gym in the browser (`js/gym.js`)

A port of the pygame original in `downloads/escape-the-gym.zip`: same room, art (`img/gym/`, copied from the zip), speeds, sight radii and damage. Any `[data-play-gym]` button opens it; `main.js` imports the module on hover/focus/click, so nothing loads until someone wants to play.

- `createGame()` is the whole simulation and must stay DOM-free: `tests/gym.test.mjs` runs it in Node. If the Python game's numbers change, change them here and in the test.
- Scores live in memory only. The privacy text promises no local storage, so don't persist them without changing that text.
- While the dialog is open, `body.game-open` pauses the ASCII field and the 3D rings, and hides the custom cursor (it can't reach the top layer; the dialog uses the native one).
- Touch controls show on phones, and on touchscreen laptops only after the screen is touched (same UA-CH reason as the motion gates).

## Third-party scripts

The GSAP `<script>` tags are version-pinned with SRI (`integrity` sha384 + `crossorigin="anonymous"` + `referrerpolicy="no-referrer"`); a test enforces it. When bumping GSAP, recompute both hashes from the new files (`openssl dgst -sha384 -binary f.min.js | openssl base64 -A`) or the scripts are blocked and every effect dies. A `<meta name="referrer" content="strict-origin-when-cross-origin">` is the document-wide baseline.

## Reveal system (don't regress this)

`.reveal` elements are set to opacity 0 by JS and revealed by per-element once-only ScrollTriggers. Two guards prevent a full-screen black flash that plain `gsap.from` reveals caused:

1. Clicking any `#`-anchor link synchronously reveals every pending element between the current position and one viewport past the target *before* the smooth scroll starts (frame-rate independent).
2. On fast manual scrolls (`getVelocity() > 1800`), elements snap visible instead of tweening.

If you touch the reveal code, keep both paths.

## Hero particle text (`js/hero-text.js`)

On fine pointers without reduced motion, the `<h1 class="hero__name">` is re-rendered as a dot field: the heading's own computed font is drawn to an offscreen canvas, its alpha channel sampled every 4px into particles, and a bleed-padded overlay canvas (inside the h1, `pointer-events: none`) animates them — the cursor scatters dots within a 90px radius, released dots spring home. The real text stays in the DOM (painted `color: transparent` via `.has-particles`) for layout and screen readers; on touch it remains untouched as the visible static heading.

Constraints:

- The initial build runs directly off `document.fonts.ready` — **not** behind `requestAnimationFrame`, which never fires in occluded/background tabs and would leave the heading as plain text there. Only the interaction loop uses rAF (and stops entirely when dots are settled and the cursor is away).
- Sampling must wait for Space Grotesk (`fonts.ready`), or the dots trace the fallback font.

## Hero 3D scroll journey

The `#hero-canvas` is a `position: fixed` overlay (`z-index: -1`, so it weaves behind text). A single scrubbed tween (scrub 1.2) drives a Catmull-Rom spline through waypoints: hero right → About left → Timeline right → Projects left, deliberately pushing partly off-screen at the extremes. Each section entry triggers an eased glow/scale pulse. When Skills enters, the object fades out and `renderer.setAnimationLoop(null)` stops Three.js entirely; scrolling back restores it.

Two hard-won constraints:

- Never kill/rebuild ScrollTriggers during ScrollTrigger's own load-time refresh — it corrupts its internal state. The path build is deferred to `window.load` + a tick for this reason.
- WebGL ignores line widths (always 1px); the rings are thin `TorusGeometry` meshes, not `Line` objects, for real thickness.

## Verifying in a browser (automation gotcha)

Unfocused/automated Chrome windows throttle `requestAnimationFrame` to ~1fps — or suspend it entirely when occluded — which makes GSAP tweens, scrub smoothing, and ScrollTrigger updates look frozen or broken when they're fine. Reports of "black flash on nav", "smudges near headings", or the orb stuck over content from automated browsing sessions are this artifact. Verify scroll behavior with real clicks/scrolls (which focus the window), and check trigger state via JS (`ScrollTrigger.getAll()`, computed styles) rather than trusting screenshots of mid-animation states.

When extension-based screenshots fail (frozen renderer), `chrome.exe --headless=new --screenshot=... --window-size=1280,720 --virtual-time-budget=8000 <url>` is a reliable fallback for static captures. Note the hero is `min-height: 100svh`, so tall-window full-page shots show mostly hero; screenshot a minimal test page that links `css/style.css` to inspect a deeper section in isolation.

## Agent-facing files

- `index.html.md` — Markdown twin of the homepage (linked via `<link rel="alternate" type="text/markdown">`). **When you change visible content in `index.html`, update it too**; `tests/site.test.mjs` checks sections and project titles match.
- `llms.txt` (llmstxt.org format, with a "When to use this site" section), `sitemap.xml`, `Sitemap:` line in `robots.txt`.
- JSON-LD `@graph` (WebSite, ProfilePage, Person with contactPoint + PostalAddress) in the `index.html` head. When content changes, bump `ProfilePage.dateModified` and the sitemap `<lastmod>` together (a test enforces they match). Both must be a full ISO 8601 datetime with offset (`2026-12-08T00:00:00+01:00`), never a bare date — Search Console flags that as an invalid datetime.
- `404.html` — served by Pages for every missing path, so all its URLs are root-absolute.
- `.nojekyll` — stops Jekyll so `.md` files are served raw as `text/markdown`. Don't remove.
- `edge/worker.js` — Cloudflare Worker for `Accept: text/markdown` negotiation (homepage → `index.html.md`, Markdown 404 bodies, `Vary: Accept`). GitHub Pages can't do this itself; the worker only takes effect if the domain is proxied through Cloudflare and deployed with `edge/wrangler.toml`. Keep its 404 text in sync with `404.html`.

## SEO state

The site is deliberately indexable: `index.html` carries `<meta name="robots" content="index, follow">` (the owner flipped it from `noindex` on 2026-07-12) and robots.txt is permissive. Don't reintroduce `noindex` unless the owner asks.

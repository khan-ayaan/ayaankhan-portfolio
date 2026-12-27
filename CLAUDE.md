# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Personal portfolio for ayaankhan.dev — a one-page static site (hero, about, timeline, projects, skills, contact). No build step, no package manager. Plain HTML/CSS/JS; GSAP + ScrollTrigger and Lenis (smooth scrolling) come from the jsDelivr CDN.

## Developing

Open `index.html` directly in a browser, or serve the folder:

```
python -m http.server 8000
```

Tests (Node's built-in runner, no dependencies): `node --test`. They cover the agent-facing files, `edge/worker.js`, feedback mode and the rules of the browser game.

**After changing anything in `css/` or `js/`, run `node tools/version.mjs`.** It puts a fingerprint of each file behind its link (`style.css?v=…` in `index.html`, `404.html` and the imports in `main.js`). GitHub Pages lets browsers keep files for 10 minutes; without the fingerprint a visitor gets the new page with the old styles right after an update. A test fails if you forget.

Deployed via GitHub Pages from `main` / root, with the custom domain in `CNAME`. Pushing to `main` publishes the site.

## Architecture

- `index.html` — all content and markup. Sections are anchored (`#about`, `#timeline`, `#projects`, `#skills`, `#contact`).
- `js/ascii-bg.js` — the ASCII engine: the great ring (an armillary sphere), dunes and contour lines (see below). Raw WebGL2, self-contained.
- `js/hero-text.js` — the hero name, cut into tiles that scatter near the cursor, desktop only (see below).
- `js/decode.js` — `img[data-decode]` inside a `.frame` starts as ASCII and resolves into the photo once, on first view.
- `js/main.js` — one IIFE: Lenis, section title reveals (see below), current section in the nav, phone menu, project accordions, the year in the footer.
- `js/buttons.js` — hover, tap and focus of every button (see below).
- `js/flight.js` — the sent letter folds into a paper plane (see Contact postcard). Loaded on demand.
- `js/postcard.js` — the living ASCII Zürich on the contact postcard; `js/contact.js` — the letter next to it, sending, and the name form in the footer (see below).
- `js/feedback.js` — notes on the page itself with `/?feedback` (see below). Loaded on demand.
- `js/gym.js` — Escape the Gym, playable in a `<dialog>` (see below). Loaded on demand.
- `css/style.css` — dark monochrome theme: large type, hairlines instead of boxed cards, three large projects with a row of small ones below (`.project--small`; the last tile, `.project--more`, is a plain link to GitHub), tooltips, accordion styles. The timeline line uses a CSS scroll-driven animation inside `@supports`, so it costs no JS and is simply static elsewhere.
- `img/` — 16:9 project thumbnails (real screenshots of each project), shown in 16:9 frames so nothing is cropped. Escape the Gym's is a lossless animated WebP of gameplay (`project-escape-the-gym-play.webp`, 768×432, recorded headless from the real game by a scripted bot, pillarboxed onto `--bg-soft`) inside a `<picture>` whose `prefers-reduced-motion: reduce` source swaps in a still `.webp` frame.
- `downloads/` — files visitors can download. `escape-the-gym.zip` is the pygame game (code, assets, README, requirements, the font's `OFL.txt`; no `leaderboard.json`, which holds classmates' names). Its size is quoted in the card's link text and in `index.html.md`; update both if the zip changes.
- `img/ring-wide.webp`, `img/ring-tall.webp` — the finished ring for visitors without a graphics chip, drawn with `og/ring.html`. `STILL` in `ascii-bg.js` holds where the horizon and the centre are in them.
- `og-image.png` — 1200×630 link-preview image referenced by the `og:`/`twitter:` meta tags (absolute URLs). It's a headless-Chrome screenshot of `og/template.html`, which loads the real `js/ascii-bg.js` in reduced-motion mode (one still frame). Edit the template and regenerate with the command in its header comment rather than editing the PNG, then bump `?v=` in `index.html`. The template relies on the `.hero`, `.hero__kicker` and `data-quiet` hooks and on the hero pose's `x: 0.56`; if those change in the engine, check the image too.

Conventions that span files:

- **Monochrome palette**: strictly black/white/grey — `--accent` is light grey, not a color. Deliberate exceptions: the red Swiss-flag SVGs (national flag, content not accent) and the project thumbnails, which are held to the palette by a `grayscale(1)` filter at rest and release to full color on hover, on keyboard focus and while their card is open (phones have no hover). The skill logos are one-color shapes from jsDelivr (pinned versions, covered by the privacy text), painted white by a filter: the owner wants them white and in boxes. Don't introduce color accents.
- **Motion gates**: an inline script in the `index.html` head sorts visitors into three groups before first paint, and the scripts repeat the same test:
  - `html.fx` — desktop-class: `(pointer: fine)` **or** `navigator.userAgentData.mobile === false`. Gets everything: Lenis, tile text, the ASCII engine behind the whole page.
  - `html.fx-lite` — phones and tablets. The ASCII engine runs only in the hero and the footer; native scrolling, plain hero name.
  - neither class — `prefers-reduced-motion`. One still ASCII frame in the hero, nothing moves. Visitors **without a graphics chip** end up here too: `ascii-bg.js` asks for WebGL2 with `failIfMajorPerformanceCaveat`, and if that fails it removes both classes and draws a finished picture of the ring (`STILL`), because the processor would need about 65 ms per frame and block the page. It goes onto a canvas, not into an `<img>`, so it never counts as the page's largest content. `hero-text.js` and `postcard.js` make the same check. Google's PageSpeed test runs on such a machine.

  One-off reveals (section titles, `decode.js`) only check reduced motion. Keep new effects behind the same gates. The UA-CH half exists because Chrome on Windows touchscreen laptops reports `pointer: coarse` and `any-pointer: fine` = false even with a touchpad, which hid every effect on the owner's own laptop. Don't narrow it back to `(pointer: fine)` alone.
- **Behavior classes**: `.reveal` opts into the scroll-triggered reveal (only the section titles use it), `.tooltip` + `data-tip` renders a CSS tooltip.
- **`data-quiet`** marks text the ASCII engine must stay clear of: it dims itself around those boxes. Put it on any new block of text that sits straight on the backdrop. At most 10 can be near the viewport at once (`QUIET`); any beyond that are ignored.
- Script order in `index.html` matters (all are `defer`, which keeps the order and never blocks the first paint): `ascii-bg.js` comes first, so the intro doesn't wait for a CDN, and the GSAP, ScrollTrigger and Lenis CDN scripts come before `main.js`. The other scripts are self-contained; `contact.js` talks to `ascii-bg.js` and `postcard.js` only through window events.

## Buttons (`js/buttons.js`)

The owner wants an animation on **every** button, on hover. One system: `.btn`, or `.ink` on anything else that is pressed. Ink floods in from the spot where the cursor entered and drains to where it left, the label rolls over letter by letter, arrows fly in the direction they point, `.btn` leans a little towards the cursor. `--ink` and `--on-ink` are the two colors.

- **State is the class `.is-hot`, set from pointer events, never a `(hover: hover)` media query**: the owner's laptop reports no hover at all. Fingers get the ink for the length of a tap, the keyboard on focus.
- The label is cut into letters on the first hover only (`split`), so the page itself keeps plain text. The word stays in `.sr-only`. Styles on `span`s inside a button must therefore be as narrow as `.letter__topics .ink`, or they hit the letters too.
- `.project` and the letter's topics are hosts for the `.ink` inside them.

## Intro (`html.intro`)

One headline, one camera, one clock. The real `<h1>` stands alone on black, its letters rise like the section titles, then a single camera move takes it to its place while the ring rises above it. 2.5 s, five times faster after any click, key or scroll.

The first version typed the name in a second, monospaced font, zoomed out of huge characters and faded the real headline in afterwards. The owner's verdict: not clean, doesn't sync. So: **never a second copy of the name, a second typeface or a second clock.**

- The inline script in the `index.html` head decides: not with reduced motion, on reload, back, a `#` link, `?feedback`, or when coming from the site itself. Nothing is stored (the privacy text says the feedback notes are the only storage). It also creates the canvas (`window.asciiCanvas`), because without a graphics chip there is no intro and that must be known before the first paint.
- `startIntro()` in `ascii-bg.js` waits for Space Grotesk, then builds everything out of Web Animations. `MOVE` is the headline's; `render()` reads that animation's progress and puts the ring, the horizon and the dimmed areas through the same movement (`through()`). The ring starts building with the move and closes when the name lands.
- The rising letters are drawn with CSS (`data-letter`) in `.hero__letters`, at the measured place of each real letter, and removed at the end. The `<h1>` behind them is painted in the page's color, so the browser counts it as the largest content from the start.
- On a first visit the ring is still being compiled (see ASCII engine). The headline then waits alone on black (`intro.held`), for `PATIENCE` ms at most, and `setOff()` lets the camera go as soon as the first picture is really drawn (a GPU fence says so). If it takes longer or the visitor does something, the camera goes alone and the ring builds itself once the name has landed.
- `intro:done` tells `hero-text.js` that it may build its tiles. No animation may stay on the nav afterwards: a transform there would trap its phone menu.
- **The page must never stay empty**: CSS shows everything after 2.5 s if the engine never started, a timer ends a stuck intro after 5 s, and leaving the hero ends it too. Keep all three.

## Project accordions

Each card follows the "custom accordion" pattern from modern-web-guidance (`accordion`, `search-hidden-content`): a `<button class="project__toggle">` *inside* the `<h3>` (a heading inside a button is invalid and screen readers drop it), and the collapsed `.project__body-inner` carries `hidden="until-found"` so find-in-page and `#:~:text=` links can still open it. `main.js` removes `hidden` before adding `.is-open` (so the grid-rows expand animates), restores it on the body's `transitionend` after closing, and listens for `beforematch` to sync `.is-open`/`aria-expanded`. The toggle's `::after` stretches over the whole `.project`, so the image and the head are one click target. `.project__body` (`z-index: 1`) and `.project__play` (`z-index: 2`) sit above that overlay; anything else clickable added to a card needs the same. Never put `display`/`visibility` rules on `.project__body-inner`. In Safari (no `until-found`) it degrades to plain `hidden`: the accordion still works, the text just isn't findable while collapsed.

## Escape the Gym in the browser (`js/gym.js`)

A port of the pygame original in `downloads/escape-the-gym.zip`: same room, art (`img/gym/`, copied from the zip), speeds, sight radii and damage. Any `[data-play-gym]` button opens it; `main.js` imports the module on hover/focus/click, so nothing loads until someone wants to play.

- `createGame()` is the whole simulation and must stay DOM-free: `tests/gym.test.mjs` runs it in Node. If the Python game's numbers change, change them here and in the test.
- Scores live in memory only. The privacy text names the feedback notes as the only local storage, so don't persist them without changing that text.
- While the dialog is open, `body.game-open` pauses the ASCII engine.
- Touch controls show on phones, and on touchscreen laptops only after the screen is touched (same UA-CH reason as the motion gates).

## Third-party scripts

The GSAP and Lenis `<script>` tags are version-pinned with SRI (`integrity` sha384 + `crossorigin="anonymous"` + `referrerpolicy="no-referrer"`); a test enforces it. When bumping one, recompute its hash from the new file (`openssl dgst -sha384 -binary f.min.js | openssl base64 -A`) or the scripts are blocked and every effect dies. A `<meta name="referrer" content="strict-origin-when-cross-origin">` is the document-wide baseline.

Every outside service the page loads from or sends to must be named in the Legal & Privacy text with its company and country (Swiss law, FADP). A test lists them and fails when a new host appears.

## Reveal system (don't regress this)

`.reveal` elements are hidden by JS and revealed by per-element once-only ScrollTriggers. Section titles, the only ones left, are split into letters that rise out of a clip; any other `.reveal` element fades in (`hide`/`settle`/`reveal` in `main.js` handle both kinds). The whole word stays available to screen readers in an `.sr-only` span. Two guards prevent a full-screen black flash that plain `gsap.from` reveals caused:

1. Clicking any `#`-anchor link synchronously reveals every pending element between the current position and one viewport past the target *before* the smooth scroll starts (frame-rate independent).
2. On fast manual scrolls (`getVelocity() > 1800`), elements snap visible instead of tweening.

If you touch the reveal code, keep both paths.

## ASCII engine (`js/ascii-bg.js`)

One WebGL2 canvas (`#ascii-bg`, `z-index: -1`; the page color lives on `html`, not `body`, or it would cover the canvas). It draws an armillary sphere as big as a building, ray-marched and lit, rising out of dunes in the hero and the footer, with contour lines behind the sections between.

- **Two passes.** Pass 1 runs once per character cell (about 20,000 fragments on a laptop) and does all the maths. Pass 2 covers the screen and only copies glyph pixels. Keep per-cell work in pass 1; the same maths per pixel would cost over 100× as much.
- **Cell size** comes from `cellFor(width)`: 4×7 CSS px below 600 px, 6×11 up to 2200, 8×14 above, so the ring always has enough characters to read as a ring.
- **Canvas size** comes from the canvas's own box, unrounded, times the device pixel ratio. `innerWidth` includes the scrollbar, and whole CSS px miss the screen's pixels at 125 % scaling; both once made the browser rescale the canvas, which blurs every character.
- **Glyphs** are the letters of "Ayaan Khan, Zürich" plus punctuation. The atlas is drawn at the cell's exact device-pixel size (sharp, no filtering), and each glyph's real ink is measured to build an even brightness ramp in whatever monospace font the visitor has.
- **Pass 1 is a ping-pong buffer**: it reads its own last frame for the afterglow and the cursor's wake. Clicks add ripples.
- **Construction**: on load the rings are built one by one, inner first, while characters stream in (`CONSTRUCTION`, 1.9 s; the owner found 4.2 s too slow). A pose's `build` (0–1) caps how much stands, which is how the footer rebuilds it with the scroll.
- **Scroll journey** (desktop-class): `POSES` holds one pose per section id: position, size, glow, `align` (0 = sphere, 1 = flat orrery), `pitch`, `terrain`, camera (`cam` below 1 = inside the rings, `lens`, `rise`), `build`, `dune`, and `unroll`/`turn`/`logo` (rings opened into lines, their direction, the AK logo). It holds within a section and moves between them: built in the hero, flown into for About, flat for the Timeline and opened into lines while you read down it (waypoint `strand`), turned into each project at Projects (next point), lines again behind Contact. In the footer the lines form the AK logo (`mark`), which the owner wants to stay for more than one screen of scrolling, then the ring is rebuilt (`gather`, `finale`). A test checks that every pose except the three waypoints has its element.
- **At Projects the ring becomes the projects**: a deck of slides (Oratis, also beside the title), a barbell (Escape the Gym), three linked rings around one job (Trio), a notch playing a song (Holm). `data-form` on a card names its shape; `FORMS` says how the same four rings and the core build it, `STAGES` how it sits in the free space under the card's text. Nothing is faded or swapped: every ring's outline (`uForm`: ring, plate, slide or pill, all one formula in `band()`), place and rotation are blended, one ring after the other. A new project needs an entry in both, in `MADE`, a weight in the poses' list of numbers and its surface in `sphere()`.
  - The room comes from CSS: on `.fx` above 860px the big cards are one screen tall (`min-height`, which `stages()` reads) and the small ones have space above them for the notch. Without that room, and on phones, the ring stays away.
  - A shape scrolls with its card (`ride`, `page`) and fades out while the card is open, because the text takes its place.
  - Check a tall window too (900×1100, or a monitor on its side): there the title and two cards are on screen at once, and keys placed by the height of the window get out of order.
  - Loose characters flying in during the change were tried and looked like dirt.
- **Compiling the shader is the slowest thing on the page**: 1 to 2 s on an Intel Iris Xe on the very first visit, cached by the browser afterwards. It happens in the background, and **any question about a program before `ready()` says yes (`LINK_STATUS`, a uniform, a draw) stops the whole page** until it is done. Only `adopt()` asks. Firefox can't say when it is done, so there the page appears first and the wait falls into the moment the headline stands alone.
- Keep the shader cheap to compile. Microsoft's compiler copies every function into each place that calls it and writes loops out round by round. Hence `START` (a zero it can't see through), the table of random numbers (`noiseTable()`, the same formula as `hash()`), and `scene()` called from as few places as possible (see `normalAt()`).
- **Hero and footer sizes are fitted, not fixed**: `colossal()` works out `y`, `r` and `dune` from where the text sits, so the horizon is always just above it. It reads `.hero__kicker` and `#ring-form` (or the footer's first `<p>`); keep them.
- Section positions are cached and re-measured by a `ResizeObserver`, so opening a card doesn't break them. The footer's tall empty area for the closing scene is CSS padding (`.fx` / `.fx-lite`).
- **Phones and tablets**: the same single canvas is moved into the hero or the footer (`.is-hosted`), whichever is on screen, builds up again there, and stops in between. In the footer it starts as the AK logo and turns into the ring by itself.
- **Frame rate**: about 60 fps while a desktop page is used, 30 when idle and on phones, 0 in hidden tabs, off screen and behind the game. If the GPU can't keep up it lowers its own resolution.
- **Reduced motion** gets one still frame inside the hero, no loop. Without WebGL2, `body.no-field` shows a CSS gradient.

## Contact postcard (`js/postcard.js`, `js/contact.js`)

A white postcard, the one light surface on the page. `.postcard` redefines the color variables, so the normal rules turn into ink on paper. The form is an ordinary form that also works without JS.

- `js/contact.js` is the letter: the figure's answers in the speech bubble (`#contact-answer`), sending, the postmark, and the name form in the footer. It tells the picture what's going on with a `postcard` event (`{ mood }`: idle, wave, website, idea, run, read, sent).
- `js/postcard.js` is the picture: Zürich in greys on a tiny canvas, one pixel per character, which a small WebGL2 shader writes as letters. The sky, the clock and the caption follow the real time in Zürich. It draws about 15 times a second and only while on screen; reduced motion gets a still picture per mood; without WebGL2 the small canvas is shown enlarged. Don't go back to `fillText` per letter: it took over 20 ms a frame.
- The card tilts in with a CSS scroll-driven animation. **Never add `.reveal` to it**: GSAP would bake the tilt into its own transform and the card stays crooked. `#contact` clips sideways, or the tilted card makes the page wider than a phone.
- "Merci", the paper plane and the postmark come only after Formspree has accepted the message. On an error the text stays in the form.
- `js/flight.js` is the plane: `copyLetter()` draws the filled form onto a texture, `pieces()` cuts the sheet along the creases of a classic dart, `folded()` turns each piece about its crease, `SCORE` holds the timing. `postcard.js` carries on with the same plane in ASCII. `body.letter-flies` pauses the ring meanwhile. **If the look of the form changes, change `copyLetter()` too**: at `fly.at(0)` the copy must lie exactly on the real form (`fly.at(seconds)` freezes the flight, `fly.go()` lets it run on). Without WebGL2, with reduced motion or in a hidden tab the letter is simply stamped.
- **The robot trap** is the hidden `homepage` field. The owner wants to see every message, so nothing is ever thrown away: `contact.js` only puts "[Robot?]" in the email's subject. Never name it `_gotcha` (Formspree deletes those silently), and hide it with `.sr-only`, not `display: none`, which robots recognise.
- Every field sent must be named in the Legal & Privacy text, and the consent checkbox must stay (see the comment in `index.html`).

## Ring from a name

The footer form (`#ring-form`, shown only where the ring runs) rebuilds the closing ring out of the visitor's name. `js/contact.js` hands it over with a `ring:name` event (`{ name, build, show }`); the name typed in the letter is used too. The engine then writes the whole field in those letters, and `drawWord()` puts the name in huge letters in front of the ring, on one line or one word per line, whichever is bigger. The name never leaves the page.

## Feedback mode (`js/feedback.js`)

`/?feedback` lets the owner click any spot and leave a numbered note, then copy all notes as one text. `main.js` imports it only with that parameter. Notes stay in that browser's local storage and are never sent. It's the site's only storage, and the privacy text says so: keep both in step.

## Hero name (`js/hero-text.js`)

Desktop-class only; everyone else keeps the plain `<h1>`. It is redrawn at the exact position of every character, cut into 4px tiles, and drawn as WebGL points that each show their own piece of the text. With all tiles at home it's identical to normal type. The real text stays in the DOM, painted transparent via `.has-tiles`. The loop stops when tiles are home and the cursor is away.

- The tiles don't animate in: the plain text shows until they are built. After the intro they wait until it has landed (`intro:done`).
- Wait for Space Grotesk by name (`document.fonts.load`, 2 s at most), or the tiles trace the fallback font.
- The build runs directly off that promise, **not** in `requestAnimationFrame`, which never fires in occluded tabs.
- **A rAF timestamp can be earlier than a `performance.now()` taken before it.** Clamp time steps at 0.

## Verifying in a browser (automation gotcha)

Unfocused/automated Chrome windows throttle `requestAnimationFrame` to ~1fps — or suspend it entirely when occluded — which makes GSAP tweens, CSS transitions, scrub smoothing, and ScrollTrigger updates look frozen or broken when they're fine. Reports of "black flash on nav" or half-open cards from automated browsing sessions are this artifact. Verify scroll behavior with real clicks/scrolls (which focus the window), and check trigger state via JS (`ScrollTrigger.getAll()`, computed styles) rather than trusting screenshots of mid-animation states.

When extension-based screenshots fail (frozen renderer), `chrome.exe --headless=new --screenshot=... --window-size=1280,720 --virtual-time-budget=8000 <url>` is a reliable fallback for static captures. Note the hero is `min-height: 100svh`, so tall-window full-page shots show mostly hero; screenshot a minimal test page that links `css/style.css` to inspect a deeper section in isolation.

## Agent-facing files

- `index.html.md` — Markdown twin of the homepage (linked via `<link rel="alternate" type="text/markdown">`). **When you change visible content in `index.html`, update it too**; `tests/site.test.mjs` checks sections and project titles match.
- `llms.txt` (llmstxt.org format, with a "When to use this site" section), `sitemap.xml`, `Sitemap:` line in `robots.txt`.
- JSON-LD `@graph` (WebSite, ProfilePage, Person with contactPoint + PostalAddress) in the `index.html` head. When content changes, bump `ProfilePage.dateModified` and the sitemap `<lastmod>` together (a test enforces they match). Both must be a full ISO 8601 datetime with offset (`2026-12-08T00:00:00+01:00`), never a bare date — Search Console flags that as an invalid datetime.
- `404.html` — served by Pages for every missing path, so all its URLs are root-absolute.
- `.nojekyll` — stops Jekyll so `.md` files are served raw as `text/markdown`. Don't remove.
- `edge/worker.js` — Cloudflare Worker for `Accept: text/markdown` negotiation (homepage → `index.html.md`, Markdown 404 bodies, `Vary: Accept`). GitHub Pages can't do this itself; the worker only takes effect if the domain is proxied through Cloudflare and deployed with `edge/wrangler.toml`. Keep its 404 text in sync with `404.html`.

## SEO state

The site is deliberately indexable: `index.html` carries `<meta name="robots" content="index, follow, max-image-preview:large">` (the owner flipped it from `noindex` on 2026-07-12) and robots.txt is permissive. Don't reintroduce `noindex` unless the owner asks.

What follows from Google's guides (SEO Starter Guide, the guide to generative AI features, "2026 Marketer's Non-Technical Guide to SEO in AI Search"), read in December 2026:

- **One statement everywhere.** Google's AI answers mix wording from every part of the page, so the role reads the same in the hero, About, Timeline, meta description, JSON-LD, `index.html.md` and `llms.txt`: software engineering apprentice at Google, cofounder and CTO of Avtoris. Change it in all of them.
- **JSON-LD only says what visitors can read** on the page (a test compares `worksFor` with the About facts).
- **Every project picture has an alt text**, and every project link names its target ("Oratis on GitHub", not "Source on GitHub"). Tests check both.
- `primaryImageOfPage` points to the portrait, because Google advises against preview pictures with text and `og-image.png` has some. `img/ayaan-khan-square.webp` is the square crop Google asks for next to the original.
- The letters of the section titles are drawn with CSS (`data-letter`). As real text, Google would read "AboutAbout".
- Google ignores `llms.txt` and the Markdown twin. They are for other AI tools.

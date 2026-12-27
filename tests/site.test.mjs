// Static checks for the machine-readable files. Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { PAGES, versioned } from '../tools/version.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
// Normalize CRLF: Git for Windows (core.autocrlf) checks these files out with \r\n
const read = (p) => readFileSync(join(root, p), 'utf8').replace(/\r\n/g, '\n');
const html = read('index.html');

const SITE = 'https://ayaankhan.dev';

// Every same-site URL must point at a real file, or at an id on the homepage.
function assertResolves(url, where) {
  const { pathname, hash } = new URL(url, SITE);
  const file = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  assert.ok(existsSync(join(root, file)), `${where}: ${url} has no file ${file}`);
  if (hash && file === 'index.html') {
    assert.match(html, new RegExp(`id="${hash.slice(1)}"`), `${where}: ${url} anchor missing`);
  }
}

function jsonLd() {
  const m = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  assert.ok(m, 'no JSON-LD block in index.html');
  return JSON.parse(m[1]);
}

test('JSON-LD describes the site owner as a Person', () => {
  const data = jsonLd();
  assert.equal(data['@context'], 'https://schema.org');
  const person = data['@graph'].find((n) => n['@type'] === 'Person');
  assert.ok(person, 'Person node missing');
  assert.equal(person.name, 'Ayaan Khan');
  assert.equal(person.url, `${SITE}/`);
  assert.ok(person.description.length > 20);
  assert.ok(person.sameAs.includes('https://github.com/khan-ayaan'));
  // Every profile named to Google is also linked on the page and in the files for agents
  for (const url of person.sameAs) {
    assert.ok(html.includes(`href="${url}"`), `not linked: ${url}`);
    for (const f of ['index.html.md', 'llms.txt']) assert.ok(read(f).includes(url), `${f} misses ${url}`);
  }
  for (const image of person.image) assertResolves(image, 'JSON-LD image');
  // Google: structured data has to match what visitors can read
  for (const { name } of person.worksFor) assert.match(html, new RegExp(`<li><span>\\w+</span>[^\\n]*${name}`), `${name} is not in the About facts`);
});

test('JSON-LD carries contactPoint and PostalAddress', () => {
  const person = jsonLd()['@graph'].find((n) => n['@type'] === 'Person');
  assert.equal(person.contactPoint['@type'], 'ContactPoint');
  assert.ok(person.contactPoint.contactType);
  assert.match(person.contactPoint.email, /^[^@\s]+@[^@\s]+$/);
  assert.ok(html.includes(`mailto:${person.contactPoint.email}`), 'contact email must match the visible one');
  assert.equal(person.address['@type'], 'PostalAddress');
  assert.equal(person.address.addressCountry, 'CH');
  assert.ok(person.address.addressLocality);
});

test('JSON-LD @id references all resolve within the graph', () => {
  const graph = jsonLd()['@graph'];
  const ids = new Set(graph.map((n) => n['@id']));
  const refs = JSON.stringify(graph).matchAll(/\{"@id":"([^"]+)"\}/g);
  for (const [, id] of refs) assert.ok(ids.has(id), `dangling @id ${id}`);
});

test('head links to the Markdown twin and sitemap', () => {
  assert.match(html, /<link rel="alternate" type="text\/markdown" href="https:\/\/ayaankhan\.dev\/index\.html\.md">/);
  assert.match(html, /<meta name="robots" content="index, follow, max-image-preview:large">/);
  assertResolves('/index.html.md', 'alternate link');
});

test('sitemap.xml is a valid urlset whose lastmod matches the page', () => {
  const xml = read('sitemap.xml');
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
  assert.match(xml, /<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const lastmods = [...xml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
  assert.deepEqual(locs, [`${SITE}/`]);
  assert.equal(lastmods.length, locs.length);
  // Full ISO 8601 datetime with offset: Search Console flags a bare date as
  // "Invalid datetime value for dateModified" on the ProfilePage.
  for (const d of lastmods) {
    assert.match(d, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/);
    assert.ok(!Number.isNaN(Date.parse(d)), `unparseable lastmod ${d}`);
  }
  const page = jsonLd()['@graph'].find((n) => n['@type'] === 'ProfilePage');
  assert.equal(page.dateModified, lastmods[0], 'bump sitemap lastmod and ProfilePage dateModified together');
});

test('robots.txt allows crawling and advertises the sitemap', () => {
  const robots = read('robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Allow: \/$/m);
  assert.match(robots, /^Sitemap: https:\/\/ayaankhan\.dev\/sitemap\.xml$/m);
  assert.doesNotMatch(robots, /^Disallow: \/$/m);
});

test('llms.txt follows the llmstxt.org structure', () => {
  const lines = read('llms.txt').split('\n');
  assert.match(lines[0], /^# \S/, 'must open with an H1');
  const firstContent = lines.slice(1).find((l) => l.trim());
  assert.match(firstContent, /^> \S/, 'H1 must be followed by a blockquote summary');
  // Before the first H2: no further headings. After it: H2 sections of link lists.
  const firstH2 = lines.findIndex((l) => l.startsWith('## '));
  assert.ok(firstH2 > 0);
  for (const l of lines.slice(1, firstH2)) assert.doesNotMatch(l, /^#/);
  for (const l of lines.slice(firstH2)) {
    if (!l.trim() || l.startsWith('## ')) continue;
    const m = l.match(/^- \[([^\]]+)\]\(([^)]+)\)(: .+)?$/);
    assert.ok(m, `not a file-list item: ${l}`);
    if (m[2].startsWith(SITE)) assertResolves(m[2], 'llms.txt');
  }
});

test('llms.txt has specific when-to-use guidance', () => {
  const txt = read('llms.txt');
  const section = txt.split(/^## /m).find((s) => s.startsWith('When to use'));
  assert.ok(section, 'missing "When to use" section');
  const items = section.split('\n').filter((l) => l.startsWith('- '));
  assert.ok(items.length >= 3);
  for (const item of items) assert.match(item, /: Use when /, `item lacks when-to-use guidance: ${item}`);
});

test('index.html.md mirrors the homepage content', () => {
  const md = read('index.html.md');
  assert.match(md, /^# Ayaan Khan\n/);
  const sections = [...html.matchAll(/<h2 class="section__title[^"]*"[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1]);
  assert.equal(sections.length, 5);
  for (const s of sections) assert.ok(md.includes(`\n## ${s}\n`), `Markdown missing section ${s}`);
  const projects = [...html.matchAll(/<h3 class="project__title"><button[^>]*>([^<]+)<\/button><\/h3>/g)].map((m) => m[1]);
  assert.equal(projects.length, 4);
  for (const p of projects) assert.ok(md.includes(`\n### ${p}\n`), `Markdown missing project ${p}`);
  for (const [, url] of md.matchAll(/\]\((https:\/\/ayaankhan\.dev[^)]*)\)|<(https:\/\/ayaankhan\.dev[^>]*)>/g)) {
    if (url) assertResolves(url, 'index.html.md');
  }
});

test('every local href/src/srcset in index.html points at a real file', () => {
  for (const [, url] of html.matchAll(/(?:href|src|srcset)="([^"#:]+)(?:\?[^"]*)?"/g)) {
    assertResolves(`/${url}`, 'index.html');
  }
});

test('project accordions: toggle inside the heading, body hidden until found', () => {
  const cards = html.split('<article class="project').slice(1);
  assert.equal(cards.length, 4);
  for (const card of cards) {
    assert.match(card, /<h3 class="project__title"><button type="button" class="project__toggle" aria-expanded="false">/);
    assert.match(card, /<div class="project__body-inner" hidden="until-found">/);
  }
});

test('pictures are described, links say where they lead', () => {
  for (const [tag] of html.matchAll(/<img [^>]*data-decode[^>]*>/g)) assert.match(tag, / alt="[^"]{15,}"/, `needs an alt text: ${tag}`);
  const labels = [...html.matchAll(/<div class="project__links">([\s\S]*?)<\/div>/g)]
    .flatMap(([, links]) => [...links.matchAll(/<a [^>]*>([^<]+)<\/a>/g)].map((m) => m[1]));
  assert.ok(labels.length >= 5);
  assert.equal(new Set(labels).size, labels.length, 'two project links read the same');
});

test('no script blocks the first paint', () => {
  for (const [tag] of html.matchAll(/<script [^>]*src=[^>]*>/g)) assert.match(tag, /^<script defer /, tag);
});

test('versioned CDN scripts carry Subresource Integrity', () => {
  const scripts = [...html.matchAll(/<script defer src="https:\/\/[^"]+"[^>]*>/g)].map((m) => m[0]);
  assert.ok(scripts.length >= 2);
  for (const tag of scripts) {
    assert.match(tag, / integrity="sha384-[A-Za-z0-9+/]{64}"/, `missing SRI: ${tag}`);
    assert.match(tag, / crossorigin="anonymous"/, `SRI needs crossorigin: ${tag}`);
  }
});

test('decoding images sit in a .frame, and effect scripts load', () => {
  const imgs = [...html.matchAll(/<img [^>]*data-decode[^>]*>/g)];
  assert.equal(imgs.length, 5, 'portrait + 4 projects');
  for (const m of imgs) {
    const box = html.slice(0, m.index).match(/<div class="([^"]*)"[^>]*>(?:(?!<div)[\s\S])*$/);
    assert.match(box[1], /(^| )frame( |$)/, `decode.js needs a .frame around ${m[0]}`);
  }
  for (const f of ['ascii-bg', 'hero-text', 'decode', 'postcard', 'contact', 'buttons', 'main']) assert.match(html, new RegExp(`<script defer src="js/${f}\\.js\\?v=\\w+"></script>`));
});

test('css and js links carry the fingerprint of the current files', () => {
  for (const page of PAGES) {
    assert.match(read(page), /\.(css|js)\?v=[0-9a-f]{8}["']/, `${page} has no versioned link`);
    assert.ok(readFileSync(join(root, page), 'utf8') === versioned(page), `${page} is out of date, run: node tools/version.mjs`);
  }
});

test('every ASCII pose belongs to an element on the page', () => {
  const poses = read('js/ascii-bg.js').match(/const POSES = \{([\s\S]*?)\n  \};/)[1];
  const ids = [...poses.matchAll(/^    (\w+):/gm)].map((m) => m[1]);
  assert.ok(ids.length >= 6);
  // These are waypoints between sections, not sections
  for (const id of ids.filter((i) => !['strand', 'mark', 'gather'].includes(i))) assert.match(html, new RegExp(`id="${id}"`), `pose "${id}" has no element`);
});

test('the ring has a shape for every project that asks for one', () => {
  const engine = read('js/ascii-bg.js');
  const asked = [...html.matchAll(/<article class="project[^"]*" data-form="(\w+)"/g)].map((m) => m[1]);
  const stages = [...engine.match(/const STAGES = \{([\s\S]*?)\n  \};/)[1].matchAll(/^    (\w+):/gm)].map((m) => m[1]);
  assert.ok(asked.length >= 4);
  assert.deepEqual(asked, stages, 'data-form in index.html and STAGES in ascii-bg.js, in the order of the page');
  // The order in which the shader gets them
  assert.deepEqual(JSON.parse(engine.match(/const MADE = (\[.*?\]);/)[1]), stages);
  const forms = engine.match(/const FORMS = \{([\s\S]*?)\n  \};/)[1];
  for (const form of stages) assert.match(forms, new RegExp(`^    ${form}\\(t, leanX, leanY\\) \\{`, 'm'), `no form "${form}"`);
  // The big cards get their room only where the ring runs, and the engine reads it from there
  assert.match(read('css/style.css'), /\.fx body:not\(\.no-field\) \.project\[data-form\]:not\(\.project--small\) \{[^}]*min-height/);
});

test('the intro cannot leave the page empty', () => {
  const css = read('css/style.css'), engine = read('js/ascii-bg.js');
  for (const [part, name] of [[':is(.hero__kicker, .hero__foot, .nav)', 'unseen'], ['.hero__name', 'unwritten']]) {
    assert.ok(css.includes(`.intro ${part} { animation: ${name} 0s 2.5s backwards; }`), `${part} shows by itself if the engine never starts`);
  }
  assert.match(engine, /setTimeout\(\(\) => endIntro\(\), 5000\)/, 'a stuck intro is ended');
  assert.match(engine, /if \(next !== hero\) endIntro\(\);/, 'leaving the hero ends it');
  // It waits for nothing but the page itself
  assert.ok(html.indexOf('js/ascii-bg.js') < html.indexOf('gsap.min.js'), 'ascii-bg.js comes before the CDN scripts');
});

test('a first visit does not stand still while the ring is compiled', () => {
  const engine = read('js/ascii-bg.js');
  // Asking about a program before it is ready stops the whole page. Only
  // collect() asks, and only adopt() calls it, once ready() has said yes
  assert.doesNotMatch(engine, /COMPILE_STATUS/);
  assert.equal(engine.match(/LINK_STATUS/g).length, 1);
  assert.match(engine, /COMPLETION_STATUS_KHR/);
  assert.match(engine, /if \(!field && ready\(\) && !intro\?\.alone\) \{\s*if \(!adopt\(\)\) return;/);
  // The camera does not wait for it forever, and is home before the intro is cut short
  const patience = +engine.match(/const PATIENCE = (\d+)/)[1];
  const [, , duration] = engine.match(/const MOVE = \{ delay: (\d+), duration: (\d+)/);
  assert.ok(patience + +duration < 5000);
  // noise() wraps around the table with a bit mask
  const noise = +engine.match(/const NOISE = (\d+)/)[1];
  assert.equal(noise & (noise - 1), 0, 'NOISE is a power of two');
});

test('the canvas has exactly the pixels it is shown on', () => {
  // innerWidth includes the scrollbar; rounded CSS px are off at 125 % scaling
  const resize = read('js/ascii-bg.js').match(/  function resize\(\) \{[\s\S]*?\n  \}\n/)[0].replace(/\/\/.*/g, '');
  assert.doesNotMatch(resize, /innerWidth|innerHeight/);
  assert.match(resize, /canvas\.width = Math\.round\(shown\.width \* dpr\)/);
  assert.match(resize, /canvas\.height = Math\.round\(shown\.height \* dpr\)/);
});

test('the intro moves the real headline and nothing else', () => {
  const engine = read('js/ascii-bg.js');
  // startIntro() takes the first text node apart letter by letter
  assert.match(html, /<h1 class="hero__name" data-quiet>Ayaan Khan<\/h1>/);
  assert.match(engine, /hero\.querySelector\("\.hero__name"\)/);
  // One clock: the picture reads its progress from the headline's animation
  assert.match(engine, /through\(intro\.move\.effect\.getComputedTiming\(\)\.progress/);
  assert.match(read('js/hero-text.js'), /addEventListener\("intro:done"/, 'the tiles wait until the headline has landed');
});

test('the ring pictures for devices without a graphics chip exist', () => {
  const srcs = [...read('js/ascii-bg.js').matchAll(/src: "(\/img\/ring-\w+\.webp)"/g)].map((m) => m[1]);
  assert.equal(srcs.length, 2);
  for (const src of srcs) assertResolves(src, 'js/ascii-bg.js');
});

test('every button takes part in the hover animation', () => {
  for (const [tag] of html.matchAll(/<button[^>]*>/g)) {
    // The title of a project card shows it in the card's round arrow
    assert.match(tag, /class="[^"]*\b(btn|ink|project__toggle)\b/, `no .btn or .ink: ${tag}`);
  }
  assert.doesNotMatch(read('css/style.css'), /@media[^{]*\(\s*(any-)?hover\b/, "the owner's laptop reports no hover");
});

test('the privacy text names the company behind every outside service', () => {
  const COMPANY = {
    'fonts.googleapis.com': 'Google LLC, US', 'fonts.gstatic.com': 'Google LLC, US',
    'cdn.jsdelivr.net': 'Volentio JSD Limited, UK', 'formspree.io': 'Formspree, Inc.',
  };
  const legal = html.slice(html.indexOf('id="legal"')).replace(/<[^>]+>/g, '').replace(/\s+/g, ' ');
  // Everything the browser loads or sends by itself, in the page and its styles
  const loads = [...html.matchAll(/<(?:script|img|link|form|source)\b[^>]*?(?:src|href|srcset|action)="https:\/\/([^\/"]+)[^>]*>/g)]
    .map((m) => m[1]).filter((host) => host !== new URL(SITE).host);
  const styles = [...read('css/style.css').matchAll(/url\(["']?https:\/\/([^\/"')]+)/g)].map((m) => m[1]);
  const hosts = new Set([...loads, ...styles]);
  assert.ok(hosts.has('cdn.jsdelivr.net') && hosts.has('formspree.io'));
  for (const host of hosts) {
    assert.ok(COMPANY[host], `${host} is new: name its company and country in the privacy text`);
    assert.ok(legal.includes(COMPANY[host]), `the privacy text does not name ${COMPANY[host]}`);
  }
});

test('404.html is noindex, root-absolute, and points agents to the docs', () => {
  const page = read('404.html');
  assert.match(page, /<meta name="robots" content="noindex">/);
  for (const href of ['/llms.txt', '/sitemap.xml', '/index.html.md', '/']) {
    assert.ok(page.includes(`href="${href}"`), `404 missing link to ${href}`);
  }
  // Served at arbitrary depths, so no relative asset URLs.
  for (const [, url] of page.matchAll(/(?:href|src)="([^"]+)"/g)) {
    assert.match(url, /^(\/|https:\/\/|#)/, `relative URL in 404.html: ${url}`);
    if (url.startsWith('/')) assertResolves(url.split('?')[0], '404.html');
  }
});

test('.nojekyll keeps GitHub Pages serving the .md files raw', () => {
  assert.ok(existsSync(join(root, '.nojekyll')));
});

test('the robot trap is out of reach for people and never loses a message', () => {
  const trap = html.match(/<div class="sr-only" aria-hidden="true">\s*<label>[^<]*(<input [^>]*name="homepage"[^>]*>)/);
  assert.ok(trap, 'the hidden field is gone or visible');
  assert.match(trap[1], / tabindex="-1"/);
  assert.match(trap[1], / autocomplete="off"/);      // or the browser fills it in for a person
  assert.doesNotMatch(trap[1], / required| value=/);
  // Formspree silently deletes everything with a filled _gotcha
  assert.doesNotMatch(html, /name="_gotcha"/);
  assert.match(read('js/contact.js'), /data\.set\("subject", "\[Robot\?\]/);
});

// Puts a fingerprint of each file's content behind its link (style.css?v=1a2b3c4d).
// GitHub Pages lets browsers keep files for 10 minutes, so without it a visitor
// can get the new page with the old styles right after an update.
// Run after changing anything in css/ or js/: node tools/version.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const LINK = /(["'](?:\.\/|\/)?)((?:css\/|js\/)?[\w-]+\.(?:css|js))(?:\?v=\w*)?(["'])/g;

// main.js and contact.js first: they import the on-demand modules, so their
// own fingerprints depend on those
export const PAGES = ['js/main.js', 'js/contact.js', 'index.html', '404.html'];

// Line endings don't count: Git for Windows checks files out with \r\n
const fingerprint = (text) => createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex').slice(0, 8);

/** The page's text with every local css/js link carrying the current fingerprint. */
export function versioned(page, read = (p) => readFileSync(join(root, p), 'utf8')) {
  return read(page).replace(LINK, (link, before, file, after) => {
    // Inside js/ the links are relative to js/
    const path = file.includes('/') ? file : `js/${file}`;
    return `${before}${file}?v=${fingerprint(read(path))}${after}`;
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const page of PAGES) {
    const path = join(root, page);
    const text = versioned(page);
    if (text !== readFileSync(path, 'utf8')) {
      writeFileSync(path, text);
      console.log(`updated ${page}`);
    }
  }
}

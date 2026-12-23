// Feedback mode (?feedback). Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { report } from '../js/feedback.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the copied text names the section, the spot and the note', () => {
  const text = report([
    { section: 'Projects', on: 'Trio', width: 1424, text: 'Bigger' },
    { section: 'End of the page', on: '', x: 40, y: 60, scrolled: 88, width: 375, text: 'Slower' },
  ], new Date(2026, 11, 23));
  assert.match(text, /^Portfolio feedback \(23\.12\.2026\)/);
  assert.ok(text.includes('1. [Projects, 1424px wide] on "Trio": Bigger'));
  assert.ok(text.includes('2. [End of the page, 375px wide] on the background, 40% across and 60% down the window, page scrolled 88%: Slower'));
});

test('feedback mode loads only with ?feedback, and the privacy text covers its storage', () => {
  assert.ok(!read('index.html').includes('feedback.js'));
  assert.match(read('js/main.js'), /has\("feedback"\)[\s\S]{0,40}import\("\.\/feedback\.js\?v=\w+"\)/);
  for (const page of ['index.html', 'index.html.md']) assert.match(read(page), /\?feedback[\s\S]*local storage/);
});

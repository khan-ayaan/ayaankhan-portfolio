// The paper plane: the folding pattern of js/flight.js. Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SCORE, folded, pieces } from '../js/flight.js';

const a = 250, L = 660, k = 28;                   // half a letter, in px
const list = pieces(a, L, k);
const area = (pts) => Math.abs(pts.reduce((sum, [x, y], i) => {
  const [u, v] = pts[(i + 1) % pts.length];
  return sum + x * v - u * y;
}, 0)) / 2;

test('the pieces cover the sheet exactly', () => {
  const sum = list.reduce((s, p) => s + area(p.pts), 0);
  assert.ok(Math.abs(sum - a * L) < 1, `${sum} instead of ${a * L}`);
});

test('unfolded, every point lies where it was', () => {
  const flat = { corner: 0, side: 0, body: 0, lift: 0, bend: 0 };
  for (const p of list) for (const pt of p.pts) {
    const [x, y, z] = folded(pt, p, flat, a, L, k);
    assert.ok(Math.hypot(x - pt[0], y - pt[1], z) < 0.01);
  }
});

test('folded, the paper neither tears nor grows', () => {
  const plane = { corner: 1, side: 1, body: 1, lift: 1.4, bend: 0 };
  const seen = new Map();
  for (const p of list) {
    const at = p.pts.map((pt) => folded(pt, p, plane, a, L, k));
    p.pts.forEach((pt, i) => {
      const j = (i + 1) % p.pts.length;
      const before = Math.hypot(pt[0] - p.pts[j][0], pt[1] - p.pts[j][1]);
      const after = Math.hypot(...at[i].map((v, n) => v - at[j][n]));
      assert.ok(Math.abs(before - after) < 0.01, 'a piece changed its size');
      const key = pt.map((v) => v.toFixed(2)).join();
      const other = seen.get(key);
      // A few px apart at most: the layers of paper have a thickness
      if (other) assert.ok(Math.hypot(...at[i].map((v, n) => v - other[n])) < 4, `torn at ${key}`);
      else seen.set(key, at[i]);
    });
  }
});

test('the whole flight stays short', () => {
  assert.ok(SCORE.fly[1] <= 4);
});

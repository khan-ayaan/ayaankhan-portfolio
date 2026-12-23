// Rules of the browser port of Escape the Gym. Run: node --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { createGame } from '../js/gym.js';

const DT = 1 / 60;
const still = { x: 0, y: 0, lift: false };
const lifting = { ...still, lift: true };

function run(game, seconds, input) {
  for (let t = 0; t < seconds - DT / 2; t += DT) game.update(DT, input);
}
// Alone in the gym, standing on the given machine
function at(index) {
  const game = createGame();
  game.monsters = [];
  Object.assign(game.player, { x: game.stations[index].rect.x + 10, y: game.stations[index].rect.y + 10 });
  return game;
}

test('player moves at 300 px/s and stays inside the gym', () => {
  const game = createGame();
  game.monsters = [];
  const x = game.player.x;
  run(game, 0.5, { ...still, x: 1 });
  assert.ok(Math.abs(game.player.x - x - 150) < 0.01);
  run(game, 5, { ...still, x: -1, y: -1 });
  assert.deepEqual([game.player.x, game.player.y], [8, 60]);
  run(game, 5, { ...still, x: 1, y: 1 });
  assert.deepEqual([game.player.x, game.player.y], [960 - 8 - 48, 640 - 8 - 48]);
});

test('machines give 15, 20 and 15 power per second, only while lifting, up to 100', () => {
  [15, 20, 15].forEach((gain, i) => {
    const game = at(i);
    run(game, 1, still);
    assert.equal(game.power, 0);
    run(game, 1, lifting);
    assert.ok(Math.abs(game.power - gain) < 0.01, `machine ${i} gave ${game.power}`);
    run(game, 10, lifting);
    assert.equal(game.power, 100);
  });
});

test('the door opens at 100 power, shuts below it, and only an open door is an exit', () => {
  const game = at(0);
  Object.assign(game.player, { x: game.door.x, y: 60 });
  run(game, 1, still);
  assert.equal(game.won, false);
  game.power = 100;
  game.update(DT, still);
  assert.equal(game.door.open, true);
  game.power = 99;
  Object.assign(game.player, { x: 400, y: 300 });
  game.update(DT, still);
  assert.equal(game.door.open, false);
  game.power = 100;
  Object.assign(game.player, { x: game.door.x, y: 60 });
  run(game, 3 * DT, still);
  assert.equal(game.won, true);
  const { time } = game;
  run(game, 1, still);
  assert.equal(game.time, time, 'the clock stops at the exit');
});

test('monsters deal 5, 10 and 15 damage, at most one hit per 0.275 s, never below 0', () => {
  [5, 10, 15].forEach((damage, i) => {
    const game = createGame();
    game.monsters = [game.monsters[i]];
    Object.assign(game.monsters[0].rect, { x: game.player.x, y: game.player.y });
    game.power = 50;
    game.update(DT, still);
    assert.equal(game.power, 50 - damage);
    run(game, 0.2, still);
    assert.equal(game.power, 50 - damage, 'still in cooldown');
    run(game, 0.15, still);
    assert.equal(game.power, 50 - 2 * damage);
    run(game, 10, still);
    assert.equal(game.power, 0);
  });
});

test('monsters chase inside their sight radius and wander inside the gym otherwise', () => {
  const game = createGame();
  const ghost = game.monsters[0];
  game.monsters = [ghost];
  Object.assign(ghost.rect, { x: game.player.x + 150, y: game.player.y });
  run(game, 0.5, still);
  assert.ok(Math.abs(ghost.rect.x - game.player.x - 62.5) < 0.01, 'closes in at 175 px/s');

  const wild = createGame();
  Object.assign(wild.player, { x: 900, y: 580 });
  for (let i = 0; i < 60 * 60; i++) {
    wild.update(DT, still);
    for (const { rect } of wild.monsters) {
      assert.ok(rect.x >= 8 && rect.y >= 60 && rect.x + 48 <= 952 && rect.y + 48 <= 632);
    }
  }
});

test('every sprite and the font the game loads exist, and scores are never stored', () => {
  const src = readFileSync(new URL('../js/gym.js', import.meta.url), 'utf8');
  const names = [...src.match(/const IMAGES = \[([\s\S]*?)\]/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.equal(names.length, 12);
  for (const n of names) assert.ok(existsSync(new URL(`../img/gym/${n}.png`, import.meta.url)), n);
  assert.ok(existsSync(new URL('../fonts/PressStart2P-Regular.ttf', import.meta.url)));
  assert.ok(existsSync(new URL('../fonts/PressStart2P-OFL.txt', import.meta.url)), 'OFL must ship with the font');
  assert.doesNotMatch(src, /localStorage|sessionStorage|indexedDB|document\.cookie/);
});

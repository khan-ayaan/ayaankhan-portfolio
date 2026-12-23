/* ============================================================
   Escape the Gym, in the browser
   A port of the pygame original (downloads/escape-the-gym.zip):
   same room, art, speeds, sight radii and damage. main.js imports
   this module the first time a [data-play-gym] button is used, so
   it costs nothing on page load.

   createGame() is the whole simulation and never touches the DOM
   (tests/gym.test.mjs runs it in Node). Below it: drawing, input
   and the <dialog>. Scores live in memory only: the privacy text
   promises that only ?feedback notes are saved in the browser.
   ============================================================ */

export const WIDTH = 960;
export const HEIGHT = 640;
const AREA = { x: 8, y: 60, w: WIDTH - 16, h: HEIGHT - 68 };

const PLAYER_SPEED = 300;
const HIT_COOLDOWN = 0.275;   // seconds between two hits
const WANDER_TIME = 1.5;      // seconds before a monster picks a new direction

const centred = (x, y, w, h = w) => ({ x: x - w / 2, y: y - h / 2, w, h });
const overlaps = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// Push a rect back inside the play area; true if it had left it
function clampToArea(r) {
  const x = Math.min(Math.max(r.x, AREA.x), AREA.x + AREA.w - r.w);
  const y = Math.min(Math.max(r.y, AREA.y), AREA.y + AREA.h - r.h);
  const moved = x !== r.x || y !== r.y;
  r.x = x;
  r.y = y;
  return moved;
}

export function createGame(random = Math.random) {
  const pick = () => Math.floor(random() * 3) - 1;   // -1, 0 or 1
  const monster = (image, x, y, speed, sight, damage) => ({
    image, speed, sight, damage,
    rect: centred(x, y, 48),
    dx: pick(), dy: pick(), timer: WANDER_TIME,
  });

  const game = {
    time: 0,
    power: 0,
    won: false,
    hitTimer: 0,
    player: centred(WIDTH / 2, HEIGHT / 2, 48),
    door: { x: 668 - 24, y: 66 - 60, w: 48, h: 60, open: false },
    stations: [
      { image: "legpress", rect: centred(200, 200, 75), gain: 15 },
      { image: "latpulldown", rect: centred(500, 500, 75), gain: 20 },
      { image: "squatrack", rect: centred(760, 250, 75), gain: 15 },
    ],
    monsters: [
      monster("cradioghost", 700, 400, 175, 200, 5),
      monster("deadliftdemon", 400, 500, 150, 200, 10),
      monster("legdaymonster", 200, 500, 200, 250, 15),
    ],
  };

  // input: { x: -1..1, y: -1..1, lift: boolean }
  game.update = (dt, input) => {
    if (game.won) return;
    const { player, door } = game;

    player.x += input.x * PLAYER_SPEED * dt;
    player.y += input.y * PLAYER_SPEED * dt;
    clampToArea(player);
    if (game.hitTimer > 0) game.hitTimer -= dt;

    game.time += dt;
    if (door.open && overlaps(door, player)) {
      game.won = true;
      return;
    }

    if (input.lift) {
      for (const s of game.stations) {
        if (overlaps(player, s.rect)) game.power += s.gain * dt;
      }
    }
    game.power = Math.min(game.power, 100);

    for (const m of game.monsters) {
      const dx = player.x - m.rect.x;
      const dy = player.y - m.rect.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0 && dist < m.sight) {
        m.rect.x += (dx / dist) * m.speed * dt;
        m.rect.y += (dy / dist) * m.speed * dt;
      } else {
        m.rect.x += m.dx * m.speed * dt;
        m.rect.y += m.dy * m.speed * dt;
        m.timer -= dt;
        if (m.timer <= 0) {
          m.dx = pick();
          m.dy = pick();
          m.timer = WANDER_TIME;
        }
      }
      if (clampToArea(m.rect)) {
        m.dx = -m.dx;
        m.dy = -m.dy;
      }
      if (overlaps(m.rect, player) && game.hitTimer <= 0) {
        game.power = Math.max(0, game.power - m.damage);
        game.hitTimer = HIT_COOLDOWN;
      }
    }

    door.open = game.power >= 100;
  };

  return game;
}

/* ---------- Assets ---------- */
const IMAGES = [
  "start_screen", "gym_floor", "escape_screen", "door_closed", "door_open", "player",
  "cradioghost", "deadliftdemon", "legdaymonster", "legpress", "latpulldown", "squatrack",
];
const FONT = '20px "Press Start 2P", monospace';
const sprites = {};
let assets = null;

function loadAssets() {
  assets ??= Promise.all([
    ...IMAGES.map(async (name) => {
      const img = new Image();
      img.src = new URL(`../img/gym/${name}.png`, import.meta.url).href;
      await img.decode();
      sprites[name] = img;
    }),
    // The game still works in the fallback font, so a failed font isn't fatal
    new FontFace("Press Start 2P", `url(${new URL("../fonts/PressStart2P-Regular.ttf", import.meta.url).href})`)
      .load().then((face) => document.fonts.add(face), () => {}),
  ]).catch((err) => {
    assets = null;   // let the next open try again
    throw err;
  });
  return assets;
}

/* ---------- Dialog ---------- */
const HINT_KEYS = "Move with WASD or the arrow keys. Hold E or Space at a machine to gain power. R restarts.";
const HINT_TOUCH = "Drag the stick to move. Hold Lift at a machine to gain power.";

let ui = null;

function build() {
  const dialog = document.createElement("dialog");
  dialog.className = "gym";
  dialog.setAttribute("aria-labelledby", "gym-title");
  dialog.innerHTML = `
    <div class="gym__bar">
      <h1 class="gym__title" id="gym-title">Escape the Gym</h1>
      <button type="button" class="gym__button ink" data-restart>Restart</button>
      <button type="button" class="gym__button ink" data-close>Close</button>
    </div>
    <canvas class="gym__screen" width="${WIDTH}" height="${HEIGHT}" tabindex="0" autofocus
      role="img" aria-label="Game screen" aria-describedby="gym-hint"></canvas>
    <div class="gym__stick" aria-hidden="true"><i></i></div>
    <button type="button" class="gym__lift">Lift</button>
    <p class="gym__hint" id="gym-hint" role="status"></p>`;
  document.body.append(dialog);

  const $ = (sel) => dialog.querySelector(sel);
  const canvas = $("canvas");
  const ctx = canvas.getContext("2d");
  const stick = $(".gym__stick");
  const knob = stick.firstElementChild;
  const lift = $(".gym__lift");
  const hint = $(".gym__hint");

  let state = "loading";   // loading | failed | start | playing | won
  let game = null;
  let name = "";
  let touch = false;
  let raf = 0;
  let last = 0;
  const scores = [];
  const keys = new Set();
  const pad = { x: 0, y: 0, lift: false };

  const setTouch = (on) => {
    touch = on;
    dialog.classList.toggle("is-touch", on);
    if (state !== "won") hint.textContent = on ? HINT_TOUCH : HINT_KEYS;
  };

  const start = () => {
    game = createGame();
    state = "playing";
    setTouch(touch);
    canvas.focus({ preventScroll: true });
  };

  const win = () => {
    state = "won";
    const time = game.time.toFixed(1);
    scores.push({ name: name || "YOU", time });
    scores.sort((a, b) => a.time - b.time);
    scores.length = Math.min(scores.length, 5);
    hint.textContent = `You escaped in ${time} seconds.`;
  };

  /* ---- Drawing: same layout as main.py ---- */
  const text = (str, x, y, color, align = "left") => {
    ctx.font = FONT;
    ctx.textAlign = align;
    ctx.textBaseline = "top";
    ctx.fillStyle = color;
    ctx.fillText(str, x, y);
  };
  const sprite = (img, r) => ctx.drawImage(sprites[img], Math.round(r.x), Math.round(r.y), r.w, r.h);

  const draw = () => {
    ctx.imageSmoothingEnabled = false;
    if (state === "loading" || state === "failed") {
      ctx.fillStyle = "#101014";
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      text(state === "loading" ? "LOADING..." : "COULD NOT LOAD THE GAME", WIDTH / 2, HEIGHT / 2, "#fff", "center");
      return;
    }
    if (state === "start") {
      ctx.drawImage(sprites.start_screen, 0, 0);
      text(touch ? "TAP TO START" : `NAME: ${name}_`, WIDTH / 2, 575, "#ff0", "center");
      if (scores.length) text(`TIME TO BEAT: ${scores[0].time}s`, WIDTH / 2, 608, "#fff", "center");
      return;
    }
    if (state === "won") {
      ctx.drawImage(sprites.escape_screen, 0, 0);
      text(touch ? "TAP TO PLAY AGAIN" : "PLAY AGAIN - PRESS R", WIDTH / 2, 250, "#fff", "center");
      ctx.fillStyle = "#000";
      ctx.fillRect(500, 462, 440, 170);
      text("TOP 5", 520, 477, "#ff0");
      scores.forEach((s, i) => text(`${i + 1}. ${s.name} ${s.time}s`, 520, 512 + i * 24, "#fff"));
      return;
    }
    ctx.drawImage(sprites.gym_floor, 0, 0);
    sprite(game.door.open ? "door_open" : "door_closed", game.door);
    game.stations.forEach((s) => sprite(s.image, s.rect));
    game.monsters.forEach((m) => sprite(m.image, m.rect));
    sprite("player", game.player);
    text(`POWER: ${Math.floor(game.power)}`, 760, 20, "#ff0");
    text(`TIME: ${game.time.toFixed(1)}`, 20, 20, "#fff");
  };

  const down = (...codes) => codes.some((c) => keys.has(c));
  const loop = (now) => {
    // Clamped, so a hidden tab pauses the run instead of skipping ahead
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (state === "playing") {
      const x = down("KeyD", "ArrowRight") - down("KeyA", "ArrowLeft");
      const y = down("KeyS", "ArrowDown") - down("KeyW", "ArrowUp");
      game.update(dt, { x: x || pad.x, y: y || pad.y, lift: pad.lift || down("KeyE", "Space") });
      if (game.won) win();
    }
    draw();
    raf = requestAnimationFrame(loop);
  };

  /* ---- Keyboard ---- */
  dialog.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    // Enter and Space on a focused button should press that button
    if (e.target.closest("button") && (e.code === "Enter" || e.code === "Space")) return;

    // Typing a name already works while the art is still loading
    if (state === "start" || state === "loading") {
      if (e.key === "Enter") { if (state === "start") start(); }
      else if (e.key === "Backspace") name = name.slice(0, -1);
      else if (/^[\p{L}\p{N}]$/u.test(e.key) && name.length < 10) name += e.key.toUpperCase();
      else return;
      e.preventDefault();
      return;
    }
    if (state !== "playing" && state !== "won") return;
    if (e.code === "KeyX") return dialog.close();
    if (e.code === "KeyR") return start();
    keys.add(e.code);
    if (e.code === "Space" || e.code.startsWith("Arrow")) e.preventDefault();
  });
  dialog.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());

  /* ---- Pointer: click to start, plus stick and Lift on touch ---- */
  dialog.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch" && !touch) setTouch(true);
  });
  canvas.addEventListener("click", () => {
    if (state === "start" || state === "won") start();
  });

  const moveStick = (e) => {
    const r = stick.getBoundingClientRect();
    const reach = r.width / 2;
    let x = (e.clientX - r.left - reach) / reach;
    let y = (e.clientY - r.top - reach) / reach;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    knob.style.translate = `${x * reach * 0.55}px ${y * reach * 0.55}px`;
    // Small dead zone, then full speed well before the rim
    const push = len < 0.18 ? 0 : 1.6;
    pad.x = Math.min(Math.max(x * push, -1), 1);
    pad.y = Math.min(Math.max(y * push, -1), 1);
  };
  const releaseStick = () => {
    pad.x = pad.y = 0;
    knob.style.translate = "";
  };
  stick.addEventListener("pointerdown", (e) => {
    stick.setPointerCapture(e.pointerId);
    moveStick(e);
  });
  stick.addEventListener("pointermove", (e) => {
    if (stick.hasPointerCapture(e.pointerId)) moveStick(e);
  });
  stick.addEventListener("lostpointercapture", releaseStick);

  lift.addEventListener("pointerdown", (e) => {
    lift.setPointerCapture(e.pointerId);
    pad.lift = true;
  });
  lift.addEventListener("lostpointercapture", () => { pad.lift = false; });
  lift.addEventListener("contextmenu", (e) => e.preventDefault());

  /* ---- Open and close ---- */
  $("[data-restart]").addEventListener("click", () => {
    if (state === "loading" || state === "failed") return;
    start();
  });
  $("[data-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    cancelAnimationFrame(raf);
    document.body.classList.remove("game-open");
    keys.clear();
    releaseStick();
    pad.lift = false;
    if (sprites.start_screen) state = "start";
  });

  const open = async () => {
    if (dialog.open) return;
    // ascii-bg.js stops drawing while this class is set
    document.body.classList.add("game-open");
    dialog.showModal();
    setTouch(matchMedia("(pointer: coarse)").matches && navigator.userAgentData?.mobile !== false);
    last = performance.now();
    raf = requestAnimationFrame(loop);
    if (state === "start") return;
    state = "loading";
    try {
      await loadAssets();
      state = "start";
    } catch {
      state = "failed";
    }
  };

  return { open };
}

export function openGym() {
  ui ??= build();
  return ui.open();
}

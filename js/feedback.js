/* ============================================================
   Feedback mode, only with ?feedback in the address.
   Click any spot, write what should change, a numbered pin stays
   there. "Copy" puts every note on the clipboard as one text.

   Notes live in this browser's local storage and are never sent
   anywhere. The Legal & Privacy text says so: keep both in step.
   main.js imports this file on demand, nobody else downloads it.
   ============================================================ */

const KEY = "portfolio-feedback";

/** All notes as one text to paste into a chat. */
export function report(notes, date = new Date()) {
  const lines = notes.map((n, i) => {
    const spot = n.on ? `on "${n.on}"`
      : `on the background, ${n.x}% across and ${n.y}% down the window, page scrolled ${n.scrolled}%`;
    return `${i + 1}. [${n.section}, ${n.width}px wide] ${spot}: ${n.text}`;
  });
  return `Portfolio feedback (${date.toLocaleDateString("de-CH")})\n\n${lines.join("\n")}`;
}

const STYLE = `
.fb-bar { position: fixed; top: 1.1rem; left: 50%; translate: -50% 0; z-index: 9999; display: flex; gap: 0.4rem; }
.fb-bar button, .fb-note button {
  min-height: 2.75rem; padding: 0 1rem; border: 1px solid rgba(255, 255, 255, 0.35); border-radius: 999px;
  background: var(--bg); color: var(--text); font: 500 0.9rem var(--font-head); white-space: nowrap; cursor: pointer;
}
.fb-bar button[aria-pressed="true"], .fb-note button[type="submit"] { --ink: var(--bg); --on-ink: var(--text); background: var(--text); color: var(--bg); }
.fb-bar button:disabled { color: var(--muted); border-color: var(--line); cursor: default; }
.fb-pin {
  position: absolute; z-index: 90; width: 1.9rem; height: 1.9rem; margin: -0.95rem 0 0 -0.95rem; padding: 0;
  border: 2px solid var(--bg); border-radius: 50%; background: #fff; color: var(--bg);
  font: 700 0.85rem/1 var(--font-head); cursor: pointer; box-shadow: 0 0 0 1px #fff;
}
.fb-pin.is-fixed { position: fixed; z-index: 101; }
.fb-pin:hover, .fb-pin:focus-visible { z-index: 102; }
.fb-pin:hover::after, .fb-pin:focus-visible::after {
  content: attr(data-text); position: absolute; top: -0.4rem; left: 2.4rem; width: max-content; max-width: min(16rem, 45vw);
  padding: 0.6rem 0.8rem; border: 1px solid rgba(255, 255, 255, 0.35); border-radius: 10px;
  background: var(--bg); color: var(--text); font: 400 0.95rem/1.4 var(--font-body);
  text-align: left; white-space: pre-wrap; overflow-wrap: anywhere;
}
.fb-pin.is-right::after { left: auto !important; right: 2.4rem; }
.fb-note {
  position: fixed; margin: 0; width: min(21rem, 100vw - 2rem); padding: 1rem; border: 1px solid rgba(255, 255, 255, 0.35);
  border-radius: 14px; background: var(--bg-soft); color: var(--text); font: 400 1rem/1.4 var(--font-body);
}
.fb-note::backdrop { background: rgba(5, 5, 7, 0.45); }
.fb-note label { display: block; font: 500 1rem var(--font-head); }
.fb-note textarea {
  display: block; width: 100%; min-height: 6.5rem; margin: 0.6rem 0 0.8rem; padding: 0.7rem; resize: vertical;
  border: 1px solid rgba(255, 255, 255, 0.35); border-radius: 8px; background: var(--bg); color: var(--text); font: inherit;
}
.fb-note div { display: flex; gap: 0.5rem; }
.fb-note [data-delete] { margin-left: auto; }
html.fb-active, html.fb-active body * { cursor: crosshair; }
html.fb-active :is(.fb-bar, .fb-note) button, html.fb-active .fb-pin { cursor: pointer; }
html.fb-active .fb-note textarea { cursor: text; }
/* A card's button covers the whole card; without it, clicks hit the real thing */
html.fb-active .project__toggle::after { display: none; }
@media (max-width: 1000px) { .fb-bar { top: 5rem; } }
@media (max-width: 760px) {
  .fb-bar button { padding: 0 0.8rem; font-size: 0.85rem; }
  /* Above the on-screen keyboard */
  .fb-note { inset: 5rem 1rem auto !important; width: auto; }
}`;

const UI = ".fb-bar, .fb-pin, .fb-note";
const THINGS = "h1, h2, h3, p, li, a, button, input, textarea, label, summary, .frame, .nav__mark";

const clean = (text) => text.trim().replace(/\s+/g, " ").slice(0, 60);
// Section titles are split into letters; the whole word is in .sr-only
const words = (el) => clean((el.querySelector(".sr-only") || el).textContent || "");

/** What a person would call the thing, or "" for the background. */
function nameOf(el) {
  if (!el.matches(THINGS)) return "";
  const project = el.closest(".project");
  if (el.matches(".frame")) return `picture of ${project ? words(project.querySelector(".project__toggle")) : "Ayaan"}`;
  return words(el) || clean(el.getAttribute("aria-label") || el.placeholder || el.name || "") || el.tagName.toLowerCase();
}
function sectionOf(el) {
  if (el.closest(".nav")) return "Navigation";
  if (el.closest(".hero")) return "Start";
  if (el.closest("#finale")) return "End of the page";
  const title = el.closest(".section")?.querySelector("h2");
  return title ? words(title) : "Page";
}

/** A CSS path from the nearest id, so a pin finds its element again. */
function pathTo(el) {
  const steps = [];
  for (let node = el; node && node !== document.body; node = node.parentElement) {
    if (node.id) { steps.unshift(`#${window.CSS.escape(node.id)}`); return steps.join(" > "); }
    const twins = [...node.parentElement.children].filter((c) => c.tagName === node.tagName);
    steps.unshift(`${node.tagName.toLowerCase()}:nth-of-type(${twins.indexOf(node) + 1})`);
  }
  return ["body", ...steps].join(" > ");
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch { return []; }
}

export function start() {
  let notes = load();
  let active = false;

  const make = (tag, props = {}, ...children) => {
    const el = Object.assign(document.createElement(tag), props);
    el.append(...children);
    return el;
  };
  document.head.append(make("style", { textContent: STYLE }));

  /* ---- Note editor ---- */
  const field = make("textarea", { required: true, maxLength: 1000 });
  const cancel = make("button", { type: "button", className: "ink", textContent: "Cancel" });
  const remove = make("button", { type: "button", className: "ink", textContent: "Delete" });
  remove.dataset.delete = "";
  const form = make("form", {},
    make("label", {}, "What should change here?", field),
    make("div", {}, make("button", { type: "submit", className: "ink", textContent: "Save" }), cancel, remove));
  const editor = make("dialog", { className: "fb-note" }, form);
  field.dataset.lenisPrevent = "";
  document.body.append(editor);

  let finish = () => {};
  /** Opens the editor at x, y. `done` gets the text, or null to delete. */
  function edit(x, y, text, done) {
    field.value = text;
    remove.hidden = !text;
    finish = done;
    editor.showModal();
    editor.style.left = `${Math.max(16, Math.min(x + 20, innerWidth - editor.offsetWidth - 16))}px`;
    editor.style.top = `${Math.max(16, Math.min(y - 20, innerHeight - editor.offsetHeight - 16))}px`;
    field.focus();
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = field.value.trim();
    if (!text) return;
    editor.close();
    finish(text);
  });
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); form.requestSubmit(); }
  });
  cancel.addEventListener("click", () => editor.close());
  remove.addEventListener("click", () => { editor.close(); finish(null); });

  /* ---- Pins ---- */
  let pins = [];
  function place() {
    pins.forEach(({ pin, note }) => {
      let el = document.querySelector(note.path) || document.body;
      // Inside a closed card: show the pin on the card itself
      if (el.closest("[hidden]")) el = el.closest(".project")?.querySelector(".project__head") || document.body;
      const r = el.getBoundingClientRect();
      const x = r.left + r.width * note.fx, y = r.top + r.height * note.fy;
      const fixed = !!el.closest(".nav");
      pin.classList.toggle("is-fixed", fixed);
      pin.classList.toggle("is-right", x > innerWidth / 2);
      pin.style.left = `${x + (fixed ? 0 : scrollX)}px`;
      pin.style.top = `${y + (fixed ? 0 : scrollY)}px`;
    });
  }
  function update() {
    let saved = true;
    try {
      if (notes.length) localStorage.setItem(KEY, JSON.stringify(notes));
      else localStorage.removeItem(KEY);
    } catch { saved = false; }   // storage blocked: notes last until the page closes
    if (!saved) console.warn("Feedback notes can't be saved in this browser. Copy them before you leave.");
    pins.forEach(({ pin }) => pin.remove());
    pins = notes.map((note, i) => {
      const pin = make("button", { type: "button", className: "fb-pin", textContent: String(i + 1) });
      pin.dataset.text = note.text;
      pin.setAttribute("aria-label", `Note ${i + 1}: ${note.text}`);
      pin.addEventListener("click", () => {
        const r = pin.getBoundingClientRect();
        edit(r.right, r.top, note.text, (text) => {
          notes = text === null ? notes.filter((n) => n !== note) : notes.map((n) => (n === note ? { ...n, text } : n));
          update();
        });
      });
      document.body.append(pin);
      return { pin, note };
    });
    place();
    label();
  }

  /* ---- Bar ---- */
  const mode = make("button", { type: "button", className: "ink" });
  const copy = make("button", { type: "button", className: "ink" });
  const clear = make("button", { type: "button", className: "ink" });
  const bar = make("div", { className: "fb-bar" }, mode, copy, clear);
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Feedback");
  document.body.append(bar);

  let sure = 0;                 // timer while "Delete all" waits for a second click
  function label() {
    clearTimeout(sure);
    sure = 0;
    mode.textContent = active ? "Click a spot" : "Comment";
    mode.setAttribute("aria-pressed", String(active));
    copy.textContent = `Copy (${notes.length})`;
    clear.textContent = "Delete all";
    copy.disabled = clear.disabled = !notes.length;
  }
  mode.addEventListener("click", () => {
    active = !active;
    document.documentElement.classList.toggle("fb-active", active);
    label();
  });
  copy.addEventListener("click", async () => {
    const text = report(notes);
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = "Copied";
      setTimeout(label, 1800);
    } catch {
      window.prompt("Copying didn't work. Select the text and copy it:", text);
    }
  });
  clear.addEventListener("click", () => {
    if (sure) { notes = []; update(); return; }
    clear.textContent = "Really delete?";
    sure = setTimeout(label, 4000);
  });

  /* ---- Clicking a spot. Capture phase, so links and cards don't react. ---- */
  document.addEventListener("click", (e) => {
    if (!active || e.target.closest(UI)) return;
    e.preventDefault();
    e.stopPropagation();
    const el = e.target.closest(THINGS) || e.target;
    const r = el.getBoundingClientRect();
    // Enter on a focused link clicks without a position: use its middle
    const x = e.detail ? e.clientX : r.left + r.width / 2;
    const y = e.detail ? e.clientY : r.top + r.height / 2;
    const share = (v, from, size) => +Math.min(Math.max((v - from) / (size || 1), 0), 1).toFixed(4);
    const note = {
      path: pathTo(el), fx: share(x, r.left, r.width), fy: share(y, r.top, r.height),
      section: sectionOf(el), on: nameOf(el), width: innerWidth,
      x: Math.round(x / innerWidth * 100), y: Math.round(y / innerHeight * 100),
      scrolled: Math.round(scrollY / Math.max(document.documentElement.scrollHeight - innerHeight, 1) * 100),
    };
    edit(x, y, "", (text) => { if (text) { notes.push({ ...note, text }); update(); } });
  }, true);

  // Accordions, fonts and rotation move the page under the pins
  new ResizeObserver(place).observe(document.body);
  window.addEventListener("resize", place);
  window.addEventListener("scrollend", place);
  update();
}

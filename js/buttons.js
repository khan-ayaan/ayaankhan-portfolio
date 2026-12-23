/* ============================================================
   Buttons
   Every button (.btn, or .ink on anything else) behaves the same:
   ink spreads from the spot where the cursor came in and drains
   towards the spot where it left, the label rolls over letter by
   letter, arrows fly through in the direction they point, and the
   button leans a little towards the cursor. css/style.css has the looks.

   The page only gets .is-hot from here, never :hover: on Windows
   laptops with a touchscreen, Chrome says "hover: none" even with a
   mouse, and on phones a :hover style sticks after the tap. A finger
   gets the ink for the length of the tap, the keyboard gets it on focus.
   ============================================================ */
(() => {
  "use strict";

  const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  // Some things are clicked as a whole and show it in one part: a project card
  // in its round arrow, a topic of the letter in the pill under its radio button
  const HOST = ".btn, .ink, .project, .letter__topics label";
  const inkOf = (host) => (host.matches(".btn, .ink") ? host : host.querySelector(".ink:not(.project__play)"));

  /* ---------- The label, cut into letters ----------
     Only on the first visit of the cursor, so the page itself keeps plain
     text. Screen readers keep the whole word in .sr-only. */
  function split(el) {
    if (el.dataset.split || calm.matches) return;
    el.dataset.split = "";
    // Without kerning the word is a hair wider: hold the button's size
    if (!el.matches(".project__chevron")) el.style.minWidth = `${el.offsetWidth}px`;
    const texts = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const node = walk.currentNode;
      if (node.data.trim() && !node.parentElement.closest(".swap")) texts.push(node);
    }
    texts.forEach((node) => {
      const text = node.data.trim();
      const roll = document.createElement("span");
      roll.className = "roll";
      roll.setAttribute("aria-hidden", "true");
      const step = Math.min(15, 210 / text.length);
      let i = 0;
      text.split(/\s+/).forEach((word, n) => {
        if (n) roll.append(" ");
        const w = document.createElement("span");
        w.append(...[...word].map((c) => {
          const letter = document.createElement("i");
          letter.dataset.letter = c;
          letter.style.transitionDelay = `${Math.round(step * i++)}ms`;
          return letter;
        }));
        roll.append(w);
      });
      const spoken = document.createElement("span");
      spoken.className = "sr-only";
      spoken.textContent = text;
      node.replaceWith(spoken, roll);
    });
  }

  /* ---------- Ink ---------- */
  function aim(el, e) {
    const r = el.getBoundingClientRect();
    const at = (v, from, size) => `${Math.min(Math.max((v - from) / size, 0), 1) * 100}%`;
    el.style.setProperty("--ix", e ? at(e.clientX, r.left, r.width) : "50%");
    el.style.setProperty("--iy", e ? at(e.clientY, r.top, r.height) : "50%");
  }
  function heat(host, e) {
    const el = inkOf(host);
    if (!el || el.disabled || el.classList.contains("is-hot")) return;
    if (!e || e.pointerType !== "touch") split(el);
    aim(el, e);
    void el.offsetWidth;             // the ink starts at the new spot, not on its way there
    el.classList.add("is-hot");
  }
  function cool(host, e) {
    const el = inkOf(host);
    if (!el || !el.classList.contains("is-hot")) return;
    aim(el, e);
    el.classList.remove("is-hot");
    el.style.translate = "";
  }
  // Buttons can sit inside a card, so walk up through all of them
  function each(e, act) {
    const other = e.relatedTarget;
    for (let h = e.target.closest?.(HOST); h; h = h.parentElement.closest(HOST)) {
      if (!(other instanceof Node && h.contains(other))) act(h, e);
    }
  }
  document.addEventListener("pointerover", (e) => { if (e.pointerType !== "touch") each(e, heat); });
  document.addEventListener("pointerout", (e) => { if (e.pointerType !== "touch") each(e, cool); });

  // The ink stays in the topic that is chosen (css). A finger comes without
  // hovering first, so tell it where.
  document.addEventListener("pointerdown", (e) => {
    const pill = e.target.closest?.(".letter__topics label");
    if (pill) aim(pill.querySelector(".ink"), e);
  }, { passive: true });

  /* ---------- Finger and keyboard ---------- */
  let tapped = null;
  document.addEventListener("pointerdown", (e) => {
    const host = e.target.closest?.(".btn, .ink");
    if (e.pointerType !== "touch" || !host) return;
    tapped = host;
    heat(host, e);
  }, { passive: true });
  ["pointerup", "pointercancel"].forEach((type) => document.addEventListener(type, (e) => {
    if (e.pointerType !== "touch" || !tapped) return;
    const host = tapped;
    tapped = null;
    setTimeout(() => cool(host), type === "pointerup" ? 260 : 0);
  }, { passive: true }));
  document.addEventListener("focusin", (e) => {
    if (e.target.matches?.(".btn, .ink") && e.target.matches(":focus-visible")) heat(e.target);
  });
  document.addEventListener("focusout", (e) => { if (e.target.matches?.(".btn, .ink")) cool(e.target); });

  /* ---------- A little magnetism ---------- */
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" || calm.matches) return;
    const el = e.target.closest?.(".btn, .project__play");
    if (!el || !el.classList.contains("is-hot")) return;
    // Layout size and the box without its own lean, or it would chase itself
    const r = el.getBoundingClientRect();
    const [lx = 0, ly = 0] = getComputedStyle(el).translate.split(" ").map(parseFloat).map((v) => v || 0);
    const x = (e.clientX - (r.left - lx + r.width / 2)) / r.width;
    const y = (e.clientY - (r.top - ly + r.height / 2)) / r.height;
    el.style.translate = `${(x * 10).toFixed(1)}px ${(y * 8).toFixed(1)}px`;
  }, { passive: true });
})();

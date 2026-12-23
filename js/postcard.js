/* ============================================================
   The contact form is a postcard
   Picking a topic writes the first words. Once Formspree has the
   message, the card falls apart into its own letters, which stream
   down towards the ring in the footer.
   ============================================================ */
(() => {
  "use strict";
  const holder = document.getElementById("postcard");
  const form = document.getElementById("contact-form");
  const status = document.getElementById("form-status");
  const thanks = document.getElementById("form-thanks");
  if (!holder || !form || !status || !thanks) return;

  const { message, name, email } = form.elements;
  const button = form.querySelector("button[type=submit]");
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  /* ---------- Openers: nobody has to start with a blank card ---------- */
  const topics = [...form.querySelectorAll("[data-opener]")];
  const openerInField = () => topics.find((t) => t.dataset.opener.trim() === message.value.trim());

  // An opener alone ("I need a website for") isn't a message yet
  const check = () => {
    const opener = openerInField();
    message.setCustomValidity(opener && !("complete" in opener.dataset) ? "Finish the sentence, a few words are enough." : "");
  };
  topics.forEach((topic) => topic.addEventListener("change", () => {
    // Never overwrite what someone wrote themselves
    if (!message.value.trim() || openerInField()) message.value = topic.dataset.opener;
    check();
  }));
  message.addEventListener("input", check);
  message.addEventListener("focus", () => {
    // Carry on right after the opener
    if (openerInField()) setTimeout(() => message.setSelectionRange(message.value.length, message.value.length));
  });

  /* ---------- The card turns into its letters ---------- */
  function scatter(box, text) {
    const CW = 9, CH = 15;
    const W = window.innerWidth, H = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const canvas = document.createElement("canvas");
    canvas.className = "letters";
    canvas.setAttribute("aria-hidden", "true");
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    document.body.append(canvas);

    // Each different character is drawn once, then only copied
    const words = [...text.replace(/\s+/g, "")];
    const set = [...new Set(words)].slice(0, 200);
    const sheet = document.createElement("canvas");
    sheet.width = set.length * CW * 2;
    sheet.height = CH * 2;
    const sx = sheet.getContext("2d");
    sx.fillStyle = "#e9e9ec";
    sx.font = `600 ${CH * 1.75}px Consolas, ui-monospace, "SF Mono", Menlo, monospace`;
    sx.textAlign = "center";
    sx.textBaseline = "middle";
    set.forEach((g, i) => sx.fillText(g, (i + 0.5) * CW * 2, CH, CW * 2));

    // One letter per cell, over the part of the card that is on screen
    const bits = [];
    const cols = Math.floor(box.width / CW);
    const x0 = box.left + (box.width - cols * CW) / 2;
    for (let y = Math.max(box.top, -CH); y < Math.min(box.bottom, H); y += CH) {
      for (let c = 0; c < cols; c++) {
        const down = (y - box.top) / box.height;
        bits.push({
          x: x0 + c * CW, y,
          g: Math.max(set.indexOf(words[bits.length % words.length]), 0),
          wait: 0.15 + (1 - down) * 0.45 + Math.random() * 0.3,   // the bottom goes first
          side: (Math.random() - 0.5) * 160,
          turn: Math.random() * 6.28,
        });
      }
    }

    const FALL = 0.95, END = 0.9 + FALL;
    let from = null;
    const tick = (now) => {
      from ??= now;
      const t = (now - from) / 1000;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      for (const b of bits) {
        const k = Math.min(Math.max((t - b.wait) / FALL, 0), 1);
        if (k === 1) continue;
        // Drift apart, then get pulled down together to the middle
        const pull = k * k * k;
        const x = b.x + (W / 2 - b.x) * pull * 0.8 + (b.side + Math.sin(b.turn + k * 7) * 26) * k * (1 - k) * 2;
        const y = b.y + (H + 60 - b.y) * pull - Math.sin(k * Math.PI) * 34;
        ctx.globalAlpha = Math.min(1, t * 12) * (1 - pull * 0.5);
        ctx.drawImage(sheet, b.g * CW * 2, 0, CW * 2, CH * 2, x, y, CW, CH);
      }
      if (t < END) requestAnimationFrame(tick); else canvas.remove();
    };
    requestAnimationFrame(tick);
    // Throttled windows: never leave the letters lying around
    setTimeout(() => canvas.remove(), END * 1000 + 800);
  }

  function delivered() {
    const box = form.getBoundingClientRect();
    thanks.querySelector(".contact__merci").textContent = `Merci, ${name.value.trim()}!`;
    thanks.querySelector(".contact__landed").textContent =
      `Your postcard just landed in my inbox in Zurich. My answer goes to ${email.value.trim()}.`;
    if (!reducedMotion.matches) scatter(box, message.value + name.value);
    // Same height as the card, so the page doesn't jump
    thanks.style.minHeight = `${form.offsetHeight}px`;
    form.hidden = true;
    thanks.hidden = false;
    thanks.focus({ preventScroll: true });
    form.reset();
    check();
    // The card is taller than a phone: bring the thank you to where they look
    thanks.querySelector(".contact__merci").scrollIntoView({
      block: "center", behavior: reducedMotion.matches ? "auto" : "smooth",
    });
  }

  thanks.querySelector("button").addEventListener("click", () => {
    thanks.hidden = true;
    form.hidden = false;
    form.scrollIntoView({ block: "start", behavior: reducedMotion.matches ? "auto" : "smooth" });
    topics[0].focus({ preventScroll: true });
  });

  /* ---------- Sending (Formspree) ---------- */
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (button.disabled) return;
    const data = new FormData(form);
    data.set("_subject", `Postcard from ${name.value.trim()}${data.get("topic") ? `: ${data.get("topic")}` : ""}`);
    button.disabled = true;
    status.textContent = "Sending…";
    try {
      const res = await fetch(form.action, { method: "POST", body: data, headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error("Formspree rejected the request");
      status.textContent = "";
      delivered();
    } catch {
      // Their text stays on the card, and goes along into the email
      const mail = document.createElement("a");
      mail.href = `mailto:ayaan.zurich@gmail.com?body=${encodeURIComponent(message.value)}`;
      mail.textContent = "send it as an email";
      status.replaceChildren("That didn't work, but your text is still here. Try again or ", mail, ".");
    } finally {
      button.disabled = false;
    }
  });
})();

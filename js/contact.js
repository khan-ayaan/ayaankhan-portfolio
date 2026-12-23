/* ============================================================
   Talking to Ayaan
   1. The contact form is the text side of a postcard. While you
      fill it in, the figure on the picture side (js/postcard.js)
      answers and acts along. It can be sent without any of it.
   2. The closing scene: the ring is written in the letters of a
      name. Type yours and it is rebuilt out of it. A name from the
      letter is used too, so that ring is already waiting.

   Names for the ring are only handed to js/ascii-bg.js (the
   "ring:name" event). They never leave the page.
   ============================================================ */
(() => {
  "use strict";

  // build: raise the ring again now. show: have the name standing there later
  const ring = (name, how) =>
    window.dispatchEvent(new CustomEvent("ring:name", { detail: { name, ...how } }));
  const act = (mood) => window.dispatchEvent(new CustomEvent("postcard", { detail: { mood } }));
  const firstName = (value) => (value.trim().split(/\s+/)[0] || "").slice(0, 18);

  /* ---------- Closing scene ---------- */
  const maker = document.getElementById("ring-form");
  const makerName = maker && maker.elements.ring;
  const makerNote = document.getElementById("ring-note");
  function own(name) {
    if (!makerNote) return;
    makerNote.textContent = name
      ? `${name}, this one is yours.`
      : "This ring is written in the letters of my name. Try yours.";
  }
  if (maker) {
    // The letters change while you type, the button builds it from scratch
    makerName.addEventListener("input", () => ring(makerName.value, {}));
    maker.addEventListener("submit", (e) => {
      e.preventDefault();
      ring(makerName.value, { build: true });
      own(firstName(makerName.value));
      makerName.blur();       // phones: put the keyboard away, it covers the ring
    });
  }

  /* ---------- The letter ---------- */
  const form = document.getElementById("contact-form");
  const status = document.getElementById("form-status");
  const answer = document.getElementById("contact-answer");
  if (!form || !status) return;

  const { name, email, message } = form.elements;
  const opening = answer ? answer.textContent : "";
  const TOPICS = {
    "A website": "A website? That's what we do at Avtoris. Tell me who it's for.",
    "An idea": "I like ideas, even half finished ones. What is it?",
    "A run": "A run? I'm in. Tell me which weekend and where.",
    "Just saying hi": "No reason needed. Hi is enough.",
  };

  const MOODS = { "A website": "website", "An idea": "idea", "A run": "run", "Just saying hi": "wave" };

  let sent = false;
  function reply() {
    const who = firstName(name.value);
    const topic = form.elements.topic.value;
    // Without the ring (reduced motion, no WebGL2) there is nothing to scroll to
    if (sent) return `Merci${who ? ` ${who}` : ""}! ${who && maker && maker.offsetWidth ? "Scroll down, I built you something." : "Talk soon."}`;
    if (message.value.trim().length > 12 && email.value && email.validity.valid) {
      return `Got it${who ? `, ${who}` : ""}. One click and it's in my inbox.`;
    }
    if (message.value.trim().length > 12) return "I'm listening. Where can I write back?";
    if (topic) return TOPICS[topic] || opening;
    if (who) return `Hey ${who}! Nice to meet you. What's on your mind?`;
    return opening;
  }
  let speaking;
  function speak() {
    clearTimeout(speaking);
    // Wait for a pause in the typing, so it answers instead of flickering
    speaking = setTimeout(() => {
      const text = reply();
      if (!answer || answer.textContent === text) return;
      answer.textContent = text;
      answer.classList.remove("is-new");
      void answer.offsetWidth;            // restarts the CSS animation
      answer.classList.add("is-new");
    }, 450);
  }
  form.addEventListener("input", (e) => {
    sent = false;
    speak();
    if (e.target === name && makerName) {
      makerName.value = name.value;
      own(firstName(name.value));
      ring(name.value, { show: true });
    }
  });
  // He waves at a new name, reads along while you write, and otherwise does
  // whatever you want to talk about
  let writing;
  form.addEventListener("input", (e) => {
    form.classList.remove("is-sent");
    clearTimeout(writing);
    const topic = MOODS[form.elements.topic.value];
    if (e.target === message) act("read");
    else if (e.target.name === "topic") act(topic);
    else if (e.target === name && !topic) act(name.value.trim() ? "wave" : "idle");
    if (e.target === message || e.target === name) writing = setTimeout(() => act(topic || "idle"), 3500);
  });

  /* ---------- Sending (Formspree, AJAX) ---------- */
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const button = form.querySelector("[type=submit]");
    button.disabled = true;
    status.textContent = "Sending…";
    status.className = "contact__status";
    try {
      const res = await fetch(form.action, {
        method: "POST",
        body: new FormData(form),
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error("Formspree rejected the request");
      sent = true;
      clearTimeout(speaking);
      if (answer) answer.textContent = reply();
      clearTimeout(writing);
      act("sent");
      const date = document.getElementById("postmark-date");
      if (date) date.textContent = new Date().toLocaleDateString("de-CH", { day: "2-digit", month: "2-digit", year: "numeric" });
      form.classList.add("is-sent");
      form.reset();
      status.textContent = "Merci! Your message is on its way. 🚀";
      status.classList.add("is-success");
    } catch {
      status.textContent = "Hmm, that didn't work. Email me directly instead.";
      status.classList.add("is-error");
    } finally {
      button.disabled = false;
    }
  });
})();

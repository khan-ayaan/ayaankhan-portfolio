/* ============================================================
   Ayaan Khan — portfolio interactions
   Smooth scroll · section title reveals · current section ·
   phone menu · accordions · form
   ============================================================ */
(() => {
  "use strict";

  // Chrome on Windows touchscreen laptops reports `pointer: coarse` even
  // with a touchpad, so a non-mobile browser (UA-CH) also counts.
  const desktopClass = window.matchMedia("(pointer: fine)").matches ||
    (navigator.userAgentData && navigator.userAgentData.mobile === false);
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const hasGSAP = !!(window.gsap && window.ScrollTrigger);
  if (hasGSAP) gsap.registerPlugin(ScrollTrigger);

  /* ---------- Smooth scrolling (desktop-class only) ----------
     Lenis eases the wheel and still scrolls the real page, so keyboard,
     find-in-page and ScrollTrigger all keep working. Touch stays native. */
  let lenis = null;
  if (desktopClass && !reducedMotion && window.Lenis && hasGSAP) {
    lenis = new Lenis({
      lerp: 0.11,
      anchors: { offset: 0 },
      // The game dialog and its backdrop never scroll the page behind them
      prevent: (node) => !!(node.closest && node.closest("dialog")),
    });
    lenis.on("scroll", ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }

  /* ---------- Scroll-triggered reveals ---------- */
  if (hasGSAP && !reducedMotion) {
    const pendingReveals = new Map();

    // Section titles rise letter by letter out of a clip instead of fading.
    // Screen readers and find-in-page get the whole word.
    const letters = new Map();
    document.querySelectorAll(".section__title.reveal").forEach((title) => {
      const word = title.lastChild;
      const text = word.textContent.trim();
      const spoken = document.createElement("span");
      spoken.className = "sr-only";
      spoken.textContent = text;
      const clip = document.createElement("span");
      clip.className = "rise";
      clip.setAttribute("aria-hidden", "true");
      clip.append(...[...text].map((c) => {
        const s = document.createElement("span");
        s.textContent = c;
        return s;
      }));
      word.replaceWith(spoken, clip);
      letters.set(title, [...clip.children]);
    });

    const hide = (el) => {
      if (letters.has(el)) gsap.set(letters.get(el), { yPercent: 115 });
      else gsap.set(el, { opacity: 0, y: 32 });
    };
    const settle = (el) => {
      if (letters.has(el)) gsap.set(letters.get(el), { yPercent: 0, overwrite: true });
      else gsap.set(el, { opacity: 1, y: 0, overwrite: "auto" });
    };
    const reveal = (el) => {
      if (letters.has(el)) {
        gsap.to(letters.get(el), { yPercent: 0, duration: 1.1, ease: "expo.out", stagger: 0.035, overwrite: true });
      } else {
        gsap.to(el, { opacity: 1, y: 0, duration: 0.9, ease: "power3.out", overwrite: "auto" });
      }
    };

    const showInstantly = (el) => {
      const st = pendingReveals.get(el);
      if (st) {
        st.kill();
        pendingReveals.delete(el);
      }
      settle(el);
    };

    gsap.utils.toArray(".reveal").forEach((el) => {
      hide(el);
      const st = ScrollTrigger.create({
        trigger: el,
        start: "top 92%",
        once: true,
        onEnter: (self) => {
          // On fast manual scrolls, snap instead of tweening so sections
          // never sit invisible mid-flight and flash the page black.
          if (Math.abs(self.getVelocity()) > 1800) {
            showInstantly(el);
          } else {
            pendingReveals.delete(el);
            reveal(el);
          }
        },
      });
      pendingReveals.set(el, st);
    });

    // Nav jumps: before the smooth scroll starts, instantly reveal
    // everything between here and the target. Deterministic — doesn't
    // rely on scroll velocity or frame rate, so no black flash.
    document.querySelectorAll('a[href^="#"]').forEach((link) => {
      link.addEventListener("click", () => {
        const target = document.querySelector(link.getAttribute("href"));
        if (!target) return;
        // One viewport past wherever we land, whichever direction we jump
        const targetTop = window.scrollY + target.getBoundingClientRect().top;
        const limit = Math.max(window.scrollY, targetTop) + window.innerHeight;
        pendingReveals.forEach((st, el) => {
          if (window.scrollY + el.getBoundingClientRect().top < limit) {
            showInstantly(el);
          }
        });
      });
    });
  }

  /* ---------- Current section in the nav ---------- */
  const navLinks = new Map([...document.querySelectorAll(".nav__links a")]
    .map((a) => [document.querySelector(a.getAttribute("href")), a]));
  if ("IntersectionObserver" in window) {
    const here = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        const link = navLinks.get(e.target);
        if (e.isIntersecting) link.setAttribute("aria-current", "true");
        else link.removeAttribute("aria-current");
      });
    }, { rootMargin: "-50% 0px -50% 0px" });
    navLinks.forEach((_, section) => { if (section) here.observe(section); });
  }

  /* ---------- Phone menu ---------- */
  const nav = document.querySelector(".nav");
  const menu = document.querySelector(".nav__menu");
  if (nav && menu) {
    const behind = [document.querySelector("main"), document.querySelector(".footer")];
    const setMenu = (open) => {
      nav.classList.toggle("is-open", open);
      menu.setAttribute("aria-expanded", String(open));
      menu.textContent = open ? "Close" : "Menu";
      document.documentElement.style.overflow = open ? "hidden" : "";
      behind.forEach((el) => { el.inert = open; });
    };
    menu.addEventListener("click", () => setMenu(!nav.classList.contains("is-open")));
    nav.addEventListener("click", (e) => { if (e.target.closest("a")) setMenu(false); });
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || !nav.classList.contains("is-open")) return;
      setMenu(false);
      menu.focus();
    });
    // Turned to landscape or resized to desktop: the menu no longer exists
    window.matchMedia("(min-width: 761px)").addEventListener("change", (e) => { if (e.matches) setMenu(false); });
  }

  /* ---------- Project accordions ----------
     Collapsed bodies are hidden="until-found": out of the accessibility
     tree, but find-in-page can still match and open them. The attribute
     comes off before the grid-rows expand and goes back on once the
     collapse transition ends, so both directions still animate. */
  document.querySelectorAll(".project").forEach((project) => {
    const toggle = project.querySelector(".project__toggle");
    const body = project.querySelector(".project__body");
    const inner = project.querySelector(".project__body-inner");
    if (!toggle || !body || !inner) return;

    const setOpen = (open) => {
      if (open) inner.removeAttribute("hidden");
      project.classList.toggle("is-open", open);
      toggle.setAttribute("aria-expanded", String(open));
    };

    toggle.addEventListener("click", () => {
      setOpen(!project.classList.contains("is-open"));
    });
    body.addEventListener("transitionend", (e) => {
      if (e.target === body && !project.classList.contains("is-open")) {
        inner.setAttribute("hidden", "until-found");
      }
    });
    // Find-in-page already removed `hidden`; mirror it into the card state
    inner.addEventListener("beforematch", () => setOpen(true));
  });

  /* ---------- Escape the Gym, playable ----------
     The game module, its art and its font load on demand. Hovering or
     focusing a Play button fetches the module early, so the click is instant. */
  document.querySelectorAll("[data-play-gym]").forEach((btn) => {
    const load = () => import("./gym.js");
    const warm = () => { load().catch(() => {}); };
    btn.addEventListener("pointerenter", warm, { once: true });
    btn.addEventListener("focus", warm, { once: true });
    btn.addEventListener("click", () => {
      load().then((m) => m.openGym()).catch((err) => console.warn("Game failed to load:", err));
    });
  });

  /* ---------- Links to #legal open the footer's Legal & Privacy ---------- */
  const legal = document.getElementById("legal");
  document.querySelectorAll('a[href="#legal"]').forEach((link) => {
    link.addEventListener("click", () => { if (legal) legal.open = true; });
  });

  /* ---------- Contact form (Formspree, AJAX) ---------- */
  const form = document.getElementById("contact-form");
  const status = document.getElementById("form-status");
  if (form && status) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      status.textContent = "Sending…";
      status.className = "contact__status";
      try {
        const res = await fetch(form.action, {
          method: "POST",
          body: new FormData(form),
          headers: { Accept: "application/json" },
        });
        if (res.ok) {
          form.reset();
          status.textContent = "Merci! Your message is on its way. 🚀";
          status.classList.add("is-success");
        } else {
          throw new Error("Formspree rejected the request");
        }
      } catch {
        status.textContent = "Hmm, that didn't work. Email me directly instead.";
        status.classList.add("is-error");
      }
    });
  }

  /* ---------- Feedback mode: ayaankhan.dev/?feedback ---------- */
  if (new URLSearchParams(location.search).has("feedback")) {
    import("./feedback.js").then((m) => m.start()).catch((err) => console.warn("Feedback mode failed to load:", err));
  }

  /* ---------- Easter egg: console greeting ---------- */
  console.log(
    "%c👋 Grüezi!",
    "font-size: 28px; font-weight: bold; color: #e9e9ec;"
  );
  console.log(
    "%cSnooping in the console? Respect. That's how it starts.\n→ github.com/khan-ayaan",
    "font-size: 13px; color: #9a9aa3; line-height: 1.6;"
  );
  console.log(
    "%c(Psst, try hovering the 🇨🇭 in the hero.)",
    "font-size: 11px; color: #55555e; font-style: italic;"
  );
})();

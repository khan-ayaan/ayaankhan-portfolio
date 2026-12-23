/* ============================================================
   Ayaan Khan — portfolio interactions
   Smooth scroll · custom cursor · magnetic hover · GSAP reveals ·
   accordions · phone menu · form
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

  /* ---------- Custom cursor (pointer devices only) ---------- */
  if (desktopClass && !reducedMotion) {
    // Viewfinder cursor: an instant dot plus four corner brackets. The
    // brackets trail the pointer as a small square, and over anything
    // interactive they glide out and lock onto that element's edges.
    const dot = document.getElementById("cursor-dot");
    const frame = document.getElementById("cursor-frame");

    const IDLE = 26;   // bracket square around the pointer (px)
    const PAD = 8;     // breathing room around a locked element (px)
    const lockTargets = "a, button, summary, .magnetic-card, .tooltip, input, textarea";

    let mouseX = -100, mouseY = -100;
    const box = { x: -100, y: -100, w: IDLE, h: IDLE };  // frame centre + size
    let locked = null;
    let pressed = false;

    // Only hide the native cursor once we know where the real one is
    window.addEventListener("mousemove", () => {
      document.body.classList.add("has-cursor");
    }, { once: true, passive: true });

    window.addEventListener("mousemove", (e) => {
      mouseX = e.clientX;
      mouseY = e.clientY;
      // Dot snaps to the cursor instantly
      dot.style.transform = `translate(${mouseX}px, ${mouseY}px) translate(-50%, -50%)`;
    }, { passive: true });

    document.addEventListener("mouseover", (e) => {
      locked = e.target.closest(lockTargets);
      // A project toggle's click area is its whole card, so frame that
      if (locked && locked.matches(".project__toggle")) locked = locked.closest(".project");
      frame.classList.toggle("is-locked", !!locked);
      dot.classList.toggle("is-locked", !!locked);
    });
    window.addEventListener("mousedown", () => { pressed = true; });
    window.addEventListener("mouseup", () => { pressed = false; });

    // Frame eases toward the pointer square, or the locked element's rect
    // (re-read every frame, so it follows magnetic pulls and scrolling).
    // Time-based smoothing so the feel doesn't change with frame rate.
    let lastTrail = performance.now();
    (function trail(now) {
      const dt = Math.min((now - lastTrail) / 1000, 0.1) || 0.016;
      lastTrail = now;

      let tx = mouseX, ty = mouseY, tw = IDLE, th = IDLE;
      if (locked && locked.isConnected) {
        const r = locked.getBoundingClientRect();
        tx = r.left + r.width / 2;
        ty = r.top + r.height / 2;
        tw = r.width + PAD * 2;
        th = r.height + PAD * 2;
      }
      if (pressed) { tw *= 0.88; th *= 0.88; }

      requestAnimationFrame(trail);
      // Settled: skip the style writes, which would relayout the frame
      if (Math.abs(tx - box.x) + Math.abs(ty - box.y) +
          Math.abs(tw - box.w) + Math.abs(th - box.h) < 0.1) return;

      const k = 1 - Math.exp(-dt / (locked ? 0.08 : 0.06));
      box.x += (tx - box.x) * k;
      box.y += (ty - box.y) * k;
      box.w += (tw - box.w) * k;
      box.h += (th - box.h) * k;
      frame.style.width = `${box.w}px`;
      frame.style.height = `${box.h}px`;
      frame.style.transform = `translate(${box.x - box.w / 2}px, ${box.y - box.h / 2}px)`;
    })(lastTrail);

    /* ---------- Magnetic pull ---------- */
    const attachMagnet = (el, strength) => {
      el.addEventListener("mousemove", (e) => {
        const r = el.getBoundingClientRect();
        const relX = e.clientX - (r.left + r.width / 2);
        const relY = e.clientY - (r.top + r.height / 2);
        gsap.to(el, {
          x: relX * strength,
          y: relY * strength,
          duration: 0.4,
          ease: "power2.out",
        });
      });
      el.addEventListener("mouseleave", () => {
        gsap.to(el, { x: 0, y: 0, duration: 0.7, ease: "elastic.out(1, 0.4)" });
      });
    };

    if (hasGSAP) {
      document.querySelectorAll(".magnetic").forEach((el) => attachMagnet(el, 0.3));
      // Barely there on cards, which line up on a grid. Skill cells share
      // hairlines with their neighbours, so they only get the cursor frame.
      document.querySelectorAll(".magnetic-card:not(.skill)").forEach((el) => attachMagnet(el, 0.015));
    }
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

  /* ---------- About lead: words light up as it scrolls through ----------
     Words are wrapped in place, so links and <strong> stay intact. It's
     fully lit as soon as the last line is properly on screen. */
  const lead = document.querySelector(".about__lead");
  if (lead && hasGSAP && !reducedMotion) {
    const words = [];
    const walker = document.createTreeWalker(lead, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach((node) => {
      const parts = document.createDocumentFragment();
      node.data.split(/(\s+)/).forEach((part) => {
        if (!part.trim()) { parts.append(part); return; }
        const w = document.createElement("span");
        w.textContent = part;
        words.push(w);
        parts.append(w);
      });
      node.replaceWith(parts);
    });
    gsap.fromTo(words, { opacity: 0.16 }, {
      opacity: 1,
      ease: "none",
      stagger: 0.1,
      duration: 0.3,
      scrollTrigger: { trigger: lead, start: "top 90%", end: "bottom 85%", scrub: 0.4 },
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

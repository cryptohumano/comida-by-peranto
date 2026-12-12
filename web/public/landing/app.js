/* Comida por Peranto — landing interactions */
(() => {
  "use strict";

  const doc = document;
  const root = doc.documentElement;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Header */
  const header = doc.querySelector("[data-header]");
  const onScroll = () => {
    if (!header) return;
    header.classList.toggle("is-scrolled", window.scrollY > 12);
  };
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  /* Mobile navigation */
  const navToggle = doc.querySelector("[data-nav-toggle]");
  const mobileNav = doc.querySelector("[data-mobile-nav]");
  if (navToggle && mobileNav) {
    const setNav = (open) => {
      navToggle.setAttribute("aria-expanded", String(open));
      navToggle.setAttribute("aria-label", open ? "Cerrar menú" : "Abrir menú");
      mobileNav.classList.toggle("is-open", open);
      doc.body.style.overflow = open ? "hidden" : "";
    };
    navToggle.addEventListener("click", () => {
      setNav(navToggle.getAttribute("aria-expanded") !== "true");
    });
    mobileNav.addEventListener("click", (event) => {
      if (event.target.closest("a")) setNav(false);
    });
    doc.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && navToggle.getAttribute("aria-expanded") === "true") {
        setNav(false);
        navToggle.focus();
      }
    });
    window.addEventListener("resize", () => {
      if (window.innerWidth > 960) setNav(false);
    });
  }

  /* Reveal on scroll */
  const revealItems = Array.from(doc.querySelectorAll(".reveal"));
  revealItems.forEach((item) => {
    const delay = Number(item.dataset.delay || 0);
    if (delay > 0) item.style.setProperty("--reveal-delay", `${delay}ms`);
  });

  if (!reduceMotion && "IntersectionObserver" in window) {
    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );
    revealItems.forEach((item) => revealObserver.observe(item));
  } else {
    revealItems.forEach((item) => item.classList.add("is-visible"));
  }

  /* Fake, deterministic QR pattern (decorative) */
  const drawQr = (element, seed = 17) => {
    if (!element || element.childElementCount > 0) return;
    const size = 21;
    const occupied = new Set();
    const cells = [];
    let state = seed;

    const random = () => {
      state = (state * 1103515245 + 12345) % 2147483648;
      return state / 2147483648;
    };

    const key = (x, y) => `${x},${y}`;

    const reserveFinder = (originX, originY) => {
      for (let y = -1; y <= 7; y += 1) {
        for (let x = -1; x <= 7; x += 1) {
          const px = originX + x;
          const py = originY + y;
          if (px >= 0 && px < size && py >= 0 && py < size) occupied.add(key(px, py));
        }
      }
    };

    const finder = (originX, originY) => {
      for (let y = 0; y < 7; y += 1) {
        for (let x = 0; x < 7; x += 1) {
          const border = x === 0 || x === 6 || y === 0 || y === 6;
          const core = x >= 2 && x <= 4 && y >= 2 && y <= 4;
          cells.push({ x: originX + x, y: originY + y, on: border || core });
        }
      }
      reserveFinder(originX, originY);
    };

    finder(0, 0);
    finder(size - 7, 0);
    finder(0, size - 7);

    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (occupied.has(key(x, y))) continue;
        const timing = (x === 6 && y > 7 && y < size - 8) || (y === 6 && x > 7 && x < size - 8);
        cells.push({ x, y, on: timing ? (x + y) % 2 === 0 : random() > 0.52 });
      }
    }

    const fragment = doc.createDocumentFragment();
    const byPosition = new Map(cells.map((cell) => [key(cell.x, cell.y), cell.on]));
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const cell = doc.createElement("i");
        if (byPosition.get(key(x, y))) cell.className = "on";
        fragment.appendChild(cell);
      }
    }
    element.appendChild(fragment);
  };

  doc.querySelectorAll("[data-fake-qr]").forEach((element, index) => drawQr(element, 23 + index * 31));

  /* Generic accessible tabs */
  const setupTabs = ({ tabSelector, activeClass = "is-active" }) => {
    const tabs = Array.from(doc.querySelectorAll(tabSelector));
    if (!tabs.length) return;

    const panels = new Map();
    tabs.forEach((tab) => {
      const panelId = tab.getAttribute("aria-controls");
      if (panelId) panels.set(tab, doc.getElementById(panelId));
    });

    const activate = (tab, focus = false) => {
      tabs.forEach((item) => {
        const selected = item === tab;
        item.classList.toggle(activeClass, selected);
        item.setAttribute("aria-selected", String(selected));
        item.tabIndex = selected ? 0 : -1;
        const panel = panels.get(item);
        if (panel) {
          panel.hidden = !selected;
          panel.classList.toggle(activeClass, selected);
        }
      });
      if (focus) tab.focus();
    };

    tabs.forEach((tab) => {
      tab.addEventListener("click", () => activate(tab));
      tab.addEventListener("keydown", (event) => {
        const index = tabs.indexOf(tab);
        let next = index;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % tabs.length;
        if (event.key === "ArrowLeft" || event.key === "ArrowUp") next = (index - 1 + tabs.length) % tabs.length;
        if (event.key === "Home") next = 0;
        if (event.key === "End") next = tabs.length - 1;
        if (next === index) return;
        event.preventDefault();
        activate(tabs[next], true);
      });
    });
  };

  setupTabs({ tabSelector: "[data-flow-step]" });
  setupTabs({ tabSelector: "[data-admin-step]" });
  setupTabs({ tabSelector: "[data-agent-mode]" });

  /* Secret field demo toggles */
  doc.querySelectorAll(".field-reveal").forEach((button) => {
    button.addEventListener("click", () => {
      const code = button.parentElement?.querySelector("code");
      if (!code) return;
      const full = code.dataset.full || "";
      const masked = code.dataset.masked || code.textContent;
      const revealed = code.dataset.revealed === "true";
      code.textContent = revealed ? masked : full;
      code.dataset.revealed = String(!revealed);
      button.textContent = revealed ? "Ver" : "Ocultar";
    });
  });

  /* Copy installation commands */
  doc.querySelectorAll("[data-copy]").forEach((button) => {
    button.addEventListener("click", async () => {
      const target = doc.querySelector(button.dataset.copy);
      if (!target) return;
      const text = target.textContent.replace(/\n\s*\n/g, "\n\n").trim();
      const label = button.querySelector("[data-copy-label]");
      const original = label ? label.textContent : "Copiar";
      try {
        await navigator.clipboard.writeText(text);
      } catch {
        const range = doc.createRange();
        range.selectNodeContents(target);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
        doc.execCommand("copy");
        selection?.removeAllRanges();
      }
      if (label) {
        label.textContent = "Copiado";
        window.setTimeout(() => {
          label.textContent = original;
        }, 1800);
      }
    });
  });

  /* FAQ: keep one answer open */
  const faqItems = Array.from(doc.querySelectorAll(".faq-list details"));
  faqItems.forEach((item) => {
    item.addEventListener("toggle", () => {
      if (!item.open) return;
      faqItems.forEach((other) => {
        if (other !== item) other.open = false;
      });
    });
  });

  /* Current year */
  doc.querySelectorAll("[data-year]").forEach((node) => {
    node.textContent = String(new Date().getFullYear());
  });

  /* Mark ready for any progressive enhancement */
  root.classList.add("is-ready");
})();

/* RS-Emu page core: event bus, data loading, macro filling, content rendering,
   mount registry for plug-in modules (ARCH, CHARTS), theme, nav, reveal.
   Integration contract: see README.md ("Integration contract"). No external requests. */
(function () {
  "use strict";
  document.documentElement.classList.remove("no-js");
  // ?static=1 (screenshots, archiving): no reveal animation, every mount rendered eagerly
  const STATIC = /[?&]static=1\b/.test(location.search);
  if (!STATIC) document.documentElement.classList.add("reveal-on");

  /* ---------------- event bus ---------------- */
  const handlers = new Map();
  const bus = {
    on(type, fn) { if (!handlers.has(type)) handlers.set(type, new Set()); handlers.get(type).add(fn); return () => bus.off(type, fn); },
    off(type, fn) { const s = handlers.get(type); if (s) s.delete(fn); },
    emit(type, detail) {
      const s = handlers.get(type);
      if (s) [...s].forEach((fn) => { try { fn(detail); } catch (e) { console.error("[RSEmu bus]", type, e); } });
    },
    once(type, fn) { const off = bus.on(type, (d) => { off(); fn(d); }); return off; },
  };

  /* ---------------- data ---------------- */
  const cache = new Map();
  function fetchText(path) {
    if (!cache.has(path)) cache.set(path, fetch(path, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(path + " " + r.status); return r.text(); }));
    return cache.get(path);
  }
  const fetchJSON = (path) => fetchText(path).then((t) => JSON.parse(t));
  const data = (name) => fetchJSON("data/" + name.replace(/\.json$/, "") + ".json");

  let macros = {};
  function macro(name) { return macros[name]; }
  function macroText(name, fallback) {
    const m = macros[name];
    if (!m) return fallback === undefined ? "—" : fallback;
    return m.text !== undefined ? m.text : String(m.value);
  }
  function macroNum(name) { const m = macros[name]; return m && typeof m.num === "number" ? m.num : NaN; }

  function fillMacros(root) {
    (root || document).querySelectorAll("[data-macro]").forEach((el) => {
      const n = el.getAttribute("data-macro");
      const m = macros[n];
      if (!el.classList.contains("m")) el.classList.add("m");
      if (!m) { el.textContent = el.getAttribute("data-fallback-text") || "—"; el.setAttribute("data-missing", ""); el.title = "macro " + n + " not in data/macros.json"; return; }
      el.removeAttribute("data-missing");
      const field = el.getAttribute("data-field");
      if (field === "product") { el.textContent = (m.product || m.text || "").replace(/ x /g, " \u00d7 "); el.classList.add("prod"); }
      else el.textContent = m.text !== undefined ? m.text : String(m.value);
      if (el.textContent.length > 28) el.classList.add("prod"); // long text macros wrap like prose
      el.classList.add("prov");
      el.tabIndex = el.tabIndex >= 0 ? el.tabIndex : 0;
    });
  }

  /* provenance tooltip for macro values */
  let tip;
  function showTip(el) {
    const n = el.getAttribute("data-macro"); const m = macros[n]; if (!m) return;
    if (!tip) { tip = document.createElement("div"); tip.className = "tip"; tip.setAttribute("role", "tooltip"); document.body.appendChild(tip); }
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
    tip.innerHTML = "<b>" + esc(n) + "</b> = " + esc(m.text !== undefined ? m.text : m.value) + (m.product ? "<br>" + esc(m.product) : "") + (m.source ? "<br><b>source</b> " + esc(m.source) : "");
    const r = el.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(window.innerWidth - 350, r.left)) + "px";
    tip.style.top = (r.bottom + 8 + 120 > window.innerHeight ? r.top - 8 - tip.offsetHeight : r.bottom + 8) + "px";
    tip.classList.add("on");
  }
  function hideTip() { if (tip) tip.classList.remove("on"); }
  document.addEventListener("mouseover", (e) => { const el = e.target.closest && e.target.closest(".m.prov"); if (el) showTip(el); });
  document.addEventListener("mouseout", (e) => { if (e.target.closest && e.target.closest(".m.prov")) hideTip(); });
  document.addEventListener("focusin", (e) => { if (e.target.matches && e.target.matches(".m.prov")) showTip(e.target); });
  document.addEventListener("focusout", hideTip);
  window.addEventListener("scroll", hideTip, { passive: true });

  /* ---------------- content (content/*.md, content/*.json) ---------------- */
  function renderContent() {
    const els = [...document.querySelectorAll("[data-content]")];
    return Promise.all(els.map((el) => {
      const name = el.getAttribute("data-content");
      return fetchText("content/" + name + ".md").then((src) => {
        // optional front matter: ---\neyebrow: ..\ntitle: ..\nlede: ..\n---
        const fm = {};
        src = src.replace(/^﻿?---\n([\s\S]*?)\n---\n?/, (_, body) => {
          body.split("\n").forEach((l) => { const m = l.match(/^([A-Za-z_]+):\s*(.*)$/); if (m) fm[m[1]] = m[2].trim(); });
          return "";
        });
        const head = document.querySelector('[data-content-head="' + name + '"]');
        if (head && (fm.title || fm.lede || fm.eyebrow)) {
          const num = head.getAttribute("data-num");
          head.innerHTML = (fm.eyebrow ? '<div class="eyebrow">' + (num ? '<span class="num">' + num + "</span>" : "") + inline(fm.eyebrow) + "</div>" : "") +
            (fm.title ? "<h2>" + inline(fm.title) + "</h2>" : "") + (fm.lede ? '<p class="lede">' + inline(fm.lede) + "</p>" : "");
          fillMacros(head);
        }
        el.innerHTML = window.RSEmuMD.render(src);
        fillMacros(el);
        bus.emit("content", { name, el });
      }).catch((err) => { console.warn("[RSEmu] content", name, err.message); });
    }));
  }

  function substitute(str) {
    return window.RSEmuMD.inline(String(str));
  }
  const inline = (s) => (window.RSEmuMD ? window.RSEmuMD.inline(s) : s);

  function renderCards() {
    const host = document.querySelector("[data-cards]");
    if (!host) return Promise.resolve();
    return fetchJSON("content/cards.json").then((cards) => {
      host.innerHTML = "";
      cards.forEach((c) => {
        const a = document.createElement(c.href ? "a" : "div");
        a.className = "metric reveal";
        if (c.href) a.href = c.href;
        a.innerHTML = '<span class="bar" aria-hidden="true"></span><div class="k">' + inline(c.value || "") + (c.unit ? " <small>" + inline(c.unit) + "</small>" : "") + '</div><div class="l">' + inline(c.label || "") + "</div>" + (c.sub ? '<div class="s">' + inline(c.sub) + "</div>" : "");
        host.appendChild(a);
      });
      fillMacros(host);
      observeReveal(host);
    }).catch((e) => console.warn("[RSEmu] cards", e.message));
  }

  /* figure frames: content/figures.json describes title, caption, data source, run product */
  let figures = {};
  function renderFigures() {
    return fetchJSON("content/figures.json").then((f) => {
      figures = f || {};
      document.querySelectorAll("[data-figure]").forEach((fig) => {
        const id = fig.getAttribute("data-figure");
        const d = figures[id];
        if (!d) return;
        const head = fig.querySelector(".figure-head");
        if (head && d.title) {
          head.innerHTML = "<h3>" + inline(d.title) + "</h3>" + '<span class="badge ' + (d.kind === "illustrative" ? "badge-illustrative" : d.kind === "diagnostic" ? "badge-diag" : "badge-measured") + '">' + (d.kind === "illustrative" ? "Illustrative" : d.kind === "diagnostic" ? "Diagnostic" : "Measured") + "</span>";
        }
        const body = fig.querySelector("[data-mount]");
        if (body && d.fallback && !body.hasAttribute("data-fallback")) body.setAttribute("data-fallback", d.fallback);
        if (body && d.fallback_alt) body.setAttribute("data-fallback-alt", d.fallback_alt);
        let cap = fig.querySelector("figcaption");
        if (!cap) { cap = document.createElement("figcaption"); fig.appendChild(cap); }
        let h = d.caption ? "<div>" + inline(d.caption) + "</div>" : "";
        const src = [].concat(d.source || []);
        if (src.length || d.runs) {
          h += '<div class="datasrc">';
          if (d.runs) h += "<b>Runs</b> " + inline(d.runs) + (src.length ? " &middot; " : "");
          if (src.length) h += "<b>Data</b> " + src.map((s) => '<a href="' + s + '" download>' + s.split("/").pop() + "</a>").join(", ");
          h += "</div>";
        }
        cap.innerHTML = h;
        fillMacros(cap);
        fillMacros(head || fig);
      });
    }).catch((e) => console.warn("[RSEmu] figures", e.message));
  }

  /* ---------------- mount registry ---------------- */
  const registry = new Map();      // name or "prefix:" -> factory
  const mounted = new WeakMap();   // el -> instance
  let pluginsSettled = false;
  let ready = false;

  function resolve(name) {
    if (registry.has(name)) return registry.get(name);
    let best = null, bestLen = -1;
    registry.forEach((f, k) => { if (k.endsWith(":") && name.startsWith(k) && k.length > bestLen) { best = f; bestLen = k.length; } });
    return best;
  }
  function colors() {
    const cs = getComputedStyle(document.documentElement);
    const v = (n) => cs.getPropertyValue(n).trim();
    return {
      accent: v("--accent"), accentStrong: v("--accent-strong"), accentSoft: v("--accent-soft"), accentMid: v("--accent-mid"),
      ink: v("--ink"), ink2: v("--ink-2"), muted: v("--muted"), faint: v("--faint"), line: v("--line"), lineStrong: v("--line-strong"),
      bg: v("--bg"), paper: v("--paper"), surface: v("--surface"), tint: v("--tint"),
      chart: [v("--chart-orange"), v("--chart-blue"), v("--chart-green"), v("--chart-purple")],
      okabeIto: ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#000000"],
    };
  }
  function theme() { return document.documentElement.getAttribute("data-theme-effective") || "light"; }
  function ctxFor(el, name) {
    const i = name.indexOf(":");
    return {
      name, arg: i >= 0 ? name.slice(i + 1) : "", el, dataset: el.dataset,
      bus, data, fetchJSON, fetchText, macro, macroText, macroNum, macros: () => macros,
      fillMacros, theme, colors, reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
      figure: figures[el.closest("[data-figure]") ? el.closest("[data-figure]").getAttribute("data-figure") : ""] || null,
    };
  }
  function doMount(el) {
    if (mounted.has(el)) return;
    const name = el.getAttribute("data-mount");
    const factory = resolve(name);
    if (!factory) return;
    mounted.set(el, true);
    el.classList.remove("is-fallback", "is-empty");
    const pf = el.closest("[data-figure]"); if (pf) pf.classList.remove("is-empty");
    const loading = el.querySelector(":scope > .mount-loading, :scope > img.fallback");
    try {
      if (loading) loading.remove();
      const inst = factory(el, ctxFor(el, name));
      mounted.set(el, inst || true);
      Promise.resolve(inst).then((r) => {
        if (r === false) { el.removeAttribute("data-mounted"); fallback(el, true); return; } // module had nothing to show
        bus.emit("mounted", { name, el });
      }).catch((e) => { console.error("[RSEmu] mount failed", name, e); fallback(el, true); });
      el.setAttribute("data-mounted", "");
    } catch (e) {
      console.error("[RSEmu] mount failed", name, e);
      mounted.delete(el);
      fallback(el, true);
    }
  }
  function fallback(el, force) {
    if (mounted.has(el) && !force) return;
    if (el.querySelector(":scope > img.fallback")) return;
    const src = el.getAttribute("data-fallback");
    el.querySelectorAll(":scope > .mount-loading").forEach((n) => n.remove());
    if (src) {
      const img = document.createElement("img");
      img.className = "fallback"; img.loading = "lazy"; img.decoding = "async"; img.src = src;
      img.alt = el.getAttribute("data-fallback-alt") || "Figure";
      el.appendChild(img);
      el.classList.add("is-fallback");
    } else if (!el.children.length && el.hasAttribute("data-optional")) {
      const fig = el.closest("[data-figure]");
      if (fig) fig.classList.add("is-empty"); else el.classList.add("is-empty");
    } else if (!el.children.length) {
      const n = document.createElement("div"); n.className = "empty-note"; n.textContent = "Interactive view in preparation.";
      el.appendChild(n);
    }
  }
  const io = !STATIC && "IntersectionObserver" in window ? new IntersectionObserver((ents) => {
    ents.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); tryMount(e.target); } });
  }, { rootMargin: "600px 0px" }) : null;
  const visible = new WeakSet();
  function tryMount(el) {
    visible.add(el);
    if (!ready) return;
    if (resolve(el.getAttribute("data-mount"))) doMount(el);
    else if (pluginsSettled) fallback(el);
  }
  function scanMounts() {
    document.querySelectorAll("[data-mount]").forEach((el) => {
      if (mounted.has(el)) return;
      if (!io || el.hasAttribute("data-eager")) tryMount(el); else if (visible.has(el)) tryMount(el); else io.observe(el);
    });
  }
  function register(name, factory) {
    registry.set(name, factory);
    if (ready) document.querySelectorAll("[data-mount]").forEach((el) => {
      if (resolve(el.getAttribute("data-mount")) === factory && (visible.has(el) || !io || el.hasAttribute("data-eager"))) {
        if (el.classList.contains("is-fallback")) { el.querySelectorAll(":scope > img.fallback, :scope > .empty-note").forEach((n) => n.remove()); }
        doMount(el);
      }
    });
    bus.emit("registered", { name });
  }

  /* ---------------- plugins (assets/js/core/plugins.json) ---------------- */
  function loadScript(src) {
    return new Promise((res) => {
      const s = document.createElement("script");
      s.src = src; s.defer = true; s.async = false;
      s.onload = () => res(true);
      s.onerror = () => { console.info("[RSEmu] optional plugin not present:", src); res(false); };
      document.head.appendChild(s);
    });
  }
  function loadPlugins() {
    return fetchJSON("assets/js/core/plugins.json").then((list) => {
      const scripts = (list.scripts || []);
      return scripts.reduce((p, src) => p.then(() => loadScript(src)), Promise.resolve());
    }).catch((e) => console.warn("[RSEmu] plugins", e.message));
  }

  /* ---------------- theme ---------------- */
  const THEME_KEY = "rsemu-theme";
  const mq = matchMedia("(prefers-color-scheme: dark)");
  function storedTheme() {
    const q = /[?&]theme=(light|dark)\b/.exec(location.search);
    if (q) return q[1];
    try { return localStorage.getItem(THEME_KEY); } catch (e) { return null; }
  }
  function applyTheme(t) {
    const root = document.documentElement;
    if (t === "light" || t === "dark") root.setAttribute("data-theme", t); else root.removeAttribute("data-theme");
    const eff = t === "light" || t === "dark" ? t : mq.matches ? "dark" : "light";
    root.setAttribute("data-theme-effective", eff);
    const btn = document.querySelector("[data-theme-toggle]");
    if (btn) { btn.setAttribute("aria-pressed", eff === "dark" ? "true" : "false"); btn.setAttribute("aria-label", eff === "dark" ? "Switch to light theme" : "Switch to dark theme"); }
    bus.emit("theme", { theme: eff });
  }
  applyTheme(storedTheme());
  mq.addEventListener && mq.addEventListener("change", () => { if (!storedTheme()) applyTheme(null); });

  /* ---------------- nav, progress, reveal ---------------- */
  /* static print images for interactive mounts: <div data-mount=.. data-print="path.png"> */
  function initPrintImages() {
    document.querySelectorAll("[data-mount][data-print]").forEach((el) => {
      const img = document.createElement("img");
      img.className = "print-fallback"; img.alt = el.getAttribute("data-fallback-alt") || "Static view of the interactive figure";
      img.loading = "lazy"; img.src = el.getAttribute("data-print");
      el.insertAdjacentElement("afterend", img);
      el.classList.add("has-print-fallback");
    });
  }
  function initNav() {
    const nav = document.querySelector(".nav");
    const links = [...document.querySelectorAll(".nav-links a[href^='#']")];
    const menuBtn = document.querySelector(".menu-btn");
    const list = document.querySelector(".nav-links");
    const prog = document.querySelector(".progress");
    if (menuBtn && list) {
      menuBtn.addEventListener("click", () => { const o = list.classList.toggle("open"); menuBtn.setAttribute("aria-expanded", o ? "true" : "false"); });
      list.addEventListener("click", (e) => { if (e.target.closest("a")) { list.classList.remove("open"); menuBtn.setAttribute("aria-expanded", "false"); } });
    }
    const tbtn = document.querySelector("[data-theme-toggle]");
    if (tbtn) tbtn.addEventListener("click", () => {
      const next = theme() === "dark" ? "light" : "dark";
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
      applyTheme(next);
    });
    const onScroll = () => {
      if (nav) nav.classList.toggle("scrolled", scrollY > 8);
      if (prog) { const h = document.documentElement.scrollHeight - innerHeight; prog.style.width = (h > 0 ? (scrollY / h) * 100 : 0) + "%"; }
    };
    addEventListener("scroll", onScroll, { passive: true }); onScroll();
    if ("IntersectionObserver" in window) {
      const secs = links.map((a) => document.getElementById(a.getAttribute("href").slice(1))).filter(Boolean);
      const obs = new IntersectionObserver((ents) => {
        ents.forEach((e) => {
          if (e.isIntersecting) {
            links.forEach((a) => a.setAttribute("aria-current", a.getAttribute("href") === "#" + e.target.id ? "true" : "false"));
            bus.emit("section", { id: e.target.id });
          }
        });
      }, { rootMargin: "-45% 0px -50% 0px" });
      secs.forEach((s) => obs.observe(s));
    }
  }
  let revealObs;
  function observeReveal(root) {
    const els = (root || document).querySelectorAll(".reveal:not(.in)");
    if (STATIC || !("IntersectionObserver" in window) || matchMedia("(prefers-reduced-motion: reduce)").matches) { els.forEach((e) => e.classList.add("in")); return; }
    if (!revealObs) revealObs = new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); revealObs.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" });
    els.forEach((e) => revealObs.observe(e));
  }
  addEventListener("beforeprint", () => {
    document.querySelectorAll(".reveal").forEach((e) => e.classList.add("in"));
    document.querySelectorAll("[data-mount]").forEach((el) => { if (!mounted.has(el)) tryMount(el); });
  });

  /* ---------------- public API ---------------- */
  const api = {
    version: 1, bus, data, fetchJSON, fetchText, register, macro, macroText, macroNum, fillMacros, colors, theme,
    substitute, md: (s) => window.RSEmuMD.render(s), rescan: scanMounts, observeReveal,
    get ready() { return ready; },
  };
  // modules may have queued registrations before core loaded: window.RSEmuQueue = [[name, factory], ...]
  const queued = window.RSEmuQueue || [];
  window.RSEmu = api;
  window.RSEmuQueue = { push: (pair) => register(pair[0], pair[1]) };
  queued.forEach((p) => registry.set(p[0], p[1]));

  /* ---------------- boot ---------------- */
  function boot() {
    initNav();
    initPrintImages();
    observeReveal();
    const pMacros = fetchJSON("data/macros.json").then((j) => { macros = j.macros || j; window.RSEmuMD.has = (n) => !!macros[n]; }).catch((e) => console.warn("[RSEmu] macros", e.message));
    // plug-ins (D3, charts, architecture, playground) load when the first interactive mount nears the viewport
    const pPlugins = new Promise((res) => {
      let done = false;
      const go = () => { if (done) return; done = true; loadPlugins().then(res); };
      const first = document.querySelectorAll('[data-mount^="chart:"],[data-mount^="arch"],[data-mount="playground"]');
      if (STATIC || !("IntersectionObserver" in window) || !first.length) { go(); return; }
      const o = new IntersectionObserver((ents) => { if (ents.some((e) => e.isIntersecting)) { o.disconnect(); go(); } }, { rootMargin: "1200px 0px" });
      first.forEach((el) => o.observe(el));
      addEventListener("beforeprint", go);
    });
    pMacros.then(() => Promise.all([renderContent(), renderCards(), renderFigures()])).then(() => {
      fillMacros(document);
      ready = true;
      bus.emit("ready", { macros });
      scanMounts();
      observeReveal();
    });
    Promise.all([pMacros, pPlugins]).then(() => new Promise((r) => setTimeout(r, 1200))).then(() => {
      pluginsSettled = true;
      bus.emit("plugins", {});
      const go = () => { if (!ready) return setTimeout(go, 100); document.querySelectorAll("[data-mount]").forEach((el) => { if (!mounted.has(el) && (visible.has(el) || !io)) tryMount(el); }); };
      go();
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();

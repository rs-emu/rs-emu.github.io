/* Media manifest loader: renders whatever clips exist in media/manifest.json.
   Mounts: media:hero, media:mosaic (alias of the full gallery), media:gallery[:<section>|:all], media:clip:<id>.
   Gallery: 4-up grid (3 / 2 / 1 on narrower screens), filter tags, paging, optional dense overview,
   lightbox with keyboard stepping. Videos load poster-first and play only while visible.
   Schemas: README.md ("media/manifest.json"). */
(function () {
  "use strict";
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const rel = (p) => (!p ? p : /^(media|assets|data)\//.test(p) ? p : "media/" + p.replace(/^\.?\//, ""));
  const roles = (c) => [].concat(c.role || c.roles || []);
  const secs = (c) => [].concat(c.sections || c.section || c.tags || []);

  function norm(c) {
    if (!c || typeof c !== "object") return null;
    const o = Object.assign({}, c);
    o.src = c.src || c.file || c.mp4 || null;
    o.caption = cleanCaption(c.caption);
    o.poster = c.poster || c.image || null;
    return o;
  }
  let manifestP = null;
  function manifest() {
    if (!manifestP) {
      manifestP = window.RSEmu.fetchJSON("media/manifest.json").then((m) => {
        const raw = Array.isArray(m) ? { clips: m } : m || {};
        const clips = (raw.clips || []).map(norm).filter((c) => c && (c.src || c.poster));
        const hero = norm(raw.hero);
        if (hero && (hero.src || hero.poster)) { hero.role = [].concat(hero.role || [], "hero"); clips.unshift(hero); }
        (raw.comparisons || []).forEach((p) => { if (p && (p.file || p.src) && !(p.real || p.native || p.emulated || p.emu)) { const c = norm(p); c.isComparison = true; c.title = c.title || "Real execution and RS-Emu: " + (c.workload || ""); clips.push(c); } });
        const mosaic = norm(raw.mosaic);
        return { raw, clips, mosaic: mosaic && (mosaic.src || mosaic.poster) ? mosaic : null, comparisons: (raw.comparisons || []).filter((p) => p && (p.real || p.native || p.emulated || p.emu)) };
      }).catch(() => ({ raw: null, clips: [], mosaic: null, comparisons: [] }));
    }
    return manifestP;
  }

  /* captions: keep descriptive sentences, drop provenance and limitation boilerplate */
  const CAP_DROP = /unavailable|not recorded|unrecorded|unreported|separate from the manuscript|supplementary|retained (capture|recording)|density bins|requested CPU service only|placement was not|source metadata|this is not a|own clock|original display timing|preserved|independently/i;
  function cleanCaption(t) {
    if (!t) return "";
    const parts = String(t).replace(/\s+/g, " ").split(/(?<=[.!?])\s+(?=[A-Z])/);
    return parts.filter((x) => !CAP_DROP.test(x)).join(" ").trim();
  }

  /* ---------- facets (filter tags) ---------- */
  const RMW = { cyclone: "Cyclone DDS", cyclonedds: "Cyclone DDS", "cyclone dds": "Cyclone DDS", fastdds: "Fast DDS", fastrtps: "Fast DDS", "fast dds": "Fast DDS", zenoh: "Zenoh" };
  const cap = (x) => String(x).replace(/^./, (ch) => ch.toUpperCase());
  function facets(c, forFilter) {
    const f = {};
    const ok = (v) => v !== undefined && v !== null && String(v).toLowerCase() !== "none" && v !== "";
    const fam = c.family || c.workload_family || c.workload;
    if (ok(fam)) f.Workload = String(fam);
    if (ok(c.distro)) f.Distro = cap(c.distro);
    if (ok(c.rmw)) f.Middleware = RMW[String(c.rmw).toLowerCase()] || String(c.rmw);
    if (ok(c.hosts)) f.Hosts = c.hosts + (String(c.hosts) === "1" ? " host" : " hosts");
    if (ok(c.robot)) f.Robot = String(c.robot);
    return f;
  }
  function chips(c, clickable) {
    const f = facets(c, false);
    const out = [];
    Object.keys(f).forEach((k) => {
      const filt = facets(c, true);
      out.push(clickable && filt[k] ? '<button type="button" data-facet="' + esc(k) + '" data-value="' + esc(f[k]) + '" title="Filter: ' + esc(k) + " = " + esc(f[k]) + '">' + esc(f[k]) + "</button>" : "<span>" + esc(f[k]) + "</span>");
    });
    if (c.seed !== undefined && c.seed !== null) out.push("<span>seed " + esc(c.seed) + "</span>");
    if (c.repeat !== undefined && c.repeat !== null) out.push("<span>repeat " + esc(c.repeat) + "</span>");
    if (c.duration != null) out.push("<span>" + esc(c.duration) + (typeof c.duration === "number" ? " s" : "") + "</span>");
    return out.join("");
  }

  /* ---------- video element, visible-only playback ---------- */
  const vio = "IntersectionObserver" in window ? new IntersectionObserver((ents) => {
    ents.forEach((e) => {
      const v = e.target;
      if (e.isIntersecting) {
        if (!v.dataset.loaded) { v.dataset.loaded = "1"; v.preload = "metadata"; }
        if (!reduced && !v.dataset.userPaused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); }
      } else if (!v.paused) v.pause();
    });
  }, { threshold: 0.2, rootMargin: "120px 0px" }) : null;

  function videoEl(c, opts) {
    opts = opts || {};
    const v = document.createElement("video");
    v.muted = true; v.loop = true; v.playsInline = true; v.setAttribute("playsinline", ""); v.setAttribute("muted", "");
    v.preload = opts.preload || "none";
    if (c.poster) v.poster = rel(c.poster);
    if (c.webm) { const s = document.createElement("source"); s.src = rel(c.webm); s.type = "video/webm"; v.appendChild(s); }
    const s = document.createElement("source"); s.src = rel(c.src); s.type = "video/mp4"; v.appendChild(s);
    v.setAttribute("aria-label", c.alt || c.caption || c.workload || "Recording");
    if (c.width && c.height) { v.width = c.width; v.height = c.height; }
    if (opts.observe !== false && vio) vio.observe(v);
    return v;
  }
  function frame(c, opts) {
    opts = opts || {};
    const wrap = document.createElement("div");
    wrap.className = "frame";
    if (c.src) {
      const v = videoEl(c, opts);
      wrap.appendChild(v);
      if (opts.controls !== false) {
        const b = document.createElement("button");
        b.className = "play-toggle"; b.type = "button";
        const sync = () => { b.innerHTML = v.paused ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5v11l9-5.5z" fill="currentColor"/></svg>' : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" fill="currentColor"/></svg>'; b.setAttribute("aria-label", v.paused ? "Play" : "Pause"); };
        b.addEventListener("click", (e) => { e.stopPropagation(); if (v.paused) { delete v.dataset.userPaused; v.play().catch(() => {}); } else { v.dataset.userPaused = "1"; v.pause(); } });
        v.addEventListener("play", sync); v.addEventListener("pause", sync); sync();
        wrap.appendChild(b);
      }
      if (c.poster) { const pi = document.createElement("img"); pi.className = "print-poster"; pi.src = rel(c.poster); pi.alt = ""; pi.loading = "lazy"; wrap.appendChild(pi); }
    } else {
      const img = document.createElement("img");
      img.src = rel(c.poster); img.alt = c.alt || c.caption || ""; img.loading = "lazy"; img.decoding = "async";
      wrap.appendChild(img);
    }
    return wrap;
  }

  /* ---------- lightbox ---------- */
  let lb, lbList = [], lbIndex = 0, lbReturn = null;
  function ensureLightbox() {
    if (lb) return lb;
    lb = document.createElement("div");
    lb.className = "lightbox"; lb.hidden = true;
    lb.setAttribute("role", "dialog"); lb.setAttribute("aria-modal", "true"); lb.setAttribute("aria-label", "Recorded run");
    lb.innerHTML = '<div class="lb-top"><span class="lb-pos"></span><span><button type="button" data-lb="prev" aria-label="Previous run">&larr;</button> <button type="button" data-lb="next" aria-label="Next run">&rarr;</button> <button type="button" data-lb="close" aria-label="Close">Esc</button></span></div><div class="lb-stage"></div><div class="lb-cap"></div>';
    lb.addEventListener("click", (e) => {
      const b = e.target.closest("[data-lb]");
      if (b) { const a = b.getAttribute("data-lb"); if (a === "close") closeLb(); else step(a === "next" ? 1 : -1); return; }
      if (e.target === lb || e.target.classList.contains("lb-stage")) closeLb();
    });
    document.addEventListener("keydown", (e) => {
      if (lb.hidden) return;
      if (e.key === "Escape") { e.preventDefault(); closeLb(); }
      else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
      else if (e.key === "Tab") { const f = [...lb.querySelectorAll("button")]; const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } }
    });
    document.body.appendChild(lb);
    return lb;
  }
  function renderLb() {
    const c0 = lbList[lbIndex];
    const big = c0.lightbox ? norm(c0.lightbox) : null;
    const c = big && (big.src || big.poster) ? Object.assign({}, c0, { src: big.src || c0.src, poster: big.poster || c0.poster }) : c0;
    const stage = lb.querySelector(".lb-stage");
    stage.innerHTML = "";
    if (c.src) {
      const v = videoEl(c, { preload: "auto", observe: false });
      v.controls = true; v.autoplay = !reduced;
      stage.appendChild(v);
      if (!reduced) v.play().catch(() => {});
    } else if (c.poster) { const i = document.createElement("img"); i.src = rel(c.poster); i.alt = c.caption || ""; stage.appendChild(i); }
    lb.querySelector(".lb-pos").textContent = (lbIndex + 1) + " / " + lbList.length + (c.workload ? "  ·  " + c.workload : "");
    lb.querySelector(".lb-cap").innerHTML = (c.title ? "<strong>" + esc(c.title) + "</strong> " : "") + esc(c.caption || "") + '<div class="meta">' + chips(c, false) + "</div>";
  }
  function openLb(list, i, from) {
    ensureLightbox(); lbList = list; lbIndex = i; lbReturn = from || document.activeElement;
    lb.hidden = false; document.documentElement.style.overflow = "hidden";
    renderLb(); lb.querySelector('[data-lb="close"]').focus();
  }
  function step(d) { if (!lbList.length) return; lbIndex = (lbIndex + d + lbList.length) % lbList.length; renderLb(); }
  function closeLb() {
    if (!lb || lb.hidden) return;
    lb.querySelectorAll("video").forEach((v) => v.pause());
    lb.querySelector(".lb-stage").innerHTML = "";
    lb.hidden = true; document.documentElement.style.overflow = "";
    if (lbReturn && lbReturn.focus) lbReturn.focus();
  }

  /* ---------- cards ---------- */
  function clipCard(c, list, idx, clickableTags) {
    const fig = document.createElement("figure");
    fig.className = "clip";
    const f = frame(c);
    f.tabIndex = 0; f.setAttribute("role", "button"); f.setAttribute("aria-label", "Open " + (c.workload || "run") + " enlarged");
    const open = () => openLb(list(), idx(), f);
    f.addEventListener("click", open);
    f.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    fig.appendChild(f);
    const cap = document.createElement("figcaption");
    cap.innerHTML = "<strong>" + esc(c.title || c.workload || "Recorded run") + "</strong>" + '<div class="meta">' + chips(c, clickableTags) + "</div>";
    if (c.caption) fig.title = c.caption;
    fig.appendChild(cap);
    return fig;
  }

  /* ---------- ordering: physical scenes first, then families interleaved ---------- */
  const RICH = /px4|swarm|quadrotor|drone|turtlebot|tb3|openmanipulator|omx|moveit|manipulat|gazebo|mujoco|cart|robot arm|wheel|slider|subcat|rrbot/i;
  const LANES = /^(publication|parameters?|qos|services?|timers?|lifecycle|communication|transport|executor scheduling|scheduling|discovery|shared memory)$/i;
  function richness(c) {
    if (roles(c).includes("hero")) return 4;
    if (c.isComparison) return 3;
    const t = [c.workload, c.family, c.robot].join(" ");
    const multi = +c.hosts > 1;
    if (RICH.test(t) && (multi || c.robot)) return 2;
    if (RICH.test(t) || multi) return 1;
    return LANES.test(String(c.family || "")) ? -1 : 0;
  }
  function order(list) {
    const fam = (c) => c.family || c.workload_family || c.workload || "";
    const tiers = [4, 3, 2, 1, 0, -1].map((r) => list.filter((c) => richness(c) === r));
    const out = [];
    tiers.forEach((tier) => {
      const groups = new Map();
      tier.forEach((c) => { const k = fam(c); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); });
      const qs = [...groups.values()];
      for (let i = 0; qs.some((q) => q.length); i++) qs.forEach((q) => { if (q.length) out.push(q.shift()); });
    });
    return out;
  }

  /* ---------- gallery with filters ---------- */
  function mountGallery(el, arg) {
    return manifest().then((m) => {
      const want = arg && arg !== "all" ? arg.split(",") : [];
      const kinds = el.dataset.kinds ? new RegExp(el.dataset.kinds, "i") : null;
      let pool = arg === "all" ? m.clips.filter((c) => !roles(c).includes("hero") && !c.isComparison)
        : m.clips.filter((c) => !roles(c).length || roles(c).some((r) => r !== "mosaic" && r !== "hero"));
      if (want.length) pool = pool.filter((c) => secs(c).some((s) => want.includes(s)) || (kinds && kinds.test([c.id, c.kind, c.workload, c.family].join(" "))));
      pool = order(pool);
      const limit = +(el.dataset.limit || 0);
      if (limit) pool = pool.slice(0, limit);
      if (!pool.length) return false;
      el.querySelectorAll(":scope > .empty-note, :scope > img.fallback").forEach((n) => n.remove());

      const withTools = el.hasAttribute("data-filter");
      const page = +(el.dataset.page || 0) || Infinity;
      const active = {}; // facet -> value
      let shown = page;
      let dense = false;
      let current = pool;

      const tools = document.createElement("div");
      tools.className = "gallery-tools";
      const grid = document.createElement("div");
      grid.className = "gallery";
      const more = document.createElement("div");
      more.className = "gallery-more";

      function counts() {
        const groups = {};
        pool.forEach((c) => { const f = facets(c, true); Object.keys(f).forEach((k) => { (groups[k] = groups[k] || new Map()).set(f[k], ((groups[k] && groups[k].get(f[k])) || 0) + 1); }); });
        return groups;
      }
      function renderTools() {
        if (!withTools) return;
        const g = counts();
        let h = '<div class="filters" role="group" aria-label="Filter runs">';
        Object.keys(g).forEach((k) => {
          if (g[k].size < 2 && !active[k]) return;
          h += '<div class="group"><span>' + esc(k) + "</span>";
          [...g[k].entries()].sort((a, b) => b[1] - a[1]).forEach(([v, n]) => {
            h += '<button type="button" data-facet="' + esc(k) + '" data-value="' + esc(v) + '" aria-pressed="' + (active[k] === v) + '">' + esc(v) + '<span class="n">' + n + "</span></button>";
          });
          h += "</div>";
        });
        h += "</div>";
        h += '<div style="display:flex;gap:12px;align-items:center"><span class="gallery-count" aria-live="polite"></span>';
        if (el.hasAttribute("data-dense-toggle")) h += '<div class="seg" role="group" aria-label="Layout"><button type="button" data-layout="grid" aria-pressed="' + !dense + '">Gallery</button><button type="button" data-layout="dense" aria-pressed="' + dense + '">Overview</button></div>';
        h += "</div>";
        tools.innerHTML = h;
      }
      function overviewInto(target) {
        const mo = m.mosaic;
        target.innerHTML = "";
        const f = frame({ src: mo.src, poster: mo.poster, caption: mo.caption }, { preload: "metadata", controls: true });
        f.style.aspectRatio = mo.width + " / " + mo.height; f.style.cursor = "default";
        const ov = document.createElement("div"); ov.className = "mosaic-overlay";
        (mo.grid || []).forEach((g) => {
          const i = pool.findIndex((c) => (g.file && (c.src === g.file || c.file === g.file)) || (g.source_run_id && c.source_run_id === g.source_run_id));
          const b = document.createElement("button"); b.type = "button"; b.className = "cell";
          b.style.cssText = "left:" + (100 * g.x / mo.width) + "%;top:" + (100 * g.y / mo.height) + "%;width:" + (100 * g.width / mo.width) + "%;height:" + (100 * g.height / mo.height) + "%;background:transparent;border:0;padding:0;cursor:zoom-in";
          const c = pool[i];
          b.setAttribute("aria-label", "Open " + ((c && c.workload) || g.workload || "run") + " enlarged");
          if (c) b.title = c.workload || "";
          b.addEventListener("click", () => { if (i >= 0) openLb(pool, i, b); });
          ov.appendChild(b);
        });
        f.appendChild(ov);
        const wrap = document.createElement("div"); wrap.style.gridColumn = "1 / -1"; wrap.appendChild(f);
        const note = document.createElement("div"); note.className = "datasrc"; note.style.padding = "8px 10px";
        note.textContent = (mo.distinct_runs || mo.cells || "") + " recorded runs \u00b7 select a tile to open it";
        wrap.appendChild(note);
        target.appendChild(wrap);
      }
      function apply() {
        grid.classList.remove("overview");
        current = pool.filter((c) => { const f = facets(c, true); return Object.keys(active).every((k) => f[k] === active[k]); });
        grid.innerHTML = "";
        grid.classList.toggle("dense", dense);
        const n = dense ? current.length : Math.min(shown, current.length);
        for (let i = 0; i < n; i++) {
          const idx = i;
          grid.appendChild(clipCard(current[i], () => current, () => idx, withTools));
        }
        const cnt = tools.querySelector(".gallery-count");
        if (cnt) cnt.textContent = current.length + (current.length === 1 ? " run" : " runs") + (Object.keys(active).length ? " (filtered)" : "");
        more.innerHTML = !dense && n < current.length ? '<button type="button" class="btn">Show ' + Math.min(page === Infinity ? current.length : page, current.length - n) + " more of " + (current.length - n) + "</button>" : "";
      }
      function toggle(k, v) {
        if (active[k] === v) delete active[k]; else active[k] = v;
        shown = page; renderTools(); apply();
      }
      tools.addEventListener("click", (e) => {
        const b = e.target.closest("button"); if (!b) return;
        if (b.dataset.facet) toggle(b.dataset.facet, b.dataset.value);
        else if (b.dataset.layout) { dense = b.dataset.layout === "dense"; renderTools(); apply(); }
      });
      grid.addEventListener("click", (e) => {
        const b = e.target.closest(".meta button[data-facet]"); if (!b || !withTools) return;
        toggle(b.dataset.facet, b.dataset.value);
        tools.scrollIntoView({ block: "nearest" });
      });
      more.addEventListener("click", (e) => { if (e.target.closest("button")) { shown += page === Infinity ? current.length : page; apply(); } });

      if (el.hasAttribute("data-overview") && m.mosaic) {
        const top = document.createElement("div"); top.className = "gallery overview runs-overview";
        el.appendChild(top);
        overviewInto(top);
      }
      if (withTools) el.appendChild(tools);
      el.appendChild(grid);
      el.appendChild(more);
      if (withTools && /[#&]overview\b/.test(location.hash) && el.hasAttribute("data-dense-toggle")) dense = true;
      renderTools(); apply();
      // deep link: #run=<clip id> opens that run in the lightbox
      const dl = /[#&]run=([\w.-]+)/.exec(location.hash);
      if (dl && withTools) { const i = pool.findIndex((c) => c.id === dl[1]); if (i >= 0) setTimeout(() => openLb(pool, i, null), 300); }
      if (el.hasAttribute("data-comparisons") && m.comparisons.length) {
        const g = document.createElement("div"); g.className = "gallery"; g.style.marginTop = "16px";
        m.comparisons.forEach((p) => g.appendChild(pairCard(p)));
        el.appendChild(g);
      }
    });
  }

  function pairCard(p) {
    const a = norm(p.real || p.native || p.left), b = norm(p.emulated || p.emu || p.rsemu || p.right);
    const fig = document.createElement("figure"); fig.className = "clip"; fig.style.gridColumn = "span 2";
    const row = document.createElement("div"); row.style.display = "grid"; row.style.gridTemplateColumns = "1fr 1fr"; row.style.gap = "1px"; row.style.background = "var(--line)";
    [[a, "Real execution"], [b, "RS-Emu"]].forEach(([c, label]) => {
      const col = document.createElement("div"); col.style.background = "var(--paper)";
      if (c && (c.src || c.poster)) col.appendChild(frame(c)); else { const e = document.createElement("div"); e.className = "frame"; col.appendChild(e); }
      const l = document.createElement("div"); l.className = "label"; l.style.padding = "6px 10px"; l.textContent = label;
      col.appendChild(l); row.appendChild(col);
    });
    fig.appendChild(row);
    const cap = document.createElement("figcaption"); cap.innerHTML = esc(p.caption || "") + '<div class="meta">' + chips(p, false) + "</div>"; fig.appendChild(cap);
    return fig;
  }

  function mountHero(el) {
    return manifest().then((m) => {
      const c = m.clips.find((x) => roles(x).includes("hero"));
      if (!c) return false;
      el.querySelectorAll(":scope > .media-placeholder").forEach((n) => n.remove());
      const f = frame(c, { preload: "none", observe: false });
      const hv = f.querySelector("video");
      if (hv) {
        const start = () => { hv.preload = "auto"; if (vio) vio.observe(hv); else if (!reduced) hv.play().catch(() => {}); };
        const later = () => (window.requestIdleCallback ? requestIdleCallback(start, { timeout: 2500 }) : setTimeout(start, 1200));
        if (document.readyState === "complete") later(); else addEventListener("load", later, { once: true });
      }
      f.style.height = "100%"; f.style.cursor = "zoom-in";
      const v = f.querySelector("video");
      const fit = (w, h) => { if (w && h) el.style.aspectRatio = w + " / " + h; };
      fit(c.width, c.height);
      if (v) v.addEventListener("loadedmetadata", () => fit(v.videoWidth, v.videoHeight));
      f.addEventListener("click", () => openLb([c].concat(m.clips.filter((x) => x !== c)), 0, f));
      el.prepend(f);
      const cap = el.querySelector(".caption");
      if (cap) cap.innerHTML = "<span title=\"" + esc(c.caption || "") + "\">" + esc(c.caption || c.workload || "") + "</span>" + (c.hosts != null ? "<span>" + esc(c.hosts) + " emulated hosts</span>" : "");
      const cond = document.querySelector("[data-hero-cond]");
      if (cond) cond.textContent = [c.workload, c.hosts != null ? c.hosts + " hosts" : "", c.seed != null ? "seed " + c.seed : "", c.duration ? c.duration + " s clip" : ""].filter(Boolean).join("  ·  ");
    });
  }

  function mountClip(el, arg) {
    const id = arg.replace(/^clip:/, "");
    return manifest().then((m) => {
      let c = m.clips.find((x) => x.id === id);
      const match = el.dataset.match ? new RegExp(el.dataset.match, "i") : null;
      if (!c && match) c = m.clips.find((x) => match.test([x.workload, x.kind, x.caption, x.id].join(" ")));
      if (!c) return false;
      el.innerHTML = "";
      const list = m.clips.filter((x) => !roles(x).includes("hero") || x === c);
      el.appendChild(clipCard(c, () => list, () => Math.max(0, list.indexOf(c)), false));
    });
  }

  function register() {
    window.RSEmu.register("media:", (el, ctx) => {
      const a = ctx.arg;
      if (a === "hero") return mountHero(el);
      if (a === "mosaic") return mountGallery(el, "all");
      if (a.startsWith("clip:")) return mountClip(el, a);
      return mountGallery(el, a.replace(/^gallery:?/, ""));
    });
    window.RSEmu.media = { manifest, clipCard, openLightbox: openLb };
  }
  if (window.RSEmu) register(); else document.addEventListener("DOMContentLoaded", register);
})();

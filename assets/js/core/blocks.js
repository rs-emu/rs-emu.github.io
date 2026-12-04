/* Static blocks rendered by core from content/*.json:
   [data-block="resource-cards"] <- content/resource.json  (side-by-side real execution vs RS-Emu cards)
   mount "data:index"            <- data/index.json        (downloadable data files)                  */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const inl = (s) => window.RSEmuMD.inline(String(s == null ? "" : s));

  function resourceCards(el) {
    return window.RSEmu.fetchJSON("content/resource.json").then((j) => {
      const rows = j.rows || [];
      let h = "";
      let group = null;
      rows.forEach((r) => {
        if (r.group !== group) {
          if (group !== null) h += "</div>";
          group = r.group;
          h += '<h3 style="margin-top:8px">' + inl(group) + '</h3><div class="grid-2">';
        }
        h += '<article class="effect reveal">' +
          '<div class="effect-head"><h3>' + inl(r.resource) + "</h3>" +
          (r.diagnostic ? '<span class="badge badge-diag">Diagnostic</span>' : '<span class="badge badge-measured">' + inl(r.agreement_short || "Agrees") + "</span>") + "</div>" +
          '<div class="effect-col"><div class="who">Real execution</div><div class="what">' + inl(r.real) + "</div></div>" +
          '<div class="effect-col"><div class="who">RS-Emu</div><div class="what">' + inl(r.emu) + "</div></div>" +
          '<div class="effect-foot"><b>Workload</b> ' + inl(r.workload) + " &middot; <b>Changed input</b> " + inl(r.input) + " &middot; <b>Agreement</b> " + inl(r.agreement) + (r.note ? "<br>" + inl(r.note) : "") + "</div>" +
          "</article>";
      });
      if (group !== null) h += "</div>";
      if (j.footnote) h += '<p class="datasrc" style="margin-top:14px">' + inl(j.footnote) + "</p>";
      el.innerHTML = h;
      window.RSEmu.fillMacros(el);
      window.RSEmu.observeReveal(el);
    }).catch((e) => console.warn("[RSEmu] resource cards", e.message));
  }

  function dataIndex(el) {
    return window.RSEmu.data("index").then((j) => {
      const files = j.files || [];
      let h = '<div class="table-wrap"><table class="t"><thead><tr><th>File</th><th>Contents</th><th class="num">Rows</th></tr></thead><tbody>';
      files.forEach((f) => {
        h += '<tr><td><a class="mono" href="' + esc(f.path) + '" download>' + esc(f.path) + "</a></td><td>" + inl(f.description || "") + (f.runs ? '<div class="datasrc">' + inl(f.runs) + "</div>" : "") + '</td><td class="num">' + esc(f.rows != null ? f.rows : "") + "</td></tr>";
      });
      h += "</tbody></table></div>";
      el.innerHTML = h;
      window.RSEmu.fillMacros(el);
    });
  }

  function boot() {
    window.RSEmu.register("data:index", dataIndex);
    window.RSEmu.bus.once("ready", () => document.querySelectorAll('[data-block="resource-cards"]').forEach(resourceCards));
  }
  if (window.RSEmu) boot(); else document.addEventListener("DOMContentLoaded", boot);
})();

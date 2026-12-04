/* Tiny Markdown subset renderer for content/*.md (no external deps).
   Supports: # headings, paragraphs, - / 1. lists, | tables |, > callouts, ``` code ```,
   **bold**, *em*, `code`, [text](#anchor or relative path), {{MacroName}} placeholders,
   raw HTML blocks (a line starting with "<" passes through until a blank line),
   <!-- comments --> (stripped). External links are rendered as plain text on purpose. */
(function () {
  "use strict";
  const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  /* {{#if Macro}} ... {{/if}}: kept only when the macro exists in data/macros.json (data-driven switch) */
  function cond(s) {
    const has = window.RSEmuMD.has || (() => true);
    for (let i = 0; i < 4; i++) s = s.replace(/\{\{#if\s+([A-Za-z][A-Za-z0-9]*)\s*\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, n, body) => (has(n) ? body : ""));
    return s;
  }
  function inline(s) {
    s = cond(s);
    // protect code spans
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return "\u0000" + (codes.length - 1) + "\u0000"; });
    s = esc(s);
    s = s.replace(/\{\{\s*([A-Za-z][A-Za-z0-9]*)(?:\.(product|text|value))?\s*\}\}/g, (_, n, f) => '<span class="m" data-macro="' + n + '"' + (f ? ' data-field="' + f + '"' : "") + "></span>");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, t, href) => {
      if (/^(https?:)?\/\//i.test(href) || /^[a-z]+:/i.test(href)) return t; // never emit external links
      return '<a href="' + href + '">' + t + "</a>";
    });
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => "<code>" + esc(codes[+i]) + "</code>");
    return s;
  }

  function table(lines) {
    const rows = lines.map((l) => l.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
    const head = rows[0];
    const body = rows.slice(2);
    const align = rows[1].map((c) => (/^:?-+:$/.test(c) ? (c.startsWith(":") ? "center" : "right") : ""));
    let h = '<div class="table-wrap"><table class="t"><thead><tr>';
    head.forEach((c, i) => (h += "<th" + (align[i] === "right" ? ' class="num"' : "") + ">" + inline(c) + "</th>"));
    h += "</tr></thead><tbody>";
    body.forEach((r) => {
      h += "<tr>";
      r.forEach((c, i) => (h += "<td" + (align[i] === "right" ? ' class="num"' : "") + ">" + inline(c) + "</td>"));
      h += "</tr>";
    });
    return h + "</tbody></table></div>";
  }

  function render(src) {
    src = cond(src).replace(/<!--[\s\S]*?-->/g, "").replace(/\r\n?/g, "\n");
    const lines = src.split("\n");
    let out = "";
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*$/.test(line)) { i++; continue; }
      if (/^```/.test(line)) {
        const buf = [];
        i++;
        while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]);
        i++;
        out += "<pre><code>" + esc(buf.join("\n")) + "</code></pre>";
        continue;
      }
      const hm = line.match(/^(#{1,4})\s+(.*)$/);
      if (hm) {
        const lvl = Math.min(4, hm[1].length + 1); // "#" -> h2 inside a section
        out += "<h" + lvl + ">" + inline(hm[2]) + "</h" + lvl + ">";
        i++;
        continue;
      }
      if (/^\s*</.test(line)) {
        const buf = [];
        while (i < lines.length && !/^\s*$/.test(lines[i])) buf.push(lines[i++]);
        out += buf.join("\n").replace(/\{\{\s*([A-Za-z][A-Za-z0-9]*)(?:\.(product|text|value))?\s*\}\}/g, (_, n, f) => '<span class="m" data-macro="' + n + '"' + (f ? ' data-field="' + f + '"' : "") + "></span>");
        continue;
      }
      if (/^\s*\|/.test(line) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
        const buf = [];
        while (i < lines.length && /^\s*\|/.test(lines[i])) buf.push(lines[i++]);
        out += table(buf);
        continue;
      }
      if (/^\s*>\s?/.test(line)) {
        const buf = [];
        while (i < lines.length && /^\s*>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ""));
        out += '<div class="callout">' + render(buf.join("\n")) + "</div>";
        continue;
      }
      const lm = line.match(/^\s*([-*]|\d+\.)\s+/);
      if (lm) {
        const ordered = /\d/.test(lm[1]);
        const items = [];
        while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
          let item = lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, "");
          while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*]|\d+\.)\s+/.test(lines[i])) item += " " + lines[i++].trim();
          items.push("<li>" + inline(item) + "</li>");
        }
        out += (ordered ? "<ol>" : "<ul>") + items.join("") + (ordered ? "</ol>" : "</ul>");
        continue;
      }
      const buf = [];
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^(#{1,4}\s|```|\s*\||\s*>|\s*([-*]|\d+\.)\s+|\s*<)/.test(lines[i])) buf.push(lines[i++]);
      out += "<p>" + inline(buf.join(" ")) + "</p>";
    }
    return out;
  }

  window.RSEmuMD = { render, inline, cond, has: null };
})();

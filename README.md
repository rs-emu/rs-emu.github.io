# RS-Emu project page

Static project page for an anonymous submission. No build step is needed to view it, and the page makes no external
requests: fonts, scripts, data, and media are all in this repository.

## Preview

```
python3 -m http.server 8000      # then open http://localhost:8000/
```

Preview parameters: `?theme=light|dark`, `?static=1` (no reveal animation, every figure rendered; for screenshots and
printing), `#run=<clip id>` (open a recorded run enlarged), `#overview`.

## Rebuild the numbers

```
python3 tools/build_data.py      # manuscript macro files + figure data -> data/macros.json, data/csv/, data/index.json
python3 tools/anon_check.py      # anonymity and provenance gate; exits non-zero on any finding
```

Every number on the page comes from `data/*.json`. Text in `content/*.md` refers to numbers as `{{MacroName}}` (value)
or `{{MacroName.product}}` (run product), and `{{#if MacroName}} ... {{/if}}` shows a passage only when the
manuscript defines that macro. `tools/build_data.py` exports only the macros the page uses, each with its value, a
short run product, and its line in the manuscript macro files.

## Structure

| Path | Contents |
|---|---|
| `index.html` | page shell with section anchors and figure frames |
| `content/` | all prose, headline cards (`cards.json`), figure titles, captions, run products and data links (`figures.json`) |
| `assets/css/`, `assets/js/core/` | design system and page runtime (macros, content, media gallery, lightbox, mounts) |
| `assets/js/arch/`, `assets/js/charts/`, `assets/js/play/` | interactive architecture, result charts, playground |
| `data/` | generated numbers and chart data; `data/csv/` downloadable figure data |
| `media/` | recorded Studio replays (H.264, each file at most 10 MB), posters, overview mosaic, `manifest.json` |
| `assets/fonts/`, `assets/vendor/` | Inter, JetBrains Mono, Source Serif 4 (SIL OFL 1.1), D3 (ISC); see `assets/vendor/LICENSES.md` |

## Mount contract

Interactive figures render into `<div data-mount="NAME">` elements. A module registers a factory:

```js
RSEmu.register("chart:repro", (el, ctx) => {
  // ctx.data("name") -> data/name.json, ctx.macroText("AbsExecAgree"), ctx.colors(), ctx.theme(),
  // ctx.bus.on("theme", redraw), ctx.reducedMotion, ctx.figure (entry from content/figures.json)
});
```

Mounts render lazily near the viewport; a mount without a module keeps its static content or shows the image in
`content/figures.json` (`fallback`). Bus events: `ready`, `theme`, `section`, `registered`, `mounted`, `plugins`,
`content`, and `select` (`{key, value, source}`) for linked highlighting.

Current mounts: `media:hero`, `playground`, `media:gallery:all` (runs gallery with overview mosaic, filters, lightbox),
`arch`, `arch:layers`, `arch:principle`, `chart:coverage`, `media:clip:<id>`, `chart:repeatmap`, `chart:failures`,
`chart:ttr`, `chart:repro`, `chart:cpuoff`, `chart:wifi`, `chart:fidelity`, `chart:timing`, `chart:quota`,
`chart:costscale`, `data:index`.

`playground` (assets/js/play/index.js): an in-browser Studio playground. The mount element is a framed panel directly
after the hero; the module owns its content, reads colours from the CSS variables, loads its precomputed runs from
`data/` or `media/` with relative paths, and supports keyboard stepping.

## media/manifest.json

`hero` (file, poster, width, height, caption), `mosaic` (file, poster, width, height, columns, rows, grid cells with
`x, y, width, height, file`), `clips[]` (`id, file, poster, width, height, workload, family, robot, distro, rmw, hosts,
seed, repeat, duration, caption`, optional `lightbox` with a larger `file`), `comparisons[]`. Unknown conditions are
omitted from the page.

## Conventions

Relative paths only; no CDN, web fonts, analytics, or iframes (a Content-Security-Policy in `index.html` allows only
`'self'`). Colours follow the RS-Emu Studio tokens (paper `#F6F4EF`, ink `#17181C`, accent `#9F3C13`; dark
`#121316` / `#ECE9E1` / `#FFB68C`); modules read the CSS variables. Square corners, hairlines, no shadows.

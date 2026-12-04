/* Local, accessible SVG result explorers. See README.md for the mount contract. */
const base = new URL('./', import.meta.url);
const dataURL = name => new URL(`../../../data/charts_${name}.json`, base);
const styleURL = new URL('charts.css', base);
const libraryURL = new URL('../../vendor/d3/d3.min.js', base);
const pending = new WeakMap();
let libraryPromise, serial = 0;
const fmt = n => new Intl.NumberFormat('en', { maximumFractionDigits: 3 }).format(n);
const tickNumber = new Intl.NumberFormat('en', { notation: 'standard', maximumSignificantDigits: 8 }).format;
const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const add = (parent, tag, cls, text) => parent.appendChild(el(tag, cls, text));
const colors = ['var(--chart-blue)', 'var(--chart-orange)', 'var(--chart-green)', 'var(--chart-purple)'];

function dependencies() {
  if (!document.querySelector('link[data-rse-charts]')) {
    const link = el('link');
    link.rel = 'stylesheet'; link.href = styleURL; link.dataset.rseCharts = '';
    document.head.append(link);
  }
  if (!libraryPromise) libraryPromise = window.d3 ? Promise.resolve(window.d3) : new Promise((resolve, reject) => {
    const script = el('script'); script.src = libraryURL;
    script.onload = () => window.d3 ? resolve(window.d3) : reject(new Error('Local chart library unavailable'));
    script.onerror = () => reject(new Error('Local chart library unavailable'));
    document.head.append(script);
  });
  return libraryPromise;
}

function section(root, title) {
  const box = add(root, 'section', 'rse-chart');
  box.setAttribute('aria-label', title);
  const integrated = Boolean(root.closest('[data-chart-integrated="true"]'));
  box.dataset.integrated = String(integrated);
  if (integrated) box.classList.add('chart-integrated');
  const tooltip = add(box, 'div', 'chart-tooltip');
  tooltip.id = `chart-tip-${++serial}`; tooltip.role = 'tooltip'; tooltip.hidden = true;
  box._tooltip = tooltip;
  box.addEventListener('keydown', event => {
    if (event.key === 'Escape') tooltip.hidden = true;
  });
  box.addEventListener('scroll', () => { tooltip.hidden = true; }, { capture: true, passive: true });
  return box;
}

function tip(mark, box, text, on, off) {
  mark.setAttribute('tabindex', '0');
  mark.setAttribute('aria-label', text);
  mark.setAttribute('aria-describedby', box._tooltip.id);
  const show = event => {
    box._tooltip.textContent = text; box._tooltip.hidden = false;
    const rect = mark.getBoundingClientRect();
    const width = Math.min(330, window.innerWidth - 32);
    const x = event.clientX ?? (rect.left + rect.width / 2);
    const y = event.clientY ?? rect.bottom;
    box._tooltip.style.width = `${width}px`;
    box._tooltip.style.left = `${Math.max(16, Math.min(x - width / 2, window.innerWidth - width - 16))}px`;
    box._tooltip.style.top = `${Math.max(16, Math.min(y + 12, window.innerHeight - box._tooltip.offsetHeight - 16))}px`;
    on?.();
  };
  const hide = () => { box._tooltip.hidden = true; off?.(); };
  mark.addEventListener('pointerenter', show); mark.addEventListener('pointermove', show);
  mark.addEventListener('focus', show); mark.addEventListener('pointerleave', hide);
  mark.addEventListener('blur', hide);
}

function sources(parent, name, products = []) {
  if (parent.closest('.rse-chart')?.dataset.integrated === 'true') return;
  const foot = add(parent, 'footer', 'chart-source');
  const label = add(foot, 'span', '', 'Data source: ');
  const link = add(label, 'a', '', `data/charts_${name}.json`);
  link.href = dataURL(name); link.download = '';
  const ps = [...new Set(products.map(p => typeof p === 'string' ? p : p.product).filter(Boolean))];
  if (ps.length) add(foot, 'span', '', ps.join(' · '));
}

function frameProvenance(element, original, dataset, data) {
  const frame = element.closest('[data-figure]');
  const caption = frame?.querySelector(':scope > figcaption');
  let products = [];
  if (original === 'repeatmap') products = [data.repeat_matrix.provenance];
  else if (dataset === 'reproducibility') products = [data.native_runs];
  else if (dataset === 'coverage') products = data.rows[0].provenance;
  else if (original === 'timing') products = data.timing[0].provenance;
  else if (dataset === 'fidelity') products = [data.metrics[0], data.metrics[2], data.metrics[3], data.metrics[4]];
  else if (original === 'ttr') products = [data.ttr_product];
  else if (dataset === 'cost-scale') products = [data.rate_products[0], data.scale_product, data.throughput_product];
  else if (dataset === 'diagnostics') products = [data.boundaries[0].native, data.boundaries[0].endpoints[0]];
  const footer = caption ? (caption.querySelector('.datasrc') || add(caption, 'div', 'datasrc'))
    : add(element.querySelector('.rse-chart'), 'footer', 'chart-source');
  footer.replaceChildren();
  add(footer, 'b', '', 'Runs ');
  add(footer, 'span', '', [...new Set(products.map(p => p.product))].join(' · '));
  add(footer, 'span', '', ' · Data ');
  const link = add(footer, 'a', '', `data/charts_${dataset}.json`);
  link.href = dataURL(dataset); link.download = '';
}

function metric(parent, m, box, suffix = '') {
  const card = add(parent, 'article', 'chart-metric');
  add(card, 'p', 'chart-metric-label', m.label);
  add(card, 'strong', '', `${m.value}${suffix}`);
  if (m.note) add(card, 'p', 'chart-small', m.note);
  tip(card, box, `${m.label}: ${m.value}${suffix}. ${m.note || ''} ${m.product}`);
  return card;
}

function select(parent, text, values, change) {
  const label = add(parent, 'label', 'chart-select');
  add(label, 'span', '', text);
  const input = add(label, 'select');
  for (const [value, caption] of values) {
    const option = add(input, 'option', '', caption); option.value = value;
  }
  input.addEventListener('change', () => change(input.value));
  return input;
}

function table(parent, headings, rows, caption = 'Numeric data') {
  const details = add(parent, 'details', 'chart-data');
  add(details, 'summary', '', caption);
  const wrap = add(details, 'div', 'chart-table-scroll'); wrap.tabIndex = 0;
  wrap.setAttribute('aria-label', caption);
  const t = add(wrap, 'table');
  add(t, 'caption', 'chart-sr', caption);
  const tr = add(add(t, 'thead'), 'tr');
  headings.forEach(h => { add(tr, 'th', '', h).scope = 'col'; });
  const body = add(t, 'tbody');
  rows.forEach(row => {
    const r = add(body, 'tr');
    row.forEach((cell, i) => { const c = add(r, i ? 'td' : 'th', '', String(cell)); if (!i) c.scope = 'row'; });
  });
  return details;
}

function plot(parent, title, height = 300, width = 440) {
  const figure = add(parent, 'figure', 'chart-figure');
  add(figure, 'figcaption', '', title);
  const viewport = add(figure, 'div', 'chart-plot-scroll');
  viewport.tabIndex = 0; viewport.setAttribute('aria-label', `${title}; scroll horizontally on narrow screens`);
  const svg = window.d3.select(viewport).append('svg').attr('viewBox', `0 0 ${width} ${height}`)
    .attr('role', 'group').attr('aria-label', title);
  svg.style('--plot-min-width', `${Math.min(width, 560)}px`);
  svg.append('title').text(title);
  return { figure, svg, width, height };
}

function axes(svg, x, y, width, height, xlabel, ylabel, margin = { left: 54, right: 20, top: 22, bottom: 50 }, xValues) {
  const d3 = window.d3;
  const logTicks = scale => {
    const [lo, hi] = scale.domain(), ticks = [];
    for (let power = Math.floor(Math.log10(lo)); power <= Math.ceil(Math.log10(hi)); power++) {
      for (const factor of [1, 2, 5]) {
        const value = factor * 10 ** power;
        if (value >= lo && value <= hi) ticks.push(value);
      }
    }
    return ticks;
  };
  const bottom = d3.axisBottom(x).ticks(4).tickFormat(tickNumber);
  const left = d3.axisLeft(y).ticks(4).tickFormat(tickNumber);
  if (xValues) bottom.tickValues(xValues);
  else if (x.base) bottom.tickValues(logTicks(x));
  if (y.base) left.tickValues(logTicks(y));
  svg.append('g').attr('class', 'chart-axis').attr('transform', `translate(0,${height - margin.bottom})`)
    .call(bottom);
  svg.append('g').attr('class', 'chart-axis').attr('transform', `translate(${margin.left},0)`)
    .call(left);
  svg.append('text').attr('class', 'chart-axis-label').attr('x', width / 2).attr('y', height - 9).attr('text-anchor', 'middle').text(xlabel);
  svg.append('text').attr('class', 'chart-axis-label').attr('transform', `translate(14,${height / 2}) rotate(-90)`)
    .attr('text-anchor', 'middle').text(ylabel);
}

function fidelity(root, data, options = {}) {
  const box = section(root, options.timingOnly ? 'Held-out millisecond timing' : 'Fidelity under deployment conditions');
  if (!options.timingOnly) {
  const controls = add(box, 'div', 'chart-controls');
  let family = 'all';
  const metrics = add(box, 'div', 'chart-metrics chart-fidelity-metrics');
  const render = () => {
    metrics.replaceChildren();
    data.metrics.forEach((m, index) => {
      if (family !== 'all' && Math.floor(index / 2) !== Number(family)) return;
      const card = metric(metrics, m, box);
      const [value, total] = m.value.split('/').map(Number);
      const bar = add(card, 'meter'); bar.min = 0; bar.max = total; bar.value = value;
      bar.setAttribute('aria-label', `${m.label}: ${value} of ${total}`);
    });
    metrics.style.setProperty('--metric-columns', Math.min(metrics.childElementCount, 3));
  };
  select(controls, 'Resource condition', [['all', 'All resource conditions'], ['0', 'Wired reassembly'], ['1', 'Autoware resource changes'], ['2', 'Processor cores']], value => { family = value; render(); });
  render();
  sources(box, 'fidelity', data.metrics);
  const comparison = add(box, 'div', 'chart-pair-grid');
  data.effects.forEach(effect => {
    const card = add(comparison, 'article', 'chart-comparison');
    add(card, 'h4', '', effect.label);
    add(card, 'p', '', `Real ${effect.native.value} ${effect.unit} → RS-Emu ${effect.emu.value} ${effect.unit}`);
    sources(card, 'fidelity', [effect.native, effect.emu]);
  });
  data.resource_effects.forEach(effect => {
    add(box, 'h4', '', effect.label);
    add(box, 'p', 'chart-note', effect.note);
    const grid = add(box, 'div', 'chart-metrics');
    effect.metrics.forEach(m => metric(grid, m, box));
    sources(box, 'fidelity', effect.metrics);
  });
  if (options.resourcesOnly) return;
  }
  add(box, 'h4', '', 'Millisecond timing');
  add(box, 'p', 'chart-small', 'Circle: real execution. Square: RS-Emu. “Agreeing” and “departing” follow the manuscript rows.');
  const filters = add(box, 'div', 'chart-controls');
  let workload = 'all', quantile = 'p50';
  const timing = add(box, 'div');
  const renderTiming = () => {
    timing.replaceChildren();
    const rows = data.timing.filter(r => (workload === 'all' || r.family === workload) && r.quantile === quantile);
    const { svg, width, height } = plot(timing, `Timing comparison · ${quantile}`, 70 + rows.length * 46, 760);
    const d3 = window.d3;
    const x = d3.scaleLinear().domain([0, d3.max(rows.flatMap(r => [r.native, r.emu])) * 1.12]).range([305, width - 52]);
    svg.append('g').attr('class', 'chart-axis').attr('transform', `translate(0,${height - 38})`).call(d3.axisBottom(x).ticks(5).tickFormat(tickNumber));
    svg.append('text').attr('class', 'chart-axis-label').attr('x', width - 18).attr('y', height - 15).text('ms');
    rows.forEach((r, i) => {
      const y = 27 + i * 46;
      svg.append('text').attr('class', 'chart-row-label').attr('x', 6).attr('y', y).text(r.label);
      svg.append('text').attr('class', `chart-status ${r.status}`).attr('x', 6).attr('y', y + 15).text(r.status);
      const group = svg.append('g');
      group.append('line').attr('x1', x(r.native)).attr('x2', x(r.emu)).attr('y1', y).attr('y2', y).attr('stroke', 'var(--muted, #8a8a8a)').attr('stroke-width', 2);
      group.append('circle').attr('cx', x(r.native)).attr('cy', y).attr('r', 5).attr('class', 'chart-native');
      group.append('rect').attr('x', x(r.emu) - 4).attr('y', y - 4).attr('width', 8).attr('height', 8).attr('class', 'chart-emulated');
      tip(group.node(), box, `${r.label}, ${r.quantile}: real ${r.native} ms, RS-Emu ${r.emu} ms; ${r.status}. Reported error: ${r.error.value}. ${r.provenance.map(p => p.product).join(' ')}`);
    });
    table(timing, ['Condition', 'Quantile', 'Real (ms)', 'RS-Emu (ms)', 'Manuscript category'], rows.map(r => [r.label, r.quantile, r.native, r.emu, r.status]));
  };
  select(filters, 'Workload', [['all', 'All workloads'], ['Autoware', 'Autoware'], ['Perception', 'Perception']], v => { workload = v; renderTiming(); });
  select(filters, 'Statistic', [['p50', 'p50'], ['p90', 'p90']], v => { quantile = v; renderTiming(); });
  renderTiming();
  const periods = add(box, 'div', 'chart-metrics');
  data.periods.forEach(m => metric(periods, m, box));
  data.notes.forEach(note => add(box, 'p', 'chart-note', note));
  sources(box, 'fidelity', [data.timing[0].provenance[0], data.timing[0].provenance[1], data.periods[0]]);
}

function reproducibility(root, data, options = {}) {
  const box = section(root, 'Reproducibility across device profiles');
  const summary = add(box, 'div', 'chart-metrics');
  data.metrics.forEach(m => metric(summary, m, box));
  const devices = [...new Set(data.panels.flatMap(p => p.points.map(p => p.device)))];
  const shape = [window.d3.symbolCircle, window.d3.symbolSquare, window.d3.symbolDiamond, window.d3.symbolTriangle];
  const toolbar = add(box, 'div', 'chart-controls');
  const group = add(toolbar, 'div', 'chart-device-keys'); group.setAttribute('aria-label', 'Highlight device');
  let selected = '';
  const highlight = value => {
    box.querySelectorAll('[data-device]').forEach(n => n.classList.toggle('chart-dimmed', Boolean(value && n.dataset.device !== value)));
  };
  ['All devices', ...devices].forEach((device, index) => {
    const button = add(group, 'button', '', device); button.type = 'button';
    button.setAttribute('aria-pressed', String(index === 0));
    if (index) button.style.setProperty('--device-color', colors[index - 1]);
    button.addEventListener('click', () => {
      selected = index ? device : ''; highlight(selected);
      [...group.children].forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    });
    button.addEventListener('pointerenter', () => highlight(index ? device : ''));
    button.addEventListener('pointerleave', () => highlight(selected));
    button.addEventListener('focus', () => highlight(index ? device : ''));
    button.addEventListener('blur', () => highlight(selected));
  });
  const grid = add(box, 'div', 'chart-scatter-grid');
  for (const p of data.panels) {
    const { svg, figure, width, height } = plot(grid, `${p.label} · ${p.count} points`, 320, 370);
    const d3 = window.d3;
    const values = p.points.flatMap(d => [d.native_lo, d.native_hi, d.native_mean, d.emu]);
    const domain = p.log ? [d3.min(values) / 1.3, d3.max(values) * 1.3] : [0, d3.max(values) * 1.12];
    const scale = p.log ? d3.scaleLog : d3.scaleLinear;
    const x = scale().domain(domain).range([54, width - 20]);
    const y = scale().domain(domain).range([height - 50, 22]);
    const defs = svg.append('defs'); const clip = `scatter-clip-${++serial}`;
    defs.append('clipPath').attr('id', clip).append('rect').attr('x', 54).attr('y', 22).attr('width', width - 74).attr('height', height - 72);
    const marks = svg.append('g').attr('clip-path', `url(#${clip})`);
    [1, 1.1, .9].forEach((ratio, index) => marks.append('line').attr('x1', x(domain[0])).attr('x2', x(domain[1]))
      .attr('y1', y(domain[0] * ratio)).attr('y2', y(domain[1] * ratio)).attr('class', 'chart-guide').attr('stroke-dasharray', index ? '3 4' : null));
    axes(svg, x, y, width, height, `Real execution (${p.unit})`, `RS-Emu (${p.unit})`);
    p.points.forEach(point => {
      const i = devices.indexOf(point.device), c = colors[i];
      const mark = marks.append('g').attr('data-device', point.device);
      if (p.study !== 'E9') mark.append('line').attr('x1', x(point.native_lo)).attr('x2', x(point.native_hi))
        .attr('y1', y(point.emu)).attr('y2', y(point.emu)).attr('stroke', c).attr('stroke-width', 1.2);
      mark.append('path').attr('d', d3.symbol().type(shape[i]).size(63)())
        .attr('transform', `translate(${x(point.native_mean)},${y(point.emu)})`).attr('fill', 'var(--chart-bg)').attr('stroke', c).attr('stroke-width', 1.8);
      tip(mark.node(), box, `${point.device}, ${point.cell}: real ${fmt(point.native_mean)} ${p.unit}, range ${fmt(point.native_lo)}–${fmt(point.native_hi)}; RS-Emu ${fmt(point.emu)} ${p.unit}.`,
        () => highlight(point.device), () => highlight(selected));
    });
    table(figure, ['Device', 'Condition', 'Real mean', 'Real min', 'Real max', 'RS-Emu'], p.points.map(d => [d.device, d.cell, d.native_mean, d.native_lo, d.native_hi, d.emu]), 'Read all scatter points');
  }
  data.notes.forEach(note => add(box, 'p', 'chart-small', note));
  sources(box, 'reproducibility', [data.native_runs, data.model_seeds, data.executor_product]);
  if (!options.skipMap) repeatMap(box, data, true);
}

function repeatMap(root, data, nested = false) {
  const box = nested ? root : section(root, 'Repeat identity map');
  if (nested) add(box, 'h4', '', 'Repeat identity map');
  const matrix = data.repeat_matrix;
  const columns = matrix.variants.flatMap(variant => matrix.distributions.flatMap(distribution => matrix.middleware.map(middleware => ({variant, distribution, middleware}))));
  const scroll = add(box, 'div', 'chart-table-scroll chart-repeat-matrix');
  scroll.tabIndex = 0; scroll.setAttribute('aria-label', 'Configuration repeat identity grid');
  const t = add(scroll, 'table');
  add(t, 'caption', 'chart-sr', `${matrix.configurations} configurations. ${matrix.provenance.product}.`);
  const row = add(add(t, 'thead'), 'tr'); add(row, 'th', '', 'Workload family').scope = 'col';
  columns.forEach(column => {
    const cell = add(row, 'th'); cell.scope = 'col';
    [column.variant, column.distribution, column.middleware].forEach(label => add(cell, 'span', '', label));
  });
  const body = add(t, 'tbody');
  matrix.families.forEach((family, familyIndex) => {
    const row = add(body, 'tr'); add(row, 'th', '', family).scope = 'row';
    columns.forEach((column, columnIndex) => {
      const cell = add(row, 'td');
      const mark = add(cell, 'button', 'chart-repeat-cell', '='); mark.type = 'button';
      mark.dataset.configuration = String(familyIndex * columns.length + columnIndex);
      tip(mark, box, `${family}, ${column.variant}, ${column.distribution}, ${column.middleware}: ${matrix.seeds} identical repeat pairs; ${matrix.runs} runs per seed.`);
    });
  });
  scroll.addEventListener('keydown', event => {
    const mark = event.target.closest('[data-configuration]');
    const delta = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns.length, ArrowUp: -columns.length }[event.key];
    if (!mark || delta === undefined) return;
    const target = scroll.querySelector(`[data-configuration="${Number(mark.dataset.configuration) + delta}"]`);
    if (target) { event.preventDefault(); target.focus(); }
  });
  sources(box, 'reproducibility', [matrix.provenance]);
}

function diagnostics(root, data, options = {}) {
  const box = section(root, 'From one changed input to a failure');
  const grid = add(box, 'div', 'chart-diagnostic-grid');
  data.boundaries.forEach(card => {
    const article = add(grid, 'article', 'chart-diagnostic');
    add(article, 'h4', '', card.label);
    const pair = add(article, 'div', 'chart-pair-grid');
    const native = add(pair, 'div', 'chart-real-card');
    add(native, 'h5', '', 'Real execution');
    add(native, 'strong', '', `${card.native.value} failures`);
    const emu = add(pair, 'div', 'chart-emu-card');
    add(emu, 'h5', '', 'RS-Emu boundary');
    card.endpoints.forEach((m, index) => {
      const line = add(emu, 'p', 'chart-endpoint', `${m.value} ${card.unit}`);
      add(line, 'small', '', ` → ${card.symptoms[index].value} symptoms`);
      tip(line, box, `${m.value} ${card.unit}; symptoms ${card.symptoms[index].value}. ${m.product}`);
    });
    add(article, 'p', 'chart-note', card.note);
    sources(article, 'diagnostics', [card.native, card.endpoints[0], card.endpoints[1]]);
  });
  add(box, 'h4', '', 'Cancellation and the one-nanosecond intervention');
  const cancel = add(box, 'div', 'chart-metrics');
  data.cancellation.forEach(m => metric(cancel, m, box));
  sources(box, 'diagnostics', data.cancellation.slice(0, 3));
  if (options.boundariesOnly) return;
  data.effects.forEach(effect => {
    const card = add(box, 'article', 'chart-diagnostic');
    add(card, 'h4', '', effect.label);
    const columns = add(card, 'div', 'chart-pair-grid');
    const real = add(columns, 'div', 'chart-real-card'); add(real, 'h5', '', 'Real execution');
    add(real, 'p', '', effect.native);
    const emu = add(columns, 'div', 'chart-emu-card'); add(emu, 'h5', '', 'RS-Emu');
    effect.emu.forEach(m => metric(emu, m, box));
    add(card, 'p', 'chart-note', effect.note);
    sources(card, 'diagnostics', [effect.native_product, ...effect.emu]);
  });
}

function bars(parent, box, title, rows, unit, field = 'value') {
  const { svg, width, height, figure } = plot(parent, title, rows.length * 42 + 50, 640);
  const d3 = window.d3;
  const x = d3.scaleLinear().domain([0, d3.max(rows, r => r[field]) * 1.18]).range([245, width - 65]);
  rows.forEach((r, i) => {
    const y = 15 + i * 42;
    svg.append('text').attr('class', 'chart-row-label').attr('x', 5).attr('y', y + 14).text(r.label);
    const mark = svg.append('g');
    mark.append('rect').attr('x', x(0)).attr('y', y).attr('width', Math.max(1, x(r[field]) - x(0))).attr('height', 21).attr('class', 'chart-emulated');
    const label = r.display?.value ?? fmt(r[field]);
    mark.append('text').attr('class', 'chart-value').attr('x', x(r[field]) + 8).attr('y', y + 15).text(label);
    tip(mark.node(), box, `${r.label}: ${label} ${unit}. ${r.display?.product || r.product || ''}`);
  });
  svg.append('g').attr('class', 'chart-axis').attr('transform', `translate(0,${height - 25})`).call(d3.axisBottom(x).ticks(4).tickFormat(tickNumber));
  return figure;
}

function linePlot(parent, box, title, groups, xlabel, ylabel, logX = false, logY = false) {
  const { svg, width, height, figure } = plot(parent, title, 330, 560);
  const d3 = window.d3;
  const points = groups.flatMap(g => g.points);
  const x = (logX ? d3.scaleLog() : d3.scaleLinear()).domain(d3.extent(points, p => p.x)).range([65, width - 24]);
  const y = (logY ? d3.scaleLog() : d3.scaleLinear()).domain([logY ? d3.min(points, p => p.y) * .85 : 0, d3.max(points, p => p.y) * 1.15]).nice().range([height - 50, 22]);
  axes(svg, x, y, width, height, xlabel, ylabel, { left: 65, right: 24, top: 22, bottom: 50 }, logX ? [...new Set(points.map(p => p.x))] : undefined);
  groups.forEach((g, i) => {
    const c = colors[i];
    svg.append('path').datum(g.points).attr('d', d3.line().x(p => x(p.x)).y(p => y(p.y)))
      .attr('fill', 'none').attr('stroke', c).attr('stroke-width', 2).attr('stroke-dasharray', i ? '5 3' : null);
    g.points.forEach(p => {
      const point = svg.append('g');
      point.append('path').attr('d', d3.symbol().type([d3.symbolCircle, d3.symbolDiamond, d3.symbolTriangle][i]).size(65)())
        .attr('transform', `translate(${x(p.x)},${y(p.y)})`).attr('fill', 'var(--chart-bg)').attr('stroke', c).attr('stroke-width', 2);
      tip(point.node(), box, `${g.label}, ${xlabel}: ${p.x}; ${ylabel}: ${fmt(p.y)}. ${p.note || ''}`);
    });
  });
  const legend = add(figure, 'div', 'chart-inline-legend');
  groups.forEach((g, i) => { const key = add(legend, 'span', '', `${['○', '◇', '△'][i]} ${g.label}`); key.style.color = colors[i]; });
  return figure;
}

function costScale(root, data) {
  const box = section(root, 'Cost and distributed scale');
  const summary = add(box, 'div', 'chart-metrics'); data.metrics.forEach(m => metric(summary, m, box));
  const grid = add(box, 'div', 'chart-cost-grid');
  const rate = bars(grid, box, 'Virtual seconds per wall second', data.rates, 'virtual seconds / wall second');
  sources(rate, 'cost-scale', data.rate_products);
  const scale = linePlot(grid, box, 'Wall seconds per virtual second', ['serial', 'parallel'].map(mode => ({label: mode === 'serial' ? 'Serial' : 'Parallel',
    points: data.scale.map(r => ({x: r.hosts, y: r[mode]}))})), 'Emulated hosts (log scale)', 'Wall / virtual second', true, true);
  sources(scale, 'cost-scale', [data.scale_product]);
  const throughput = linePlot(grid, box, 'Completed runs per wall-clock hour', [...new Set(data.throughput.map(r => r.mode))].map(mode => ({label: mode,
    points: data.throughput.filter(r => r.mode === mode).map(r => ({x: r.k, y: r.value}))})), 'Concurrent runs K', 'Completed runs / hour');
  sources(throughput, 'cost-scale', [data.throughput_product]);
  const overhead = add(grid, 'div', 'chart-overhead');
  add(overhead, 'h4', '', 'Control overhead');
  data.overhead.forEach(m => metric(overhead, m, box, ` ${m.unit}`));
  sources(overhead, 'cost-scale', data.overhead);
  table(box, ['Emulated hosts', 'Mode', 'Median wall (s)', 'Min (s)', 'Max (s)', 'Blocks'], data.scale_blocks.map(r => [r.hosts, r.mode, r.median_s, r.min_s, r.max_s, r.n]), 'Read exact host-scale timing blocks');
  sources(box, 'cost-scale', [data.scale_product]);
}

function searchTime(root, data) {
  const box = section(root, 'Time to the first reproduction');
  add(box, 'p', 'chart-small', 'Medians include startup and teardown. Concurrent search can be slower for short cancellation cases.');
  const controls = add(box, 'div', 'chart-controls'); const search = add(box, 'div');
  const render = mode => {
    search.replaceChildren();
    const rows = data.ttr.filter(r => r.mode === mode);
    bars(search, box, `${mode} · median seconds`, rows, 's', 'median');
    table(search, ['Issue', 'Mode', 'Median (s)', 'Min (s)', 'Max (s)', 'Blocks'], rows.map(r => [r.label, r.mode, r.median, r.min, r.max, r.blocks]));
  };
  select(controls, 'Search mode', [['Serial', 'One seed at a time'], ['Concurrent search', 'Concurrent search']], render); render('Serial');
  sources(box, 'cost-scale', [data.ttr_product]);
}

function coverage(root, data) {
  const box = section(root, 'Coverage of unmodified robot software');
  const controls = add(box, 'div', 'chart-controls'); let layer = 'all', query = '';
  const results = add(box, 'p', 'chart-small'); results.setAttribute('role', 'status'); results.setAttribute('aria-live', 'polite');
  const wrap = add(box, 'div', 'chart-table-scroll'); wrap.tabIndex = 0; wrap.setAttribute('aria-label', 'Coverage results table');
  const t = add(wrap, 'table'); add(t, 'caption', 'chart-sr', 'Software coverage and cohort scope');
  const head = add(add(t, 'thead'), 'tr');
  ['Layer / workload', 'Covered software', 'Evaluation'].forEach(h => { add(head, 'th', '', h).scope = 'col'; });
  const body = add(t, 'tbody');
  const render = () => {
    body.replaceChildren();
    const rows = data.rows.filter(r => (layer === 'all' || r.group === layer) && `${r.layer} ${r.label} ${r.evidence}`.toLowerCase().includes(query));
    results.textContent = `${rows.length} matching rows`;
    rows.forEach(r => {
      const row = add(body, 'tr'); add(row, 'th', '', r.layer).scope = 'row';
      add(row, 'td', '', r.label);
      const cell = add(row, 'td', '', r.evidence || '');
      if (r.provenance.length) tip(cell, box, `${r.layer}: ${r.evidence} ${r.provenance.map(p => p.product).join('. ')}`);
    });
  };
  select(controls, 'Show', [['all', 'All covered software'], ['Layer', 'Software layers'], ['Workload', 'Workloads']], v => { layer = v; render(); });
  const label = add(controls, 'label', 'chart-select'); add(label, 'span', '', 'Find software');
  const search = add(label, 'input'); search.type = 'search'; search.placeholder = 'Filter software or scope';
  search.addEventListener('input', () => { query = search.value.toLowerCase().trim(); render(); }); render();
  sources(box, 'coverage', data.rows.flatMap(r => r.provenance));
}

const renderers = { fidelity, reproducibility, diagnostics, 'cost-scale': costScale, coverage };
const aliases = { repro: 'reproducibility', costscale: 'cost-scale', cost: 'cost-scale', repeatability: 'reproducibility' };
const views = {
  timing: ['fidelity', (root, data) => fidelity(root, data, { timingOnly: true })],
  repeatmap: ['reproducibility', repeatMap],
  failures: ['diagnostics', (root, data) => diagnostics(root, data, { boundariesOnly: true })],
  ttr: ['cost-scale', searchTime]
};
const datasets = new Map();

export function mountChart(target, requestedName, options = {}) {
  const element = typeof target === 'string' ? document.querySelector(target) : target;
  if (!element) return Promise.reject(new Error('Chart mount element is missing'));
  const original = requestedName || element.dataset.mount?.replace(/^chart:/, '');
  const name = views[original]?.[0] || aliases[original] || original;
  if (!renderers[name]) return Promise.reject(new Error('Unknown chart name'));
  if (pending.has(element)) return pending.get(element);
  element.setAttribute('aria-busy', 'true');
  const work = (async () => {
    try {
      await dependencies();
      if (!datasets.has(name)) datasets.set(name, fetch(dataURL(name)).then(response => {
        if (!response.ok) throw new Error('Chart dataset unavailable');
        return response.json();
      }).catch(error => { datasets.delete(name); throw error; }));
      const data = await datasets.get(name);
      if (data.schema !== 'rs-emu-charts-v1' || data.chart !== name) throw new Error('Unsupported chart data');
      element.replaceChildren();
      if (options.integrated) element.dataset.chartIntegrated = 'true';
      if (views[original]) views[original][1](element, data);
      else if (options.integrated && original === 'repro') reproducibility(element, data, { skipMap: true });
      else if (options.integrated && original === 'fidelity') fidelity(element, data, { resourcesOnly: true });
      else renderers[name](element, data);
      if (options.integrated) frameProvenance(element, original, name, data);
      element.dataset.chartState = 'ready';
      element.dispatchEvent(new CustomEvent('chart:ready', { bubbles: true, detail: { name } }));
      return element;
    } catch (error) {
      element.replaceChildren(el('p', 'chart-error', 'Chart data could not be loaded. Reload the page to try again.'));
      element.dataset.chartState = 'error'; pending.delete(element);
      throw error;
    } finally { element.setAttribute('aria-busy', 'false'); }
  })();
  pending.set(element, work);
  return work;
}

export function mountAll(scope = document) {
  return Promise.allSettled([...scope.querySelectorAll('[data-mount^="chart:"]')].filter(node => {
    const name = node.dataset.mount.slice(6); return renderers[name] || aliases[name] || views[name];
  }).map(node => mountChart(node)));
}
export const mount = mountChart;
export default mountChart;
window.RSEmuCharts = { mount: mountChart, mountChart, mountAll };
let printDetails = [];
window.addEventListener('beforeprint', () => {
  printDetails = [...document.querySelectorAll('.rse-chart details')].map(node => [node, node.open]);
  printDetails.forEach(([node]) => { node.open = true; });
});
window.addEventListener('afterprint', () => {
  printDetails.forEach(([node, wasOpen]) => { node.open = wasOpen; });
  printDetails = [];
});
export function registerWithCore() {
  const names = new Set([...Object.keys(renderers), ...Object.keys(aliases), ...Object.keys(views)]);
  names.forEach(name => {
    const registration = [`chart:${name}`, element => mountChart(element, name, { integrated: true })];
    if (window.RSEmu?.register) window.RSEmu.register(...registration);
    else (window.RSEmuQueue = window.RSEmuQueue || []).push(registration);
  });
}
if (!window.RSEmu?.register) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mountAll(), { once: true });
  else mountAll();
}

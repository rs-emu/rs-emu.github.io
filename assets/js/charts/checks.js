/* Run in a fixture containing all standalone mounts; see README.md. */
export async function runChartChecks() {
  const { mountChart, mountAll } = await import('./charts.js');
  const results = [];
  const check = (name, success) => {
    results.push({ name, pass: Boolean(success) });
    if (!success) throw new Error(`Chart check failed: ${name}`);
  };
  await mountAll();
  const get = name => document.querySelector(`[data-mount="chart:${name}"]`);
  const choose = (select, value) => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); };
  const mounts = ['fidelity', 'reproducibility', 'cost-scale', 'ttr', 'diagnostics', 'coverage'].map(get);
  check('all five datasets and separate search view mounted', mounts.every(m => m?.dataset.chartState === 'ready'));
  const fidelity = get('fidelity');
  const fullRows = grid => {
    const bounds = grid.getBoundingClientRect(), rows = new Map();
    [...grid.children].forEach(n => {
      const rect = n.getBoundingClientRect(), key = Math.round(rect.top);
      rows.set(key, [...(rows.get(key) || []), rect]);
    });
    return [...rows.values()].every(row => Math.abs(row[0].left - bounds.left) < 1 && Math.abs(row.at(-1).right - bounds.right) < 1);
  };
  const count = fidelity.querySelectorAll('.chart-metrics')[0].children.length;
  const controls = fidelity.querySelectorAll('select');
  choose(controls[0], '0'); check('wired condition selector', fidelity.querySelector('.chart-metrics').children.length === 2);
  check('filtered fidelity cards fill every row', fullRows(fidelity.querySelector('.chart-fidelity-metrics')));
  choose(controls[0], 'all'); check('restore resource selector', fidelity.querySelector('.chart-metrics').children.length === count);
  check('all fidelity cards fill every row without a grey grid background', fullRows(fidelity.querySelector('.chart-fidelity-metrics')) && getComputedStyle(fidelity.querySelector('.chart-fidelity-metrics')).backgroundColor === 'rgba(0, 0, 0, 0)');
  choose(controls[1], 'Perception'); choose(controls[2], 'p90');
  check('timing workload and quantile selectors', fidelity.querySelectorAll('.chart-figure svg [tabindex]').length === 4);
  choose(controls[1], 'all'); choose(controls[2], 'p50');
  const repro = get('reproducibility');
  check('executor summary contains only configuration and conclusion counts', [...repro.querySelector('.chart-metrics').querySelectorAll('strong')].map(n => n.textContent).join(',') === '156,360');
  check('manuscript scatter point counts', [...repro.querySelectorAll('.chart-scatter-grid svg')].map(s => s.querySelectorAll('[data-device]').length).join(',') === '16,12,36');
  check('complete repeat configuration grid', repro.querySelectorAll('[data-configuration]').length === 156);
  const point = repro.querySelector('[data-device]'); point.focus();
  check('keyboard focus shows tooltip', !repro.querySelector('[role="tooltip"]').hidden && repro.querySelectorAll('.chart-dimmed').length > 0);
  point.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  check('escape dismisses tooltip', repro.querySelector('[role="tooltip"]').hidden);
  point.blur();
  const buttons = repro.querySelectorAll('button'); buttons[1].click();
  check('device selection persists', buttons[1].getAttribute('aria-pressed') === 'true' && repro.querySelectorAll('.chart-dimmed').length > 0);
  buttons[0].click(); check('reset device highlight', repro.querySelectorAll('.chart-dimmed').length === 0);
  check('cost and scale excludes search time', !get('cost-scale').querySelector('select') && get('cost-scale').querySelectorAll('svg').length === 3);
  check('concurrency uses manuscript run terminology', get('cost-scale').textContent.includes('Concurrent runs equal single-run reference') && !/lanes/i.test(get('cost-scale').textContent));
  check('rate bars use manuscript-rounded labels', [...get('cost-scale').querySelectorAll('.chart-cost-grid>.chart-figure:first-child .chart-value')].map(n => n.textContent).join('|') === '1,258|178|386|176');
  const searchMode = get('ttr').querySelector('select'); choose(searchMode, 'Concurrent search');
  check('separate concurrent search selector', [...get('ttr').querySelectorAll('figcaption')].some(n => n.textContent.includes('Concurrent search')));
  check('concurrent search bars retain two manuscript decimals', [...get('ttr').querySelectorAll('.chart-value')].map(n => n.textContent).join('|') === '5.07|2.71|8.98|4.58|0.90');
  choose(searchMode, 'Serial');
  check('serial search bars retain two manuscript decimals', [...get('ttr').querySelectorAll('.chart-value')].map(n => n.textContent).join('|') === '28.27|14.90|35.57|4.45|0.81');
  const coverage = get('coverage'), search = coverage.querySelector('input'); search.value = 'research';
  search.dispatchEvent(new Event('input', { bubbles: true }));
  check('coverage search and retained native inventory denominator', coverage.querySelector('tbody').children.length === 1 && coverage.querySelector('tbody').textContent.includes('9/17'));
  search.value = ''; search.dispatchEvent(new Event('input', { bubbles: true }));
  const before = fidelity.querySelectorAll('.rse-chart').length; await mountChart(fidelity, 'fidelity');
  check('repeated mount is idempotent', fidelity.querySelectorAll('.rse-chart').length === before);
  check('data-source footers in every chart', mounts.every(m => m.querySelector('.chart-source')?.textContent.includes('Data source:')));
  check('all figures and interactive marks named', [...document.querySelectorAll('.rse-chart svg, .rse-chart svg [tabindex]')].every(n => n.getAttribute('aria-label')));
  check('axis tick labels use decimal notation', [...document.querySelectorAll('.rse-chart .chart-axis .tick text')].every(n => !/[eE][+-]?\d/.test(n.textContent)));
  check('no viewport overflow', document.documentElement.scrollWidth <= innerWidth);
  check('local resources only', performance.getEntriesByType('resource').every(r => new URL(r.name).origin === location.origin));
  check('no duplicate ids', new Set([...document.querySelectorAll('[id]')].map(n => n.id)).size === document.querySelectorAll('[id]').length);
  return results;
}

export async function runIntegrationChecks() {
  const { mountChart, registerWithCore } = await import('./charts.js');
  const fixture = document.createElement('div'); fixture.hidden = true; document.body.append(fixture);
  const results = [];
  const check = (name, pass) => { results.push({name, pass: Boolean(pass)}); if (!pass) throw new Error(`Integration check failed: ${name}`); };
  try {
    const names = ['coverage', 'repeatmap', 'failures', 'ttr', 'repro', 'fidelity', 'timing', 'costscale'];
    for (const name of names) {
      const frame = document.createElement('figure'); frame.dataset.figure = name; fixture.append(frame);
      const root = document.createElement('div'); frame.append(root);
      const caption = document.createElement('figcaption');
      const prose = document.createElement('p'); prose.textContent = 'Manuscript caption'; caption.append(prose);
      const source = document.createElement('div'); source.className = 'datasrc'; source.textContent = 'Acquisition comments'; caption.append(source);
      frame.append(caption);
      await mountChart(root, name, {integrated: true});
      check(`${name}: no duplicate frame header`, root.querySelectorAll('.chart-header,.chart-eyebrow,.chart-intro').length === 0);
      check(`${name}: clean manuscript provenance`, !/numbers_\w+\.tex|IDENTMX|v3 modes|\bABI\b|hostx64|AW-[AB]|swarm-prefix|macros are absent|Native screening only/i.test(root.textContent + [...root.querySelectorAll('[aria-label]')].map(n => n.getAttribute('aria-label')).join(' ')));
      check(`${name}: short provenance and repository data link`, !frame.textContent.includes('Acquisition comments') && frame.querySelector('a[download]')?.href.includes('data/charts_'));
      check(`${name}: manuscript caption preserved`, frame.querySelector('figcaption p').textContent === 'Manuscript caption');
      if (name === 'repeatmap') {
        check('repeatmap contains only the configuration grid', root.querySelectorAll('[data-configuration]').length === 156 && root.querySelectorAll('.chart-metric').length === 0);
        check('repeatmap has all family rows', root.querySelector('tbody').children.length === 13);
      }
      if (name === 'ttr') check('ttr renders only search time', !root.textContent.includes('Cost and distributed scale') && root.querySelectorAll('svg').length === 1);
      if (name === 'costscale') check('costscale leaves search time to interventions', root.querySelectorAll('svg').length === 3 && !root.querySelector('select') && !root.textContent.includes('Search mode'));
      if (name === 'repro') check('executor figure has only its two counts', root.querySelectorAll('.chart-metric').length === 2 && [...root.querySelectorAll('.chart-metric strong')].map(n => n.textContent).join(',') === '156,360');
      if (name === 'coverage') check('coverage uses manuscript layer and workload rows', root.querySelectorAll('tbody tr').length === 14 && root.textContent.includes('Code of four published papers'));
    }
    for (const name of ['env', 'identity', 'resource']) {
      let refused = false; try { await mountChart(document.createElement('div'), name, {integrated: true}); } catch { refused = true; }
      check(`${name}: left to page content`, refused);
    }
    const core = window.RSEmu, registered = [];
    try {
      window.RSEmu = {register: name => registered.push(name)};
      registerWithCore();
      check('resource view is unregistered while search and cost remain', !registered.includes('chart:resource') && ['chart:ttr', 'chart:costscale'].every(n => registered.includes(n)));
    } finally { if (core) window.RSEmu = core; else delete window.RSEmu; }
    return results;
  } finally { fixture.remove(); }
}

/* Run in both the standalone demo and the integrated page after mounting. */
export async function runThemeChecks() {
  await document.fonts.ready;
  const charts = [...document.querySelectorAll('.rse-chart')];
  const results = [];
  const check = (name, pass) => { results.push({name, pass: Boolean(pass)}); if (!pass) throw new Error(`Theme check failed: ${name}`); };
  const root = getComputedStyle(document.documentElement);
  check('charts mounted for theme checks', charts.length > 0);
  for (const token of ['--accent', '--chart-blue', '--chart-green', '--chart-orange', '--chart-purple']) {
    check(`inherits Studio ${token}`, Boolean(root.getPropertyValue(token).trim()) && charts.every(n => getComputedStyle(n).getPropertyValue(token).trim() === root.getPropertyValue(token).trim()));
  }
  const elements = charts.flatMap(n => [n, ...n.querySelectorAll('*')]);
  check('square chart corners', elements.every(n => ['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'].every(k => getComputedStyle(n)[k] === '0px')));
  check('no chart shadows or filters', elements.every(n => { const s = getComputedStyle(n); return s.boxShadow === 'none' && s.filter === 'none'; }));
  check('hairline chart borders', elements.every(n => ['borderTopWidth', 'borderRightWidth', 'borderBottomWidth', 'borderLeftWidth'].every(k => parseFloat(getComputedStyle(n)[k]) <= 1)));
  check('no chart heading or introduction block', charts.every(n => !n.querySelector('.chart-header,.chart-eyebrow,.chart-intro,h2,h3')));
  check('Studio mono chart labels', [...document.querySelectorAll('.chart-metric-label,.rse-chart figcaption,.chart-source')].every(n => getComputedStyle(n).fontFamily.includes('JetBrains Mono')));
  check('chart panels fit the viewport', charts.every(n => n.getBoundingClientRect().right <= innerWidth + 1 && n.scrollWidth <= n.clientWidth + 1));
  return results;
}

#!/usr/bin/env python3
"""Targeted source, reproducibility and anonymity checks for chart exports."""
import argparse
import csv
import hashlib
import json
from pathlib import Path
import re
import tempfile
from charts_build import Builder, SITE, assert_anonymous, read_macros, configure_anonymity


def check(manuscript):
    # Generation must be independent of machine paths, clock time and output dir.
    with tempfile.TemporaryDirectory() as a, tempfile.TemporaryDirectory() as b:
        Builder(manuscript).build(Path(a))
        Builder(manuscript).build(Path(b))
        for source in Path(a).glob('*.json'):
            assert source.read_bytes() == (Path(b) / source.name).read_bytes(), source.name
            assert source.read_bytes() == (SITE / 'data' / source.name).read_bytes(), 'Stale export: ' + source.name
    data = {p.stem: json.loads(p.read_text()) for p in (SITE / 'data').glob('charts_*.json')}
    macro = read_macros(manuscript / 'numbers_final.tex')
    builder = Builder(manuscript)
    used_macros = set()

    def provenance(value):
        if isinstance(value, dict):
            if 'macro' in value:
                key = value['macro']; used_macros.add(key)
                assert value['value'] == macro[key]['value'], key
                assert value['product'] == builder.public_product(key), key
                assert value['product'], key
            for child in value.values():
                provenance(child)
        elif isinstance(value, list):
            for child in value:
                provenance(child)

    for payload in data.values():
        provenance(payload)
    sources = data['charts_sources']['inputs']
    for source in sources:
        assert not any(token in source['file'].upper() for token in ('EXPECTED', 'PLACEHOLDER', '.BEFORE-'))
        content = (manuscript / source['file']).read_bytes()
        assert len(content) == source['bytes']
        assert hashlib.sha256(content).hexdigest() == source['sha256']
    assert 'figs/data/fidelity_grid_v2.csv' not in {s['file'] for s in sources}
    assert 'figs/data/repeatmap_v2.csv' not in {s['file'] for s in sources}
    panels = data['charts_reproducibility']['panels']
    assert [len(p['points']) for p in panels] == [16, 12, 36], 'Manuscript scatter selection drift'
    assert all(len({p['device'] for p in panel['points']}) == 4 for panel in panels)
    assert all(point['native_lo'] <= point['native_mean'] <= point['native_hi']
               for panel in panels for point in panel['points'])
    matrix = data['charts_reproducibility']['repeat_matrix']
    assert len(matrix['families']) * len(matrix['variants']) * len(matrix['distributions']) * len(matrix['middleware']) == int(macro['AbsConfigs']['value'])
    assert matrix['configurations'] * matrix['seeds'] == int(macro['AbsRepeatPairs']['value'].replace(',', ''))
    assert 'repeat_map' not in data['charts_reproducibility']
    metrics = {m['macro']: m['value'] for m in data['charts_fidelity']['metrics']}
    assert metrics['FidNetWiredClassAgree'] == '22/22'
    assert metrics['FidNetWiredPass'] == '17/22'
    assert metrics['NfawSixtyAgree'] == '0/2', 'Negative result must stay visible'
    cost = data['charts_cost-scale']
    for row in cost['rates']:
        assert int(row['display']['value'].replace(',', '')) == round(row['value']), 'Rate label must match the manuscript and measured bar'
    for row in cost['ttr']:
        assert row['display']['value'] == f"{row['median']:.2f}", 'Search label must retain manuscript precision'
    host_max = int(macro['ScaleHostsMax']['value'])
    ratio = next(r['serial'] for r in cost['scale'] if r['hosts'] == host_max)
    assert abs(ratio - float(macro['ScaleSlowMax']['value'])) < .01
    assert next(m for m in cost['metrics'] if m['macro'] == 'ConcRunsTotal')['value'] == '3,105'
    assert any(r['median'] > next(q['median'] for q in cost['ttr'] if q['label'] == r['label'] and q['mode'] == 'Serial')
               for r in cost['ttr'] if r['mode'] == 'Concurrent search'), 'Do not imply every concurrent search is faster'
    coverage = data['charts_coverage']
    assert next(r for r in coverage['rows'] if r['layer'] == 'Research code')['provenance'][0]['macro'] == 'ZooNative'
    assert all(r['layer'] != 'Gallery' for r in coverage['rows'])
    # Public output check, including the generators themselves. Legal attribution
    # is retained in third-party licenses and is not project author identification.
    paths = list((SITE / 'data').glob('charts_*.json')) + [SITE / 'data/index.extra.json']
    paths += list((SITE / 'assets/js/charts').glob('*')) + list((SITE / 'tools').glob('charts_*.py'))
    for path in paths:
        if path.is_file() and path.suffix in ('.json', '.js', '.html', '.css', '.py'):
            assert_anonymous(path.read_text())
    for path in (SITE / 'assets/js/charts').glob('*'):
        if path.suffix not in ('.js', '.html', '.css'):
            continue
        text = path.read_text()
        assert not re.search(r'https?://', text), 'External runtime request in ' + path.name
        assert not re.search(r'["\']/data/', text), 'Root-absolute data path in ' + path.name
    assert (SITE / 'assets/vendor/d3/LICENSE').is_file()
    assert (SITE / 'assets/vendor/d3/d3.min.js').stat().st_size < 1_000_000
    print(f'PASS: byte-identical regeneration, {len(used_macros)} macro products, {len(sources)} source hashes, scatter scope, negative outcomes, relative assets and anonymity.')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manuscript', type=Path, required=True)
    parser.add_argument('--quick', action='store_true', help='Run this package-scoped gate (no engine suite).')
    parser.add_argument('--anon-check', type=Path, help='Shared lead-owned checker for isolated worktrees.')
    parser.add_argument('--terms', type=Path, help='External identity terms file.')
    args = parser.parse_args()
    configure_anonymity(args.anon_check, args.terms)
    check(args.manuscript)

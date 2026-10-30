"""흐름 조기 중단에 가려진 필드까지 같은 분모로 비교하는 별도 DOM 자료 선택 평가."""

import argparse
import hashlib
import json
import threading
from pathlib import Path

from .evaluate import write
from .flow import observe_flow
from .flow_lab import content_frame
from .heldout_forms import load, restore
from .lab import server_for
from .matching import SemanticMatcher, eligible_candidates


def fingerprint(field, candidates):
    return hashlib.sha256(json.dumps({'field': field, 'candidates': candidates}, sort_keys=True,
                                    ensure_ascii=False).encode()).hexdigest()


def capture(data_dir, out):
    from playwright.sync_api import sync_playwright

    manifest = load(data_dir)
    cases = manifest['cases']
    out.mkdir(parents=True, exist_ok=False)
    server = server_for(cases, out, renderer=lambda c: (data_dir / c['id'] / 'form.html').read_text(encoding='utf-8'))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f'http://127.0.0.1:{server.server_port}'
    probes = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            for case in cases:
                data = json.loads((data_dir / case['id'] / 'case.json').read_text(encoding='utf-8'))
                context = browser.new_context()
                context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(site + '/') else r.abort())
                page = context.new_page()
                url = site + '/form/' + case['id']
                store, _ = restore(data_dir / case['id'], data, url)
                page.goto(url)
                frame = content_frame(page, case)
                # 합성 환경의 분기 조건만 설정하며 답변 입력·첨부·저장은 하지 않는다.
                frame.get_by_role('checkbox', name='자격 보유', exact=True).set_checked(case['qualified'])
                for stage in range(3):
                    snapshot = observe_flow(page, {site})
                    try:
                        if snapshot.data['unread_reasons']:
                            raise ValueError('PROBE_OBSERVATION_INCOMPLETE')
                        for row in snapshot.data['elements']:
                            if row['label'] not in {f['label'] for f in data['fields'] if f['key'] in {'name', 'essay', 'reflection', 'portfolio'}}:
                                continue
                            spec = next(f for f in data['fields'] if f['label'] == row['label'])
                            from .scope import Slot
                            candidates = eligible_candidates(row, store.for_slot(Slot(**spec['slot'])).catalog())
                            probes.append({'case_id': case['id'], 'key': spec['key'], 'field': row, 'candidates': candidates,
                                           'gold': data['gold'][spec['key']], 'condition': case['condition'],
                                           'fingerprint': fingerprint(row, candidates)})
                    finally:
                        snapshot.close()
                    if stage < 2:
                        frame.get_by_role('button', name='다음 단계', exact=True).click()
                if frame.evaluate('window.savedState') is not None or frame.evaluate('window.submitCalls'):
                    raise ValueError('PROBE_MUTATED_STORAGE')
                context.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    if len(probes) != len(cases) * 4:
        raise ValueError('PROBE_COVERAGE_MISSING')
    write(out / 'probes.json', probes)
    write(out / 'manifest.json', {'data_manifest_sha256': hashlib.sha256((data_dir / 'manifest.json').read_bytes()).hexdigest(),
                                 'probes_sha256': hashlib.sha256((out / 'probes.json').read_bytes()).hexdigest(),
                                 'rows': len(probes), 'gold_sent_to_model': False})
    return len(probes)


def evaluate(probe_dir, flow_dir, out, matcher):
    out.mkdir(parents=True, exist_ok=False)
    meta = json.loads((probe_dir / 'manifest.json').read_text(encoding='utf-8'))
    raw = (probe_dir / 'probes.json').read_bytes()
    if hashlib.sha256(raw).hexdigest() != meta['probes_sha256']:
        raise ValueError('PROBE_CHANGED')
    flow = json.loads((flow_dir / 'manifest.json').read_text(encoding='utf-8'))
    if flow['data_manifest_sha256'] != meta['data_manifest_sha256']:
        raise ValueError('DATA_VERSION_MISMATCH')
    cache = {}
    for path in flow_dir.glob('*/attempts.json'):
        for row in json.loads(path.read_text(encoding='utf-8')):
            if 'selected' in row and not row.get('error_type'):
                cache[fingerprint(row['field'], row['candidates'])] = row['selected']
    results = []
    for probe in json.loads(raw):
        key = fingerprint(probe['field'], probe['candidates'])
        if key != probe['fingerprint']:
            raise ValueError('PROBE_FINGERPRINT_INVALID')
        reused = key in cache
        selected = cache[key] if reused else matcher.select(probe['field'], probe['candidates'])
        result = {'case_id': probe['case_id'], 'key': probe['key'], 'condition': probe['condition'],
                  'selected': selected, 'gold': probe['gold'], 'reused': reused,
                  'correct': selected == probe['gold'], 'wrong': selected is not None and selected != probe['gold'],
                  'missed': selected is None and probe['gold'] is not None,
                  'correct_abstention': selected is None and probe['gold'] is None}
        results.append(result)
        write(out / 'results.partial.json', results)
    summary = {key: sum(bool(r[key]) for r in results) for key in ('correct', 'wrong', 'missed', 'correct_abstention', 'reused')}
    summary['rows'] = len(results)
    summary['by_field'] = {key: {'correct': sum(r['correct'] for r in results if r['key'] == key),
                                  'rows': sum(r['key'] == key for r in results)} for key in ('name', 'essay', 'reflection', 'portfolio')}
    write(out / 'manifest.json', {**meta, 'model_ref': flow['model_ref']})
    write(out / 'results.json', results)
    write(out / 'summary.json', summary)
    write(out / 'calls.json', matcher.calls)
    return summary


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--capture-from', type=Path)
    p.add_argument('--probes', type=Path, required=True)
    p.add_argument('--flow', type=Path)
    p.add_argument('--out', type=Path)
    p.add_argument('--endpoint')
    p.add_argument('--model', default='jobis-dom4b')
    args = p.parse_args()
    if args.capture_from:
        print(capture(args.capture_from, args.probes))
    else:
        if not all((args.flow, args.out, args.endpoint)):
            p.error('--flow --out --endpoint가 필요합니다')
        print(json.dumps(evaluate(args.probes, args.flow, args.out, SemanticMatcher(args.endpoint, args.model)), ensure_ascii=False))


if __name__ == '__main__':
    main()

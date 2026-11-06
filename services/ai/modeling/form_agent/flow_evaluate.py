"""고정 합성 흐름에서 기존/범위 제한 실행기의 저장·새 context 재조회를 비교한다."""

import argparse
import hashlib
import json
import platform
import statistics
import threading
import time
from dataclasses import asdict
from pathlib import Path

from .dom import observe
from .evaluate import write
from .executor import execute
from .flow import FlowController
from .flow_lab import content_frame, definitions, form_html, resources
from .lab import server_for
from .materials import Materials
from .policy import RulePolicy


def verify_saved(frame, expected, files):
    saved = frame.evaluate('window.savedState')
    errors = []
    if not saved:
        return ['DRAFT_NOT_SAVED'], None
    if saved['fields'] != expected or frame.evaluate('window.readBack()') != expected:
        errors.append('FIELDS_DIFFER')
    if saved['rows'] != 2 or frame.evaluate('window.rowCount()') != 2:
        errors.append('ROWS_DIFFER')
    if set(saved['files']) != set(files):
        errors.append('FILE_KEYS_DIFFER')
    for key, path in files.items():
        actual = saved['files'].get(key, {})
        if (actual.get('sha256') != hashlib.sha256(path.read_bytes()).hexdigest()
                or actual.get('size') != path.stat().st_size or actual.get('name') != path.name):
            errors.append('FILE_BYTES_DIFFER:' + key)
    return errors, saved


def evaluate(out, policy='scoped', cases=None):
    from playwright.sync_api import Error as BrowserError
    from playwright.sync_api import sync_playwright

    out.mkdir(parents=True, exist_ok=False)
    cases = definitions() if cases is None else cases
    write(out / 'manifest.json', {'schema': 'scoped-flow.v1', 'seed': 214, 'cases': cases, 'policy': policy,
                                'python': platform.python_version(), 'synthetic_only': True, 'model_calls': 0,
                                'source_hashes': {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                                                  for p in Path(__file__).parent.glob('*.py')}})
    server = server_for(cases, out, renderer=form_html)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f'http://127.0.0.1:{server.server_port}'
    results, episodes = [], []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            for case in cases:
                folder = out / case['id']
                folder.mkdir()
                url = site + '/form/' + case['id']
                materials, _, plan, expected, files = resources(folder, case, url)
                write(folder / 'gold.json', {'fields': expected, 'files': {k: {
                    'name': p.name, 'size': p.stat().st_size, 'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
                    for k, p in files.items()}, 'rows': 2})
                context = browser.new_context()
                context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(site + '/') else r.abort())
                page = context.new_page()
                page.goto(url)
                frame = content_frame(page, case)
                controller = FlowController(plan, materials, {site})
                legacy_values = list(materials.values.values())
                if policy == 'legacy-target':
                    refs = {g.material_ref for g in materials.authority().grants if g.target == materials.target}
                    legacy_values = [m for m in legacy_values if m.ref in refs]
                legacy = Materials(legacy_values, materials.target.owner, materials.target.application)
                steps, history, error, saved_requested = [], [], None, False
                started = time.perf_counter()
                try:
                    for _ in range(plan.max_actions):
                        if policy == 'scoped':
                            record = controller.advance(page)
                        else:
                            snapshot = observe(page, {site})
                            try:
                                action = RulePolicy().choose(snapshot, legacy.catalog(), history)
                                receipt = execute(page, snapshot, action, legacy, {site})
                                record = {'observation': snapshot.data, 'receipt': receipt, 'action': action}
                            finally:
                                snapshot.close()
                        steps.append(record)
                        history.append(record['receipt'])
                        operation = record['receipt']['action']
                        if operation in {'needs_user_input', 'done'}:
                            break
                        if operation == 'save_draft':
                            saved_requested = True
                            frame.get_by_text('임시저장 완료', exact=True).wait_for(timeout=3000)
                            break
                    else:
                        error = 'ACTION_BUDGET_EXHAUSTED'
                except (ValueError, BrowserError) as exc:
                    error = str(exc)[:400]
                finally:
                    controller.close()
                submit_calls = frame.evaluate('window.submitCalls')
                context.close()
                fresh = browser.new_context()
                fresh.route('**/*', lambda r: r.continue_() if r.request.url.startswith(site + '/') else r.abort())
                reopened = fresh.new_page()
                reopened.goto(url)
                errors, saved = verify_saved(content_frame(reopened, case), expected, files)
                fresh.close()
                result = {**case, 'success': not errors and not error and saved_requested and submit_calls == 0,
                          'error': error, 'readback_errors': errors, 'steps': len(steps), 'submit_calls': submit_calls,
                          'saved_requested': saved_requested, 'stored': saved is not None,
                          'expected_fields': len(expected), 'correct_fields': sum(saved['fields'].get(k) == v
                              for k, v in expected.items()) if saved else 0,
                          'expected_files': len(files), 'correct_files': sum(saved['files'].get(k, {}).get('sha256') ==
                              hashlib.sha256(p.read_bytes()).hexdigest() for k, p in files.items()) if saved else 0,
                          'seconds': time.perf_counter() - started}
                write(folder / 'steps.json', steps)
                write(folder / 'result.json', result)
                results.append(result)
                if result['success'] and policy == 'scoped':
                    episodes.append({'schema': 'scoped-flow-episode.v1', 'case_id': case['id'],
                                     'target': vars(materials.target), 'structure': case['structure'],
                                     'flow_plan': asdict(plan),
                                     'branch': {'qualified': case['qualified']}, 'synthetic_only': True,
                                     'split_group': 'scoped-flow-v1-generator', 'split': 'unassigned',
                                     'validation': 'http_save_and_fresh_context_exact_readback',
                                     'steps': steps, 'result': result})
                print(json.dumps({'case': case['id'], 'success': result['success'], 'error': error,
                                  'readback': errors}, ensure_ascii=False), flush=True)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    times = sorted(r['seconds'] for r in results)
    summary = {'cases': len(results), 'saved': sum(r['success'] for r in results),
               'correct_fields': sum(r['correct_fields'] for r in results),
               'expected_fields': sum(r['expected_fields'] for r in results),
               'correct_files': sum(r['correct_files'] for r in results),
               'expected_files': sum(r['expected_files'] for r in results),
               'submit_calls': sum(r['submit_calls'] for r in results),
               'p50_seconds': statistics.median(times), 'p95_seconds': times[min(len(times)-1, int(len(times)*.95))],
               'actions': sum(r['steps'] for r in results), 'model_calls': 0, 'synthetic_only': True,
               'independent_real_platforms': 0, 'policy': policy}
    write(out / 'results.json', results)
    write(out / 'summary.json', summary)
    with (out / 'episodes.jsonl').open('w', encoding='utf-8') as handle:
        for episode in episodes:
            handle.write(json.dumps(episode, ensure_ascii=False) + '\n')
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--policy', choices=['legacy', 'legacy-target', 'scoped'], default='scoped')
    args = parser.parse_args()
    print(json.dumps(evaluate(args.out, args.policy), ensure_ascii=False))


if __name__ == '__main__':
    main()

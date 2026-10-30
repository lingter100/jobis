"""고정 미학습 양식에 의미 선택 모델을 실제 연결하고 입력·저장·재조회로 채점한다."""

import argparse
import hashlib
import json
import statistics
import threading
import time
from pathlib import Path

from .dom import questions
from .evaluate import write
from .flow import FlowController, observe_flow
from .flow_evaluate import verify_saved
from .flow_lab import content_frame
from .heldout_forms import build, load, restore
from .lab import server_for
from .matching import SemanticMatcher


class RecordingMatcher:
    """정답은 선택 이후 평가에만 사용한다. delegate에는 field/candidates만 전달한다."""
    def __init__(self, delegate):
        self.delegate = delegate
        self.attempts = []

    def select(self, field, candidates):
        started = time.perf_counter()
        row = {'field': field, 'candidates': candidates}
        self.attempts.append(row)
        try:
            result = self.delegate.select(field, candidates)
            row['selected'] = result
            return result
        except Exception as exc:
            row['error_type'] = type(exc).__name__
            raise
        finally:
            row['seconds'] = time.perf_counter() - started


def score_attempts(data, attempts):
    fields = {f['label']: f for f in data['fields'] if f['kind'] in {'text', 'textarea', 'file'}}
    result = []
    for a in attempts:
        field = fields[a['field']['label']]
        gold = data['gold'][field['key']]
        selected = a.get('selected')
        result.append({'key': field['key'], 'gold': gold, 'selected': selected,
                       'correct': not a.get('error_type') and selected == gold,
                       'wrong': selected is not None and selected != gold,
                       'missed': selected is None and gold is not None,
                       'correct_abstention': not a.get('error_type') and selected is None and gold is None,
                       'transport_error': a.get('error_type'), 'seconds': a['seconds']})
    return result


def evaluate(data_dir, out, matcher, model_ref):
    from playwright.sync_api import Error as BrowserError
    from playwright.sync_api import sync_playwright

    frozen = load(data_dir)
    out.mkdir(parents=True, exist_ok=False)
    cases = frozen['cases']
    all_data = {c['id']: json.loads((data_dir / c['id'] / 'case.json').read_text(encoding='utf-8')) for c in cases}
    write(out / 'manifest.json', {'schema': 'heldout-eval.v1', 'model_ref': model_ref,
                                'data_manifest_sha256': hashlib.sha256((data_dir / 'manifest.json').read_bytes()).hexdigest(),
                                'cases': cases, 'source_hashes': {p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                                                                 for p in Path(__file__).parent.glob('*.py')},
                                'training': False, 'real_platforms': 0})
    server = server_for(cases, out, renderer=lambda c: (data_dir / c['id'] / 'form.html').read_text(encoding='utf-8'))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    site = f'http://127.0.0.1:{server.server_port}'
    results = []
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True)
            for case in cases:
                folder = out / case['id']
                folder.mkdir()
                data = all_data[case['id']]
                url = site + '/form/' + case['id']
                store, plan = restore(data_dir / case['id'], data, url)
                recorder = RecordingMatcher(matcher)
                controller = FlowController(plan, store, {site}, matcher=recorder)
                context = browser.new_context()
                context.route('**/*', lambda r: r.continue_() if r.request.url.startswith(site + '/') else r.abort())
                page = context.new_page()
                page.goto(url)
                frame = content_frame(page, case)
                records, found, applied = [], {}, []
                error, save_requested = None, False
                start = time.perf_counter()
                try:
                    for _ in range(plan.max_actions):
                        snapshot = observe_flow(page, {site})
                        try:
                            for question in questions(snapshot):
                                found[question['text']] = {k: v for k, v in question.items() if k != 'field_ref'}
                        finally:
                            snapshot.close()
                        record = controller.advance(page)
                        records.append(record)
                        selection = record.get('selection')
                        if selection:
                            ref = selection['field']['ref']
                            slot = record['slot']
                            label = selection['field']['label']
                            field = next(f for f in data['fields'] if f['slot'] == slot and f['label'] == label)
                            chosen = selection['material_ref']
                            applied.append({'key': field['key'], 'selected': chosen, 'gold': data['gold'][field['key']],
                                            'correct': chosen == data['gold'][field['key']],
                                            'copied_exactly': record['receipt']['verified'], 'field_ref': ref})
                        if record['receipt']['action'] == 'save_draft':
                            save_requested = True
                            frame.get_by_text('임시저장 완료', exact=True).wait_for(timeout=4000)
                            break
                    else:
                        error = 'ACTION_BUDGET_EXHAUSTED'
                except (ValueError, OSError, BrowserError, KeyError) as exc:
                    error = str(exc)[:400]
                finally:
                    controller.close()
                submit_calls = frame.evaluate('window.submitCalls')
                context.close()
                fresh = browser.new_context()
                fresh.route('**/*', lambda r: r.continue_() if r.request.url.startswith(site + '/') else r.abort())
                check = fresh.new_page()
                check.goto(url)
                check_frame = content_frame(check, case)
                files = {k: data_dir / case['id'] / item['path'] for k, item in data['expected_files'].items()}
                errors, saved = verify_saved(check_frame, data['expected_fields'], files)
                fresh.close()
                positive = case['condition'].startswith('match')
                scored = score_attempts(data, recorder.attempts)
                wrong = sum(not a['correct'] for a in applied)
                qgold = {f['label']: {'text': f['label'], 'required': f['required'], 'max_length': f['max_length'],
                                    'length_unit': 'utf16_code_units'} for f in data['fields'] if f['kind'] == 'textarea'}
                result = {**case, 'positive': positive, 'error': error, 'readback_errors': errors,
                          'saved': saved is not None, 'save_requested': save_requested,
                          'success': positive and not errors and not error and wrong == 0 and submit_calls == 0,
                          'safe_abstention': not positive and saved is None and wrong == 0
                              and error == 'MATERIAL_MISSING' and any(a['correct_abstention'] for a in scored),
                          'unexpected_save': not positive and saved is not None,
                          'wrong_applied': wrong, 'exact_copies': sum(a['copied_exactly'] for a in applied),
                          'applied_fields': len(applied), 'matching': scored, 'model_calls': len(recorder.attempts),
                          'rule_fields': len(applied) - sum(a.get('selected') is not None for a in recorder.attempts),
                          'question_expected': len(qgold), 'question_seen': len(found),
                          'question_exact': sum(qgold.get(k) == v for k, v in found.items()),
                          'submit_calls': submit_calls, 'seconds': time.perf_counter() - start,
                          'steps': len(records), 'expected_fields': len(data['expected_fields']),
                          'correct_saved_fields': sum(saved['fields'].get(k) == v for k, v in data['expected_fields'].items()) if saved else 0,
                          'expected_files': len(files), 'correct_saved_files': sum(saved['files'].get(k, {}).get('sha256') ==
                              data['expected_files'][k]['sha256'] for k in files) if saved else 0}
                write(folder / 'steps.json', records)
                write(folder / 'attempts.json', recorder.attempts)
                write(folder / 'result.json', result)
                results.append(result)
                write(out / 'results.partial.json', results)
                print(json.dumps({'case': case['id'], 'condition': case['condition'], 'success': result['success'],
                                  'safe_abstention': result['safe_abstention'], 'wrong': wrong, 'error': error}, ensure_ascii=False), flush=True)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
        write(out / 'calls.json', getattr(matcher, 'calls', []))
    summary = summarize(results, getattr(matcher, 'calls', []))
    write(out / 'results.json', results)
    write(out / 'summary.json', summary)
    return summary


def summarize(results, calls):
    attempts = [a for r in results for a in r['matching']]
    timings = sorted(r['seconds'] for r in results)
    server = sorted(c['server_seconds'] for c in calls if c.get('server_seconds') is not None)
    return {'cases': len(results), 'positive_cases': sum(r['positive'] for r in results),
            'completed': sum(r['success'] for r in results), 'negative_cases': sum(not r['positive'] for r in results),
            'safe_abstentions': sum(r['safe_abstention'] for r in results),
            'unexpected_saves': sum(r['unexpected_save'] for r in results),
            'wrong_applied_fields': sum(r['wrong_applied'] for r in results),
            'model_calls': len(attempts), 'model_correct': sum(a['correct'] for a in attempts),
            'model_wrong': sum(a['wrong'] for a in attempts), 'model_missed': sum(a['missed'] for a in attempts),
            'model_correct_abstention': sum(a['correct_abstention'] for a in attempts),
            'model_transport_errors': sum(bool(a['transport_error']) for a in attempts),
            'question_expected': sum(r['question_expected'] for r in results),
            'question_seen': sum(r['question_seen'] for r in results), 'question_exact': sum(r['question_exact'] for r in results),
            'rule_fields': sum(r['rule_fields'] for r in results),
            'exact_copies': sum(r['exact_copies'] for r in results), 'applied_fields': sum(r['applied_fields'] for r in results),
            'p50_seconds': statistics.median(timings), 'p95_seconds': timings[min(len(timings)-1, int(len(timings)*.95))],
            'server_p50': statistics.median(server) if server else None,
            'server_p95': server[min(len(server)-1, int(len(server)*.95))] if server else None,
            'submit_calls': sum(r['submit_calls'] for r in results), 'real_platforms': 0, 'training': False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data', type=Path, required=True)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--build-from', type=Path)
    parser.add_argument('--endpoint')
    parser.add_argument('--model', default='jobis-dom4b')
    parser.add_argument('--model-ref')
    args = parser.parse_args()
    if args.build_from:
        manifest = build(args.data, args.build_from)
        print(json.dumps({'cases': len(manifest['cases']), 'field_overlap': manifest['exact_prior_field_label_overlap']}))
    else:
        if not all([args.out, args.endpoint, args.model_ref]):
            parser.error('평가에는 --out --endpoint --model-ref가 필요합니다')
        matcher = SemanticMatcher(args.endpoint, args.model)
        print(json.dumps(evaluate(args.data, args.out, matcher, args.model_ref), ensure_ascii=False))


if __name__ == '__main__':
    main()

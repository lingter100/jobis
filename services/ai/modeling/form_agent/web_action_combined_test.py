"""동결 test를 새 행동/텍스트+기존 파일 조합으로 검증한다. 원본과 실행기는 수정하지 않는다."""

import argparse
import asyncio
import contextlib
import importlib.util
import json
import os
import subprocess
import sys
import time
import urllib.request
from datetime import datetime
from pathlib import Path
from unittest.mock import patch


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


HERE = Path(__file__).parent
combo = load('combined_test_gate', HERE/'web_action_combined_compare.py')
old = load('combined_test_sources', HERE/'web_action_candidate_compare.py')
c = combo.common


def prepare(source, dev_plan, dev_result, out):
    plan = c.read(source)
    old.validate_plan(plan)
    chosen = c.read(dev_plan)
    progress = c.read(dev_result/'progress.json')
    if (chosen.get('material_routing') != 'text_new_file_old' or progress.get('complete') is not True
            or progress.get('completed_cases') != 2 or progress.get('success') != 2):
        raise ValueError('COMBINED_DEV_GATE_NOT_PASSED')
    for name, suite in plan['suites'].items():
        baseline = c.read(suite['baseline_report'])
        if not old.complete_report(baseline, name, plan['baseline_model_ref']):
            raise ValueError('COMBINED_BASELINE_INCOMPLETE')
        old.check_baseline_inputs(suite['baseline_report'], name, suite)
        src = Path(suite['input_path'])
        file = src/('cases.jsonl' if name == 'material80' else 'manifest.json') if src.is_dir() else src
        if c.sha(file) != suite['input_sha256']:
            raise ValueError('COMBINED_TEST_SOURCE_CHANGED')
    compact = HERE.parents[1]/'app/ai/web_action_compact.py'
    result = {'schema': 'combined-kind-frozen-tests.v1', 'suites': plan['suites'],
              'action_identity': chosen['action_identity'], 'material_identity': chosen['material_identity'],
              'material_routing': 'text_new_file_old', 'baseline_model_ref': plan['baseline_model_ref'],
              'formatter_path': str(compact), 'formatter_sha256': c.sha(compact),
              'proof': {str(source): c.sha(source), str(dev_plan): c.sha(dev_plan),
                        str(dev_result/'progress.json'): c.sha(dev_result/'progress.json')},
              'input_format': 'v4-lossless-from-frozen-v3', 'training': False,
              'real_site_tested': False, 'product_accepted': False}
    out.mkdir(parents=True, exist_ok=False)
    c.save(out/'plan.json', result)
    return {'plan_sha256': c.sha(out/'plan.json'), 'model_requests': 0}


def worker(args):
    if c.sha(args.plan) != args.plan_sha256:
        raise ValueError('COMBINED_TEST_PLAN_CHANGED')
    plan = c.read(args.plan)
    for path, checksum in plan['proof'].items():
        if c.sha(path) != checksum:
            raise ValueError('COMBINED_TEST_PRIOR_PROOF_CHANGED')
    gate = combo.gate_read(args.gate, plan)
    suite = plan['suites'][args.suite]
    old.check_code(suite)
    original_input = Path(suite['input_path'])
    if original_input.is_dir():
        original_input /= 'cases.jsonl' if args.suite == 'material80' else 'manifest.json'
    if c.sha(original_input) != suite['input_sha256']:
        raise ValueError('COMBINED_TEST_SOURCE_CHANGED')
    if c.sha(plan['formatter_path']) != plan['formatter_sha256']:
        raise ValueError('COMBINED_FORMATTER_CHANGED')
    deadline = datetime.fromisoformat(args.deadline)
    if deadline.tzinfo is None or deadline.hour != 18 or deadline.minute != 0:
        raise ValueError('COMBINED_TEST_DEADLINE_INVALID')
    c.check_deadline(deadline)
    if not combo.can_start_case(datetime.now(c.KST)):
        raise c.EvaluationStop('NO_NEW_SUITE_AFTER_1750')
    args.out.mkdir(parents=True, exist_ok=False)
    c.save(args.out/'identity.json', {'gate': gate, 'plan_sha256': args.plan_sha256,
           'code_manifest_sha256': suite['code_manifest_sha256'], 'formatter_sha256': plan['formatter_sha256'],
           'helper_sha256': c.sha(__file__), 'started_at': time.time(), 'source_sha256': suite['input_sha256']})
    sys.path.insert(0, suite['code_root'])
    from app.ai import web_action_observation as v3
    from modeling.form_agent import matching, web_action_evaluate, web_action_live

    compact = load('app.ai.web_action_compact', plan['formatter_path'])
    original_v3_messages = v3.messages
    network_log = args.out/'role-requests.jsonl'
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def guard(start=False):
        remaining = c.check_deadline(deadline)
        if combo.gate_read(args.gate, plan) != gate:
            raise c.EvaluationStop('COMBINED_TEST_ACTIVE_MODELS_CHANGED')
        if start and not combo.can_start_case(datetime.now(c.KST)):
            raise c.EvaluationStop('NO_NEW_CASE_AFTER_1750')
        return remaining

    def messages(observation):
        normalized = v3.normalize(observation)
        packed = compact.pack(normalized)
        if compact.canonical(compact.unpack(packed)) != compact.canonical(normalized):
            raise ValueError('COMBINED_TEST_LOSSLESS_FAILED')
        return compact.messages(observation)

    def role_opener(role, kind=None):
        backend = gate['material' if role == 'file_material' else 'action']

        def send(request, timeout=90):
            remaining = guard(start=args.suite == 'action141')
            combo.route_check(request, backend)
            record = {'role': role, 'field_kind': kind, 'endpoint': backend['endpoint'],
                      'model_ref': backend['identity']['model_ref'], 'request_sha256': c.hashlib.sha256(request.data).hexdigest(),
                      'started_at': time.time()}
            started = time.perf_counter()
            try:
                response = opener.open(request, timeout=min(timeout, 25, remaining-1))
                body = response.read()
                guard()
                record['status'] = 'response_read'
            except (OSError, TimeoutError) as error:
                record['status'] = 'transport_incomplete'
                raise c.EvaluationStop('COMBINED_TEST_TRANSPORT_INCOMPLETE') from error
            finally:
                record['client_wall_seconds'] = time.perf_counter()-started
                with network_log.open('a', encoding='utf-8') as stream:
                    stream.write(json.dumps(record)+'\n')
            import io
            return io.BytesIO(body)
        return send

    original_matcher = web_action_live.ObservedMatcher

    class RoutedMatcher:
        def __init__(self, *_args):
            self.calls = []

        def select(self, field, candidates):
            role = combo.material_role(field['kind'], 'text_new_file_old')
            backend = gate['material' if role == 'file_material' else 'action']
            matcher = original_matcher(backend['endpoint'], backend['identity']['served_name'])
            try:
                with patch.object(matching, 'urlopen', role_opener(role, field['kind'])):
                    return matcher.select(field, candidates)
            finally:
                self.calls.extend({**call, 'model_role': role} for call in matcher.calls)

    original_case, original_execute = web_action_live.run_case, web_action_live.execute

    def run_case(*values, **kwargs):
        guard(start=True)
        return original_case(*values, **kwargs)

    def execute(*values, **kwargs):
        guard()
        return original_execute(*values, **kwargs)

    backend = gate['action']
    result_dir = args.out/'result'
    with contextlib.ExitStack() as stack:
        stack.enter_context(patch.object(urllib.request, 'urlopen', role_opener('action')))
        stack.enter_context(patch.object(web_action_live, 'ObservedMatcher', RoutedMatcher))
        stack.enter_context(patch.object(web_action_live, 'run_case', run_case))
        stack.enter_context(patch.object(web_action_live, 'execute', execute))
        stack.enter_context(patch.object(v3, 'messages', messages))
        if args.suite in {'live16', 'complex8'}:
            report = web_action_live.evaluate(Path(suite['input_path']), result_dir, backend['endpoint'],
                backend['identity']['served_name'], backend['identity']['model_ref'], args.browser,
                max_steps=suite['max_steps'], observation_schema='v3')
        elif args.suite == 'action141':
            original = c.rows(suite['input_path'])
            if len(original) != 141 or len({r['id'] for r in original}) != 141:
                raise ValueError('COMBINED_ACTION_COUNT_CHANGED')
            converted = []
            for row in original:
                if row['messages'] != original_v3_messages(row['observation']):
                    raise ValueError('COMBINED_ORIGINAL_MESSAGES_CHANGED')
                updated = {**row, 'messages': messages(row['observation'])}
                if {k: v for k, v in updated.items() if k != 'messages'} != {k: v for k, v in row.items() if k != 'messages'}:
                    raise ValueError('COMBINED_GOLD_OR_OBSERVATION_CHANGED')
                converted.append(updated)
            source = args.out/'evaluation-only-v4.jsonl'
            source.write_text(''.join(json.dumps(r, ensure_ascii=False)+'\n' for r in converted), encoding='utf-8')
            report = web_action_evaluate.evaluate(source, result_dir, backend['endpoint'],
                backend['identity']['served_name'], backend['identity']['model_ref'])
            report['original_source_sha256'] = suite['input_sha256']
        else:
            from app.ai import material_match_router as router
            from modeling.form_agent import product_evaluate
            original_select = router.select

            async def routed_select(client, _endpoint, _model, item):
                guard(start=True)
                role = combo.material_role(item.field.kind, 'text_new_file_old')
                selected_backend = gate['material' if role == 'file_material' else 'action']
                class LoggingClient:
                    def stream(self, method, url, **kwargs):
                        body = kwargs['json']
                        async def wrapper():
                            started = time.perf_counter()
                            record = {'role': role, 'field_kind': item.field.kind, 'endpoint': selected_backend['endpoint'],
                                'model_ref': selected_backend['identity']['model_ref'], 'started_at': time.time(),
                                'request_sha256': c.digest(body)}
                            try:
                                async with client.stream(method, url, **kwargs) as response:
                                    yield response
                                record['status'] = 'response_read'
                            except Exception:
                                record['status'] = 'transport_incomplete'
                                raise
                            finally:
                                record['client_wall_seconds'] = time.perf_counter()-started
                                with network_log.open('a', encoding='utf-8') as stream:
                                    stream.write(json.dumps(record)+'\n')
                        return contextlib.asynccontextmanager(wrapper)()
                return await original_select(LoggingClient(), selected_backend['endpoint'],
                                             selected_backend['identity']['served_name'], item)
            stack.enter_context(patch.object(router, 'select', routed_select))
            report = asyncio.run(product_evaluate.evaluate(Path(suite['input_path']), result_dir,
                backend['endpoint'], backend['identity']['model_ref'], suite['policy']))
    guard()
    report.update(combination={'action': gate['action']['identity']['model_ref'],
        'text_material': gate['action']['identity']['model_ref'], 'file_material': gate['material']['identity']['model_ref']},
        formatter='v4-lossless', original_source_sha256=suite['input_sha256'], prior_results_repeated=False,
        prior_file_predictions_reused=False, new_condition_evaluation=True)
    c.save(result_dir/'report.json', report)
    complete = old.complete_report(report, args.suite, backend['identity']['model_ref'])
    c.save(args.out/'receipt.json', {'status': 'complete' if complete else 'incomplete',
                                   'report_sha256': c.sha(result_dir/'report.json'), 'finished_at': time.time()})
    return {'suite': args.suite, 'complete': complete, 'score': report.get('passed', report.get('exact', report.get('correct')))}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source-plan', type=Path)
    parser.add_argument('--dev-plan', type=Path)
    parser.add_argument('--dev-result', type=Path)
    parser.add_argument('--plan', type=Path)
    parser.add_argument('--plan-sha256')
    parser.add_argument('--gate', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--browser', type=Path)
    parser.add_argument('--deadline', default='2026-11-04T18:00:00+09:00')
    parser.add_argument('--suite', choices=list(old.COUNTS))
    parser.add_argument('--execute', action='store_true')
    args = parser.parse_args()
    if args.suite:
        result = worker(args)
    elif args.execute:
        args.out.mkdir(parents=True, exist_ok=False)
        result = []
        for name in ('action141', 'live16', 'complex8', 'material80'):
            if not combo.can_start_case(datetime.now(c.KST)):
                break
            argv = [sys.executable, __file__, '--suite', name, '--plan', str(args.plan), '--plan-sha256', args.plan_sha256,
                    '--gate', str(args.gate), '--out', str(args.out/name), '--browser', str(args.browser), '--deadline', args.deadline]
            with (args.out/(name+'.log')).open('xb') as log:
                process = subprocess.Popen(argv, env={**os.environ, 'PYTHONDONTWRITEBYTECODE': '1'}, stdout=log,
                    stderr=subprocess.STDOUT, creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
                while process.poll() is None:
                    if datetime.now(c.KST) >= datetime.fromisoformat(args.deadline):
                        process.terminate()
                        process.wait(timeout=10)
                        break
                    time.sleep(.5)
            receipt = args.out/name/'receipt.json'
            result.append({'suite': name, 'exit_code': process.returncode,
                           'receipt': c.read(receipt) if receipt.exists() else None})
            c.save(args.out/'progress.json', result)
            if process.returncode != 0 or result[-1]['receipt']['status'] != 'complete':
                break
    else:
        result = prepare(args.source_plan, args.dev_plan, args.dev_result, args.out)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()

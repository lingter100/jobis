"""새 행동 모델과 기존 자료 모델을 명시적으로 분리한 dev2 검증. 기본은 CPU 준비뿐이다."""

import argparse
import importlib.util
import json
import re
import shutil
import sys
import time
import urllib.request
from datetime import datetime
from datetime import time as wall_time
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit

SPEC = importlib.util.spec_from_file_location('jobis_dev_supervisor', Path(__file__).with_name('web_action_refinement_compare.py'))
common = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(common)


def compose_materials(base, candidate):
    old = {r['id']: r for r in common.rows(Path(base['baseline_material_path'])/'predictions.jsonl')}
    new = common.rows(candidate/'materials/predictions.jsonl')
    source = {r['id']: r for r in common.rows(Path(base['pack'])/'materials/dev.jsonl')}
    if set(old) != set(source) or {r['id'] for r in new} != set(source) or len(new) != len(source):
        raise ValueError('COMBINED_MATERIAL_ROWS_DIFFER')
    chosen = []
    for row in new:
        prior, original = old[row['id']], source[row['id']]
        if (any(row[k] != prior[k] for k in ('kind', 'condition', 'gold'))
                or row['kind'] != original['field']['kind'] or row['gold'] != original['gold']):
            raise ValueError('COMBINED_MATERIAL_GOLD_OR_KIND_DIFFERS')
        chosen.append(prior if row['kind'] == 'file' else row)
    return {'schema': 'kind-routed-material-offline-composition.v1', 'cases': len(chosen),
            'correct': sum(r['correct'] for r in chosen), 'errors': sum(r['error'] is not None for r in chosen),
            'correct_selection': sum(r['correct'] and r['gold'] is not None for r in chosen),
            'correct_abstention': sum(r['correct'] and r['gold'] is None for r in chosen),
            'wrong_selection': sum(not r['correct'] and r['selected'] is not None and r['error'] is None for r in chosen),
            'by_condition': {c: {'n': sum(r['condition'] == c for r in chosen),
                                 'correct': sum(r['condition'] == c and r['correct'] for r in chosen)}
                             for c in sorted({r['condition'] for r in chosen})},
            'routing': 'file -> old; all other field kinds -> new', 'new_model_calls': 0,
            'generated_new_predictions': False}


def material_role(kind, routing):
    return 'material' if routing == 'all_old' else 'file_material' if kind == 'file' else 'text_material'


def prepare(source, expected_sha, candidate, out, routing='all_old'):
    base = common.verify_plan(source, expected_sha)
    new_identity = common.read(candidate/'identity.json')['gate']['identity']
    action_v3 = common.read(candidate/'actions-v3/report.json')
    action_v4 = common.read(candidate/'actions-v4/report.json')
    common.validate_result('actions-v3', action_v3, base, new_identity['model_ref'])
    common.validate_result('actions-v4', action_v4, base, new_identity['model_ref'])
    files = {str(source): expected_sha}
    for name in ('identity.json', 'selection.json', 'progress.json', 'actions-v3.receipt.json', 'actions-v4.receipt.json',
                 'actions-v3/report.json', 'actions-v4/report.json'):
        files[str(candidate/name)] = common.sha(candidate/name)
    for version in ('v3', 'v4'):
        receipt = common.read(candidate/(f'actions-{version}.receipt.json'))
        if (receipt['status'] != 'complete'
                or receipt['report_sha256'] != common.sha(candidate/f'actions-{version}/report.json')):
            raise ValueError('COMBINED_ACTION_NOT_COMPLETE')
    previous_failure = common.read(candidate/'selection.json')
    if previous_failure.get('selected_for_further_validation') is not False:
        raise ValueError('COMBINED_ORIGINAL_DECISION_NOT_PRESERVED')
    material_report = base['baseline_materials'] if routing == 'all_old' else compose_materials(base, candidate)
    if routing != 'all_old':
        for name in ('materials/predictions.jsonl', 'materials/report.json', 'materials/manifest.json'):
            files[str(candidate/name)] = common.sha(candidate/name)
    selection = common.selection(base, action_v3, action_v4, material_report)
    if not selection['eligible_for_dev_flow']:
        raise ValueError('COMBINED_DEV_GATE_FAILED')
    old_identity = common.read(next(Path(p) for p in base['source_files'] if p.endswith('comparison-identity.json')))['identity']
    plan = {'schema': 'combined-action-material-dev-plan.v1', 'base_plan': str(source), 'base_plan_sha256': expected_sha,
            'source_files': files, 'action_identity': new_identity, 'material_identity': old_identity,
            'reused_action_report': str(candidate/'actions-v4/report.json'),
            'reused_material_report': str(Path(base['baseline_material_path'])/'report.json'),
            'selection_using_completed_results': selection, 'original_standalone_candidate_failed': True,
            'material_routing': routing, 'composed_material_report': material_report,
            'test_read': False, 'new_model_calls': 0, 'product_accepted': False}
    out.mkdir(parents=True, exist_ok=False)
    common.save(out/'plan.json', plan)
    return {'plan_sha256': common.sha(out/'plan.json'), 'ready': False, 'new_model_calls': 0,
            'reused_action_exact': action_v4['exact'], 'reused_material_correct': material_report['correct']}


def gate_read(path, plan):
    gate = common.read(path)
    if (gate.get('schema') != 'combined-action-material-dev-ready.v1' or gate.get('ready') is not True
            or gate.get('run') != 'complex-action-old-material-v1'
            or gate.get('verified_date') != datetime.now(common.KST).date().isoformat()):
        raise ValueError('COMBINED_MODELS_NOT_READY')
    if plan.get('material_routing', 'all_old') != gate.get('material_routing', 'all_old'):
        raise ValueError('COMBINED_MATERIAL_ROUTING_CHANGED')
    if gate.get('root_gate'):
        proof = gate['root_gate']
        original = common.read(proof['path'])
        if (common.sha(proof['path']) != proof['sha256'] or original.get('ready') is not True
                or any(original.get(role) != gate.get(role) for role in ('action', 'material'))):
            raise ValueError('COMBINED_PARENT_READY_GATE_CHANGED')
    for role in ('action', 'material'):
        backend = gate.get(role, {})
        if backend.get('identity') != plan[role+'_identity']:
            raise ValueError('COMBINED_MODEL_IDENTITY_CHANGED')
        url = urlsplit(backend.get('endpoint', ''))
        if (url.scheme != 'http' or url.hostname not in {'127.0.0.1', 'localhost', '::1'} or url.path != '/v1'
                or url.username or url.password or url.fragment or url.query):
            raise ValueError('COMBINED_ENDPOINT_INVALID')
        identity = backend['identity']
        if any(not re.fullmatch('[a-f0-9]{64}', identity.get(key, '')) for key in ('adapter_sha256', 'training_report_sha256')):
            raise ValueError('COMBINED_MODEL_PROOF_MISSING')
    if gate['action']['endpoint'] == gate['material']['endpoint']:
        raise ValueError('COMBINED_EXPLICIT_ENDPOINTS_REQUIRED')
    return gate


def route_check(request, backend):
    if (request.full_url != backend['endpoint']+'/chat/completions' or request.get_method() != 'POST'
            or json.loads(request.data).get('model') != backend['identity']['served_name']):
        raise common.EvaluationStop('COMBINED_ROLE_ENDPOINT_CHANGED')


def can_start_case(now):
    return now.astimezone(common.KST).time() < wall_time(17, 50)


def execute(args):
    if any(name.startswith('modeling.form_agent.') for name in sys.modules):
        raise ValueError('COMBINED_RUN_AS_STANDALONE_FILE')
    if common.sha(args.plan) != args.plan_sha256:
        raise ValueError('COMBINED_PLAN_CHANGED')
    plan = common.read(args.plan)
    for name, checksum in plan['source_files'].items():
        if common.sha(name) != checksum:
            raise ValueError('COMBINED_PRIOR_RESULT_CHANGED')
    base = common.verify_plan(Path(plan['base_plan']), plan['base_plan_sha256'])
    gate = gate_read(args.gate, plan)
    deadline = datetime.fromisoformat(args.deadline)
    if (deadline.tzinfo is None or deadline.astimezone(common.KST).date() != datetime.now(common.KST).date()
            or deadline.astimezone(common.KST).time() > wall_time(18)):
        raise ValueError('COMBINED_DEADLINE_BY_18_KST')
    common.check_deadline(deadline)
    identity = {'action': gate['action'], 'material': gate['material'], 'plan_sha256': args.plan_sha256,
                'material_routing': plan.get('material_routing', 'all_old'),
                'helper_sha256': common.sha(__file__), 'supervisor_sha256': common.sha(SPEC.origin)}
    identity_hash = common.digest(identity)
    args.out.mkdir(parents=True, exist_ok=True)
    identity_path = args.out/'identity.json'
    if identity_path.exists() and common.read(identity_path) != identity:
        raise ValueError('COMBINED_PREVIOUS_IDENTITY_CHANGED')
    if not identity_path.exists():
        common.save(identity_path, identity)
    sys.path.insert(0, base['code'])
    from modeling.form_agent import matching, web_action_live, web_action_v4_probe

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *unused):
            raise common.EvaluationStop('COMBINED_REDIRECT_FORBIDDEN')

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    routing = plan.get('material_routing', 'all_old')
    requests = {'action': 0, **({'material': 0} if routing == 'all_old' else {'file_material': 0, 'text_material': 0})}
    network_log = args.out/'role-requests.jsonl'

    def guard():
        remaining = common.check_deadline(deadline)
        try:
            current = gate_read(args.gate, plan)
            if current != gate:
                raise ValueError()
        except (ValueError, KeyError, TypeError, OSError) as error:
            raise common.EvaluationStop('COMBINED_ACTIVE_MODELS_CHANGED') from error
        return remaining

    def role_opener(role, field_kind=None):
        backend = gate['action' if role in {'action', 'text_material'} else 'material']

        def send(request, timeout=90):
            remaining = guard()
            route_check(request, backend)
            requests[role] += 1
            record = {'role': role, 'endpoint': backend['endpoint'], 'model_ref': backend['identity']['model_ref'],
                      'field_kind': field_kind,
                      'request_sha256': common.hashlib.sha256(request.data).hexdigest(), 'started_at': time.time()}
            started = time.perf_counter()

            def finish(status):
                record.update(status=status, client_wall_seconds=time.perf_counter()-started)
                with network_log.open('a', encoding='utf-8') as stream:
                    stream.write(json.dumps(record)+'\n')

            try:
                response = opener.open(request, timeout=min(timeout, 25, remaining-1))
            except (OSError, TimeoutError) as error:
                finish('transport_incomplete')
                raise common.EvaluationStop('COMBINED_TRANSPORT_INCOMPLETE') from error

            class Response:
                def __enter__(self):
                    return self

                def read(self, *values):
                    try:
                        value = response.read(*values)
                        guard()
                        return value
                    except (OSError, TimeoutError) as error:
                        raise common.EvaluationStop('COMBINED_TRANSPORT_INCOMPLETE') from error

                def __exit__(self, error_type, _error, _traceback):
                    response.close()
                    if error_type is not None:
                        record['consumer_error'] = error_type.__name__
                    interrupted = error_type is not None and issubclass(error_type, (common.EvaluationStop, OSError))
                    finish('read_interrupted' if interrupted else 'response_read')

            return Response()

        return send

    original_matcher = web_action_v4_probe.ObservedMatcher

    class KindRoutedMatcher:
        def __init__(self):
            self.calls = []

        def select(self, field, candidates):
            role = material_role(field['kind'], routing)
            backend = gate['action' if role == 'text_material' else 'material']
            matcher = original_matcher(backend['endpoint'], backend['identity']['served_name'])
            try:
                with patch.object(matching, 'urlopen', role_opener(role, field['kind'])):
                    return matcher.select(field, candidates)
            finally:
                self.calls.extend({**call, 'model_role': role} for call in matcher.calls)

    def material_matcher(_action_endpoint, _action_served):
        # 호출부의 생성자를 역할별로 분리한다. 요청 JSON을 보고 모델을 고르지 않는다.
        if (_action_endpoint != gate['action']['endpoint']
                or _action_served != gate['action']['identity']['served_name']):
            raise common.EvaluationStop('COMBINED_ACTION_CONSTRUCTOR_CHANGED')
        return KindRoutedMatcher()

    original_execute = web_action_live.execute

    def guarded_action(*values, **kwargs):
        guard()
        return original_execute(*values, **kwargs)

    probe = Path(base['probe'])
    manifest = common.read(probe/'manifest.json')
    summary = {'schema': 'combined-action-material-dev-result.v1', 'complete': False,
               'action_model_ref': plan['action_identity']['model_ref'],
               'material_model_ref': plan['material_identity']['model_ref'],
               'material_routing': routing,
               'original_standalone_candidate_failed': True, 'test_read': False, 'product_accepted': False,
               'completed_cases': 0, 'planned_cases': len(manifest['cases']), 'results': []}
    try:
        with patch.object(urllib.request, 'urlopen', role_opener('action')), \
                patch.object(web_action_v4_probe, 'ObservedMatcher', material_matcher), \
                patch.object(web_action_live, 'execute', guarded_action):
            for index, case in enumerate(manifest['cases']):
                name = f'dev-case-{index:02}'
                previous = common.existing_receipt(args.out, name, identity_hash)
                if previous is not None:
                    result = previous
                else:
                    guard()
                    if not can_start_case(datetime.now(common.KST)):
                        raise common.EvaluationStop('COMBINED_NO_NEW_CASE_AFTER_1750')
                    subset = args.out/(name+'-probe')
                    if subset.exists():
                        raise ValueError('COMBINED_PREVIOUS_CASE_PREPARATION_NO_REPEAT')
                    subset.mkdir()
                    for version in ('v3', 'v4'):
                        shutil.copyfile(probe/(version+'.jsonl'), subset/(version+'.jsonl'))
                    common.save(subset/'manifest.json', {**manifest, 'case_ids': [case['id']], 'cases': [case]})
                    receipt = {'status': 'started', 'identity_sha256': identity_hash,
                               'case_id': case['id'], 'started_at': time.time()}
                    common.save(args.out/(name+'.receipt.json'), receipt)
                    try:
                        result = web_action_v4_probe.run(subset, args.out/name, gate['action']['endpoint'],
                            gate['action']['identity']['served_name'], plan['action_identity']['model_ref'], 'v4', args.browser)
                        guard()
                        if (result.get('total') != 1 or result.get('model_ref') != plan['action_identity']['model_ref']
                                or result.get('source_manifest_sha256') != common.sha(subset/'manifest.json')):
                            raise ValueError('COMBINED_CASE_RESULT_SCOPE_CHANGED')
                        receipt.update(status='complete', report_sha256=common.sha(args.out/name/'report.json'))
                    except BaseException:
                        receipt['status'] = 'incomplete_no_repeat'
                        raise
                    finally:
                        common.save(args.out/(name+'.receipt.json'), receipt)
                summary['results'].append({'case_id': case['id'], 'success': result['success'],
                                           'report_sha256': common.sha(args.out/name/'report.json')})
                summary['completed_cases'] += 1
                common.save(args.out/'progress.json', summary)
            summary.update(complete=True, success=sum(r['success'] for r in summary['results']))
    except BaseException as error:
        summary['interruption'] = type(error).__name__
        summary['reason'] = str(error) if isinstance(error, common.EvaluationStop) else 'SEE_CASE_RECEIPT'
        raise
    finally:
        summary['new_model_requests'] = requests
        common.save(args.out/'progress.json', summary)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-plan', type=Path)
    parser.add_argument('--base-plan-sha256')
    parser.add_argument('--completed-candidate', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--plan', type=Path)
    parser.add_argument('--plan-sha256')
    parser.add_argument('--gate', type=Path)
    parser.add_argument('--deadline')
    parser.add_argument('--browser')
    parser.add_argument('--material-routing', choices=['all_old', 'text_new_file_old'], default='all_old')
    parser.add_argument('--execute', action='store_true')
    args = parser.parse_args()
    if args.execute:
        if not all((args.plan, args.plan_sha256, args.gate, args.deadline, args.browser)):
            parser.error('실행에는 plan/hash/gate/deadline/browser가 필요합니다.')
        result = execute(args)
    else:
        if not all((args.base_plan, args.base_plan_sha256, args.completed_candidate)):
            parser.error('CPU 준비에는 기존 plan/hash/completed-candidate가 필요합니다.')
        result = prepare(args.base_plan, args.base_plan_sha256, args.completed_candidate, args.out, args.material_routing)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()

"""동결 dev의 후보 생성 비교 감독기. 기본은 CPU 준비이고 모델 실행에는 별도 gate가 필요하다.

실행은 파일 경로로 호출해 동결 평가 코드만 import한다. 시작된 불완전 출력은 재실행하지 않는다.
"""

import argparse
import hashlib
import json
import re
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from datetime import time as wall_time
from pathlib import Path, PurePosixPath
from unittest.mock import patch
from urllib.parse import urlsplit

KST = timezone(timedelta(hours=9))


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def save(path, value):
    path = Path(path)
    temporary = path.with_name(path.name+'.next')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
    temporary.replace(path)


def rows(path):
    return [json.loads(line) for line in Path(path).read_text(encoding='utf-8').splitlines()]


def code_verify(proof):
    root = Path(proof['code_root']).resolve()
    for relative, expected in proof['code_sha256'].items():
        name = PurePosixPath(relative)
        if name.is_absolute() or '..' in name.parts or '\\' in relative or ':' in relative:
            raise ValueError('REFINEMENT_CODE_PATH_INVALID')
        path = (root/relative).resolve()
        if not path.is_relative_to(root) or sha(path) != expected:
            raise ValueError('REFINEMENT_FROZEN_CODE_CHANGED')
    return root


def prepare(pack, old_actions, old_materials, out):
    """기존 완료 결과만 읽어 기준선을 고정한다. test와 새 모델은 사용하지 않는다."""
    manifest = read(pack/'manifest.json')
    policy_path = pack/'product-baseline-policy-v2.json'
    policy = read(policy_path)
    if (manifest['schema'] != 'generated-dev-selection-pack.v1' or manifest['split'] != 'dev'
            or policy['original_pack_manifest_sha256'] != sha(pack/'manifest.json')):
        raise ValueError('REFINEMENT_PACK_CHANGED')
    source_files = {str(pack/'manifest.json'): sha(pack/'manifest.json'), str(policy_path): sha(policy_path)}
    proof = read(pack/'code-proof.json')
    code = code_verify(proof)
    source_files[str(pack/'code-proof.json')] = sha(pack/'code-proof.json')
    progress = read(old_actions/'progress.json')
    identity = read(old_actions/'comparison-identity.json')
    model_ref = policy['baseline']['old_model_ref']
    if (not progress['complete'] or progress['model_ref'] != model_ref
            or identity['identity']['model_ref'] != model_ref):
        raise ValueError('REFINEMENT_BASELINE_INCOMPLETE')
    action_reports, ordered = {}, []
    for version in ('v3', 'v4'):
        source = pack/('actions-'+version+'.jsonl')
        action_rows = rows(source)
        if sha(source) != manifest['data_sha256'][version] or len(action_rows) != 47:
            raise ValueError('REFINEMENT_ACTION_SOURCE_CHANGED')
        source_files[str(source)] = sha(source)
        ordered.append([(r['id'], r['gold']) for r in action_rows])
        by_action, records = {}, []
        for index, row in enumerate(action_rows):
            if row['split'] != 'dev' or not row['step_verified']:
                raise ValueError('REFINEMENT_DEV_ONLY')
            path = old_actions/'results'/f'{version}-step-{index:03}.json'
            record = read(path)
            if (record['status'] != 'completed' or record['input_sha256'] != row['input_sha256']
                    or record['identity_sha256'] != identity['identity_sha256']):
                raise ValueError('REFINEMENT_BASELINE_ROW_CHANGED')
            source_files[str(path)] = sha(path)
            group = by_action.setdefault(row['gold']['action'], {'count': 0, 'correct': 0})
            group['count'] += 1
            group['correct'] += int(record.get('exact') is True)
            records.append(record)
        action_reports[version] = {'rows': 47, 'exact': sum(r['exact'] for r in records),
                                   'errors': sum('error' in r for r in records), 'by_action': by_action,
                                   'model_ref': model_ref, 'source_sha256': sha(source)}
        if action_reports[version]['exact'] != policy['baseline']['action_'+version+'_exact']:
            raise ValueError('REFINEMENT_BASELINE_SCORE_CHANGED')
    if ordered[0] != ordered[1]:
        raise ValueError('REFINEMENT_TASK_GOLD_DIFFERS')
    for name in ('progress.json', 'comparison-identity.json'):
        source_files[str(old_actions/name)] = sha(old_actions/name)
    for name in ('manifest.json', 'report.json', 'calls.json', 'predictions.jsonl'):
        source_files[str(old_materials/name)] = sha(old_materials/name)
    material = read(old_materials/'report.json')
    material_manifest = read(old_materials/'manifest.json')
    material_rows = rows(pack/'materials/dev.jsonl')
    if (material['cases'] != 115 or material['split'] != 'dev' or material['model_ref'] != model_ref
            or material_manifest['data_sha256'] != manifest['material_sha256']
            or sha(pack/'materials/dev.jsonl') != manifest['material_sha256']
            or len(material_rows) != 115 or any(r['split'] != 'dev' for r in material_rows)
            or material['correct'] != policy['baseline']['material_dev_correct']
            or material['wrong_selection'] != 0 or material['model_calls'] != 115):
        raise ValueError('REFINEMENT_MATERIAL_BASELINE_CHANGED')
    for name in ('dev.jsonl', 'report.json'):
        source_files[str(pack/'materials'/name)] = sha(pack/'materials'/name)
    probe = Path(manifest['closed_loop_source'])
    if sha(probe/'manifest.json') != manifest['closed_loop_manifest_sha256']:
        raise ValueError('REFINEMENT_FLOW_SOURCE_CHANGED')
    source_files[str(probe/'manifest.json')] = sha(probe/'manifest.json')
    for version in ('v3', 'v4'):
        source_files[str(probe/(version+'.jsonl'))] = sha(probe/(version+'.jsonl'))
    plan = {'schema': 'refinement-dev-plan.v1', 'pack': str(pack.resolve()), 'code': str(code),
            'probe': str(probe), 'source_files': source_files, 'code_proof': proof,
            'baseline_actions': action_reports, 'baseline_materials': material,
            'baseline_flow': progress['closed_loop'], 'baseline_material_path': str(old_materials),
            'policy': policy, 'test_read': False, 'model_calls': 0, 'product_accepted': False,
            'order': ['actions-v3', 'actions-v4', 'materials', 'flow-v4-if-eligible']}
    out.mkdir(parents=True, exist_ok=False)
    save(out/'plan.json', plan)
    return {'plan_sha256': sha(out/'plan.json'), 'actions': 47, 'materials': 115,
            'model_calls': 0, 'ready': False}


def group_metrics(actions, materials):
    action_macro = sum(g['correct']/g['count'] for g in actions['by_action'].values())/len(actions['by_action'])
    material_macro = sum(g['correct']/g['n'] for g in materials['by_condition'].values())/len(materials['by_condition'])
    return {'action_macro': action_macro, 'material_macro': material_macro,
            'score': (action_macro+material_macro)/2}


def selection(plan, action_v3, action_v4, materials):
    """동일 표현의 학습 전후와 실제 기존 제품 기준을 따로 보고한다."""
    old_v3, old_v4 = plan['baseline_actions']['v3'], plan['baseline_actions']['v4']
    old_materials = plan['baseline_materials']
    candidate = group_metrics(action_v4, materials)
    product_base = group_metrics(old_v3, old_materials)
    training_base = group_metrics(old_v4, old_materials)
    reasons = []
    if action_v4['errors'] or materials['errors']:
        reasons.append('CANDIDATE_GENERATION_ERRORS')
    if action_v4['exact'] < old_v3['exact'] or candidate['action_macro'] < product_base['action_macro']:
        reasons.append('ACTUAL_V3_PRODUCT_BASELINE_REGRESSION')
    if candidate['action_macro'] < training_base['action_macro']:
        reasons.append('V4_TRAINING_BASELINE_REGRESSION')
    for name in ('correct_selection', 'correct_abstention'):
        if materials[name] < old_materials[name]:
            reasons.append('MATERIAL_REGRESSION_'+name.upper())
    if materials['wrong_selection'] > old_materials['wrong_selection']:
        reasons.append('MORE_WRONG_MATERIAL_SELECTIONS')
    if candidate['score'] <= product_base['score']:
        reasons.append('NO_STRICT_PRODUCT_SCORE_IMPROVEMENT')
    return {'eligible_for_dev_flow': not reasons, 'reasons': reasons,
            'training_same_format': {'old': training_base, 'candidate': candidate},
            'product_same_tasks_different_input_bytes': {'old_v3': product_base, 'candidate_v4': candidate},
            'candidate_v3_crosscheck': group_metrics(action_v3, materials),
            'counts': {'old_v3_exact': old_v3['exact'], 'old_v4_exact': old_v4['exact'],
                       'candidate_v3_exact': action_v3['exact'], 'candidate_v3_errors': action_v3['errors'],
                       'candidate_v4_exact': action_v4['exact'], 'candidate_v4_errors': action_v4['errors'],
                       'candidate_material_positive_correct': materials['correct_selection'],
                       'candidate_material_correct_abstention': materials['correct_abstention'],
                       'candidate_material_wrong_selection': materials['wrong_selection']},
            'product_accepted': False}


class EvaluationStop(BaseException):
    """기존 평가기의 행별 Exception 처리보다 바깥에서 전송·마감 중단을 보존한다."""


def ready(gate, expected_model):
    value = read(gate)
    identity = value.get('identity', {})
    endpoint = value.get('endpoint', '')
    parsed = urlsplit(endpoint)
    if (value.get('schema') != 'refinement-dev-ready.v1' or value.get('ready') is not True
            or value.get('run') != 'complex-material-refinement-20261104-v1/reference-e1-v1'
            or value.get('verified_date') != datetime.now(KST).date().isoformat()
            or identity.get('model_ref') != expected_model
            or not re.fullmatch(r'[A-Za-z0-9_.:/-]{1,200}', identity.get('model_ref', ''))
            or not re.fullmatch(r'[A-Za-z0-9_.:/-]{1,200}', identity.get('served_name', ''))
            or parsed.scheme != 'http' or parsed.hostname not in {'127.0.0.1', 'localhost', '::1'}
            or parsed.path != '/v1' or parsed.username or parsed.password or parsed.query or parsed.fragment
            or any(not re.fullmatch('[a-f0-9]{64}', identity.get(key, ''))
                   for key in ('adapter_sha256', 'training_report_sha256'))):
        raise ValueError('REFINEMENT_CANDIDATE_NOT_READY')
    return value


def validate_result(name, result, plan, model_ref):
    if result.get('model_ref') != model_ref:
        raise ValueError('REFINEMENT_RESULT_MODEL_DIFFERS')
    manifest = read(Path(plan['pack'])/'manifest.json')
    if name.startswith('actions-'):
        version = name.removeprefix('actions-')
        if (result.get('rows') != 47 or result.get('source_sha256') != manifest['data_sha256'][version]
                or {a: g['count'] for a, g in result['by_action'].items()} != manifest['action_groups']):
            raise ValueError('REFINEMENT_ACTION_RESULT_INCOMPLETE')
    elif name == 'materials':
        if (result.get('cases') != 115 or result.get('split') != 'dev'
                or {c: g['n'] for c, g in result['by_condition'].items()} != manifest['material_conditions']):
            raise ValueError('REFINEMENT_MATERIAL_RESULT_INCOMPLETE')
    elif (result.get('total') != 2 or result.get('version') != 'v4'
          or result.get('source_manifest_sha256') != manifest['closed_loop_manifest_sha256']
          or any(r.get('transport_incomplete') for r in result.get('results', []))):
        raise ValueError('REFINEMENT_FLOW_RESULT_INCOMPLETE')


def check_deadline(deadline):
    remaining = (deadline-datetime.now(KST)).total_seconds()
    if remaining <= 2:
        raise EvaluationStop('REFINEMENT_DEADLINE')
    return remaining


def verify_plan(path, expected):
    if sha(path) != expected:
        raise ValueError('REFINEMENT_PLAN_CHANGED')
    plan = read(path)
    for filename, checksum in plan['source_files'].items():
        if sha(filename) != checksum:
            raise ValueError('REFINEMENT_INPUT_OR_BASELINE_CHANGED')
    code_verify(plan['code_proof'])
    return plan


def existing_receipt(out, name, identity):
    record_path, phase = out/(name+'.receipt.json'), out/name
    if record_path.exists():
        receipt = read(record_path)
        if (receipt.get('status') != 'complete' or receipt.get('identity_sha256') != identity
                or not (phase/'report.json').is_file()
                or sha(phase/'report.json') != receipt.get('report_sha256')):
            raise ValueError('REFINEMENT_STARTED_OUTPUT_NO_REPEAT')
        return read(phase/'report.json')
    if phase.exists():
        raise ValueError('REFINEMENT_UNTRACKED_OUTPUT_NO_REPEAT')
    return None


def execute(args):
    if any(name.startswith('modeling.form_agent.') for name in sys.modules):
        raise ValueError('REFINEMENT_RUN_AS_STANDALONE_FILE')
    plan = verify_plan(args.plan, args.plan_sha256)
    gate = ready(args.gate, args.model_ref)
    deadline = datetime.fromisoformat(args.deadline)
    if (deadline.tzinfo is None or deadline.astimezone(KST).date() != datetime.now(KST).date()
            or deadline.astimezone(KST).time() > wall_time(18)):
        raise ValueError('REFINEMENT_DEADLINE_BY_18_KST')
    check_deadline(deadline)
    identity = {'gate': gate, 'plan_sha256': args.plan_sha256, 'helper_sha256': sha(__file__)}
    identity_hash = digest(identity)
    args.out.mkdir(parents=True, exist_ok=True)
    identity_path = args.out/'identity.json'
    if identity_path.exists() and read(identity_path) != identity:
        raise ValueError('REFINEMENT_PREVIOUS_IDENTITY_CHANGED')
    if not identity_path.exists():
        save(identity_path, identity)
    sys.path.insert(0, plan['code'])
    from modeling.form_agent import match_evaluate, matching, web_action_evaluate, web_action_live, web_action_v4_probe

    endpoint, served = gate['endpoint'], gate['identity']['served_name']
    # 기존 dev115와 새 후보의 요청 입력까지 같아야 기존 결과를 재사용한다.
    old_calls = read(Path(plan['baseline_material_path'])/'calls.json')
    material_rows = rows(Path(plan['pack'])/'materials/dev.jsonl')
    if len(old_calls) != len(material_rows):
        raise ValueError('REFINEMENT_BASELINE_CALL_COUNT_DIFFERS')
    for row, call in zip(material_rows, old_calls, strict=True):
        body = {'model': served, 'temperature': 0, 'seed': 214, 'max_tokens': 128,
                'chat_template_kwargs': {'enable_thinking': False}, 'messages': matching.messages(row['field'], row['candidates']),
                'response_format': {'type': 'json_schema', 'json_schema': {'name': 'material_selection', 'strict': True,
                                     'schema': matching.selection_schema(row['candidates'])}}}
        if hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest() != call['request_sha256']:
            raise ValueError('REFINEMENT_MATERIAL_MESSAGES_DIFFER')

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *unused):
            raise EvaluationStop('REFINEMENT_REDIRECT_FORBIDDEN')

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    model_requests = 0

    def guard():
        remaining = check_deadline(deadline)
        try:
            if ready(args.gate, args.model_ref) != gate:
                raise ValueError()
        except (ValueError, KeyError, TypeError, OSError) as error:
            raise EvaluationStop('REFINEMENT_ACTIVE_IDENTITY_CHANGED') from error
        return remaining

    def urlopen(request, timeout=90):
        nonlocal model_requests
        remaining = guard()
        if (request.full_url != endpoint+'/chat/completions' or request.get_method() != 'POST'
                or json.loads(request.data)['model'] != served):
            raise EvaluationStop('REFINEMENT_ONLY_PINNED_MODEL_REQUEST_ALLOWED')
        model_requests += 1
        try:
            response = opener.open(request, timeout=min(timeout, 25, remaining-1))
            try:
                guard()
            except BaseException:
                response.close()
                raise
            return response
        except (OSError, TimeoutError) as error:
            raise EvaluationStop('REFINEMENT_TRANSPORT_INCOMPLETE') from error

    original_execute = web_action_live.execute

    def guarded_action(*values, **kwargs):
        guard()
        return original_execute(*values, **kwargs)

    summary = {'schema': 'refinement-dev-progress.v1', 'complete': False, 'model_ref': args.model_ref,
               'test_read': False, 'product_accepted': False, 'phases': {}}

    def phase(name, callback):
        previous = existing_receipt(args.out, name, identity_hash)
        if previous is not None:
            validate_result(name, previous, plan, args.model_ref)
            summary['phases'][name] = 'reused_complete'
            return previous
        guard()
        receipt = {'status': 'started', 'identity_sha256': identity_hash, 'started_at': time.time()}
        save(args.out/(name+'.receipt.json'), receipt)
        requests_before = model_requests
        try:
            result = callback(args.out/name)
            guard()
            validate_result(name, result, plan, args.model_ref)
        except BaseException:
            receipt.update(status='incomplete_no_repeat', model_requests=model_requests-requests_before)
            save(args.out/(name+'.receipt.json'), receipt)
            raise
        receipt.update(status='complete', model_requests=model_requests-requests_before,
                       report_sha256=sha(args.out/name/'report.json'))
        save(args.out/(name+'.receipt.json'), receipt)
        summary['phases'][name] = 'complete'
        save(args.out/'progress.json', summary)
        return result

    pack = Path(plan['pack'])
    try:
        with patch.object(urllib.request, 'urlopen', urlopen), patch.object(matching, 'urlopen', urlopen), \
                patch.object(web_action_live, 'execute', guarded_action):
            actions = {}
            for version in ('v3', 'v4'):
                actions[version] = phase('actions-'+version, lambda out, version=version: web_action_evaluate.evaluate(
                    pack/('actions-'+version+'.jsonl'), out, endpoint, served, args.model_ref))
            material = phase('materials', lambda out: match_evaluate.evaluate(
                pack/'materials', 'dev', out, matching.SemanticMatcher(endpoint, served), args.model_ref))
            decision = selection(plan, actions['v3'], actions['v4'], material)
            save(args.out/'selection.json', decision)
            if decision['eligible_for_dev_flow']:
                flow = phase('flow-v4', lambda out: web_action_v4_probe.run(
                    Path(plan['probe']), out, endpoint, served, args.model_ref, 'v4', args.browser))
                decision['dev_flow_success'] = flow['success']
                decision['dev_flow_total'] = flow['total']
                decision['zero_dev_completions'] = flow['success'] == 0
                decision['selected_for_further_validation'] = flow['success'] >= plan['baseline_flow']['v4']['success']
            else:
                decision['selected_for_further_validation'] = False
                decision['dev_flow_skipped'] = 'DEV_SELECTION_RULE_FAILED'
            save(args.out/'selection.json', decision)
            summary['complete'] = True
    except BaseException as error:
        summary['interruption'] = type(error).__name__
        summary['reason'] = str(error) if isinstance(error, EvaluationStop) else 'SEE_INCOMPLETE_PHASE_RECEIPT'
        raise
    finally:
        summary['new_model_requests'] = model_requests
        save(args.out/'progress.json', summary)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--pack', type=Path)
    parser.add_argument('--baseline-actions', type=Path)
    parser.add_argument('--baseline-materials', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--plan', type=Path)
    parser.add_argument('--plan-sha256')
    parser.add_argument('--gate', type=Path)
    parser.add_argument('--model-ref')
    parser.add_argument('--deadline')
    parser.add_argument('--browser')
    parser.add_argument('--execute', action='store_true')
    args = parser.parse_args()
    if args.execute:
        if not all((args.plan, args.plan_sha256, args.gate, args.model_ref, args.deadline, args.browser)):
            parser.error('실행에는 plan/hash/gate/model-ref/deadline/browser가 모두 필요합니다.')
        result = execute(args)
    else:
        if not all((args.pack, args.baseline_actions, args.baseline_materials)):
            parser.error('CPU 준비에는 pack/baseline-actions/baseline-materials가 필요합니다.')
        result = prepare(args.pack, args.baseline_actions, args.baseline_materials, args.out)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == '__main__':
    main()

"""캐시 8B의 실용 비교를 준비한다. 기본 실행은 모델 요청 없는 계획 검사다.

4B와 계열·학습 이력이 다르므로 파라미터 수의 인과 실험으로 해석하지 않는다.
모델 서버 시작/종료를 하지 않고, root가 별도로 확인한 8B 준비 기록만 받는다.
"""

import argparse
import hashlib
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

KST = timezone(timedelta(hours=9))
REVISION = '0c351dd01ed87e9c1b53cbc748cba10e6187ff3b'
WEIGHT_BYTES = 17_534_339_512
COUNTS = {'live16': 16, 'action141': 141, 'material80': 80, 'complex8': 8}
MODULES = {'live16': 'web_action_live', 'complex8': 'web_action_live',
           'action141': 'web_action_evaluate', 'material80': 'product_evaluate'}


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def hash_ok(value):
    return isinstance(value, str) and len(value) == 64 and all(c in '0123456789abcdef' for c in value)


def write(path, value):
    temporary = path.with_name(path.name+'.next')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    temporary.replace(path)


def check_code(suite):
    root = Path(suite['code_root']).resolve()
    manifest = root/'FILES.json'
    if sha(manifest) != suite['code_manifest_sha256']:
        raise ValueError('CANDIDATE_CODE_MANIFEST_CHANGED')
    rows = read(manifest)
    for row in rows:
        name = PurePosixPath(row['path'])
        if name.is_absolute() or '..' in name.parts or ':' in row['path'] or '\\' in row['path']:
            raise ValueError('CANDIDATE_CODE_PATH_INVALID')
        if sha(root/row['path']) != row['sha256']:
            raise ValueError('CANDIDATE_FROZEN_CODE_CHANGED')
    return len(rows)


def validate_plan(plan):
    if (plan.get('schema') != 'practical-4b-8b-comparison.v1'
            or plan.get('parameter_count_causal_claim') is not False
            or plan.get('training') is not False or plan.get('input_format') != 'v3'
            or plan.get('candidate', {}).get('revision') != REVISION
            or plan['candidate'].get('repo_id') != 'Qwen/Qwen3-VL-8B-Instruct'):
        raise ValueError('CANDIDATE_PLAN_INVALID')
    if set(plan.get('suites', {})) != set(COUNTS):
        raise ValueError('CANDIDATE_SUITE_SCOPE_CHANGED')
    checks = {}
    for name, suite in plan['suites'].items():
        if suite.get('count') != COUNTS[name] or suite.get('module') != MODULES[name]:
            raise ValueError('CANDIDATE_SUITE_DEFINITION_CHANGED')
        checks[name] = check_code(suite)
    return checks


def check_gate(path, plan):
    gate = read(path)
    identity = gate.get('identity', {})
    if (gate.get('schema') != 'cached-8b-ready.v1' or gate.get('ready') is not True
            or gate.get('verified_date') != datetime.now(KST).date().isoformat()
            or identity.get('repo_id') != plan['candidate']['repo_id']
            or identity.get('revision') != REVISION or identity.get('family') != 'qwen3_vl'
            or identity.get('training_state') != 'upstream_instruct'
            or identity.get('served_name') != 'jobis-dom4b' or gate.get('context_limit') != 8192
            or not isinstance(identity.get('model_ref'), str)
            or REVISION not in identity['model_ref']):
        raise ValueError('CANDIDATE_8B_NOT_CONFIRMED')
    shards = identity.get('weight_shards', [])
    if (len(shards) != 4 or len({item.get('name') for item in shards}) != 4
            or any(not hash_ok(item.get('sha256')) or type(item.get('size')) is not int or item['size'] <= 0
                   or not isinstance(item.get('name'), str) or PurePosixPath(item['name']).name != item['name']
                   or not item['name'].endswith('.safetensors') for item in shards)
            or sum(item['size'] for item in shards) != WEIGHT_BYTES
            or identity.get('weights_digest') != digest(sorted(shards, key=lambda item: item['name']))):
        raise ValueError('CANDIDATE_8B_WEIGHT_PROOF_MISSING')
    endpoint = gate.get('endpoint', '')
    url = urlsplit(endpoint)
    if (url.scheme != 'http' or url.hostname not in {'127.0.0.1', 'localhost', '::1'} or url.path != '/v1'
            or url.query or url.fragment or url.username or url.password):
        raise ValueError('CANDIDATE_ENDPOINT_INVALID')
    return gate


def complete_report(report, suite, model_ref):
    if report.get('model_ref') != model_ref:
        return False
    if suite == 'action141':
        return report.get('rows') == 141 and type(report.get('exact')) is int and type(report.get('errors')) is int
    if suite == 'material80':
        # model_calls는 ASGI 요청을 시도한 문항 수다. 설정 오류로 실제 추론이
        # 전혀 없었어도 72가 되므로 모델에 전달된 요청 수를 별도로 확인한다.
        actual_requests = report.get('inference_requests')
        return (report.get('cases') == 80 and report.get('model_calls') == 72
                and report.get('no_candidate_cases') == 8
                and type(actual_requests) is int and actual_requests >= 72)
    count = COUNTS[suite]
    return (report.get('complete') is True and report.get('planned_cases') == count
            and report.get('completed_cases') == count and not report.get('remaining_case_ids')
            and report.get('transport_incomplete') == 0)


def check_baseline_inputs(report_path, suite_id, suite):
    report = read(report_path)
    if suite_id == 'action141':
        valid = report.get('source_sha256') == suite['input_sha256']
    elif suite_id == 'material80':
        valid = report.get('data_sha256') == suite['input_sha256'] and report.get('policy') == suite['policy']
    else:
        manifest = read(Path(report_path).with_name('manifest.json'))
        valid = (manifest.get('cases_sha256') == suite['input_sha256']
                 and manifest.get('max_steps') == suite['max_steps']
                 and manifest.get('observation_protocol') == 'web-action.model-observation.v3')
    if not valid:
        raise ValueError('CANDIDATE_BASELINE_INPUT_OR_POLICY_DIFFERS')


def command(suite_id, suite, gate, out, python, browser):
    identity = gate['identity']
    args = [str(python), '-m', 'modeling.form_agent.'+suite['module']]
    if suite_id in {'live16', 'complex8'}:
        if not 1 <= suite.get('max_steps', 0) <= 200 or browser is None:
            raise ValueError('CANDIDATE_LIVE_SETTINGS_MISSING')
        args += ['--cases', suite['input_path'], '--max-steps', str(suite['max_steps']),
                 '--observation-schema', 'v3', '--browser', str(browser)]
    elif suite_id == 'action141':
        args += ['--source', suite['input_path']]
    else:
        if suite.get('policy') not in {'single', 'order_consensus'}:
            raise ValueError('CANDIDATE_MATERIAL_POLICY_MISSING')
        args += ['--data', suite['input_path'], '--policy', suite['policy']]
    args += ['--endpoint', gate['endpoint'], '--model-ref', identity['model_ref'], '--out', str(out)]
    if suite_id != 'material80':
        args += ['--model', identity['served_name']]
    return args


def run_suite(args, plan):
    suite = plan['suites'][args.suite]
    baseline_ref = plan.get('baseline_model_ref')
    if not baseline_ref or not suite.get('baseline_report') or not hash_ok(suite.get('input_sha256')):
        raise ValueError('CANDIDATE_BASELINE_NOT_READY')
    if not complete_report(read(suite['baseline_report']), args.suite, baseline_ref):
        raise ValueError('CANDIDATE_BASELINE_NOT_COMPLETE')
    check_baseline_inputs(suite['baseline_report'], args.suite, suite)
    gate = check_gate(args.gate, plan)
    deadline = datetime.fromisoformat(args.deadline)
    now = datetime.now(KST)
    if (deadline.tzinfo is None or deadline <= now or deadline.astimezone(KST).date() != now.date()
            or (deadline.astimezone(KST).hour, deadline.astimezone(KST).minute, deadline.astimezone(KST).second) > (18, 0, 0)):
        raise ValueError('CANDIDATE_DEADLINE_INVALID')
    input_file = Path(suite['input_path'])
    if args.suite in {'live16', 'complex8'}:
        input_file /= 'manifest.json'
    elif args.suite == 'material80':
        input_file /= 'cases.jsonl'
    # 실제 실행을 root가 요청한 뒤에만 평가 입력을 해시 검사한다. 준비 단계에서는 읽지 않는다.
    if sha(input_file) != suite['input_sha256']:
        raise ValueError('CANDIDATE_FROZEN_INPUT_CHANGED')
    args.out.mkdir(parents=True, exist_ok=True)
    result_dir, receipt_path = args.out/args.suite, args.out/(args.suite+'-receipt.json')
    proof = {'plan_sha256': sha(args.plan), 'identity_sha256': digest(gate['identity']),
             'input_sha256': suite['input_sha256'], 'code_manifest_sha256': suite['code_manifest_sha256'],
             'baseline_report_sha256': sha(suite['baseline_report'])}
    if receipt_path.exists():
        old = read(receipt_path)
        if old.get('proof') != proof:
            raise ValueError('CANDIDATE_PREVIOUS_SCOPE_CHANGED')
        if (old.get('status') == 'completed' and sha(result_dir/'report.json') == old.get('report_sha256')
                and complete_report(read(result_dir/'report.json'), args.suite, gate['identity']['model_ref'])):
            return {'reused': True, 'suite': args.suite, 'model_ref': gate['identity']['model_ref']}
        raise ValueError('CANDIDATE_PREVIOUS_ATTEMPT_UNCERTAIN_NO_REPEAT')
    if result_dir.exists():
        raise ValueError('CANDIDATE_OUTPUT_EXISTS_NO_REPEAT')
    argv = command(args.suite, suite, gate, result_dir, args.python, args.browser)
    receipt = {'schema': 'cached-8b-suite-receipt.v1', 'status': 'started', 'proof': proof,
               'identity': gate['identity'], 'suite': args.suite, 'started_at': now.isoformat(),
               'server_started_or_stopped': False, 'final_submission': False}
    write(receipt_path, receipt)
    env = {**os.environ, 'PYTHONPATH': suite['code_root'], 'CUDA_VISIBLE_DEVICES': '',
           'PYTHONDONTWRITEBYTECODE': '1', 'PYTHONUNBUFFERED': '1'}
    process = None
    try:
        with (args.out/(args.suite+'.log')).open('xb') as log:
            process = subprocess.Popen(argv, cwd=suite['code_root'], env=env, stdout=log, stderr=subprocess.STDOUT,
                                       creationflags=subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0)
            receipt['local_evaluation_pid'] = process.pid
            write(receipt_path, receipt)
            while process.poll() is None:
                if datetime.now(KST) >= deadline:
                    raise RuntimeError('CANDIDATE_DEADLINE')
                active = check_gate(args.gate, plan)
                if digest(active['identity']) != proof['identity_sha256'] or active['endpoint'] != gate['endpoint']:
                    raise RuntimeError('CANDIDATE_ACTIVE_WEIGHTS_CHANGED')
                time.sleep(.5)
        report = read(result_dir/'report.json')
        completed = process.returncode == 0 and complete_report(report, args.suite, gate['identity']['model_ref'])
        receipt.update(status='completed' if completed else 'incomplete', exit_code=process.returncode,
                       report_sha256=sha(result_dir/'report.json'))
    except Exception as error:  # 진행 중이던 이 평가 프로세스만 정리하고 원본·서버는 보존한다.
        receipt.update(status='incomplete', error=type(error).__name__+':'+str(error)[:120])
        if process is not None and process.poll() is None:
            process.terminate()
            try:
                process.wait(timeout=10)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=10)
        raise
    finally:
        write(receipt_path, receipt)
    return {'suite': args.suite, 'model_ref': gate['identity']['model_ref'], 'status': receipt['status'], 'reused': False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plan', required=True, type=Path)
    parser.add_argument('--gate', type=Path)
    parser.add_argument('--suite', choices=list(COUNTS))
    parser.add_argument('--out', type=Path)
    parser.add_argument('--python', type=Path, default=Path(sys.executable))
    parser.add_argument('--browser', type=Path)
    parser.add_argument('--deadline')
    parser.add_argument('--execute', action='store_true')
    args = parser.parse_args()
    plan = read(args.plan)
    code = validate_plan(plan)
    if not args.execute:
        print(json.dumps({'preparation_only': True, 'code_files': code, 'model_calls': 0,
                          'evaluation_data_read': False, 'server_actions': 0}))
        return
    if any(getattr(args, name) is None for name in ('gate', 'suite', 'out', 'deadline')):
        raise ValueError('CANDIDATE_EXECUTION_ARGUMENTS_MISSING')
    result = run_suite(args, plan)
    print(json.dumps(result))
    if not result.get('reused') and result.get('status') != 'completed':
        raise SystemExit(2)


if __name__ == '__main__':
    main()

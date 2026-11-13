"""고정 ZIP의 dev v3/v4 비교를 재개 가능한 순서로 실행한다. 기본은 파일 사전검사뿐이다.

이 파일을 python <파일 경로>로 실행해야 고정 ZIP의 코드만 불러온다.
실제 모델 요청은 --execute와 루트 담당자의 모델·선행 평가 확인 파일이 모두 필요하다.
"""

import argparse
import hashlib
import json
import shutil
import sys
import time
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone
from datetime import time as wall_time
from pathlib import Path, PurePosixPath
from unittest.mock import patch
from urllib.parse import urlsplit

KST = timezone(timedelta(hours=9))


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def load(path):
    return json.loads(path.read_text(encoding='utf-8'))


def save(path, value):
    temporary = path.with_name(path.name+'.next')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    temporary.replace(path)


def extract_bundle(bundle, expected_sha, destination):
    if sha(bundle) != expected_sha:
        raise ValueError('V4_BUNDLE_HASH_CHANGED')
    with zipfile.ZipFile(bundle) as archive:
        names = archive.namelist()
        if len(names) != len(set(names)) or sum(item.file_size for item in archive.infolist()) > 128*1024*1024:
            raise ValueError('V4_BUNDLE_SIZE_OR_DUPLICATES')
        for name in names:
            path = PurePosixPath(name)
            if path.is_absolute() or '..' in path.parts or '\\' in name or ':' in name:
                raise ValueError('V4_BUNDLE_PATH_INVALID')
        manifest = json.loads(archive.read('FILES.sha256.json'))
        if set(manifest) | {'FILES.sha256.json'} != set(names):
            raise ValueError('V4_BUNDLE_MANIFEST_INVALID')
        if not destination.exists():
            destination.mkdir(parents=True)
            for name in names:
                target = destination.joinpath(*PurePosixPath(name).parts)
                target.parent.mkdir(parents=True, exist_ok=True)
                with target.open('xb') as stream:
                    stream.write(archive.read(name))
        for name, meta in manifest.items():
            target = destination/name
            if not target.is_file() or target.stat().st_size != meta['size'] or sha(target) != meta['sha256']:
                raise ValueError('V4_EXTRACTED_SOURCE_CHANGED')
    probe = load(destination/'dev-probe/manifest.json')
    for name, expected in probe['code_sha256'].items():
        candidates = list((destination/'code').rglob(name))
        if len(candidates) != 1 or sha(candidates[0]) != expected:
            raise ValueError('V4_DEV_CODE_MANIFEST_CHANGED')
    for version, meta in probe['conditions'].items():
        if sha(destination/'dev-probe'/(version+'.jsonl')) != meta['sha256']:
            raise ValueError('V4_DEV_INPUT_CHANGED')
    if (probe['rows_per_condition'] != 47 or len(probe['case_ids']) != 2
            or [case['id'] for case in probe['cases']] != probe['case_ids']
            or any(c['split'] != 'dev' for c in probe['cases'])):
        raise ValueError('V4_FROZEN_DEV_SCOPE_CHANGED')
    return probe


def check_ready(gate_path, reports, expected_model_ref):
    gate = load(gate_path)
    identity = gate.get('identity', {})
    if (gate.get('run') != 'mixed-actions-20261104-v3b' or gate.get('offline_complete') is not True
            or gate.get('verified_date') != datetime.now(KST).date().isoformat()
            or identity.get('model_ref') != expected_model_ref
            or not isinstance(identity.get('served_name'), str) or not identity['served_name']):
        raise ValueError('V4_CANDIDATE_NOT_CONFIRMED')
    for key in ('adapter_sha256', 'training_report_sha256'):
        if not isinstance(identity.get(key), str) or len(identity[key]) != 64 or any(c not in '0123456789abcdef' for c in identity[key]):
            raise ValueError('V4_CANDIDATE_PROOF_MISSING')
    endpoint = gate.get('endpoint', '')
    url = urlsplit(endpoint)
    if (url.scheme != 'http' or url.hostname not in {'127.0.0.1', 'localhost', '::1'}
            or url.path != '/v1' or url.query or url.fragment or url.username or url.password):
        raise ValueError('V4_MODEL_ENDPOINT_INVALID')
    proof = {}
    for kind, count in (('offline', 141), ('live', 16), ('complex', 8)):
        report = load(reports[kind])
        if report.get('model_ref') != expected_model_ref:
            raise ValueError('V4_PRIOR_MODEL_DIFFERS')
        if kind == 'offline':
            if (report.get('rows') != count or not all(type(report.get(k)) is int for k in ('exact', 'errors'))
                    or not 0 <= report['exact'] <= count or not 0 <= report['errors'] <= count):
                raise ValueError('V4_OFFLINE_NOT_COMPLETE')
        elif (report.get('complete') is not True or report.get('completed_cases') != count
              or report.get('planned_cases') != count or len(report.get('results', [])) != count
              or report.get('remaining_case_ids') or report.get('transport_incomplete') != 0):
            raise ValueError('V4_PRIOR_LIVE_NOT_COMPLETE')
        proof[kind] = {'sha256': sha(reports[kind]), 'count': count}
    return gate, {'identity': identity, 'identity_sha256': digest(identity), 'endpoint': endpoint, 'prior_reports': proof}


class ComparisonDeadline(TimeoutError):
    pass


class ComparisonPreconditionError(RuntimeError):
    """모델의 판단 오류와 비교 실행 조건의 변경을 분리한다."""


def parse_deadline(value):
    deadline = datetime.fromisoformat(value)
    if (deadline.tzinfo is None or deadline.astimezone(KST).time() > wall_time(18)
            or deadline.astimezone(KST).date() != datetime.now(KST).date()):
        raise ValueError('V4_DEADLINE_MUST_BE_TODAY_BY_18_KST')
    check_deadline(deadline)
    return deadline


def check_deadline(deadline, reserve=0):
    remaining = (deadline-datetime.now(KST)).total_seconds()
    if remaining <= reserve:
        raise ComparisonDeadline('V4_COMPARISON_DEADLINE')
    return remaining


def completed_result(path, input_hash, identity_hash, report_path=None):
    if not path.exists():
        return None
    result = load(path)
    if result.get('input_sha256') != input_hash or result.get('identity_sha256') != identity_hash:
        raise ValueError('V4_PREVIOUS_RESULT_SCOPE_DIFFERS')
    if result.get('status') != 'completed':
        raise ValueError('V4_PREVIOUS_ATTEMPT_UNCERTAIN_NO_REPEAT')
    if report_path is not None and (not report_path.is_file() or sha(report_path) != result.get('report_sha256')):
        raise ValueError('V4_PREVIOUS_REPORT_CHANGED')
    return result


def execute_comparison(args, root, probe, proof):
    deadline = parse_deadline(args.deadline)
    if 'modeling.form_agent' in sys.modules:
        raise ValueError('V4_RUN_AS_STANDALONE_FILE_REQUIRED')
    sys.path.insert(0, str(root/'code'))
    from modeling.form_agent import matching, web_action_evaluate, web_action_live, web_action_v4_probe
    from modeling.form_agent.web_actions import validate_action

    identity_hash, endpoint, model_ref = proof['identity_sha256'], proof['endpoint'], proof['identity']['model_ref']
    served = proof['identity']['served_name']
    current = args.out/'comparison-identity.json'
    expected = {**proof, 'bundle_sha256': args.bundle_sha256, 'helper_sha256': sha(Path(__file__))}
    if current.exists() and load(current) != expected:
        raise ValueError('V4_COMPARISON_IDENTITY_CHANGED')
    if not current.exists():
        save(current, expected)
    result_root = args.out/'results'
    result_root.mkdir(exist_ok=True)

    interruptions = []

    def refuse_execution(reason):
        interruptions.append(reason)
        raise ComparisonPreconditionError(reason)

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *unused):
            refuse_execution('V4_MODEL_REDIRECT_FORBIDDEN')

    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def guard_identity():
        try:
            gate, actual = check_ready(args.gate, args.reports, args.model_ref)
            if actual != proof:
                raise ValueError('V4_ACTIVE_CANDIDATE_CHANGED')
            return gate
        except (ValueError, OSError, KeyError, TypeError) as error:
            interruptions.append('V4_ACTIVE_PRECONDITION_CHANGED')
            raise ComparisonPreconditionError(interruptions[-1]) from error

    def guarded_urlopen(request, timeout=90):
        remaining = check_deadline(deadline, reserve=2)
        guard_identity()
        if request.full_url != endpoint+'/chat/completions' or request.get_method() != 'POST':
            refuse_execution('V4_ONLY_PINNED_MODEL_REQUEST_ALLOWED')
        if json.loads(request.data)['model'] != served:
            refuse_execution('V4_MODEL_NAME_CHANGED')
        response = opener.open(request, timeout=min(timeout, 25, remaining-1))
        try:
            check_deadline(deadline)
        except ComparisonDeadline:
            response.close()
            raise
        return response

    original_execute = web_action_live.execute

    def guarded_execute(*values, **kwargs):
        check_deadline(deadline, reserve=2)
        guard_identity()
        return original_execute(*values, **kwargs)

    summary = {'schema': 'v4-comparison-progress.v1', 'model_ref': model_ref, 'complete': False,
               'stepwise': {}, 'closed_loop': {}, 'reused_completed': 0, 'test_data_read': False,
               'fixed_suite_summary_read': True, 'real_site_tested': False, 'installed_app_tested': False}
    try:
        with patch.object(urllib.request, 'urlopen', guarded_urlopen), patch.object(matching, 'urlopen', guarded_urlopen), \
                patch.object(web_action_live, 'execute', guarded_execute):
            for version in ('v3', 'v4'):
                rows = [json.loads(line) for line in (root/'dev-probe'/(version+'.jsonl')).read_text(encoding='utf-8').splitlines()]
                records = []
                for index, row in enumerate(rows):
                    path = result_root/f'{version}-step-{index:03}.json'
                    previous = completed_result(path, row['input_sha256'], identity_hash)
                    if previous is not None:
                        records.append(previous)
                        summary['reused_completed'] += 1
                        continue
                    check_deadline(deadline, reserve=30)
                    record = {'input_sha256': row['input_sha256'], 'identity_sha256': identity_hash, 'status': 'started'}
                    save(path, record)
                    start = time.perf_counter()
                    try:
                        raw, usage = web_action_evaluate.infer(endpoint, served, row['messages'])
                        prediction = validate_action(json.loads(raw), row['observation'])
                        record.update(predicted=prediction, usage=usage, exact=prediction == row['gold'], status='completed')
                    except (ComparisonDeadline, ComparisonPreconditionError, OSError) as error:
                        record.update(status='incomplete_execution', error=type(error).__name__)
                        raise
                    except (ValueError, TypeError, KeyError, IndexError) as error:
                        record.update(status='completed', exact=False, error=type(error).__name__)
                    finally:
                        record['seconds'] = time.perf_counter()-start
                        save(path, record)
                    records.append(record)
                summary['stepwise'][version] = {'completed': len(records), 'exact': sum(row['exact'] for row in records),
                                                'errors': sum('error' in row for row in records)}
                save(args.out/'progress.json', summary)
            for version in ('v3', 'v4'):
                records = []
                for case in probe['cases']:
                    phase = result_root/(version+'-live-'+case['id'])
                    path = result_root/(phase.name+'.json')
                    input_hash = digest({'case': case, 'format': version, 'manifest': sha(root/'dev-probe/manifest.json')})
                    previous = completed_result(path, input_hash, identity_hash, phase/'report.json')
                    if previous is not None:
                        records.append(previous)
                        summary['reused_completed'] += 1
                        continue
                    check_deadline(deadline, reserve=30)
                    if phase.exists():
                        raise ValueError('V4_CLOSED_LOOP_OUTPUT_EXISTS_NO_REPEAT')
                    subset = args.out/(phase.name+'-probe')
                    if not subset.exists():
                        subset.mkdir()
                        for filename in ('v3.jsonl', 'v4.jsonl'):
                            shutil.copyfile(root/'dev-probe'/filename, subset/filename)
                        save(subset/'manifest.json', {**probe, 'case_ids': [case['id']], 'cases': [case]})
                    record = {'input_sha256': input_hash, 'identity_sha256': identity_hash, 'status': 'started'}
                    save(path, record)
                    result = web_action_v4_probe.run(subset, phase, endpoint, served, model_ref, version, args.browser)
                    # 고정 실행기는 내부 예외를 결과로 보존하므로 실행 조건 변경을 다시 분리한다.
                    try:
                        check_deadline(deadline)
                        guard_identity()
                        if interruptions:
                            raise ComparisonPreconditionError(interruptions[-1])
                    except (ComparisonDeadline, ComparisonPreconditionError) as error:
                        record.update(status='incomplete_execution', error=type(error).__name__,
                                      report_sha256=sha(phase/'report.json'))
                        save(path, record)
                        raise
                    completed = (len(result['results']) == 1 and
                                 all(row['evaluation_status'] == 'completed' for row in result['results']))
                    record.update(status='completed' if completed else 'incomplete_transport',
                                  success=result['success'], report_sha256=sha(phase/'report.json'))
                    save(path, record)
                    records.append(record)
                    if not completed:
                        raise ValueError('V4_CLOSED_LOOP_INCOMPLETE_NO_REPEAT')
                summary['closed_loop'][version] = {'completed': len(records), 'success': sum(row['success'] for row in records)}
                save(args.out/'progress.json', summary)
            summary['complete'] = True
    except (ComparisonDeadline, ComparisonPreconditionError, OSError, ValueError) as error:
        summary['stopped_reason'] = type(error).__name__+':'+str(error)[:120]
    finally:
        save(args.out/'progress.json', summary)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bundle', type=Path, required=True)
    parser.add_argument('--bundle-sha256', required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--gate', type=Path)
    parser.add_argument('--model-ref')
    parser.add_argument('--offline-report', type=Path)
    parser.add_argument('--live-report', type=Path)
    parser.add_argument('--complex-report', type=Path)
    parser.add_argument('--deadline')
    parser.add_argument('--browser')
    parser.add_argument('--execute', action='store_true')
    args = parser.parse_args()
    args.out.mkdir(parents=True, exist_ok=True)
    root = args.out/'input'
    probe = extract_bundle(args.bundle, args.bundle_sha256, root)
    if not args.execute:
        print(json.dumps({'preflight_only': True, 'rows': probe['rows_per_condition'], 'cases': len(probe['cases']),
                          'model_calls': 0, 'gpu_calls': 0, 'code_manifest_verified': True}))
        return
    if any(getattr(args, key) is None for key in ('gate', 'model_ref', 'offline_report', 'live_report', 'complex_report', 'deadline')):
        raise ValueError('V4_EXECUTION_PREREQUISITES_REQUIRED')
    args.reports = {'offline': args.offline_report, 'live': args.live_report, 'complex': args.complex_report}
    _, proof = check_ready(args.gate, args.reports, args.model_ref)
    result = execute_comparison(args, root, probe, proof)
    print(json.dumps(result, ensure_ascii=False))
    if not result['complete']:
        raise SystemExit(2)


if __name__ == '__main__':
    main()

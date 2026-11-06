"""동일 개발 평가를 GPU 서버의 loopback에서 순차 실행한다. 학습/모델 변경은 하지 않는다."""

import argparse
import hashlib
import importlib.util
import io
import json
import shutil
import sys
import time
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

KST = timezone(timedelta(hours=9))
COHORTS = ('navigation', 'forms', 'complex')


def read(path):
    return json.loads(Path(path).read_text(encoding='utf-8'))


def rows(path):
    return [json.loads(line) for line in Path(path).read_text(encoding='utf-8').splitlines()]


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')


def append(path, value):
    with path.open('a', encoding='utf-8') as stream:
        stream.write(json.dumps(value, ensure_ascii=False)+'\n')
        stream.flush()


def prepare(plan_path, checksum, out):
    if out.exists() or out.with_suffix('.zip').exists() or sha(plan_path) != checksum:
        raise ValueError('PRESERVE_OUTPUT_OR_PLAN_CHANGED')
    plan = read(plan_path)
    for path, expected in plan['proof'].items():
        if sha(path) != expected:
            raise ValueError('ORIGINAL_PROOF_CHANGED')
    for key, candidate in plan['candidates'].items():
        for filename, expected in candidate['files'].items():
            if sha(plan_path.parent/key/filename) != expected:
                raise ValueError('PREPARED_INPUT_CHANGED')
    out.mkdir(parents=True)
    code = Path(plan['code_root'])
    for path, expected in plan['proof'].items():
        source = Path(path)
        if source.is_relative_to(code):
            target = out/'code'/source.relative_to(code)
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(source, target)
    for cohort in COHORTS:
        target = out/'data'/cohort/'v4.jsonl'
        target.parent.mkdir(parents=True)
        shutil.copyfile(Path(plan['pack'])/cohort/'v4.jsonl', target)
    target = out/'data/materials/dev.jsonl'
    target.parent.mkdir()
    shutil.copyfile(Path(plan['pack'])/'materials/dev.jsonl', target)
    for key, candidate in plan['candidates'].items():
        directory = out/'prepared'/key
        directory.mkdir(parents=True)
        for filename in candidate['files']:
            shutil.copyfile(plan_path.parent/key/filename, directory/filename)
    shutil.copyfile(plan['metric_code'], out/'metrics.py')
    shutil.copyfile(__file__, out/'runner.py')
    manifest = {'schema': 'balanced-dev-remote.v1', 'local_plan_sha256': checksum,
                'pack_sha256': plan['pack_sha256'], 'candidates': plan['candidates'],
                'original_proof': plan['proof'], 'test_read': False, 'training': False,
                'files': {p.relative_to(out).as_posix(): sha(p) for p in sorted(out.rglob('*')) if p.is_file()}}
    save(out/'manifest.json', manifest)
    with zipfile.ZipFile(out.with_suffix('.zip'), 'x', compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(out.rglob('*')):
            if path.is_file():
                archive.write(path, path.relative_to(out).as_posix())
    return {'zip': str(out.with_suffix('.zip')), 'sha256': sha(out.with_suffix('.zip')),
            'size': out.with_suffix('.zip').stat().st_size, 'files': len(manifest['files']),
            'new_calls': sum(c['pending'] for c in plan['candidates'].values())}


def verify(root):
    manifest = read(root/'manifest.json')
    if manifest.get('schema') != 'balanced-dev-remote.v1' or manifest.get('test_read') is not False:
        raise ValueError('REMOTE_MANIFEST_INVALID')
    for name, expected in manifest['files'].items():
        relative = Path(name)
        if relative.is_absolute() or '..' in relative.parts or sha(root/relative) != expected:
            raise ValueError('REMOTE_INPUT_OR_CODE_CHANGED')
    return manifest


def check_gate(path, manifest):
    gate = read(path)
    if (gate.get('schema') != 'balanced-dev-remote-ready.v1' or gate.get('ready') is not True
            or gate.get('verified_date') != datetime.now(KST).date().isoformat()):
        raise ValueError('REMOTE_MODELS_NOT_READY')
    for key, candidate in manifest['candidates'].items():
        value = gate['candidates'][key]
        url = urlsplit(value['endpoint'])
        if (value['identity'] != candidate['identity'] or not value.get('model_root')
                or url.scheme != 'http' or url.hostname != '127.0.0.1' or url.path != '/v1'
                or url.username or url.password or url.query or url.fragment):
            raise ValueError('REMOTE_MODEL_SCOPE_CHANGED')
    return gate


class StopRun(BaseException):
    """응답 수신 여부가 불명확하면 다음 행이나 동일 행으로 재시도하지 않는다."""


def execute(root, gate_path, output):
    if output.exists():
        raise ValueError('PRESERVE_EXISTING_REMOTE_OUTPUT')
    manifest = verify(root)
    gate = check_gate(gate_path, manifest)
    sys.path.insert(0, str(root/'code'))
    from modeling.form_agent.web_action_evaluate import infer
    from modeling.form_agent.web_actions import validate_action
    spec = importlib.util.spec_from_file_location('modeling.form_agent.dev_matrix_metrics', root/'metrics.py')
    metrics = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(metrics)
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    # 사전 확인은 생성 요청이 아니다. 별칭과 실제 checkpoint 경로를 모두 비교한다.
    for value in gate['candidates'].values():
        with opener.open(value['endpoint']+'/models', timeout=10) as response:
            models = json.load(response)['data']
        if not any(m.get('id') == value['identity']['served_name'] and m.get('root') == value['model_root'] for m in models):
            raise ValueError('REMOTE_ACTUAL_MODEL_CHANGED')
    output.mkdir(parents=True)
    save(output/'identity.json', {'gate': gate, 'manifest_sha256': sha(root/'manifest.json')})
    active = None
    original_open = urllib.request.urlopen

    def guarded(request, timeout=90):
        if datetime.now(KST).hour >= 18 or check_gate(gate_path, manifest) != gate:
            raise StopRun('DEADLINE_OR_GATE_CHANGED')
        target = gate['candidates'][active]
        if (request.full_url != target['endpoint']+'/chat/completions'
                or json.loads(request.data)['model'] != target['identity']['served_name']):
            raise StopRun('ROLE_ENDPOINT_CHANGED')
        start = time.perf_counter()
        record = {'candidate': active, 'model_ref': target['identity']['model_ref'], 'endpoint': target['endpoint'],
                  'request_sha256': hashlib.sha256(request.data).hexdigest(), 'started_at': time.time()}
        try:
            with opener.open(request, timeout=min(timeout, 90)) as response:
                body = response.read()
            record['status'] = 'response_read'
        except OSError as error:
            record['status'] = 'transport_incomplete'
            raise StopRun('TRANSPORT_INCOMPLETE_NO_REPEAT') from error
        finally:
            record['server_host_http_seconds'] = time.perf_counter()-start
            append(output/'requests.jsonl', record)
        return io.BytesIO(body)

    urllib.request.urlopen = guarded
    summaries = {}
    try:
        for key in ('old', 'new'):
            candidate = manifest['candidates'][key]
            active = key
            directory = output/key
            directory.mkdir()
            backend = gate['candidates'][key]
            combined = rows(root/'prepared'/key/'reused-actions.jsonl')
            for index, row in enumerate(rows(root/'prepared'/key/'pending.jsonl')):
                record = {'id': row['id'], 'gold': row['gold'], 'cohort': row['cohort'], 'input_sha256': row['input_sha256']}
                start = time.perf_counter()
                try:
                    raw, usage = infer(backend['endpoint'], backend['identity']['served_name'], row['messages'])
                    record.update(raw=raw, usage=usage, predicted=validate_action(json.loads(raw), row['observation']))
                except (ValueError, KeyError, TypeError, IndexError) as error:
                    record['error'] = type(error).__name__
                record['seconds'] = time.perf_counter()-start
                record['exact'] = record.get('predicted') == row['gold'] and not record.get('error')
                combined.append(record)
                append(directory/'new-actions.jsonl', record)
                if (index+1) % 25 == 0:
                    save(output/'progress.json', {'candidate': key, 'completed_new': index+1, 'total_new': candidate['pending']})
            by_id = {r['id']: r for r in combined}
            summary = {'pack_sha256': manifest['pack_sha256'], 'observation_version': 'v4',
                       'model_ref': backend['identity']['model_ref'], 'actions': {}}
            for cohort in COHORTS:
                source = rows(root/'data'/cohort/'v4.jsonl')
                summary['actions'][cohort] = metrics.action_metrics(source, [by_id[r['id']] for r in source])
            summary['materials'] = metrics.material_metrics(rows(root/'data/materials/dev.jsonl'), rows(root/'prepared'/key/'reused-materials.jsonl'))
            summary.update(complete=True, new_model_requests=candidate['pending'], reused_actions=candidate['reused_actions'],
                           reused_materials=candidate['reused_materials'])
            save(directory/'summary.json', summary)
            summaries[key] = summary
        result = metrics.compare(summaries['old'], summaries['new'])
        save(output/'selection.json', result)
        return result
    finally:
        urllib.request.urlopen = original_open


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--plan', type=Path)
    parser.add_argument('--plan-sha256')
    parser.add_argument('--root', type=Path)
    parser.add_argument('--gate', type=Path)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--execute', action='store_true')
    args = parser.parse_args()
    result = (execute(args.root, args.gate, args.out) if args.execute else prepare(args.plan, args.plan_sha256, args.out))
    print(json.dumps(result, ensure_ascii=False))

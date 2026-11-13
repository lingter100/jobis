"""같은 v4 개발 입력의 기존/후속 가중치를 비교한다. 완료47/115는 증명 후 재사용한다."""

import argparse
import hashlib
import importlib.util
import json
import sys
import time
import urllib.request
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


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True).encode()).hexdigest()


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')


def write_rows(path, values):
    path.write_text(''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in values), encoding='utf-8')


def prepare(config, out):
    if out.exists():
        raise ValueError('PRESERVE_EXISTING_MATRIX_RUN')
    pack = Path(config['pack'])
    manifest = read(pack/'manifest.json')
    if manifest.get('schema') != 'balanced-dev-matrix.v1' or manifest.get('test_read') is not False:
        raise ValueError('DEV_MATRIX_PACK_INVALID')
    proof = {str(pack/'manifest.json'): sha(pack/'manifest.json')}
    data = {}
    for name in COHORTS:
        path = pack/name/'v4.jsonl'
        if sha(path) != manifest['cohorts'][name]['data_sha256']['v4']:
            raise ValueError('DEV_MATRIX_INPUT_CHANGED')
        proof[str(path)] = sha(path)
        data[name] = rows(path)
    material_source = pack/'materials/dev.jsonl'
    if sha(material_source) != manifest['materials']['sha256']:
        raise ValueError('DEV_MATRIX_MATERIAL_INPUT_CHANGED')
    proof[str(material_source)] = sha(material_source)
    source = rows(config['prior_action_source'])
    proof[config['prior_action_source']] = sha(config['prior_action_source'])
    by_id = {r['id']: r for name in COHORTS for r in data[name]}
    reused_source = {}
    for row in source:
        prior = by_id.get(row['id'])
        if prior is not None and (prior['messages'] != row['messages'] or prior['gold'] != row['gold']):
            raise ValueError('PRIOR_SAME_ID_DIFFERENT_INPUT')
        if prior is not None:
            reused_source[row['id']] = row
    code_proof = Path(config['code_proof'])
    original_code = read(code_proof)
    proof[str(code_proof)] = sha(code_proof)
    for path, checksum in original_code['code_sha256'].items():
        full = Path(original_code['code_root'])/path
        if sha(full) != checksum:
            raise ValueError('DEV_MATRIX_FROZEN_CODE_CHANGED')
        proof[str(full)] = checksum
    prepared = {}
    for name, candidate in config['candidates'].items():
        identity = candidate['identity']
        model_ref = identity['model_ref']
        materials = Path(candidate['materials'])
        for filename in ('manifest.json', 'report.json', 'predictions.jsonl'):
            proof[str(materials/filename)] = sha(materials/filename)
        mr, mp = read(materials/'report.json'), read(materials/'manifest.json')
        if (mr['model_ref'] != model_ref or mp['model_ref'] != model_ref or mr['cases'] != 115
                or mp['data_sha256'] != sha(material_source) or mr['model_calls'] != 115):
            raise ValueError('PRIOR_MATERIAL_RUN_CHANGED')
        reused = {}
        if candidate['action_kind'] == 'numbered':
            root = Path(candidate['actions'])
            for index, row in enumerate(source):
                path = root/f'v4-step-{index:03}.json'
                proof[str(path)] = sha(path)
                record = read(path)
                if (record.get('status') != 'completed' or record['input_sha256'] != digest(row['messages'])
                        or record['identity_sha256'] != digest(identity)):
                    raise ValueError('PRIOR_NUMBERED_ACTION_PROOF_CHANGED')
                if row['id'] in reused_source:
                    reused[row['id']] = {**record, 'id': row['id'], 'gold': row['gold']}
        else:
            root = Path(candidate['actions'])
            for filename in ('report.json', 'results.jsonl'):
                proof[str(root/filename)] = sha(root/filename)
            ar = read(root/'report.json')
            if (ar['model_ref'] != model_ref or ar['source_sha256'] != sha(config['prior_action_source'])
                    or ar['rows'] != len(source) or ar['temperature'] != 0 or ar['max_tokens'] != 96):
                raise ValueError('PRIOR_ACTION_RUN_CHANGED')
            previous = rows(root/'results.jsonl')
            if len(previous) != len(source) or {r['id'] for r in previous} != {r['id'] for r in source}:
                raise ValueError('PRIOR_ACTION_ROWS_CHANGED')
            for row in previous:
                if row['id'] in reused_source:
                    if row['gold'] != reused_source[row['id']]['gold']:
                        raise ValueError('PRIOR_ACTION_GOLD_CHANGED')
                    reused[row['id']] = row
        prepared[name] = {'identity': identity, 'reused': reused, 'material_predictions': rows(materials/'predictions.jsonl')}
    out.mkdir(parents=True)
    candidate_plan = {}
    for name, values in prepared.items():
        directory = out/name
        directory.mkdir()
        write_rows(directory/'reused-actions.jsonl', values['reused'].values())
        write_rows(directory/'reused-materials.jsonl', values['material_predictions'])
        pending = [{**row, 'cohort': cohort} for cohort in COHORTS for row in data[cohort]
                   if row['id'] not in values['reused']]
        write_rows(directory/'pending.jsonl', pending)
        candidate_plan[name] = {'identity': values['identity'], 'pending': len(pending),
            'reused_actions': len(values['reused']), 'reused_materials': len(values['material_predictions']),
            'files': {filename: sha(directory/filename) for filename in ('pending.jsonl', 'reused-actions.jsonl', 'reused-materials.jsonl')}}
    helper = Path(__file__).with_name('web_action_dev_matrix.py')
    proof[str(helper)] = sha(helper)
    plan = {'schema': 'balanced-dev-run-plan.v1', 'pack': str(pack), 'pack_sha256': sha(pack/'manifest.json'),
            'code_root': original_code['code_root'], 'metric_code': str(helper), 'proof': proof,
            'candidates': candidate_plan, 'observation_version': 'v4', 'new_model_requests': 0,
            'test_read': False, 'training': False, 'product_accepted': False}
    save(out/'plan.json', plan)
    return plan


def verify_gate(path, plan):
    gate = read(path)
    if (gate.get('schema') != 'balanced-dev-ready.v1' or gate.get('ready') is not True
            or gate.get('verified_date') != datetime.now(KST).date().isoformat()):
        raise ValueError('DEV_MATRIX_MODELS_NOT_READY')
    for key, candidate in plan['candidates'].items():
        configured = gate['candidates'][key]
        url = urlsplit(configured['endpoint'])
        if (configured['identity'] != candidate['identity'] or url.scheme != 'http'
                or url.hostname not in {'localhost', '127.0.0.1'} or url.path != '/v1'
                or url.query or url.fragment or url.username or url.password):
            raise ValueError('DEV_MATRIX_MODEL_IDENTITY_CHANGED')
    return gate


class StopRun(BaseException):
    pass


def execute(plan_path, checksum, gate_path, output):
    if output.exists() or sha(plan_path) != checksum:
        raise ValueError('DEV_MATRIX_OUTPUT_OR_PLAN_CHANGED')
    plan = read(plan_path)
    for path, value in plan['proof'].items():
        if sha(path) != value:
            raise ValueError('DEV_MATRIX_INPUT_OR_CODE_CHANGED')
    gate = verify_gate(gate_path, plan)
    for key, candidate in plan['candidates'].items():
        for filename, value in candidate['files'].items():
            if sha(plan_path.parent/key/filename) != value:
                raise ValueError('DEV_MATRIX_REUSE_PROOF_CHANGED')
    sys.path.insert(0, plan['code_root'])
    from modeling.form_agent import web_action_evaluate
    from modeling.form_agent.web_actions import validate_action
    spec = importlib.util.spec_from_file_location('modeling.form_agent.dev_matrix_metrics', plan['metric_code'])
    metrics = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(metrics)
    output.mkdir(parents=True)
    save(output/'identity.json', {'gate': gate, 'plan_sha256': checksum, 'helper_sha256': sha(__file__)})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    original_open = urllib.request.urlopen
    active = None

    def guarded(request, timeout=90):
        if verify_gate(gate_path, plan) != gate:
            raise StopRun('ACTIVE_GATE_CHANGED')
        target = gate['candidates'][active]
        if (request.full_url != target['endpoint']+'/chat/completions'
                or json.loads(request.data)['model'] != target['identity']['served_name']):
            raise StopRun('ROLE_ENDPOINT_CHANGED')
        record = {'candidate': active, 'endpoint': target['endpoint'], 'model_ref': target['identity']['model_ref'],
                  'request_sha256': hashlib.sha256(request.data).hexdigest(), 'started_at': time.time()}
        start = time.perf_counter()
        try:
            with opener.open(request, timeout=min(timeout, 25)) as response:
                body = response.read()
            record['status'] = 'response_read'
        except OSError as error:
            record['status'] = 'transport_incomplete'
            raise StopRun('TRANSPORT_INCOMPLETE_NO_REPEAT') from error
        finally:
            record['client_wall_seconds'] = time.perf_counter()-start
            with (output/'requests.jsonl').open('a', encoding='utf-8') as stream:
                stream.write(json.dumps(record)+'\n')
        import io
        return io.BytesIO(body)

    summaries = {}
    urllib.request.urlopen = guarded
    try:
        for key, candidate in plan['candidates'].items():
            active = key
            directory = output/key
            directory.mkdir()
            backend = gate['candidates'][key]
            combined = rows(plan_path.parent/key/'reused-actions.jsonl')
            for row in rows(plan_path.parent/key/'pending.jsonl'):
                record = {'id': row['id'], 'gold': row['gold'], 'cohort': row['cohort'],
                          'input_sha256': row['input_sha256']}
                start = time.perf_counter()
                try:
                    raw, usage = web_action_evaluate.infer(backend['endpoint'], backend['identity']['served_name'], row['messages'])
                    record.update(predicted=validate_action(json.loads(raw), row['observation']), raw=raw, usage=usage)
                except (ValueError, KeyError, TypeError, IndexError) as error:
                    record['error'] = type(error).__name__
                record['seconds'] = time.perf_counter()-start
                record['exact'] = record.get('predicted') == row['gold'] and not record.get('error')
                combined.append(record)
                with (directory/'new-actions.jsonl').open('a', encoding='utf-8') as stream:
                    stream.write(json.dumps(record, ensure_ascii=False)+'\n')
            by_id = {r['id']: r for r in combined}
            summary = {'pack_sha256': plan['pack_sha256'], 'observation_version': 'v4',
                       'model_ref': backend['identity']['model_ref'], 'actions': {}}
            for cohort in COHORTS:
                source = rows(Path(plan['pack'])/cohort/'v4.jsonl')
                summary['actions'][cohort] = metrics.action_metrics(source, [by_id[r['id']] for r in source])
            summary['materials'] = metrics.material_metrics(rows(Path(plan['pack'])/'materials/dev.jsonl'),
                                                            rows(plan_path.parent/key/'reused-materials.jsonl'))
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
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--config', type=Path)
    p.add_argument('--plan', type=Path)
    p.add_argument('--plan-sha256')
    p.add_argument('--gate', type=Path)
    p.add_argument('--out', type=Path, required=True)
    p.add_argument('--execute', action='store_true')
    a = p.parse_args()
    result = execute(a.plan, a.plan_sha256, a.gate, a.out) if a.execute else prepare(read(a.config), a.out)
    print(json.dumps(result.get('candidates', result), ensure_ascii=False))

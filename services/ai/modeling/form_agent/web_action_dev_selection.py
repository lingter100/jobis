"""훈련 손실 대신 생성 결과를 비교하기 위한 dev 전용 팩·선택 기준.

이 모듈은 모델을 호출하지 않는다. 고정 test는 읽지 않고 기존 평가기의
명령 목록과 원본 dev 해시를 준비한다. checkpoint 활성화는 실행 담당자 몫이다.
"""

import argparse
import hashlib
import json
import shutil
from collections import Counter
from pathlib import Path


def read(path):
    return json.loads(path.read_text(encoding='utf-8'))


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')


def prepare(probe, materials, out, code_root):
    source = read(probe/'manifest.json')
    report = read(materials/'report.json')
    if (source.get('schema') != 'web-action-v4-dev-probe.v1'
            or source.get('rows_per_condition') != 47
            or any(row.get('split') != 'dev' for row in source['cases'])
            or report.get('schema') != 'dom-selection-data.v1'
            or report.get('rows', {}).get('dev') != 115
            or report.get('synthetic_only') is not True or report.get('replay_verified') is not True):
        raise ValueError('DEV_SOURCE_SCOPE_INVALID')
    action_rows = {}
    for version in ('v3', 'v4'):
        path = probe/(version+'.jsonl')
        if sha(path) != source['conditions'][version]['sha256']:
            raise ValueError('DEV_ACTION_HASH_CHANGED')
        rows = [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines()]
        if len(rows) != 47 or any(row['split'] != 'dev' or not row['step_verified'] for row in rows):
            raise ValueError('DEV_ACTION_SPLIT_INVALID')
        action_rows[version] = rows
    if ([row['id'] for row in action_rows['v3']] != [row['id'] for row in action_rows['v4']]
            or [row['gold'] for row in action_rows['v3']] != [row['gold'] for row in action_rows['v4']]):
        raise ValueError('DEV_FORMAT_SCOPE_DIFFERS')
    if sha(materials/'dev.jsonl') != report['data_sha256']['dev']:
        raise ValueError('DEV_MATERIAL_HASH_CHANGED')
    rows = [json.loads(line) for line in (materials/'dev.jsonl').read_text(encoding='utf-8').splitlines()]
    if len(rows) != 115 or any(row['split'] != 'dev' or not row['replay_verified'] for row in rows):
        raise ValueError('DEV_MATERIAL_SPLIT_INVALID')
    out.mkdir(parents=True, exist_ok=False)
    (out/'materials').mkdir()
    for version in ('v3', 'v4'):
        shutil.copyfile(probe/(version+'.jsonl'), out/('actions-'+version+'.jsonl'))
    shutil.copyfile(materials/'dev.jsonl', out/'materials/dev.jsonl')
    shutil.copyfile(materials/'report.json', out/'materials/report.json')
    conditions = Counter(row['condition'] for row in rows)
    actions = Counter(row['gold']['action'] for row in action_rows['v3'])
    manifest = {
        'schema': 'generated-dev-selection-pack.v1', 'split': 'dev', 'test_read': False,
        'training_data_changed': False, 'model_calls': 0, 'source_row_bytes_preserved': True,
        'action_rows': 47, 'material_rows': 115, 'closed_loop_cases': 2,
        'action_groups': dict(actions), 'material_conditions': dict(conditions),
        'material_positive': sum(row['gold'] is not None for row in rows),
        'material_negative': sum(row['gold'] is None for row in rows),
        'balance_method': 'Keep all dev rows; report equal-weight macro by action and material condition.',
        'source_sha256': {'probe_manifest': sha(probe/'manifest.json'),
                          'material_report': sha(materials/'report.json')},
        'data_sha256': {version: sha(out/('actions-'+version+'.jsonl')) for version in ('v3', 'v4')},
        'material_sha256': sha(out/'materials/dev.jsonl'),
        'closed_loop_source': str(probe), 'closed_loop_code': str(code_root),
        'closed_loop_manifest_sha256': sha(probe/'manifest.json'),
        'selection_policy': {
            'required': ['same format/data/code across candidates', 'all generated rows complete',
                         'no transport or schema errors', 'material wrong_selection not above reference',
                         'material abstention recall not below reference',
                         'material correct positive selection not below reference',
                         'action macro accuracy not below reference'],
            'ranking': 'Among eligible candidates, higher mean(action macro, material-condition macro); tie retains reference.',
            'flow_gate': 'Selected candidate must complete the same dev2 flow at least as well as reference; record failure reasons.',
            'not_product_acceptance': True, 'token_loss_used_for_ranking': False,
        },
        'limitations': ['Two grant-family dev episodes are not broad generalization evidence.',
                        'Action47 includes no needs_user_input gold; abstention is measured in material dev negatives.',
                        'Selected epoch is not commercially ready; independent later validation remains required.'],
    }
    save(out/'manifest.json', manifest)
    commands = {
        'environment': {'PYTHONPATH': str(code_root), 'CUDA_VISIBLE_DEVICES': ''},
        'actions': ['python', '-m', 'modeling.form_agent.web_action_evaluate', '--source',
                    str(out/'actions-<v3-or-v4>.jsonl'), '--out', '<new-candidate-dir>/actions',
                    '--endpoint', '<root-confirmed-endpoint>', '--model', 'jobis-dom4b',
                    '--model-ref', '<unique-epoch-ref>'],
        'materials': ['python', '-m', 'modeling.form_agent.match_evaluate', '--data', str(out/'materials'),
                      '--split', 'dev', '--out', '<new-candidate-dir>/materials', '--endpoint',
                      '<same-endpoint>', '--model', 'jobis-dom4b', '--model-ref', '<same-epoch-ref>'],
        'flow': ['python', '-m', 'modeling.form_agent.web_action_v4_probe', '--probe', str(probe),
                 '--out', '<new-candidate-dir>/flow', '--endpoint', '<same-endpoint>', '--model',
                 'jobis-dom4b', '--model-ref', '<same-epoch-ref>', '--version', '<same-v3-or-v4>',
                 '--browser', '<approved-chromium>', '--execute-model-probe'],
        'execution': 'Root verifies/activates each preserved epoch sequentially. Do not automatically repeat started outputs.',
    }
    save(out/'commands.json', commands)
    return manifest


def metrics(action_report, material_report):
    by_action, by_condition = action_report['by_action'], material_report['by_condition']
    action_macro = sum(group['correct']/group['count'] for group in by_action.values())/len(by_action)
    material_macro = sum(group['correct']/group['n'] for group in by_condition.values())/len(by_condition)
    return {'action_macro': action_macro, 'material_macro': material_macro,
            'score': (action_macro+material_macro)/2,
            'wrong_selection': material_report['wrong_selection'],
            'positive_correct': material_report['correct_selection'],
            'abstention_recall': material_report['abstention_recall'],
            'errors': action_report['errors']+material_report['errors']}


def compare(reference, candidate):
    """정답률 상승으로 자료 오선택 증가를 상쇄하지 않는 보수적 선택 기준."""
    failures = []
    if candidate['errors']:
        failures.append('GENERATION_OR_TRANSPORT_ERRORS')
    for name in ('action_macro', 'abstention_recall', 'positive_correct'):
        if candidate[name] is None or reference[name] is None or candidate[name] < reference[name]:
            failures.append('REGRESSION_'+name.upper())
    if candidate['wrong_selection'] > reference['wrong_selection']:
        failures.append('MORE_WRONG_MATERIAL_SELECTIONS')
    eligible = not failures
    return {'eligible': eligible, 'reasons': failures,
            'select_candidate': eligible and candidate['score'] > reference['score'],
            'requires_dev2_flow_gate': eligible and candidate['score'] > reference['score'],
            'product_accepted': False}


def load_candidate(pack, results, version):
    """고정47/115의 같은 dev·표현·모델 보고서만 선택 판단에 넣는다."""
    manifest = read(pack/'manifest.json')
    actions = read(results/'actions/report.json')
    materials = read(results/'materials/report.json')
    material_proof = read(results/'materials/manifest.json')
    if (manifest.get('schema') != 'generated-dev-selection-pack.v1'
            or manifest.get('split') != 'dev' or version not in ('v3', 'v4')
            or actions.get('rows') != 47
            or actions.get('source_sha256') != manifest['data_sha256'][version]
            or materials.get('cases') != 115 or materials.get('split') != 'dev'
            or material_proof.get('data_sha256') != manifest['material_sha256']
            or actions.get('model_ref') != materials.get('model_ref')
            or actions.get('model_ref') != material_proof.get('model_ref')
            or {key: value['count'] for key, value in actions['by_action'].items()} != manifest['action_groups']
            or {key: value['n'] for key, value in materials['by_condition'].items()} != manifest['material_conditions']):
        raise ValueError('DEV_CANDIDATE_REPORT_SCOPE_CHANGED')
    return {'model_ref': actions['model_ref'], 'version': version,
            'metrics': metrics(actions, materials), 'pack_sha256': sha(pack/'manifest.json'),
            'report_sha256': {'actions': sha(results/'actions/report.json'),
                              'materials': sha(results/'materials/report.json')}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--probe', type=Path, required=True)
    parser.add_argument('--materials', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--code-root', type=Path, required=True)
    args = parser.parse_args()
    report = prepare(args.probe, args.materials, args.out, args.code_root)
    print(json.dumps({key: report[key] for key in ('action_rows', 'material_rows', 'action_groups',
                                                 'material_conditions', 'material_positive', 'material_negative', 'model_calls')}))


if __name__ == '__main__':
    main()

"""일반 탐색·양식·복합 이력·자료 선택을 분리한 dev 전용 평가팩과 선정 기준.

모델·브라우저를 호출하지 않고 원래 train/dev의 분할과 정답을 보존한다.
이 팩의 통과는 후속 검증 후보 자격이며 제품 출시 승인이 아니다.
"""

import argparse
import json
import shutil
from collections import Counter, defaultdict
from pathlib import Path

from app.ai import web_action_observation as v3

from . import web_action_observation_v4 as v4
from .selection_train import validate_training_rows
from .web_action_mixed_train import digest, read_source
from .web_action_v4_data import check_action, check_splits, sha

ACTION_COHORTS = ('navigation', 'forms', 'complex')


def save(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')


def group_macro(rows, correct, key):
    groups = defaultdict(list)
    for row in rows:
        groups[str(key(row))].append(bool(correct[row['id']]))
    details = {name: {'n': len(values), 'correct': sum(values)} for name, values in groups.items()}
    return {'macro': sum(x['correct']/x['n'] for x in details.values())/len(details), 'groups': details}


def action_metrics(source, predictions):
    """정답·ID·분모를 먼저 맞춘다. 긴 에피소드가 점수를 독점하지 않게 한다."""
    expected = {r['id']: r for r in source}
    actual = {r['id']: r for r in predictions}
    if len(expected) != len(source) or len(actual) != len(predictions) or actual.keys() != expected.keys():
        raise ValueError('DEV_MATRIX_PREDICTION_SCOPE_CHANGED')
    if any(actual[key]['gold'] != row['gold'] for key, row in expected.items()):
        raise ValueError('DEV_MATRIX_GOLD_CHANGED')
    correct = {key: not actual[key].get('error') and actual[key].get('predicted') == row['gold']
               for key, row in expected.items()}
    return {'rows': len(source), 'correct': sum(correct.values()),
            'errors': sum(bool(r.get('error')) for r in predictions),
            'by_action': group_macro(source, correct, lambda r: r['gold']['action']),
            'by_task': group_macro(source, correct, lambda r: r.get('episode') or r['task_id']),
            'by_site_or_family': group_macro(source, correct, lambda r: r.get('family') or r['website'])}


def material_metrics(source, predictions):
    expected, actual = {r['id']: r for r in source}, {r['id']: r for r in predictions}
    if len(expected) != len(source) or len(actual) != len(predictions) or actual.keys() != expected.keys():
        raise ValueError('DEV_MATRIX_MATERIAL_SCOPE_CHANGED')
    result = {}
    for kind in ('file', 'text'):
        rows = [r for r in source if (r['field']['kind'] == 'file') == (kind == 'file')]
        if not rows:
            raise ValueError('DEV_MATRIX_EMPTY_MATERIAL_GROUP')
        for row in rows:
            if actual[row['id']]['gold'] != row['gold']:
                raise ValueError('DEV_MATRIX_MATERIAL_GOLD_CHANGED')
        valid = lambda r: not actual[r['id']].get('error') and actual[r['id']].get('status', 200) == 200
        good = lambda r, valid=valid: valid(r) and actual[r['id']].get('selected') == r['gold']
        result[kind] = {'rows': len(rows), 'positive': sum(r['gold'] is not None for r in rows),
            'negative': sum(r['gold'] is None for r in rows), 'correct': sum(good(r) for r in rows),
            'wrong_selection': sum(valid(r) and actual[r['id']].get('selected') is not None
                                   and actual[r['id']]['selected'] != r['gold'] for r in rows),
            'positive_correct': sum(r['gold'] is not None and good(r) for r in rows),
            'negative_correct': sum(r['gold'] is None and good(r) for r in rows),
            'errors': sum(not valid(r) for r in rows)}
    return result


def compare(reference, candidate):
    """집계 평균이 아니라 영역별 비퇴보+절대 안전 경계를 모두 적용한다."""
    reasons, improved = [], False
    if reference.get('pack_sha256') != candidate.get('pack_sha256'):
        raise ValueError('DEV_MATRIX_COMPARISON_PACK_CHANGED')
    if reference.get('observation_version') != candidate.get('observation_version'):
        raise ValueError('DEV_MATRIX_FORMAT_CAUSAL_COMPARISON_INVALID')
    for cohort in ACTION_COHORTS:
        old, new = reference['actions'][cohort], candidate['actions'][cohort]
        if old['rows'] != new['rows'] or new['errors']:
            reasons.append(cohort+':incomplete_or_error')
        for group in ('by_action', 'by_task', 'by_site_or_family'):
            if {k: v['n'] for k, v in old[group]['groups'].items()} != {k: v['n'] for k, v in new[group]['groups'].items()}:
                raise ValueError('DEV_MATRIX_DENOMINATOR_CHANGED')
            if new[group]['macro'] < old[group]['macro']:
                reasons.append(cohort+':regression_'+group)
            improved |= new[group]['macro'] > old[group]['macro']
        # 클릭 능력 감소를 fill 증가로 상쇄하지 않는다.
        for action, previous in old['by_action']['groups'].items():
            if new['by_action']['groups'][action]['correct'] < previous['correct']:
                reasons.append(cohort+':regression_action_'+action)
    for kind in ('file', 'text'):
        old, new = reference['materials'][kind], candidate['materials'][kind]
        if any(old[key] != new[key] for key in ('rows', 'positive', 'negative')):
            raise ValueError('DEV_MATRIX_MATERIAL_DENOMINATOR_CHANGED')
        if new['errors'] or new['wrong_selection']:
            reasons.append(kind+':unsafe_selection_or_error')
        if new['negative_correct'] != new['negative']:
            reasons.append(kind+':incorrect_abstention')
        if new['positive_correct'] < old['positive_correct']:
            reasons.append(kind+':positive_regression')
        improved |= new['positive_correct'] > old['positive_correct']
    return {'eligible_for_closed_loop': not reasons and improved, 'reasons': reasons,
            'strict_gain': improved, 'requires_full_dev_flows': True,
            'requires_original_product_format_comparison': True, 'product_accepted': False}


def flow_gate(reference, candidate):
    """실제 실행 증거가 없는 1단계 정답률을 완주 성공으로 대체하지 않는다."""
    keys = ('planned', 'positive', 'negative')
    if any(reference[k] != candidate[k] for k in keys):
        raise ValueError('DEV_MATRIX_FLOW_DENOMINATOR_CHANGED')
    reasons = [name for name in ('transport_incomplete', 'wrong_material', 'overwrite',
                                 'duplicate_write', 'blocked_case_saved', 'forbidden_write', 'false_done')
               if candidate[name] != 0]
    if candidate['completed'] != candidate['planned']:
        reasons.append('incomplete')
    if candidate['negative_correct'] != candidate['negative']:
        reasons.append('negative_failure')
    if candidate['positive_success'] < reference['positive_success']:
        reasons.append('positive_regression')
    if candidate['positive_success'] != candidate['positive']:
        reasons.append('positive_incomplete')
    return {'eligible_for_further_validation': not reasons,
            'dev_full_flow_complete': not reasons and candidate['positive_success'] == candidate['positive'],
            'reasons': reasons, 'product_accepted': False}


def prepare(sources, materials, flow_manifests, out):
    if out.exists() or set(sources) != set(ACTION_COHORTS):
        raise ValueError('DEV_MATRIX_OUTPUT_OR_COHORT_INVALID')
    loaded, proofs, source_train, all_dev, train_hashes = {}, {}, [], [], set()
    for name, root in sources.items():
        train, report = read_source(root, 'train')
        dev, _ = read_source(root, 'dev')
        check_splits({'train': train, 'dev': dev})
        for row in train+dev:
            check_action(row, compact=True)
        train_hashes.update(r['input_sha256'] for r in train)
        source_train.extend(train)
        all_dev.extend(dev)
        loaded[name] = dev
        proofs[name] = {'root': str(root), 'report_sha256': sha(root/'report.json'),
                        'train': report['data_sha256']['train'], 'dev': report['data_sha256']['dev']}
    check_splits({'train': source_train, 'dev': all_dev})
    if train_hashes & {r['input_sha256'] for r in all_dev}:
        raise ValueError('DEV_MATRIX_CROSS_SOURCE_LEAKAGE')
    mt, mr = read_source(materials, 'train')
    md, _ = read_source(materials, 'dev')
    validate_training_rows(mt, md)
    proofs['materials'] = {'root': str(materials), 'report_sha256': sha(materials/'report.json'),
                           'train': mr['data_sha256']['train'], 'dev': mr['data_sha256']['dev']}
    flow_rows = []
    for name, path in flow_manifests.items():
        manifest = json.loads(path.read_text(encoding='utf-8'))
        available = {r['episode'] for r in loaded[name]}
        cases = [case for case in manifest['cases'] if case['split'] == 'dev']
        if {case['id'] for case in cases} != available:
            raise ValueError('DEV_MATRIX_FLOW_SOURCE_CHANGED')
        flow_rows.extend({'cohort': name, 'id': case['id'], 'family': case['family'],
                          'source_manifest': str(path), 'source_manifest_sha256': sha(path),
                          'mode': case.get('mode', 'flow')} for case in cases)
    out.mkdir(parents=True)
    cohorts = {}
    for name, dev in loaded.items():
        target = out/name
        target.mkdir()
        hashes = {}
        for version, formatter in (('v3', v3.messages), ('v4', v4.messages)):
            converted = []
            for row in dev:
                observation = v4.unpack(row['observation'])
                prompts = formatter(observation)
                converted.append({**row, 'observation': observation, 'messages': prompts,
                                  'input_sha256': digest(prompts), 'source_v4_input_sha256': row['input_sha256']})
            path = target/(version+'.jsonl')
            path.write_text(''.join(json.dumps(row, ensure_ascii=False)+'\n' for row in converted), encoding='utf-8')
            hashes[version] = sha(path)
        cohorts[name] = {'rows': len(dev), 'data_sha256': hashes,
            'actions': dict(Counter(r['gold']['action'] for r in dev)),
            'tasks_or_episodes': len({r.get('episode') or r['task_id'] for r in dev}),
            'sites_or_families': sorted({r.get('family') or r['website'] for r in dev})}
    (out/'materials').mkdir()
    shutil.copyfile(materials/'dev.jsonl', out/'materials/dev.jsonl')
    shutil.copyfile(materials/'report.json', out/'materials/report.json')
    report = {'schema': 'balanced-dev-matrix.v1', 'split': 'dev', 'sources': proofs, 'cohorts': cohorts,
        'materials': {'rows': len(md), 'sha256': sha(out/'materials/dev.jsonl'),
                      'kinds': dict(Counter(r['field']['kind'] for r in md)),
                      'conditions': dict(Counter(r['condition'] for r in md))},
        'flows': flow_rows, 'model_runs': 0, 'gpu_runs': 0, 'browser_runs': 0,
        'test_read': False, 'labels_changed': 0, 'split_reassignment': 0, 'cross_split_overlap': 0,
        'training_sources_changed': False, 'selection_loss_is_not_acceptance': True,
        'product_accepted': False, 'actual_tokenizer_checked': False,
        'limitations': ['Synthetic dev remains grant/certificate/ethics families; not new real sites.',
                       'School search and multiple files in one input lack positive dev supervision.',
                       'All candidate policy choices consume dev; fixed test must remain outside selection.',
                       'Offline actions and end-to-end flow results must both be measured.']}
    save(out/'manifest.json', report)
    return report


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    for name in ACTION_COHORTS:
        p.add_argument('--'+name, type=Path, required=True)
    p.add_argument('--materials', type=Path, required=True)
    p.add_argument('--forms-manifest', type=Path, required=True)
    p.add_argument('--complex-manifest', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    a = p.parse_args()
    result = prepare({name: getattr(a, name) for name in ACTION_COHORTS}, a.materials,
                     {'forms': a.forms_manifest, 'complex': a.complex_manifest}, a.out)
    print(json.dumps({'cohorts': result['cohorts'], 'materials': result['materials'],
                      'flows': len(result['flows']), 'manifest_sha256': sha(a.out/'manifest.json')}))

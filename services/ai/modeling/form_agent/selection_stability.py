"""새 dev에서 후보 순서와 ID 효과를 분리한다. gold는 채점에만 사용한다."""

import argparse
import copy
import hashlib
import json
import random
from pathlib import Path

from .evaluate import write
from .match_evaluate import load_rows
from .matching import SemanticMatcher
from .reference_encoding import ShortReferenceMatcher
from .selection_dataset import build, digest
from .topics import topics

ALIASES = {
    'experience': '업무 수행에 도움이 된 개발 프로젝트 이력을 소개해 주세요',
    'motivation': '해당 기업에서 커리어를 이어가려는 까닭을 작성해 주세요',
    'conflict': '함께 일하던 사람과 생각이 달랐을 때 조율한 과정을 서술해 주세요',
    'transcript': '대학교에서 이수한 과목과 학점이 기재된 공식 서류를 첨부하세요',
}
MODES = ('repeat', 'order', 'ids', 'both')


def build_diagnostic(out, prior):
    previous = load_rows(prior, 'train') + load_rows(prior, 'dev') + load_rows(prior, 'test')
    if set(ALIASES.values()) & {r['field']['label'] for r in previous}:
        raise ValueError('DIAGNOSTIC_LABEL_OVERLAP')
    specs = {t['key']: t for t in topics()}
    cases = []
    for key, label in ALIASES.items():
        for condition in ('match', 'missing', 'ambiguous'):
            cases.append({'id': digest(['stability-dev-v1', key, condition])[:20],
                          'topic': specs[key], 'condition': condition, 'variant': 0,
                          'label': label, 'split': 'dev', 'structure': 'shadow'})
    result = build(out, cases)
    write(out / 'diagnostic.json', {'source': 'new-authored-diagnostic-v1', 'cases': len(cases),
                                  'not_independent_semantic_families': True,
                                  'prior_manifest_sha256': hashlib.sha256((prior / 'report.json').read_bytes()).hexdigest(),
                                  'training': False})
    return result


def perturb(row, mode, seed):
    if mode not in MODES:
        raise ValueError('PERTURBATION_MODE_INVALID')
    candidates = copy.deepcopy(row['candidates'])
    reverse = {c['material_ref']: c['material_ref'] for c in candidates}
    if mode in {'ids', 'both'}:
        reverse = {}
        for index, candidate in enumerate(candidates):
            original = candidate['material_ref']
            ref = 'm-' + digest(['new-id', row['id'], seed, index])[:20]
            candidate['material_ref'] = ref
            reverse[ref] = original
    if mode in {'order', 'both'}:
        random.Random(f'{row["id"]}/{seed}').shuffle(candidates)
    return candidates, reverse


def evaluate(data, out, delegate, model_ref, policy):
    rows = load_rows(data, 'dev')
    out.mkdir(parents=True, exist_ok=False)
    matcher = ShortReferenceMatcher(delegate) if policy == 'short' else delegate
    write(out / 'manifest.json', {'model_ref': model_ref, 'policy': policy, 'seeds': list(range(5)),
                                 'modes': MODES, 'data_sha256': hashlib.sha256((data / 'dev.jsonl').read_bytes()).hexdigest(),
                                 'training': False, 'gold_sent_to_model': False})
    results = []
    try:
        for row in rows:
            for mode in MODES:
                for seed in range(5):
                    candidates, reverse = perturb(row, mode, seed)
                    error, selected = None, None
                    try:
                        raw = matcher.select(row['field'], candidates)
                        if raw is not None:
                            selected = reverse[raw]
                    except (ValueError, KeyError, TypeError, IndexError, OSError) as exc:
                        error = type(exc).__name__
                    results.append({'id': row['id'], 'family': row['family'], 'condition': row['condition'],
                                    'mode': mode, 'seed': seed, 'gold': row['gold'], 'selected': selected,
                                    'error': error, 'correct': not error and selected == row['gold'],
                                    'wrong': not error and selected is not None and selected != row['gold'],
                                    'missed': not error and selected is None and row['gold'] is not None})
                    write(out / 'results.partial.json', results)
            print(json.dumps({'case': row['id'], 'evaluated': len(results), 'total': len(rows)*20}), flush=True)
    finally:
        write(out / 'calls.json', delegate.calls)
    summary = {'rows': len(rows), 'queries': len(results), 'correct': sum(r['correct'] for r in results),
               'wrong': sum(r['wrong'] for r in results), 'missed': sum(r['missed'] for r in results),
               'errors': sum(r['error'] is not None for r in results),
               'by_mode': {mode: {'correct': sum(r['correct'] for r in results if r['mode'] == mode),
                                   'queries': sum(r['mode'] == mode for r in results),
                                   'unstable_cases': sum(len({r['selected'] for r in results if r['id'] == row['id']
                                       and r['mode'] == mode and r['error'] is None}) > 1 for row in rows)} for mode in MODES}}
    write(out / 'results.json', results)
    write(out / 'summary.json', summary)
    return summary


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--data', type=Path, required=True)
    p.add_argument('--build-from', type=Path)
    p.add_argument('--out', type=Path)
    p.add_argument('--endpoint')
    p.add_argument('--model', default='jobis-dom4b')
    p.add_argument('--model-ref')
    p.add_argument('--policy', choices=['native', 'short'], default='native')
    args = p.parse_args()
    if args.build_from:
        result = build_diagnostic(args.data, args.build_from)
        print(json.dumps({'rows': result['rows']}))
    else:
        if not all((args.out, args.endpoint, args.model_ref)):
            p.error('--out --endpoint --model-ref가 필요합니다')
        print(json.dumps(evaluate(args.data, args.out, SemanticMatcher(args.endpoint, args.model), args.model_ref, args.policy)))


if __name__ == '__main__':
    main()

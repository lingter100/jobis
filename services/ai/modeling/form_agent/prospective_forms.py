"""추가 학습 전에 새 문구·후보와 복합 양식을 동결한다. 기존 데이터는 수정하지 않는다."""

import argparse
import hashlib
import html
import json
import random
import re
from pathlib import Path

from .heldout_forms import VERSION, digest, load, prepare, render
from .match_evaluate import load_rows
from .materials import Material
from .scope import metadata_hash

LABELS = {
    'name': '이번 원서를 접수하는 사람의 실명을 기재해 주세요',
    'portfolio': '본인이 제작한 프로젝트 산출물을 모은 포트폴리오 자료를 올려 주세요',
    'essay': (
        ('여러 사람과 역할을 나눠 함께 결과를 만든 과정을 적어 주세요.',
         '동료와 공동 목표를 이루는 동안 본인이 기여한 일을 알려 주세요.'),
        ('예상한 성과를 얻지 못한 뒤 원인을 돌아보고 재도전한 과정을 써 주세요.',
         '잘되지 않았던 시도에서 교훈을 얻어 결과를 개선한 일을 소개해 주세요.')),
    'reflection': (
        ('편의를 포기하면서도 정해진 규칙과 정직함을 지킨 일을 설명해 주세요.',
         '업무 처리 중 원칙과 양심에 따라 판단하고 행동했던 경험을 적어 주세요.'),
        ('부족한 지식을 스스로 공부해 새롭게 습득한 과정을 들려 주세요.',
         '모르던 기술을 독학하기 위해 목표를 정하고 익혀 나간 일을 써 주세요.')),
}
QUESTIONS = (
    ('공동 목표를 달성하기 위해 협력한 경험', '윤리와 규칙을 준수한 경험'),
    ('실패를 돌아보고 극복한 경험', '새로운 지식을 스스로 학습한 경험'),
)


def definitions():
    return [{'id': 'prospective-' + digest(['v1', layout, target, condition])[:16],
             'layout': layout, 'company': ('합성 마기업', '합성 바기업')[target],
             'position': ('데이터 엔지니어', '품질 자동화')[target], 'target_variant': target,
             'qualified': target == 0, 'condition': condition, 'fault': None,
             'structure': 'iframe' if layout == 'iframe-shadow' else 'fieldset'}
            for layout in ('label-stepper', 'nested-fieldsets', 'iframe-shadow')
            for target in range(2)
            for condition in ('match-a', 'match-b', 'missing-answer', 'ambiguous-answer', 'missing-file')]


def prepare_case(folder, case):
    data = prepare(folder, case)
    variant, target = int(case['condition'] == 'match-b'), case['target_variant']
    old_first = ('직무와 관련된 경험을 설명해 주세요', '지원한 이유를 설명해 주세요')[target]
    old_second = ('리더십을 발휘한 경험을 설명해 주세요', '변화에 적응한 경험을 설명해 주세요')[target]
    replacements = {old_first: QUESTIONS[target][0], old_second: QUESTIONS[target][1],
                    '성취한 경험을 설명해 주세요': '우리 회사에 입사하려는 동기',
                    '협업한 경험을 설명해 주세요': '본인의 성격상 강점과 장점',
                    '새로운 것을 배운 경험을 설명해 주세요': '진로를 선택하게 된 성장 배경'}
    for material in data['materials']:
        if material['label'] in replacements:
            material['label'] = replacements[material['label']]
            material['question'] = material['label'] if material['kind'] == 'answer' else None
    for field in data['fields']:
        if field['key'] in ('name', 'portfolio'):
            field['label'] = LABELS[field['key']]
        elif field['key'] in ('essay', 'reflection'):
            field['label'] = LABELS[field['key']][target][variant]
    # 새 ID/순서는 정답에 의존하지 않는다. 모든 참조와 grant만 일관되게 다시 연결한다.
    random.Random(case['id']).shuffle(data['materials'])
    refs = {m['ref']: 'p-' + digest([case['id'], i])[:18] for i, m in enumerate(data['materials'])}
    for m in data['materials']:
        m['ref'] = refs[m['ref']]
    by_ref = {m['ref']: m for m in data['materials']}
    for grant in data['grants']:
        grant['material_ref'] = refs[grant['material_ref']]
        m = by_ref[grant['material_ref']]
        item = Material(**{**m, 'path': folder / m['path'] if m['path'] else None})
        grant['metadata_sha256'] = metadata_hash(item)
    data['gold'] = {k: refs[v] if v else None for k, v in data['gold'].items()}
    return data


def render_case(data):
    def transform(surface):
        if data['case']['layout'] == 'label-stepper':
            # ARIA 참조 대신 표준 label 연결을 사용한다.
            surface = re.sub(r' aria-labelledby="label-([^"]+)"', '', surface)
            surface = re.sub(r'<span id="label-([^"]+)">([^<]*)</span>',
                             r'<label for="x-\1">\2</label>', surface)
        elif data['case']['layout'] == 'nested-fieldsets':
            surface = surface.replace('<section ', '<fieldset ').replace('</section>', '</fieldset>')
        return surface
    if data['case']['layout'] == 'iframe-shadow':
        inner = render({**data, 'case': {**data['case'], 'layout': 'shadow-dialog'}})
        return '<!doctype html><html lang="ko"><h1>별도 양식 영역</h1><iframe title="지원서" srcdoc="' + html.escape(inner, quote=True) + '"></iframe></html>'
    return render(data, transform)


def build(out, prior, augmented, old_heldout, diagnostic):
    rows = [r for s in ('train', 'dev', 'test') for r in load_rows(prior, s)]
    rows += load_rows(augmented, 'train') + load_rows(diagnostic, 'dev')
    excluded = {r['field']['label'] for r in rows}
    old = load(old_heldout)
    for case in old['cases']:
        excluded.update(f['label'] for f in json.loads((old_heldout / case['id'] / 'case.json').read_text(encoding='utf-8'))['fields'])
    out.mkdir(parents=True, exist_ok=False)
    cases = definitions()
    reused_rules = set()
    for case in cases:
        folder = out / case['id']
        folder.mkdir()
        data = prepare_case(folder, case)
        semantic = {f['label'] for f in data['fields'] if f['key'] in LABELS}
        if semantic & excluded:
            raise ValueError('PROSPECTIVE_SEMANTIC_LABEL_LEAKAGE')
        reused_rules.update(f['label'] for f in data['fields'] if f['label'] in excluded)
        (folder / 'case.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
        (folder / 'form.html').write_text(render_case(data), encoding='utf-8')
    manifest = {'schema': VERSION, 'cohort': 'prospective-594.v1', 'cases': cases,
                'created_before_training': True, 'training': False, 'real_platforms': 0,
                'semantic_label_overlap': 0, 'reused_rule_labels': sorted(reused_rules),
                'semantic_families_partially_reused': True,
                'sources': {key: hashlib.sha256((p / name).read_bytes()).hexdigest()
                            for key, p, name in [('prior', prior, 'report.json'), ('augmented', augmented, 'report.json'),
                                                 ('old_heldout', old_heldout, 'manifest.json'), ('diagnostic', diagnostic, 'report.json')]},
                'source_hashes': {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in Path(__file__).parent.glob('*.py')},
                'files': {p.relative_to(out).as_posix(): hashlib.sha256(p.read_bytes()).hexdigest() for p in out.rglob('*') if p.is_file()}}
    (out / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
    return manifest


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    for name in ('out', 'prior', 'augmented', 'old-heldout', 'diagnostic'):
        p.add_argument('--' + name, type=Path, required=True)
    a = p.parse_args()
    print(json.dumps({'cases': len(build(a.out, a.prior, a.augmented, a.old_heldout, a.diagnostic)['cases'])}))

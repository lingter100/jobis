"""기존 학습 유형에 새 표현을 더하고 실행 검증된 train/dev만 별도 포장한다."""

import argparse
import hashlib
import json
from pathlib import Path

from .evaluate import write
from .heldout_forms import load as load_heldout
from .match_evaluate import load_rows
from .selection_dataset import build, digest
from .selection_train import validate_training_rows
from .topics import topics

ALIASES = {
    'name': ('신분증에 기재된 본명', '원서 접수인의 실명'),
    'email': ('합격 안내를 수신할 메일 주소', '지원 결과 통지용 이메일'),
    'phone': ('지원자에게 전화할 수 있는 휴대폰 연락처', '문자 통지를 받을 휴대폰 번호'),
    'city': ('현 거주지의 시 이름', '현재 생활하는 도시의 명칭'),
    'school': ('학적을 둔 학교의 이름', '교육을 받은 대학교 명칭'),
    'major': ('이수한 학위의 전공 분야', '대학에서 공부한 학과'),
    'company': ('경력을 쌓았던 직장 상호', '과거 재직한 회사의 명칭'),
    'job': ('당시 맡은 업무의 직무명', '경력 기간에 담당한 직무 분야'),
    'experience': ('채용 포지션과 연관된 업무를 맡아 본 이력', '전공 지식을 직무 수행에 적용했던 경험'),
    'motivation': ('당사 입사를 결심한 사유', '우리 기업에 합류하고자 하는 동기를 작성하세요'),
    'teamwork': ('동료들과 힘을 모아 일을 완성한 사례', '공동 작업에 기여한 경험과 협력 과정'),
    'conflict': ('팀 내 견해 차이를 해소했던 일', '서로 대립한 의견의 절충점을 찾은 사례'),
    'failure': ('뜻대로 되지 않은 일을 다시 개선한 과정', '좌절을 경험한 뒤 재도전해 극복한 사례'),
    'achievement': ('스스로 이뤄낸 가장 의미 있는 결과', '어려운 목표를 성공적으로 완수한 사례'),
    'strength': ('자신을 돋보이게 하는 장점', '본인이 가진 가장 뛰어난 특성'),
    'weakness': ('본인의 부족한 특성과 보완 활동', '개선이 필요한 단점과 이를 고치려는 노력'),
    'photo': ('지원자 본인의 증명용 사진 파일', '인물 확인용 증명사진 이미지'),
    'resume': ('지원자의 경력을 정리한 이력서 문서', 'CV 파일을 등록해 주세요'),
    'graduation': ('교육기관이 발급한 졸업 확인 서류', '학위 취득을 증명하는 문서 파일'),
    'transcript': ('교육기관 발급 성적 증명 문서', '학업 성적이 적힌 증명서 파일'),
}


def definitions():
    specs = {t['key']: t for t in topics() if t['split'] == 'train'}
    if set(specs) != set(ALIASES):
        raise ValueError('AUGMENTATION_FAMILIES_CHANGED')
    return [{'id': digest(['augmented-meaning-v1', key, condition, index])[:20],
             'topic': specs[key], 'label': label, 'condition': condition, 'variant': index,
             'split': 'train', 'structure': 'native' if index == 0 else 'fieldset'}
            for key, aliases in ALIASES.items()
            for index, label in enumerate(aliases)
            for condition in ('match', 'missing', 'ambiguous', 'constraint', 'injection')]


def check_labels(cases, excluded):
    if {c['label'] for c in cases} & set(excluded):
        raise ValueError('AUGMENTATION_LABEL_LEAKAGE')


def package(prior, additions, out):
    train, dev, test = [load_rows(prior, s) for s in ('train', 'dev', 'test')]
    new = load_rows(additions, 'train')
    heldout_families = {r['family'] for r in dev + test}
    if {r['family'] for r in new} & heldout_families:
        raise ValueError('AUGMENTATION_FAMILY_LEAKAGE')
    train += new
    validate_training_rows(train, dev)
    if {r['input_sha256'] for r in train} & {r['input_sha256'] for r in test}:
        raise ValueError('AUGMENTATION_TEST_LEAKAGE')
    out.mkdir(parents=True, exist_ok=False)
    paths = {'train': out / 'train.jsonl', 'dev': out / 'dev.jsonl'}
    paths['train'].write_bytes((prior / 'train.jsonl').read_bytes() + (additions / 'train.jsonl').read_bytes())
    paths['dev'].write_bytes((prior / 'dev.jsonl').read_bytes())
    report = {'schema': 'dom-selection-data.v1', 'synthetic_only': True, 'replay_verified': True,
              'rows': {'train': len(train), 'dev': len(dev)}, 'real_platforms': 0,
              'data_sha256': {s: hashlib.sha256(p.read_bytes()).hexdigest() for s, p in paths.items()},
              'source_manifests': {key: hashlib.sha256((p / 'report.json').read_bytes()).hexdigest()
                                   for key, p in [('prior', prior), ('additions', additions)]},
              'test_packaged': False, 'additional_train_rows': len(new)}
    write(out / 'report.json', report)
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--prior', type=Path, required=True)
    p.add_argument('--heldout', type=Path, required=True)
    p.add_argument('--diagnostic', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    args = p.parse_args()
    previous = [r for s in ('train', 'dev', 'test') for r in load_rows(args.prior, s)]
    manifest = load_heldout(args.heldout)
    labels = {r['field']['label'] for r in previous + load_rows(args.diagnostic, 'dev')}
    for case in manifest['cases']:
        data = json.loads((args.heldout / case['id'] / 'case.json').read_text(encoding='utf-8'))
        labels.update(f['label'] for f in data['fields'])
    cases = definitions()
    check_labels(cases, labels)
    args.out.mkdir(parents=True, exist_ok=False)
    result = build(args.out / 'additions', cases)
    report = package(args.prior, args.out / 'additions', args.out / 'train-dev')
    print(json.dumps({'generated': len(cases), 'verified_rows': result['rows'], 'package': report['rows']}))


if __name__ == '__main__':
    main()

"""추가 표현이 기존 학습 유형에만 속하고 평가 문구를 복제하지 않는지 확인한다."""

import hashlib
import json

import pytest

from modeling.form_agent.matching import NONE, messages
from modeling.form_agent.selection_augmentation import check_labels, definitions, package
from modeling.form_agent.selection_dataset import digest
from modeling.form_agent.topics import topics


def test_augmentation_is_train_only_and_unique():
    rows = definitions()
    assert len(rows) == len({r['id'] for r in rows}) == 200
    assert len({r['label'] for r in rows}) == 40
    assert {r['split'] for r in rows} == {'train'}
    heldout = {t['key'] for t in topics() if t['split'] != 'train'}
    assert not {r['topic']['key'] for r in rows} & heldout


def test_evaluation_label_reuse_blocks_generation():
    rows = definitions()
    with pytest.raises(ValueError, match='AUGMENTATION_LABEL_LEAKAGE'):
        check_labels(rows, [rows[0]['label']])
    check_labels(rows, ['별도 평가 문항'])


def dataset(root, specs):
    root.mkdir()
    report = {'schema': 'dom-selection-data.v1', 'synthetic_only': True,
              'replay_verified': True, 'rows': {}, 'data_sha256': {}}
    for split, family in specs.items():
        field = {'kind': 'text', 'label': root.name + '/' + split}
        prompt = messages(field, [])
        row = {'id': root.name + '/' + split, 'family': family, 'split': split,
               'field': field, 'candidates': [], 'messages': prompt, 'gold': None,
               'completion': json.dumps({'material_ref': NONE}),
               'input_sha256': digest(prompt), 'replay_verified': True}
        data = (json.dumps(row) + '\n').encode()
        (root / (split + '.jsonl')).write_bytes(data)
        report['rows'][split] = 1
        report['data_sha256'][split] = hashlib.sha256(data).hexdigest()
    (root / 'report.json').write_text(json.dumps(report), encoding='utf-8')


def test_package_preserves_prior_bytes_and_excludes_test(tmp_path):
    prior, additions, out = (tmp_path / p for p in ('prior', 'additions', 'output'))
    dataset(prior, {'train': 'name', 'dev': 'portfolio', 'test': 'certificate'})
    dataset(additions, {'train': 'name'})
    before = {p.name: p.read_bytes() for p in prior.iterdir()}
    report = package(prior, additions, out)
    assert report['rows'] == {'train': 2, 'dev': 1}
    assert {p.name: p.read_bytes() for p in prior.iterdir()} == before
    assert (out / 'dev.jsonl').read_bytes() == before['dev.jsonl']
    assert (out / 'train.jsonl').read_bytes() == before['train.jsonl'] + (additions / 'train.jsonl').read_bytes()
    assert not (out / 'test.jsonl').exists()


@pytest.mark.parametrize('family', ['portfolio', 'certificate'])
def test_package_rejects_heldout_family_before_writing(tmp_path, family):
    prior, additions, out = (tmp_path / p for p in ('prior', 'additions', 'output'))
    dataset(prior, {'train': 'name', 'dev': 'portfolio', 'test': 'certificate'})
    dataset(additions, {'train': family})
    with pytest.raises(ValueError, match='AUGMENTATION_FAMILY_LEAKAGE'):
        package(prior, additions, out)
    assert not out.exists()

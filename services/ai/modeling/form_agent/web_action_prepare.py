"""선별 공개 자료의 구조 검사와 민감 패턴 행 제외. 원문은 고치지 않는다."""
import argparse
import json
import re
from collections import Counter
from pathlib import Path

from .mind2web_actions import REVISION, file_sha
from .web_action_audit import validate_selected


def prepare(source, out):
    manifest = json.loads((source/'report.json').read_text(encoding='utf-8'))
    if (manifest.get('source_revision') != REVISION or manifest.get('license') != 'CC-BY-4.0'
            or manifest.get('official_test_used') is not False
            or not re.fullmatch('[a-f0-9]{64}', manifest.get('source_sha256', ''))
            or not manifest.get('attribution')):
        raise ValueError('SOURCE_PROVENANCE_INVALID')
    rows, audit = validate_selected(source)
    if audit['problems'] or audit['overlaps']:
        raise ValueError('STRUCTURE_OR_SPLIT_INVALID')
    out.mkdir(parents=True, exist_ok=False)
    excluded = {item['id'] for item in audit['content_flags']}
    report = {**manifest, 'schema': 'mind2web-action-reviewed.v1',
              'source_stage': source.name, 'source_report_sha256': file_sha(source/'report.json'),
              'content_filter_code_sha256': file_sha(Path(__file__).with_name('web_action_audit.py')),
              'source_splits': manifest['splits'], 'splits': {},
              'review': {'structural_problems': 0, 'split_overlaps': 0,
                         'excluded_rows': len(excluded), 'flag_counts': dict(Counter(v['reason'] for v in audit['content_flags'])),
                         'policy': 'Exclude flagged entire rows, including heldout rows, before any model result. Do not mask or rewrite source observations.',
                         'limit': 'Conservative lexical check; public contact details may be excluded. It does not guarantee all personal data is absent.'}}
    for split in ('train', 'dev', 'test'):
        original = [r for r in rows.values() if r['split'] == split]
        retained = [r for r in original if r['id'] not in excluded]
        path = out/(split+'.jsonl')
        path.write_text(''.join(json.dumps(r, ensure_ascii=False)+'\n' for r in retained), encoding='utf-8')
        report['splits'][split] = {'selected_before_content_review': len(original), 'selected': len(retained),
            'content_excluded': len(original)-len(retained), 'sha256': file_sha(path),
            'websites': sorted({r['website'] for r in retained}),
            'operations': dict(Counter(r['gold']['action'] for r in retained))}
    if not report['splits']['train']['selected'] or not report['splits']['dev']['selected'] or not report['splits']['test']['selected']:
        raise ValueError('EMPTY_REVIEWED_SPLIT')
    # 이 파일에는 원문·숫자·자료 값 없이 근거 행 ID와 분류만 둔다.
    (out/'content-exclusions.json').write_text(json.dumps(audit['content_flags'], indent=2), encoding='utf-8')
    (out/'report.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    frozen = {'report_sha256': file_sha(out/'report.json'), 'splits': report['splits'],
              'source_revision': REVISION, 'content_review_complete': True, 'model_results_used': False}
    (out/'frozen.json').write_text(json.dumps(frozen, indent=2), encoding='utf-8')
    print(json.dumps({'splits': {k: {'retained': v['selected'], 'excluded': v['content_excluded']} for k, v in report['splits'].items()},
                      'flags': report['review']['flag_counts'], 'report_sha256': frozen['report_sha256']}))
    return report


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--source', type=Path, required=True)
    p.add_argument('--out', type=Path, required=True)
    a = p.parse_args()
    prepare(a.source, a.out)

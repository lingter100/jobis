"""검토된 공고 주소를 같은 기업·직무에만 적용한다."""
from collector.application_links import apply_reviewed_links, records, reviewed_url


def test_exact_company_and_position_are_required():
    old='https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=577979'
    assert reviewed_url('work24-577979-1','카카오헬스케어',old).endswith('/RjZsI1Qo')
    assert reviewed_url('work24-577979-1','다른기업',old)==old
    assert reviewed_url('group:kakao-S-4689-1','카카오헬스케어',old)==old
    assert reviewed_url('work24-577979-1','카카오헬스케어','https://careers.kakao.com/jobs/S-4689')=='https://careers.kakao.com/jobs/S-4689'


def test_each_position_has_own_destination_and_closed_evidence():
    item={'companyName':'카카오헬스케어','positions':[{'id':'work24-577979-1','applyUrl':'https://www.work24.go.kr/a'}, {'id':'work24-577977-1','applyUrl':'https://www.work24.go.kr/b'}]}
    apply_reviewed_links(item)
    assert item['applyUrl'].endswith('/RjZsI1Qo')
    assert item['positions'][1]['applyUrl'].endswith('/e9Q82rF9')
    assert item['positions'][1]['applicationClosed'] is True
    assert not item['positions'][0].get('applicationClosed')


def test_registry_has_exact_postings_and_public_https_evidence():
    assert len(records())==9
    for id,row in records().items():
        assert id.endswith('-1') and row['applyUrl'].startswith('https://')
        assert row['evidenceUrl'].startswith('https://')

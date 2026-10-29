"""전체 순회와 실제 로고 연결 완료를 구분한다."""
import json
import sqlite3

from collector import company_logos as logos
from collector import db
from collector.logo_backfill import LogoBackfill


def test_backfill_continues_past_unresolved_companies_and_never_claims_all_resolved(tmp_path):
    con = sqlite3.connect(tmp_path / 'jobs.db')
    con.executescript(db.SCHEMA)
    calls = []
    def collect(connection, **options):
        calls.append(options['names'])
        return {'attempted': 0, 'stored': 0, 'failed': 0}
    backfill = LogoBackfill(['기업가', '기업나', '기업가'], collect=collect, batch_size=1)
    try:
        assert backfill(con)['backfillRemaining']
        assert not backfill(con)['backfillRemaining']
        report = json.loads((logos.cache_dir(con) / 'backfill-progress.json').read_text(encoding='utf-8'))
        assert report['sweepComplete']
        assert not report['allResolved']
        assert report['remainingCount'] == 2
        assert calls == [['기업가'], ['기업나']]
    finally:
        con.close()


def test_visible_company_requests_do_not_advance_global_backfill(tmp_path):
    con = sqlite3.connect(tmp_path / 'jobs.db')
    con.executescript(db.SCHEMA)
    calls = []
    def collect(connection, **options):
        calls.append(options)
        return {'attempted': 1, 'stored': 0, 'failed': 1}
    backfill = LogoBackfill(['기업가'], collect=collect)
    try:
        backfill(con, names={'화면기업'}, budget=15, limit=20)
        assert calls == [{'names': {'화면기업'}, 'budget': 15, 'limit': 20}]
        assert backfill.offset == 0
    finally:
        con.close()


def test_backfill_resumes_same_input_but_does_not_skip_changed_input(tmp_path):
    con = sqlite3.connect(tmp_path / 'jobs.db')
    con.executescript(db.SCHEMA)
    calls = []
    def collect(connection, **options):
        calls.append(options['names'])
        return {'attempted':0, 'stored':0, 'failed':0}
    try:
        first = LogoBackfill(['기업가','기업나','기업다'], collect=collect, batch_size=1)
        first(con)
        resumed = LogoBackfill(['기업가','기업나','기업다'], collect=collect, batch_size=1)
        resumed(con)
        assert calls == [['기업가'],['기업나']]
        changed = LogoBackfill(['다른기업','기업나','기업다'], collect=collect, batch_size=1)
        changed(con)
        assert calls[-1] == ['다른기업']
    finally:
        con.close()

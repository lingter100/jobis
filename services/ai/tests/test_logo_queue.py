"""신규 공고 저장부터 영속 작업 복구·파일 재사용까지의 회귀. 외부 응답은 시험 자료다."""
import io
import json
import sqlite3
import threading

import pytest
from PIL import Image

from collector import company_logos as logos
from collector import db, logo_queue
from collector.logo_backfill import LogoBackfill


@pytest.fixture
def con(tmp_path):
    connection = sqlite3.connect(tmp_path / 'jobs.db')
    connection.executescript(db.SCHEMA)
    yield connection
    connection.close()


def posting(con, sid, name='신규기업'):
    return db.upsert(con, 'example', sid, '개발자 채용', name, 'https://example.com/jobs/' + sid)


def state(con):
    return [json.loads(row[0]) for row in con.execute('SELECT value FROM state WHERE key LIKE ?', (logo_queue.PREFIX + '%',))]


def add_homepage(con, name='신규기업'):
    db.upsert_company(con, 'test', name, name, homepage='https://example.com')
    con.commit()


def provider(calls):
    image = io.BytesIO()
    Image.new('RGB', (64, 32), 'blue').save(image, 'PNG')
    def fetch(url, limit=logos.MAX_BYTES):
        calls.append(url)
        if url.endswith('/robots.txt'):
            return 200, 'text/plain', b'User-agent: *\nAllow: /', url
        if url.endswith('/logo.png'):
            return 200, 'image/png', image.getvalue(), url
        return 200, 'text/html', b'<img class="logo" src="/logo.png">', url
    return fetch


def test_intake_is_atomic_deduplicated_and_survives_restart(con):
    assert posting(con, '1')
    assert posting(con, '2')
    assert len(state(con)) == 1
    con.rollback()
    assert not state(con)
    assert not con.execute('SELECT id FROM postings').fetchall()
    posting(con, '1')
    con.commit()
    database = con.execute('PRAGMA database_list').fetchone()[2]
    with sqlite3.connect(database) as restarted:
        assert [value['name'] for _, value in logo_queue.due(restarted)] == ['신규기업']


def test_new_company_first_and_unattempted_jobs_are_not_delayed(con):
    logo_queue.enqueue(con, '실패기업', clock=lambda: 1)
    logo_queue.process(con, collect=lambda *a, **k: None, clock=lambda: 2)
    logo_queue.enqueue(con, '신규기업', clock=lambda: 3)
    logo_queue.enqueue(con, '다음기업', clock=lambda: 4)
    assert [value['name'] for _, value in logo_queue.due(con, clock=lambda: 10000)] == ['신규기업', '다음기업', '실패기업']
    now = [10000]
    calls = []
    def collect(connection, **options):
        calls.append(options['names'])
        now[0] += 20
    result = logo_queue.process(con, collect=collect, budget=15, clock=lambda: now[0])
    assert result['processed'] == 1
    assert calls == [['신규기업']]
    assert next(value for value in state(con) if value['name'] == '다음기업')['status'] == 'pending'


def test_new_posting_reuses_verified_company_file_without_network(con):
    add_homepage(con)
    posting(con, '1')
    calls = []
    def collect(connection, **options):
        return logos.run(connection, get=provider(calls), **options)
    first = logo_queue.process(con, collect=collect)
    assert first['connected'] == 1
    assert len(calls) == 3
    posting(con, '2')
    con.commit()
    second = logo_queue.process(con, collect=lambda *a, **k: pytest.fail('추가 외부 수집 없음'))
    assert second['reused'] == 1
    assert second['connected'] == 1
    assert len(calls) == 3
    items = [{'companyName': '신규기업'}, {'companyName': '신규기업 대리점'}]
    logos.attach(con, items)
    assert items[0].get('logoUrl')
    assert not items[1].get('logoUrl')


def test_missing_file_on_next_posting_is_recovered(con):
    add_homepage(con)
    posting(con, '1')
    calls = []
    def collect(connection, **options):
        return logos.run(connection, get=provider(calls), **options)
    logo_queue.process(con, collect=collect)
    entry = logos.read_manifest(logos.cache_dir(con))['신규기업']
    (logos.cache_dir(con) / (entry['hash'] + '.' + entry['ext'])).unlink()
    posting(con, '2')
    con.commit()
    assert logo_queue.process(con, collect=collect)['connected'] == 1
    assert len(calls) > 3


def test_worker_error_retries_after_cooldown_without_duplicate_posting_reset(con):
    posting(con, '1')
    def broken(*args, **kwargs):
        raise OSError('temporary')
    result = logo_queue.process(con, collect=broken, clock=lambda: 10000000000)
    assert result['retry'] == 1
    value = state(con)[0]
    assert value['reason'] == 'worker_error'
    assert value['nextAttempt'] == 10000003600
    posting(con, '2')
    assert state(con)[0]['nextAttempt'] == 10000003600
    assert not logo_queue.due(con, clock=lambda: 10000000001)
    assert logo_queue.due(con, clock=lambda: 10000003600)


def test_running_worker_handles_new_company_outside_fixed_backfill(con):
    database = con.execute('PRAGMA database_list').fetchone()[2]
    add_homepage(con)
    idle = threading.Event()
    connected = threading.Event()
    calls = []
    def collect(connection, **options):
        if options.get('names') == ['신규기업']:
            result = logos.run(connection, get=provider(calls), **options)
            connected.set()
            return result
        idle.set()
        return {'attempted': 0}
    backfill = LogoBackfill(['기존기업'], collect=collect)
    worker = logos.LogoWorker(connect=lambda: sqlite3.connect(database), collect=backfill, interval=.01)
    try:
        assert idle.wait(2)
        posting(con, 'new-after-worker-start')
        con.commit()
        assert connected.wait(3)
    finally:
        worker.close()
    items = [{'companyName': '신규기업'}]
    logos.attach(con, items)
    assert items[0].get('logoUrl')
    assert state(con)[0]['status'] == 'ready'


def test_preview_new_company_without_detail_visit_is_queued(tmp_path):
    from app.public_preview import Preview
    preview = Preview('https://example.com', tmp_path / 'preview.db', reader=lambda *args: {})
    try:
        preview.remember({'items': [{'id': 'group:example-1', 'companyName': '신규기업'}]})
        with sqlite3.connect(preview.database) as connection:
            assert [value['name'] for _, value in logo_queue.due(connection)] == ['신규기업']
            assert connection.execute('SELECT count(*) FROM postings').fetchone()[0] == 0
    finally:
        preview.close()



def test_one_character_company_is_not_silently_excluded(con):
    posting(con, 'one-character', '숲')
    assert [value['name'] for _, value in logo_queue.due(con)] == ['숲']

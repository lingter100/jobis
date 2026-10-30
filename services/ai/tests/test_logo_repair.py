"""기존 누락 재처리의 원문 실패 격리·동시 읽기와 단일 저장 경계."""
import io
import json
import sqlite3

from PIL import Image

from collector import company_logos as logos
from collector import db, logo_repair


def test_repair_does_not_stop_at_failed_source_and_only_counts_connected_files(tmp_path, monkeypatch):
    con = sqlite3.connect(tmp_path / 'jobs.db')
    con.executescript(db.SCHEMA)
    names = ['실패기업', '성공기업']
    for i, name in enumerate(names):
        db.upsert(con, 'work24', str(i), '채용', name,
                  f'https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo={i}&infoTypeCd=CSI')
    con.commit()
    image = io.BytesIO()
    Image.new('RGB', (64, 32), 'blue').save(image, 'PNG')
    def fetch(url, limit=logos.MAX_BYTES):
        if url.endswith('/robots.txt'):
            return 200, 'text/plain', b'User-agent: *\nAllow: /', url
        return 200, 'image/png', image.getvalue(), url
    monkeypatch.setattr(logos, 'fetch', fetch)
    def reader(row):
        if row[1] == '실패기업':
            return row, None, 'ValueError'
        return row, {'name': row[1], 'logo': 'https://cdn.example.com/logo.png',
                     'evidenceUrl': row[2], 'checkedAt': 1}, None
    result = logo_repair.repair(con, names, workers=2, batch_size=1, reader=reader)
    assert result['processed'] == 2
    assert result['sourceFailed'] == 1
    assert result['assetsStored'] == 1
    assert result['remaining'] == ['실패기업']
    assert json.loads((logos.cache_dir(con) / 'repair-progress.json').read_text(encoding='utf-8'))['remaining'] == ['실패기업']
    con.close()


def test_repair_does_not_overwrite_changed_posting(tmp_path):
    con = sqlite3.connect(tmp_path / 'jobs.db')
    con.executescript(db.SCHEMA)
    db.upsert(con, 'work24', '1', '채용', '예시기업', 'https://example.com/old')
    con.commit()
    rid = con.execute('SELECT id FROM postings').fetchone()[0]
    result = {'name': '예시기업', 'url': 'https://example.com', 'checkedAt': 1}
    assert not logo_repair.save_evidence(con, (rid, '예시기업', 'https://example.com/changed'), result)
    assert con.execute('SELECT raw FROM postings').fetchone()[0] is None
    con.close()

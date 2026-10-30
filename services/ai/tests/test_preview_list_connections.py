"""목록 보완의 결과와 연결 수명 회귀 검증."""
import sqlite3

import pytest

from app.public_preview import Preview
from collector import company_logos as logos
from collector import db


@pytest.fixture
def preview(tmp_path):
    value = object.__new__(Preview)
    value.database = tmp_path / 'jobs.db'
    with value.connect() as con:
        con.executescript(db.SCHEMA)
        db.upsert(con, 'demoday', '1', '채용', '예시기업', 'https://example.com/jobs/1',
                  raw={'hiringOrganization': {'name': '예시기업'}, 'employmentType': 'FULL_TIME'})
    return value


def item():
    return {'id': 'demoday-1', 'companyName': '예시기업', 'title': '채용',
            'employmentTypes': [], 'positions': [{'id': 'demoday-1-1', 'name': '개발',
                                                  'employmentTypes': [], 'employmentType': ''}]}


def track(preview, monkeypatch):
    original = preview.connect
    connections = []

    def connect():
        con = original()
        connections.append(con)
        return con

    monkeypatch.setattr(preview, 'connect', connect)
    return connections


def assert_closed(con):
    with pytest.raises(sqlite3.ProgrammingError):
        con.execute('SELECT 1')


def test_batch_preserves_single_results_without_connection_per_posting(preview, monkeypatch):
    expected = preview.overlay(item())
    connections = track(preview, monkeypatch)
    source = item()
    assert preview.overlay_many([source for _ in range(100)]) == [expected for _ in range(100)]
    assert len(connections) == 1
    assert_closed(connections[0])
    assert source['employmentTypes'] == []  # 원본 응답을 변경하지 않는다.


def test_batch_closes_connection_when_image_attachment_fails(preview, monkeypatch):
    connections = track(preview, monkeypatch)

    def fail(*args):
        raise ValueError('시험 이미지 오류')

    monkeypatch.setattr(logos, 'attach', fail)
    with pytest.raises(ValueError, match='시험 이미지 오류'):
        preview.overlay_many([item()])
    assert len(connections) == 1
    assert_closed(connections[0])


def test_single_overlay_owns_its_connection_but_preserves_borrowed_one(preview, monkeypatch):
    connections = track(preview, monkeypatch)
    preview.overlay(item())
    assert len(connections) == 1
    assert_closed(connections[0])
    con = preview.connect()
    try:
        preview.overlay(item(), _con=con)
        assert con.execute('SELECT 1').fetchone() == (1,)
        assert len(connections) == 2
    finally:
        con.close()

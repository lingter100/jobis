"""랠릿 원문의 형식 차이와 문항 삭제를 실제 네트워크 없이 재현한다."""
from collector import db, details


class Response:
    def __init__(self, data):
        self.data = data

    def raise_for_status(self):
        pass

    def json(self):
        return {"data": self.data}


def test_freeform_content_is_used_when_section_fields_are_empty(monkeypatch):
    # 실제 랠릿 2639처럼 description 등이 비어 있고 content에만 원문이 있는 형식.
    body = '<p>주요 업무와 자격 요건</p><img src="https://example.com/poster.png">'
    monkeypatch.setattr(details.net, "get", lambda *a, **k: Response({"content": body}))
    monkeypatch.setattr(details.net, "throttle", lambda *a: None)
    html, _ = details.rallit_detail("2639")
    assert html == body


def test_structured_content_is_kept_when_complete(monkeypatch):
    body = "검증 가능한 자격 요건과 주요 업무 설명 " * 12
    monkeypatch.setattr(details.net, "get", lambda *a, **k: Response({"description": body, "content": "별도 편집기"}))
    monkeypatch.setattr(details.net, "throttle", lambda *a: None)
    html, _ = details.rallit_detail("1")
    assert body in html and "별도 편집기" not in html


def test_detail_uses_default_robots_and_single_request_gate(monkeypatch):
    calls = []
    monkeypatch.setattr(details.net, "get", lambda *a, **k: calls.append(k) or Response({}))
    monkeypatch.setattr(details.net, "throttle", lambda *a: calls.append("extra throttle"))
    details.rallit_detail("1")
    assert calls == [{}]  # net.get의 robots 확인과 호스트별 간격을 그대로 사용한다.


def test_removed_questions_are_cleared_after_successful_refresh(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = details.connect()
    db.upsert(con, "rallit", "1", "개발자", "기업", "https://example.com/1", due="2099-12-31")
    pid = con.execute("SELECT id FROM postings").fetchone()[0]
    details.save_questions(con, pid, [{"question": "이전 문항", "maxLength": 500}])
    con.commit()
    body = '<p>본문</p><img src="https://example.com/poster.png" onerror="bad()">'
    monkeypatch.setattr(details, "rallit_detail", lambda _: (body, {"freeQuestions": []}))
    details.fill_without_browser(con, details.targets(con))
    assert details.get_questions(con, [pid])[pid] == []
    status, saved = details.get(con, [pid])[pid]
    assert status == "ok" and "onerror" not in saved
    con.close()


def test_failed_refresh_preserves_last_known_questions(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = details.connect()
    db.upsert(con, "rallit", "1", "개발자", "기업", "https://example.com/1", due="2099-12-31")
    pid = con.execute("SELECT id FROM postings").fetchone()[0]
    previous = [{"question": "확인된 문항", "maxLength": 500}]
    details.save_questions(con, pid, previous)
    con.commit()

    def fail(_):
        raise RuntimeError("원문 서버 장애")

    monkeypatch.setattr(details, "rallit_detail", fail)
    details.fill_without_browser(con, details.targets(con))
    assert details.get_questions(con, [pid])[pid] == previous
    assert details.get(con, [pid])[pid][0] == "error"
    con.close()


def test_missing_question_field_does_not_mean_deleted(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    con = details.connect()
    db.upsert(con, "rallit", "1", "개발자", "기업", "https://example.com/1", due="2099-12-31")
    pid = con.execute("SELECT id FROM postings").fetchone()[0]
    previous = [{"question": "확인된 문항", "maxLength": 500}]
    details.save_questions(con, pid, previous)
    con.commit()
    monkeypatch.setattr(details, "rallit_detail", lambda _: ('<img src="https://example.com/p.png">', {}))
    details.fill_without_browser(con, details.targets(con))
    assert details.get_questions(con, [pid])[pid] == previous
    con.close()

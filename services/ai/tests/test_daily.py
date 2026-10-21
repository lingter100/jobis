"""매일 실행·정리·원문 갱신 규칙 시험."""
import os

from collector import cleanup, daily, db, details


def _db(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    monkeypatch.setattr(details, "IMAGE_DIR", tmp_path / "images")
    return details.connect()


def test_changed_posting_needs_new_original(tmp_path, monkeypatch):
    """마감일이 바뀌면 changed_at이 남고, 그 뒤로는 원문을 다시 받는다."""
    con = _db(tmp_path, monkeypatch)
    db.upsert(con, "work24", "1", "공고", "A사", "https://a/1", due="2099-12-01")
    details.save(con, 1, "ok", "<p>본문</p>")
    con.execute("UPDATE posting_details SET fetched_at = '2026-01-01T00:00:00'")
    con.commit()
    assert 1 not in {r[0] for r in details.targets(con)}
    db.upsert(con, "work24", "1", "공고", "A사", "https://a/1", due="2099-12-31")  # 마감 연장
    con.commit()
    assert con.execute("SELECT changed_at FROM postings WHERE id=1").fetchone()[0]
    assert 1 in {r[0] for r in details.targets(con)}


def test_refresh_old_originals():
    assert details.needs_content("ok", details.CONTENT_VERSION, fetched_at="2026-01-01", refresh_before="2026-02-01")
    assert not details.needs_content("ok", details.CONTENT_VERSION, fetched_at="2026-03-01", refresh_before="2026-02-01")
    assert not details.needs_content("blocked", None)


def test_cleanup_removes_only_old_originals(tmp_path, monkeypatch):
    con = _db(tmp_path, monkeypatch)
    db.upsert(con, "work24", "1", "지난 공고", "A사", "https://a/1", due="2000-01-01")
    db.upsert(con, "work24", "2", "진행 공고", "B사", "https://b/2", due="2099-01-01")
    for pid in (1, 2):
        details.save(con, pid, "ok", "<p>본문</p>")
        details.record_capture(con, pid, None, 10, 10)
    (tmp_path / "images").mkdir()
    for pid in (1, 2):
        details.image_path(pid).write_bytes(b"x" * 1024)
    con.commit()
    dry = cleanup.prune(con, dry_run=True)
    assert dry["old_postings"] == 1 and details.image_path(1).exists()
    out = cleanup.prune(con)
    assert out["old_captures"] == 1 and not details.image_path(1).exists() and details.image_path(2).exists()
    assert details.get(con, [1, 2]).keys() == {2}
    # 원문이 있는 공고의 캡처는 요청할 때만 지운다
    assert cleanup.prune(con, prune_captures=True)["replaced_captures"] == 1
    assert not details.image_path(2).exists()


def test_lock_skips_while_previous_run_alive(tmp_path, monkeypatch):
    monkeypatch.setattr(daily, "LOCK", tmp_path / "daily.lock")
    daily.LOCK.write_text(str(os.getpid()))  # 지금 살아 있는 프로세스
    assert daily._acquire_lock() is False
    daily.LOCK.write_text("999999")  # 이미 끝난 프로세스
    assert daily._acquire_lock() is True and daily.LOCK.read_text() == str(os.getpid())


def test_zero_count_warning(tmp_path, monkeypatch):
    con = _db(tmp_path, monkeypatch)
    db.log_run(con, "rallit", "2026-10-19T07:00:00", 450, 3, 0)
    results = [{"source": "rallit", "status": "ok", "result": {"rallit": [0, 0]}, "error": None, "sec": 1}]
    assert daily._zero_warnings(con, results, "2026-10-20T07:00:00") == ["rallit: 이번 0건 (지난번 450건)"]


def test_incremental_source_zero_is_normal_for_a_while(tmp_path, monkeypatch):
    """새 번호만 확인하는 출처(데모데이)는 며칠 동안 0건이어도 정상, 오래 0건이면 경고."""
    con = _db(tmp_path, monkeypatch)
    db.log_run(con, "demoday", "2026-10-19T07:00:00", 150, 150, 0)
    results = [{"source": "demoday", "status": "ok", "result": {"demoday": [0, 0]}, "error": None, "sec": 1}]
    assert daily._zero_warnings(con, results, "2026-10-20T07:00:00") == []
    assert daily._zero_warnings(con, results, "2026-10-25T07:00:00") == ["demoday: 6일째 새 공고 0건"]


def test_sources_reading_career_discovery_work_before_discovery(tmp_path, monkeypatch):
    """회사 홈페이지 탐색을 아직 안 돌렸어도 커리어링크·어플라이인 감시 대상 조회가 실패하지 않는다."""
    con = _db(tmp_path, monkeypatch)
    assert con.execute("SELECT COUNT(*) FROM career_discovery").fetchone()[0] == 0


def test_quality_drop_warning():
    """수집은 정상인데 화면에 보이는 공고·원문·문항이 크게 줄면 경고한다."""
    from collector import quality
    before = {"postings": 8000, "with_original": 10000, "with_questions": 150}
    assert quality.drop_warnings({"postings": 7900, "with_original": 9900, "with_questions": 140}, before) == []
    assert quality.drop_warnings({"postings": 3000, "with_original": 9900, "with_questions": 150}, before) == [
        "진행 중 공고 급감: 8000 → 3000 (변환 규칙·사이트 구조 변경 의심)"]
    assert quality.drop_warnings({"postings": 1}, None) == []


def test_daily_summary_message():
    from collector import daily
    title, lines = daily._summary({"new_postings": 12, "new_by_company_type": {"대기업": 3, "공기업": 5},
                                   "postings": 5000, "with_questions": 300, "new_examples": ["A | b"]})
    assert title == "정상 수집"
    assert lines[0] == "오늘 새 공고 12건 (공기업 5, 대기업 3)" and lines[-1] == "A | b"

"""공고 본문 정화 시험. 웹이 이 HTML을 그대로 그리므로 스크립트·이벤트 속성이 남으면 안 된다."""
from collector import details


def test_sanitize_removes_scripts_and_handlers():
    html = details.sanitize('<div onclick="x()"><script>alert(1)</script><p style="color:red">모집 요강</p>'
                            '<a href="javascript:alert(1)">나쁜 링크</a><iframe src="https://x"></iframe></div>')
    assert "script" not in html and "onclick" not in html and "style" not in html and "iframe" not in html
    assert "javascript" not in html
    assert "<p>모집 요강</p>" in html and "나쁜 링크" in html


def test_sanitize_keeps_images_links_tables():
    html = details.sanitize('<img src="https://a/b.png" onerror="x"><a href="https://a/c">원문</a>'
                            '<table><tr><td colspan="2" class="x">값</td></tr></table><img src="data:x">')
    assert '<img src="https://a/b.png" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' in html
    assert 'href="https://a/c" target="_blank"' in html
    assert '<td colspan="2">값</td>' in html
    assert "data:" not in html and "onerror" not in html


def test_has_content():
    assert not details.has_content("<p>목록</p>")
    assert details.has_content('<img src="https://a/b.png">')
    assert details.has_content("<p>" + "자격 요건 " * 10 + "</p>")


def test_question_items_reads_length_limit():
    items = details.question_items(["지원 동기를 500자 이내로 써 주세요.", "  스타트업 경험이 있나요?  ", ""])
    assert items == [{"question": "지원 동기를 500자 이내로 써 주세요.", "maxLength": 500},
                     {"question": "스타트업 경험이 있나요?", "maxLength": 0}]


def test_needs_capture_rules():
    """규칙 버전을 올리면 옛 캡처만 다시 찍고, 실패한 공고는 재시도 요청 때만 다시 찍는다."""
    v = details.CAPTURE_VERSION
    assert details.needs_capture(None, None, False)          # 찍은 적 없음
    assert details.needs_capture(v - 1, None, True)          # 옛 규칙으로 찍음
    assert not details.needs_capture(v, None, True)          # 현재 규칙으로 찍었고 파일 있음
    assert details.needs_capture(v, None, False)             # 기록은 있는데 파일이 사라짐
    assert not details.needs_capture(v, "본문을 찾지 못함", False)
    assert details.needs_capture(v, "본문을 찾지 못함", False, retry_errors=True)


def test_targets_content_and_capture_versions(tmp_path, monkeypatch):
    from collector import db
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "jobs.db")
    monkeypatch.setattr(details, "IMAGE_DIR", tmp_path / "images")
    con = details.connect()
    db.upsert(con, "work24", "1", "공고", "A사", "https://a/1", due="2099-12-31")
    db.upsert(con, "work24", "2", "지난 공고", "B사", "https://b/2", due="2000-01-01")
    con.commit()
    assert {r[0] for r in details.targets(con)} == {1, 2}
    assert {r[0] for r in details.targets(con, active_only=True)} == {1}
    # 원문을 현재 규칙으로 가져오면 대상에서 빠지고, 규칙 버전이 오르면 다시 대상이 된다
    details.save(con, 1, "ok", "<p>본문</p>")
    assert 1 not in {r[0] for r in details.targets(con)}
    con.execute("UPDATE posting_details SET version = version - 1")
    assert 1 in {r[0] for r in details.targets(con)}
    details.save(con, 1, "ok", "<p>본문</p>")
    # 캡처는 capture=True일 때만 대상
    assert 1 in {r[0] for r in details.targets(con, capture=True)}
    details.record_capture(con, 1, None, 800, 1200)
    (tmp_path / "images").mkdir()
    details.image_path(1).write_bytes(b"jpeg")
    assert 1 not in {r[0] for r in details.targets(con, capture=True)}
    con.execute("UPDATE posting_captures SET version = version - 1")
    assert 1 in {r[0] for r in details.targets(con, capture=True)}


class _Resp:
    def __init__(self, url, html):
        self.url, self.content, self.text = url, html.encode(), html

    def raise_for_status(self):
        pass


def test_work24_follows_original_posting_iframe(monkeypatch):
    """고용24가 사람인 공고를 iframe으로 실으면 사람인 원문(원본 이미지 포함)을 가져온다."""
    from collector import original
    pages = {
        "https://www.work24.go.kr/x": '<div class="cont_wrap_area"><h3>모집요강</h3>'
                                      '<iframe src="https://www.saramin.co.kr/api/jobs/job/content?rec_idx=1"></iframe></div>',
        "https://www.saramin.co.kr/api/jobs/job/content?rec_idx=1": '<body><img src="/poster.png"><p>공고</p></body>',
    }
    monkeypatch.setattr(original.net, "get", lambda url: _Resp(url, pages[url]))
    monkeypatch.setattr(original.net, "allowed", lambda url: True)
    html = details.sanitize(original.fetch("work24", "https://www.work24.go.kr/x"))
    assert 'src="https://www.saramin.co.kr/poster.png"' in html and "공고" in html
    # robots.txt가 원래 공고 주소를 막으면 고용24 요약을 쓴다 (iframe은 뺀다)
    monkeypatch.setattr(original.net, "allowed", lambda url: "saramin" not in url)
    html = details.sanitize(original.fetch("work24", "https://www.work24.go.kr/x"))
    assert "모집요강" in html and "saramin" not in html


def test_work24_ignores_homepage_iframe(monkeypatch):
    """원래 공고가 아니라 사이트 첫 화면을 싣는 iframe은 따라가지 않고 고용24 본문을 쓴다."""
    from collector import original
    pages = {"https://www.work24.go.kr/y": '<div class="cont_wrap_area"><h3>모집요강</h3><p>사회복지 상담원 모집</p>'
                                           '<iframe src="http://ceu.ssis.go.kr"></iframe></div>'}
    monkeypatch.setattr(original.net, "get", lambda url: _Resp(url, pages[url]))
    monkeypatch.setattr(original.net, "allowed", lambda url: True)
    html = details.sanitize(original.fetch("work24", "https://www.work24.go.kr/y"))
    assert "사회복지 상담원 모집" in html


def test_site_icons_removed_and_images_async():
    """고용24 화면 장식 아이콘은 빼고 이미지는 비동기로 그린다 (새로 정화할 때와 저장된 원문을 내려줄 때 모두)."""
    from collector import details
    raw = ('<p>복리후생</p><img src="https://www.work24.go.kr/wk/static/images/welfare1.png">'
           '<img src="https://cdn.example.com/poster.jpg">')
    clean = details.sanitize(raw)
    assert "welfare1" not in clean and 'decoding="async"' in clean and "poster.jpg" in clean
    stored = '<img src="https://www.work24.go.kr/wk/static/images/logo/wanted.png" loading="lazy"><img src="https://a/b.jpg">'
    assert details.slim(stored) == '<img decoding="async" src="https://a/b.jpg">'

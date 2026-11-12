"""매일 새 공고 분석 GPU 작업자의 입력 만들기·결과 전송 (GPU 없이, S15P31B103-332)."""
import io
import json
import sys
from pathlib import Path
from types import SimpleNamespace

import pytest

pytest.importorskip("PIL")
from PIL import Image

sys.path.insert(0, str(Path(__file__).parents[1] / "notebooks/posting_extract"))
import daily_analysis_worker as worker


class Resp:
    def __init__(self, status=200, body=None, content=b"", ctype="application/json"):
        self.status_code, self._body, self.content, self.headers = status, body, content, {"content-type": ctype}

    def json(self):
        return self._body


def png(height):
    buf = io.BytesIO()
    Image.new("RGB", (800, height), "white").save(buf, format="PNG")
    return buf.getvalue()


class FakeApi:
    origin = "https://dev.example"

    def __init__(self, details, images=None):
        self.details, self.images, self.posts = details, images or {}, []

    def public(self, path):
        if path in self.images:
            return Resp(content=self.images[path], ctype="image/png")
        pid = path.rsplit("/", 1)[-1]
        return Resp(body=self.details[pid]) if pid in self.details else Resp(404)

    def get(self, url, headers=None, timeout=30):
        return Resp(404)

    def worker(self, method, path, json=None, **kw):
        self.posts.append(json)
        items = json["items"]
        return Resp(body={"stored": sum(i["status"] == "ok" for i in items),
                          "failedRecorded": sum(i["status"] != "ok" for i in items), "rejected": {}})


def item(row, posting, pos):
    return {"rowId": row, "postingId": posting, "positionId": pos, "source": "rallit", "url": f"https://x/{row}"}


def test_build_inputs_text_image_and_missing(tmp_path):
    details = {"p1": {"title": "t", "companyName": "가사", "positions": [
        {"id": "rallit-1-1", "contentStatus": "ok", "content": "<p>" + "업무 " * 200 + "</p>"},
        {"id": "rallit-2-1", "contentStatus": "ok", "content": "짧음", "imageUrl": "/cap/2.png"},
        {"id": "rallit-3-1", "contentStatus": "missing"}]}}
    api = FakeApi(details, images={"/cap/2.png": png(3000)})
    items = [item(1, "p1", "rallit-1-1"), item(2, "p1", "rallit-2-1"), item(3, "p1", "rallit-3-1"),
             item(4, "gone", "rallit-4-1")]
    records, missing = worker.build_inputs(api, items, tmp_path, max_tiles=40)
    assert {r["id"]: r["mode"] for r in records} == {1: "text", 2: "image"}
    assert missing == {3: "no_content", 4: "detail_failed"}
    image = next(r for r in records if r["id"] == 2)
    assert len(image["tiles"]) == 3 and all((tmp_path / t).exists() for t in image["tiles"])
    assert (tmp_path / "manifest_daily.jsonl").read_text(encoding="utf-8").count("\n") == 2


def test_post_splits_by_count_and_size():
    api = FakeApi({})
    a = SimpleNamespace(run_name="daily-x", model_name="8b")
    items = [{"rowId": i, "url": f"https://x/{i}", "status": "ok", "label": {"k": "v" * 100}} for i in range(120)]
    total = worker.post(api, a, items, {"promptVersion": "p", "postprocessVersion": "v3.7"})
    assert [len(p["items"]) for p in api.posts] == [50, 50, 20]
    assert total["stored"] == 120 and api.posts[0]["postprocessVersion"] == "v3.7"


def test_results_prefer_ok_records(tmp_path):
    labels = tmp_path / "labels.jsonl"
    labels.write_text("\n".join(json.dumps(r) for r in [
        {"id": 1, "status": "failed", "error": "e"}, {"id": 1, "status": "ok", "label": {}},
        {"id": 2, "status": "failed"}]) + "\nnot-json\n", encoding="utf-8")
    best, modes = worker.results_of(labels, [{"id": 1, "mode": "text"}])
    assert best[1]["status"] == "ok" and best[2]["status"] == "failed" and modes == {1: "text"}

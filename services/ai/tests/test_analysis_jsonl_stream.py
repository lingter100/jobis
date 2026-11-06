"""대량 분석 JSONL을 전체 적재하지 않고 원문 문자를 보존해 읽는다."""

import io
import json
from pathlib import Path

import pytest

from collector.analysis import _lines


@pytest.mark.parametrize("newline", ["\n", "\r\n", "\r"])
def test_file_newlines_blank_lines_and_unicode_separators_keep_existing_contract(tmp_path, monkeypatch, newline):
    expected = [{"id": 1, "text": "줄1\u2028줄2\u2029줄3"}, ["기존 임의 JSON 형식", 2], None]
    payload = newline.join([" ", *(json.dumps(row, ensure_ascii=False) for row in expected), ""])
    path = tmp_path / "results.jsonl"
    path.write_bytes(payload.encode("utf-8"))

    def no_whole_file(*_, **__):
        raise AssertionError("전체 JSONL read_text 호출")

    monkeypatch.setattr(Path, "read_text", no_whole_file)
    assert list(_lines(path)) == expected


def test_iteration_is_lazy_and_closes_open_file_when_consumer_stops(monkeypatch):
    class LineOnly(io.StringIO):
        def read(self, *args, **kwargs):
            raise AssertionError("전체 원출력을 read로 적재")

    stream = LineOnly('{"id":1}\ninvalid later record\n')
    opened = []

    def open_stream(*_, **__):
        opened.append(True)
        return stream

    monkeypatch.setattr(Path, "open", open_stream)
    records = _lines("ignored")
    assert not opened
    assert next(records) == {"id": 1}
    assert opened == [True] and not stream.closed
    records.close()
    assert stream.closed


def test_malformed_record_still_raises_and_does_not_hide_partial_output(tmp_path):
    path = tmp_path / "results.jsonl"
    path.write_text('{"id":1}\n{"id":2', encoding="utf-8")
    records = _lines(path)
    assert next(records) == {"id": 1}
    with pytest.raises(json.JSONDecodeError):
        next(records)


def test_empty_and_unterminated_valid_final_line_are_supported(tmp_path):
    path = tmp_path / "results.jsonl"
    path.write_text("\n \n", encoding="utf-8")
    assert list(_lines(path)) == []
    path.write_text('{"id":1}', encoding="utf-8")
    assert list(_lines(path)) == [{"id": 1}]

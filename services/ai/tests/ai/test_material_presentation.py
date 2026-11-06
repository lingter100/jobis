import asyncio
import copy
import json

import httpx
import pytest

from app.ai.material_selection_protocol import PROMPT, messages, presented_field


def test_default_messages_remain_byte_identical_and_file_unchanged():
    field = {"kind": "input", "label": "경력\n경력 프로젝트 2행 담당 업무"}
    candidates = [{"material_ref": "r0", "label": "저장 자료"}]
    expected = [{"role": "system", "content": PROMPT}, {"role": "user", "content": json.dumps(
        {"field": field, "candidates": candidates}, ensure_ascii=False)}]
    assert messages(field, candidates) == expected
    file = {**field, "kind": "file"}
    assert messages(file, candidates, presentation="generated-leaf.v1") == messages(file, candidates)


@pytest.mark.parametrize("scope,group,leaf", [("경력", "직장 정보", "입사일"), ("학력", "대학교", "전공"),
                                            ("활동", "팀 경험", "담당 업무"), ("어학", "언어 시험", "등록번호")])
def test_unique_generated_row_is_lossless_and_does_not_read_candidates(scope, group, leaf):
    field = {"kind": "input", "label": f"{scope}\n{scope} {group} 2행 {leaf}", "required": False}
    before = copy.deepcopy(field)
    transformed = presented_field(field, "generated-leaf.v1")
    assert transformed["label"] == scope + "\n" + leaf
    assert transformed["source_label"] == before["label"]
    restored = dict(transformed)
    restored["label"] = restored.pop("source_label")
    assert restored == before
    assert field == before
    candidates = [{"material_ref": "r7", "label": "임의 후보"}]
    body = json.loads(messages(field, candidates, presentation="generated-leaf.v1")[1]["content"])
    assert body["candidates"] == candidates


@pytest.mark.parametrize("label", ["경력\n다른 이름 2행 입사일", "경력\n경력 2행 입사일", "경력\n경력 회사 2행 ",
                                   "경력\n경력 회사 2행 기간 3행 끝", "경력\n경력 회사 02행 날짜", "경력\n회사\n날짜"])
def test_ambiguous_or_non_generated_shape_is_not_guessed(label):
    field = {"kind": "input", "label": label}
    assert presented_field(field, "generated-leaf.v1") is field


def test_unknown_presentation_is_rejected():
    with pytest.raises(ValueError, match="PRESENTATION_INVALID"):
        presented_field({"kind": "input", "label": "값"}, "unknown")


@pytest.mark.parametrize("kind", ["input", "file"])
def test_product_optin_tokenizer_and_generation_receive_the_same_messages(monkeypatch, kind):
    from app.ai import material_match_router as router
    monkeypatch.setenv("TEXT_MATERIAL_MATCH_PRESENTATION", "generated-leaf.v1")
    field = {"kind": kind, "label": "경력\n경력 직장 2행 입사일", "required": False, "max_length": None, "accept": ""}
    item = router.Item.model_validate({"field_ref": "q0", "field": field, "candidates": [{
        "material_ref": "r0", "kind": "profile", "label": "입사일", "question": None, "application": "selected",
        "boolean": None, "characters": 10, "utf16_units": 10, "media_type": None}]})
    observed = []

    def reply(request):
        body = json.loads(request.content); observed.append(body["messages"])
        if request.url.path == "/tokenize":
            return httpx.Response(200, json={"count": 100, "max_model_len": 8192})
        return httpx.Response(200, json={"choices": [{"finish_reason": "stop", "message": {"content": '{"material_ref":"r0"}'}}]})

    async def run():
        async with httpx.AsyncClient(transport=httpx.MockTransport(reply)) as client:
            return await router.select(client, "http://127.0.0.1:8899/v1", "test", item)

    assert asyncio.run(run()) == "r0"
    assert len(observed) == 2 and observed[0] == observed[1]
    projected = json.loads(observed[0][1]["content"])["field"]
    assert projected == (field if kind == "file" else {**field, "label": "경력\n입사일", "source_label": field["label"]})

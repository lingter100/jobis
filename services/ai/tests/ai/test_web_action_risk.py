"""실행기의 위험 경계를 모델 제안 쌍에도 적용한다. 실제 모델·브라우저 호출은 없다."""
import copy

import pytest

from app.ai.web_action_protocol import action_schema, action_targets, validate_action


def observation(element):
    return {"goal": "승인된 자료 입력 후 임시저장", "history": [], "elements": [{"ref": "e0", **element}]}


@pytest.mark.parametrize("name,context", [("삭제", ""), ("DELETE", ""), ("확인", "개인정보 동의"),
    ("다음", "최종 제출"), ("최종 지원", ""), ("결제", ""), ("ACCEPT ALL", ""), ("DELETE항목", "")])
@pytest.mark.parametrize("control", [{"tag": "button", "role": "button"}, {"tag": "input", "type": "checkbox", "role": "checkbox"}])
def test_risk_activation_not_suggested_or_accepted_and_observation_preserved(name, context, control):
    value = observation({**control, "name": name, "context": context})
    before = copy.deepcopy(value)
    targets = action_targets(value)
    assert targets["click"] == targets["check"] == []
    for action in ("click", "check"):
        with pytest.raises(ValueError, match="ACTION_TARGET_INCOMPATIBLE"):
            validate_action({"action": action, "element_ref": "e0"}, value)
    assert value == before
    assert action_schema(value)["anyOf"][-1]["properties"]["action"]["enum"] == ["done", "needs_user_input"]


@pytest.mark.parametrize("name", ["비밀번호", "인증 코드", "주민 등록 번호", "verification code", "captcha"])
@pytest.mark.parametrize("control", [{"tag": "input", "role": "textbox"},
    {"tag": "input", "role": "combobox", "readonly": True}, {"tag": "input", "type": "file"}])
def test_sensitive_named_controls_have_no_write_targets(name, control):
    assert all(not refs for refs in action_targets(observation({**control, "name": name})).values())


def test_readonly_combobox_and_explicit_draft_submit_stay_valid():
    combo = observation({"tag": "input", "role": "combobox", "type": "text", "readonly": True, "name": "등록된 기관 선택"})
    assert action_targets(combo)["select"] == ["e0"]
    assert action_targets(combo)["fill"] == []
    assert validate_action({"action": "select", "element_ref": "e0"}, combo)["action"] == "select"
    for name in ("임시 저장", "Save draft", "Save a draft"):
        assert action_targets(observation({"tag": "button", "type": "submit", "name": name}))["click"] == ["e0"]
    assert action_targets(observation({"tag": "button", "type": "submit", "name": "계속"}))["click"] == []
    assert action_targets(observation({"tag": "button", "type": "submit", "name": "Save draft and submit"}))["click"] == []


def test_context_risk_does_not_guess_another_action_or_remove_safe_field_data():
    value = observation({"tag": "input", "role": "combobox", "readonly": True, "name": "희망 부서", "context": "최종 제출 이전"})
    targets = action_targets(value)
    assert targets["click"] == []
    assert targets["select"] == ["e0"]  # PC의 문맥 위험어 검사는 click/check에만 적용된다.
    assert "anyOf" not in action_schema()  # 동결 평가의 무인자 스키마는 불변이다.

"""실행 요청 식별자와 공개 원문 경계의 CPU 회귀."""

import copy

import pytest
from pydantic import ValidationError

from app.ai.intake_contract import IntakeRequest, Receipt, input_sha256, snapshot_sha256, text_sha256


def test_independent_fixture_hashes_match_contract(case):
    request = IntakeRequest.model_validate(case[1])
    proof = Receipt.model_validate(case[2])
    assert input_sha256(request) == proof.input_sha256
    assert snapshot_sha256(request.snapshot.model_dump()) == request.snapshot.content_sha256
    assert text_sha256(case[0]["raw"]) == proof.raw_sha256


@pytest.mark.parametrize("scope", ["private", "authenticated_application_form"])
def test_personal_form_is_outside_public_contract(case, scope):
    case[1]["snapshot"]["scope"] = scope
    with pytest.raises(ValidationError):
        IntakeRequest.model_validate(case[1])


def test_image_change_is_bound_even_when_text_snapshot_is_identical(case):
    request = IntakeRequest.model_validate(case[1])
    changed = copy.deepcopy(case[1])
    changed["snapshot"]["images"] = [{"image_id": "capture", "sha256": "e" * 64}]
    other = IntakeRequest.model_validate(changed)
    assert snapshot_sha256(request.snapshot.model_dump()) == snapshot_sha256(other.snapshot.model_dump())
    assert input_sha256(request) != input_sha256(other)

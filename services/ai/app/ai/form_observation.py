"""공개 지원 양식의 관찰 결과. 중앙 ID·검수 승인·지원자 입력을 만들지 않는다."""

from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator

from .intake_contract import Digest, Document, Identifier, Strict, aware_time, canonical_sha256, text_sha256


class Choice(Strict):
    label: Annotated[str, Field(max_length=8000)]
    value: Annotated[str, Field(max_length=8000)] | Annotated[int, Field(ge=-(2**63), le=2**63 - 1)]


class Control(Strict):
    name: Identifier
    type: Identifier
    choices: Annotated[list[Choice], Field(max_length=512)]
    page_match: Literal["matched", "missing", "mismatch", "alternative_not_opened", "hidden"]
    # HTML maxlength는 UTF-16 코드 단위다. 문장 수·글자 수 제한으로 바꾸지 않는다.
    html_maxlength: Annotated[int, Field(ge=0, le=1_000_000)] | None
    page_required: bool | None


class ObservedQuestion(Strict):
    question_ref: Identifier
    label: Annotated[str, Field(min_length=1, max_length=8000)]
    description: Annotated[str, Field(max_length=8000)]
    required: bool
    category: Literal["questions", "location_questions", "compliance"]
    controls: Annotated[list[Control], Field(min_length=1, max_length=16)]
    # 같은 질문 아래 파일/텍스트는 대안이다. 둘을 각각 필수 문항으로 만들지 않는다.
    answer_rule: Literal["single", "at_least_one"]
    kind: Literal["long_text", "short_text", "attachment_or_text", "choice", "hidden", "other"]
    evidence_document: Identifier
    start: Annotated[int, Field(ge=0)]
    end: Annotated[int, Field(gt=0)]
    quote: Annotated[str, Field(min_length=1, max_length=8000)]


class FormObservation(Strict):
    contract_version: Literal["application-form-observation.v1"]
    platform: Literal["greenhouse", "toss"]
    source_key: Identifier
    application_url: Annotated[str, Field(max_length=2048)]
    observed_at: str
    status: Literal["observed", "needs_review", "needs_auth", "blocked", "unavailable"]
    scope: Literal["application_form"]
    visibility: Literal["public"]
    coverage: Literal["initial_public_form_only"]
    unread_reasons: Annotated[list[Identifier], Field(min_length=1, max_length=32)]
    documents: Annotated[list[Document], Field(max_length=3)]
    questions: Annotated[list[ObservedQuestion], Field(max_length=256)]
    form_revision: Digest
    observation_sha256: Digest
    central_binding: None
    review_approved: Literal[False]
    no_questions_confirmed: Literal[False]
    drafting_authorized: Literal[False]
    submission_authorized: Literal[False]

    @field_validator("observed_at")
    @classmethod
    def timezone_required(cls, value):
        aware_time(value)
        return value

    @model_validator(mode="after")
    def integrity(self):
        docs = {d.document_id: d for d in self.documents}
        if len(docs) != len(self.documents) or any(text_sha256(d.text) != d.sha256 for d in self.documents):
            raise ValueError("관찰 문서 무결성 오류")
        if len({q.question_ref for q in self.questions}) != len(self.questions):
            raise ValueError("문항 참조 중복")
        for question in self.questions:
            doc = docs.get(question.evidence_document)
            if not doc or doc.text[question.start : question.end] != question.quote:
                raise ValueError("문항 근거 구간 오류")
            if question.label != question.quote:
                raise ValueError("문항과 근거 불일치")
        data = self.model_dump()
        if self.form_revision != form_revision(data) or self.observation_sha256 != observation_hash(data):
            raise ValueError("관찰 해시 오류")
        return self


def form_revision(data: dict) -> str:
    """관찰 시각을 제외해 같은 양식의 재조회가 버전 변경이 되지 않게 한다."""
    return canonical_sha256(
        {
            k: data[k]
            for k in (
                "contract_version",
                "platform",
                "source_key",
                "application_url",
                "scope",
                "visibility",
                "coverage",
                "status",
                "unread_reasons",
                "documents",
                "questions",
            )
        }
    )


def observation_hash(data: dict) -> str:
    return canonical_sha256({k: v for k, v in data.items() if k != "observation_sha256"})


def seal_observation(data: dict) -> FormObservation:
    data = {**data, "form_revision": form_revision(data)}
    data["observation_sha256"] = observation_hash(data)
    return FormObservation.model_validate(data)

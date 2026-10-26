"""runner의 최소 관찰과 중앙 연결 계약. 쿠키·답변·중앙 ID 발급은 이 계층 밖이다."""

import re
from typing import Annotated, Literal
from urllib.parse import parse_qsl, urlsplit

from pydantic import Field, field_validator, model_validator

from .form_contract import ApplicationRef, FormContext, unique
from .intake_contract import Digest, Identifier, Strict, aware_time, canonical_sha256


def safe_url(value: str) -> str:
    parsed = urlsplit(value)
    allowed = {"www.samsungcareers.com": {"no"}, "samsungcareers.com": {"no"},
               "careers.lg.com": {"id"}, "talent.hyundai.com": {"recuYy", "recuType", "recuCls"}}
    params = parse_qsl(parsed.query, keep_blank_values=True)
    query_ok = (not parsed.query or bool(params) and len(params) == len({k for k, _ in params})
                and all(k in allowed.get(parsed.hostname, set()) and re.fullmatch(r"[A-Za-z0-9_-]{1,40}", v)
                        for k, v in params))
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password
            or not query_ok or parsed.fragment or parsed.port not in (None, 443)
            or any(c.isspace() or ord(c) < 32 for c in value)):
        raise ValueError("세션 토큰 없는 HTTPS 양식 주소가 필요하다")
    return value


class Selection(Strict):
    key: Identifier
    value: Identifier


class RenderedField(Strict):
    control_ref: Identifier
    label: Annotated[str, Field(min_length=1, max_length=8000)]
    description: Annotated[str, Field(max_length=8000)]
    control_type: Literal["text", "textarea", "select", "radio", "checkbox", "file", "other"]
    required: bool | None
    html_maxlength: Annotated[int, Field(ge=0, le=1_000_000)] | None
    choices: Annotated[list[Annotated[str, Field(max_length=8000)]], Field(max_length=512)]


class RenderedStage(Strict):
    stage_ref: Identifier
    form_present: bool
    fields: Annotated[list[RenderedField], Field(max_length=256)]
    unread_reasons: Annotated[list[Identifier], Field(max_length=32)]

    @model_validator(mode="after")
    def consistent(self):
        unique([f.control_ref for f in self.fields])
        if not self.form_present and self.fields:
            raise ValueError("없는 폼의 문항")
        return self


class SessionFormCapture(Strict):
    contract_version: Literal["session-form-capture.v1"]
    capture_ref: Identifier
    runner_job_ref: Identifier
    owner_id: Identifier
    session_ref: Identifier  # opaque ID만 전달. storage_state/쿠키/세션 파일 경로 금지
    source_key: Identifier
    source_position_key: Identifier
    application_url: Annotated[str, Field(max_length=2048)]
    observed_at: str
    access: Literal["authenticated", "needs_auth", "blocked", "unreadable"]
    selections: Annotated[list[Selection], Field(max_length=32)]
    stages: Annotated[list[RenderedStage], Field(max_length=16)]
    unread_reasons: Annotated[list[Identifier], Field(max_length=32)]
    capture_sha256: Digest

    _url = field_validator("application_url")(safe_url)

    @field_validator("observed_at")
    @classmethod
    def timestamp(cls, value):
        aware_time(value)
        return value

    @model_validator(mode="after")
    def consistent(self):
        unique([s.key for s in self.selections])
        unique([s.stage_ref for s in self.stages])
        if self.access != "authenticated" and self.stages:
            raise ValueError("인증 미확인 상태의 개인 관찰은 반환하지 않는다")
        if sum(len(s.fields) for s in self.stages) > 256:
            raise ValueError("필드 한도")
        if capture_hash(self.model_dump()) != self.capture_sha256:
            raise ValueError("관찰 해시 오류")
        return self


class CentralFormBinding(Strict):
    """인증된 중앙 응답 전용. 클라이언트가 보낸 객체를 그대로 사용하면 안 된다."""

    contract_version: Literal["central-form-binding.v1"]
    binding_ref: Identifier
    binding_revision: Identifier
    application: ApplicationRef
    runner_job_ref: Identifier
    session_ref: Identifier
    source_key: Identifier
    source_position_key: Identifier
    application_url: Annotated[str, Field(max_length=2048)]
    issued_at: str
    expires_at: str
    selections: Annotated[list[Selection], Field(max_length=32)]
    expected_stage_refs: Annotated[list[Identifier], Field(min_length=1, max_length=16)]
    # 중앙에서 검수한 필드 의미. textarea라는 이유로 이력서 대안을 자소서로 승격하지 않는다.
    field_kinds: dict[Identifier, Literal["essay", "profile", "attachment", "consent", "other"]]
    context: FormContext

    _url = field_validator("application_url")(safe_url)

    @model_validator(mode="after")
    def consistent(self):
        unique([s.key for s in self.selections])
        unique(self.expected_stage_refs)
        if len(self.field_kinds) > 256:
            raise ValueError("필드 한도")
        if aware_time(self.issued_at) >= aware_time(self.expires_at):
            raise ValueError("중앙 연결 시간 오류")
        if (aware_time(self.expires_at) - aware_time(self.issued_at)).total_seconds() > 300:
            raise ValueError("중앙 연결은 최대 5분")
        app, ctx = self.application, self.context
        if app.owner_id != ctx.principal_id or any(
            getattr(app, k) != getattr(ctx, k)
            for k in ("application_ref", "posting_ref", "position_ref", "branch_ref")
        ):
            raise ValueError("중앙 연결 내부 대상 불일치")
        return self


def capture_hash(data: dict) -> str:
    return canonical_sha256({k: v for k, v in data.items() if k != "capture_sha256"})


def seal_capture(data: dict) -> SessionFormCapture:
    return SessionFormCapture.model_validate({**data, "capture_sha256": capture_hash(data)})

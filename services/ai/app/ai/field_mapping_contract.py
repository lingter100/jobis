"""현재 양식과 허용 자료의 명시적 연결을 받는 내부 CPU 계약."""

from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator

from .form_contract import DraftBinding, FormContext, FormRequest, unique
from .intake_contract import Digest, Identifier, Strict, canonical_sha256


class FileValue(Strict):
    # 로컬 경로·다운로드 URL·파일 내용은 받지 않는다.
    file_ref: Identifier
    sha256: Digest
    size_bytes: Annotated[int, Field(ge=0, le=1_000_000_000)]
    extension: Annotated[str, Field(pattern=r"^[A-Za-z0-9]{1,16}$")]


class Material(Strict):
    material_ref: Identifier
    owner_id: Identifier
    revision: Identifier
    kind: Literal["profile", "answer", "file"]
    value: Annotated[str, Field(max_length=100_000)] | int | bool | None
    file: FileValue | None
    answer_binding: DraftBinding | None
    answer_application_ref: Identifier | None
    evidence_refs: Annotated[list[Identifier], Field(min_length=1, max_length=32)]

    _unique_evidence = field_validator("evidence_refs")(unique)

    @model_validator(mode="after")
    def consistent_kind(self):
        if self.kind == "file":
            if self.file is None or self.value is not None:
                raise ValueError("첨부는 참조와 검증된 메타데이터만 사용한다")
        elif self.file is not None:
            raise ValueError("문자·프로필에는 첨부를 넣지 않는다")
        if self.kind == "answer":
            if not isinstance(self.value, str) or self.answer_binding is None or self.answer_application_ref is None:
                raise ValueError("답변은 원문과 지원 작업·문항 연결이 필요하다")
            if self.answer_binding.draft_ref != self.material_ref:
                raise ValueError("다른 초안의 연결이다")
        elif self.answer_binding is not None or self.answer_application_ref is not None:
            raise ValueError("답변 외 자료에는 초안 연결을 넣지 않는다")
        return self


def material_sha256(material: dict) -> str:
    """값·파일 메타데이터·소유자·근거·연결을 포함한 전체 자료의 canonical 해시."""
    return canonical_sha256({"contract_version": "field-mapping.v1", "material": material})


class FieldBinding(Strict):
    field_ref: Identifier
    material_refs: Annotated[list[Identifier], Field(max_length=32)]

    _unique_refs = field_validator("material_refs")(unique)


class MappingRequest(Strict):
    contract_version: Literal["field-mapping.v1"]
    form: FormRequest
    materials: Annotated[list[Material], Field(max_length=256)]
    bindings: Annotated[list[FieldBinding], Field(max_length=256)]

    @model_validator(mode="after")
    def unique_ids(self):
        unique([m.material_ref for m in self.materials])
        unique([b.field_ref for b in self.bindings])
        refs = {m.material_ref for m in self.materials}
        if any(not set(b.material_refs) <= refs for b in self.bindings):
            raise ValueError("전달되지 않은 자료 참조")
        return self


class CurrentMaterial(Strict):
    material_ref: Identifier
    revision: Identifier
    sha256: Digest


class VerifiedBinding(Strict):
    field_ref: Identifier
    material_ref: Identifier


class LengthPolicy(Strict):
    field_ref: Identifier
    mode: Literal["unicode_code_points", "utf16_code_units", "utf8_bytes"]
    whitespace: Literal["preserve", "exclude_ascii_space", "exclude_unicode_whitespace"]


class MappingContext(Strict):
    """서버가 권한·현재 버전·의미 연결·계산 규칙을 확인한 상태. 요청에서 복사 금지."""

    form: FormContext
    materials: Annotated[list[CurrentMaterial], Field(max_length=256)]
    verified_bindings: Annotated[list[VerifiedBinding], Field(max_length=2048)]
    length_policies: Annotated[list[LengthPolicy], Field(max_length=256)]

    @model_validator(mode="after")
    def unique_ids(self):
        unique([m.material_ref for m in self.materials])
        unique([(b.field_ref, b.material_ref) for b in self.verified_bindings])
        unique([p.field_ref for p in self.length_policies])
        return self

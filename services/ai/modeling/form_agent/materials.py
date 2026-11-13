"""실행기에만 원문·파일 경로를 보관하고 모델에는 승인 자료 설명을 준다."""

import hashlib
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Material:
    ref: str
    kind: str
    label: str
    owner: str
    application: str
    revision: str
    sha256: str
    value: str | bool | None = None
    path: Path | None = None
    question: str | None = None
    media_type: str | None = None
    approved: bool = False
    purpose: str | None = None

    def content_hash(self):
        if self.kind == "file":
            if self.path is None or not self.path.is_file():
                raise ValueError("FILE_MISSING")
            return hashlib.sha256(self.path.read_bytes()).hexdigest()
        return hashlib.sha256(str(self.value).encode("utf-8")).hexdigest()

    def catalog(self):
        result = {"material_ref": self.ref, "kind": self.kind, "label": self.label, "question": self.question,
                "characters": len(self.value) if isinstance(self.value, str) else None,
                "utf16_units": len(self.value.encode("utf-16-le"))//2 if isinstance(self.value, str) else None,
                "boolean": self.value if isinstance(self.value, bool) else None,
                "media_type": self.media_type, "application": self.application}
        if self.purpose is not None:
            result["purpose"] = self.purpose
        return result


class Materials:
    def __init__(self, values: list[Material], owner: str, application: str):
        self.values = {v.ref: v for v in values}
        if len(self.values) != len(values):
            raise ValueError("DUPLICATE_MATERIAL")
        self.owner, self.application = owner, application
        for value in values:
            self.verify(value.ref)

    def verify(self, ref):
        if ref not in self.values:
            raise ValueError("MATERIAL_UNKNOWN")
        m = self.values[ref]
        if not m.approved or m.owner != self.owner or m.application != self.application or not m.revision:
            raise ValueError("MATERIAL_NOT_AUTHORIZED")
        if m.content_hash() != m.sha256:
            raise ValueError("MATERIAL_CHANGED")
        return m

    def catalog(self):
        return [self.verify(ref).catalog() for ref in self.values]

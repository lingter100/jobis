"""인계 폴더를 읽기 전용으로 검사한다. 압축 해제·코드 실행·receipt 생성은 하지 않는다."""

import hashlib
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Annotated, Literal

from pydantic import Field, ValidationError, field_validator, model_validator

from .intake_contract import Artifact, Digest, Identifier, Snapshot, Strict, canonical_sha256
from .v3_payload import InvalidOutput, parse_raw_json

MAX_MANIFEST_BYTES = 1_000_000
MAX_BUNDLE_BYTES = 64_000_000
MAX_JSON_BYTES = 2_000_000


class BundleError(ValueError):
    """원문·운영 경로를 포함하지 않는 검수 오류."""

    def __init__(self, code: str, path: str):
        self.code, self.path = code, path
        super().__init__(code)


class FileRef(Strict):
    path: Annotated[str, Field(min_length=1, max_length=240)]
    sha256: Digest
    size_bytes: Annotated[int, Field(ge=0, le=16_000_000)]

    @field_validator("path")
    @classmethod
    def relative_file(cls, value):
        parts = value.split("/")
        if any(part in {"", ".", ".."} or part.endswith((" ", ".")) for part in parts):
            raise ValueError("정규화된 상대 경로 필요")
        if any(c in value for c in '\\:*?"<>|') or any(ord(c) < 32 for c in value):
            raise ValueError("지원하지 않는 경로")
        reserved = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}
        if any(part.split(".")[0].upper() in reserved for part in parts):
            raise ValueError("장치 경로 금지")
        return value


class ImageFile(Strict):
    image_id: Identifier
    file: FileRef


class Sample(Strict):
    request_id: Identifier
    snapshot: FileRef
    record: FileRef
    receipt: FileRef | None
    images: Annotated[list[ImageFile], Field(max_length=64)]


class ArtifactFiles(Strict):
    prompt: FileRef | None
    schema_file: FileRef | None = Field(alias="schema")
    sampling: FileRef | None
    runtime_notes: FileRef | None


class HandoffManifest(Strict):
    bundle_version: Literal["posting-handoff.v1"]
    bundle_id: Identifier
    run_id: Identifier
    data_kind: Literal["real", "synthetic"]
    artifact: Artifact
    artifact_files: ArtifactFiles
    samples: Annotated[list[Sample], Field(min_length=1, max_length=100)]

    @model_validator(mode="after")
    def unique_requests(self):
        ids = [sample.request_id for sample in self.samples]
        if len(ids) != len(set(ids)):
            raise ValueError("요청 ID 중복")
        for sample in self.samples:
            images = [image.image_id for image in sample.images]
            if len(images) != len(set(images)):
                raise ValueError("이미지 ID 중복")
        return self


class UnboundSample(Sample):
    sample_id: Identifier
    request_id: None
    receipt: None


class UnboundManifest(HandoffManifest):
    """실행 원장이 없는 보존 자료. 서비스 요청으로 해석하지 않는 명시적 확장."""

    binding: Literal["unbound"]
    run_id: None
    samples: Annotated[list[UnboundSample], Field(min_length=1, max_length=100)]

    @model_validator(mode="after")
    def unique_requests(self):
        ids = [sample.sample_id for sample in self.samples]
        if len(ids) != len(set(ids)):
            raise ValueError("표본 ID 중복")
        for sample in self.samples:
            ids = [image.image_id for image in sample.images]
            if len(ids) != len(set(ids)):
                raise ValueError("이미지 ID 중복")
        return self


class UnboundSnapshot(Snapshot):
    snapshot_id: None
    normalizer_version: Identifier | None
    observed_at: None
    scope: Literal["posting"]
    completeness: Literal["unknown"]

    @field_validator("observed_at")
    @classmethod
    def timezone_required(cls, value):
        return value


@dataclass(frozen=True)
class LoadedSample:
    request_id: str | None
    snapshot: dict
    record: dict
    receipt: dict | None
    sample_id: str | None = None


@dataclass(frozen=True)
class LoadedBundle:
    manifest: HandoffManifest | UnboundManifest
    manifest_sha256: str
    samples: list[LoadedSample]
    issues: list[dict]


def read_bounded(path: Path, limit: int, context: str) -> bytes:
    try:
        if not path.is_file():
            raise BundleError("FILE_MISSING", context)
        with path.open("rb") as stream:
            data = stream.read(limit + 1)
    except OSError as exc:
        raise BundleError("FILE_UNREADABLE", context) from exc
    if len(data) > limit:
        raise BundleError("FILE_TOO_LARGE", context)
    return data


def json_object(data: bytes, context: str) -> dict:
    try:
        result = parse_raw_json(data.decode("utf-8"))
        if not isinstance(result, dict):
            raise TypeError("객체 필요")
        return result
    except (UnicodeError, ValueError, TypeError, InvalidOutput, RecursionError) as exc:
        raise BundleError("INVALID_JSON", context) from exc


class _Files:
    def __init__(self, root: Path):
        self.root = root.resolve(strict=True)
        self.cache: dict[str, bytes] = {}
        self.total = 0

    def read(self, ref: FileRef, context: str, *, json_file=False) -> bytes:
        path = self.root.joinpath(*PurePosixPath(ref.path).parts)
        # 외부 링크를 따라 읽기 전에 경로를 검사한다. 실행 중 폴더 수정은 허용하지 않는 계약이다.
        try:
            if path.is_symlink() or any(p.is_symlink() for p in path.parents if p != self.root):
                raise BundleError("UNSAFE_PATH", context)
            resolved = path.resolve(strict=True)
        except OSError as exc:
            raise BundleError("FILE_MISSING", context) from exc
        if not resolved.is_relative_to(self.root):
            raise BundleError("UNSAFE_PATH", context)
        if ref.path not in self.cache:
            remaining = MAX_BUNDLE_BYTES - self.total
            limit = min(ref.size_bytes, remaining, MAX_JSON_BYTES if json_file else 16_000_000)
            data = read_bounded(resolved, limit, context)
            self.cache[ref.path] = data
            self.total += len(data)
        data = self.cache[ref.path]
        if len(data) != ref.size_bytes or hashlib.sha256(data).hexdigest() != ref.sha256:
            raise BundleError("FILE_HASH_MISMATCH", context)
        if json_file and len(data) > MAX_JSON_BYTES:
            raise BundleError("FILE_TOO_LARGE", context)
        return data

    def object(self, ref: FileRef, context: str) -> dict:
        return json_object(self.read(ref, context, json_file=True), context)


def load_bundle(directory: Path, *, allow_unbound=False) -> LoadedBundle:
    """manifest에 명시된 자료만 읽는다. 모델 코드·노트북·가중치를 가져오거나 실행하지 않는다."""
    try:
        files = _Files(directory)
        manifest_path = files.root / "manifest.json"
        if manifest_path.is_symlink():
            raise BundleError("UNSAFE_PATH", "manifest")
        encoded = read_bounded(manifest_path, MAX_MANIFEST_BYTES, "manifest")
        value = json_object(encoded, "manifest")
        unbound = value.get("binding") == "unbound"
        if unbound and not allow_unbound:
            raise BundleError("UNBOUND_REVIEW_REQUIRED", "manifest.binding")
        manifest = (UnboundManifest if unbound else HandoffManifest).model_validate(value)
        issues = []
        for role in ("prompt", "schema", "sampling", "runtime_notes"):
            ref = getattr(manifest.artifact_files, "schema_file" if role == "schema" else role)
            if ref is None:
                issues.append({"code": "ARTIFACT_FILE_MISSING", "path": f"artifact_files.{role}", "severity": "review"})
                continue
            data = files.read(ref, f"artifact_files.{role}", json_file=True)
            if role == "runtime_notes":
                json_object(data, "runtime_notes")
                continue
            if role == "prompt":
                data.decode("utf-8")
                actual = hashlib.sha256(data).hexdigest()
            else:
                actual = canonical_sha256(json_object(data, f"artifact_files.{role}"))
            expected = getattr(manifest.artifact, "config_sha256" if role == "sampling" else role + "_sha256")
            if expected is None:
                issues.append({"code": "ARTIFACT_HASH_MISSING", "path": f"artifact.{role}", "severity": "review"})
            elif expected != actual:
                raise BundleError("ARTIFACT_HASH_MISMATCH", f"artifact_files.{role}")
        samples = []
        for i, sample in enumerate(manifest.samples):
            context = f"samples[{i}]"
            snapshot_type = UnboundSnapshot if unbound else Snapshot
            snapshot = snapshot_type.model_validate(files.object(sample.snapshot, context + ".snapshot"))
            images = {image.image_id: image.sha256 for image in snapshot.images}
            provided = {image.image_id: image.file.sha256 for image in sample.images}
            if images != provided:
                raise BundleError("IMAGE_MANIFEST_MISMATCH", context + ".images")
            for image in sample.images:
                files.read(image.file, context + ".images")
            samples.append(
                LoadedSample(
                    request_id=sample.request_id,
                    snapshot=snapshot.model_dump(),
                    record=files.object(sample.record, context + ".record"),
                    receipt=files.object(sample.receipt, context + ".receipt") if sample.receipt is not None else None,
                    sample_id=sample.sample_id if unbound else None,
                )
            )
        return LoadedBundle(manifest, hashlib.sha256(encoded).hexdigest(), samples, issues)
    except ValidationError as exc:
        raise BundleError(
            "INVALID_BUNDLE", ".".join(str(p) for p in exc.errors(include_input=False)[0]["loc"])
        ) from exc
    except (OSError, UnicodeError, RecursionError, ValueError) as exc:
        if isinstance(exc, BundleError):
            raise
        raise BundleError("INVALID_BUNDLE", "bundle") from exc

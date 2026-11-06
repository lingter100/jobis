"""지원 대상·현재 승인·이력 항목으로 제한한 실험용 자료 뷰. 중앙 인증 구현은 아니다."""

import hashlib
import json
from collections.abc import Callable
from dataclasses import dataclass

from .materials import Material


@dataclass(frozen=True)
class Target:
    owner: str
    application: str
    company: str
    posting: str
    position: str
    form_revision: str

    def __post_init__(self):
        if any(not isinstance(value, str) or not value.strip() for value in vars(self).values()):
            raise ValueError("TARGET_INCOMPLETE")


@dataclass(frozen=True)
class Slot:
    step: str
    group: str = ""
    entry: str = ""

    def __post_init__(self):
        if not self.step or bool(self.group) != bool(self.entry):
            raise ValueError("SLOT_INCOMPLETE")


@dataclass(frozen=True)
class Grant:
    target: Target
    slot: Slot
    material_ref: str
    revision: str
    sha256: str
    metadata_sha256: str


def metadata_hash(material):
    """본문·경로를 제외한 의미 설명/종류/버전도 승인 대상에 결합한다."""
    payload = {**material.catalog(), 'owner': material.owner, 'revision': material.revision,
               'content_sha256': material.sha256}
    return hashlib.sha256(json.dumps(payload, sort_keys=True, ensure_ascii=False,
                                    separators=(',', ':')).encode()).hexdigest()


@dataclass(frozen=True)
class Authority:
    target: Target
    grants: tuple[Grant, ...]


class ScopedMaterials:
    """독립 호출 계층이 매번 공급하는 현재 권한으로 후보와 실행을 모두 제한한다.

    페이지/모델 출력에서 Authority를 만들지 않는다. 일반 이력도 지원 건별 명시 승인이 필요하다.
    동일 원문이라도 다른 회사·직무·양식 개정의 승인을 재사용하지 않는다.
    """

    def __init__(self, values: list[Material], target: Target, current: Callable[[], Authority]):
        self.values = {item.ref: item for item in values}
        if len(self.values) != len(values):
            raise ValueError("DUPLICATE_MATERIAL")
        self.target, self.current = target, current

    def authority(self):
        current = self.current()
        if current.target != self.target:
            raise ValueError("TARGET_CHANGED")
        return current

    def for_slot(self, slot: Slot):
        return MaterialView(self, slot)


class MaterialView:
    def __init__(self, store: ScopedMaterials, slot: Slot):
        self.store, self.slot = store, slot

    def grants(self):
        return [g for g in self.store.authority().grants
                if g.target == self.store.target and g.slot == self.slot]

    def verify(self, ref):
        grants = [g for g in self.grants() if g.material_ref == ref]
        if len(grants) != 1 or ref not in self.store.values:
            raise ValueError("MATERIAL_NOT_AUTHORIZED")
        grant, material = grants[0], self.store.values[ref]
        if (not material.approved or material.owner != self.store.target.owner
                or material.application != self.store.target.application):
            raise ValueError("MATERIAL_NOT_AUTHORIZED")
        if (not material.revision or material.revision != grant.revision or material.sha256 != grant.sha256
                or material.content_hash() != grant.sha256 or metadata_hash(material) != grant.metadata_sha256):
            raise ValueError("MATERIAL_CHANGED")
        return material

    def catalog(self):
        refs = [g.material_ref for g in self.grants()]
        if len(refs) != len(set(refs)):
            raise ValueError("DUPLICATE_GRANT")
        return [self.verify(ref).catalog() for ref in refs]

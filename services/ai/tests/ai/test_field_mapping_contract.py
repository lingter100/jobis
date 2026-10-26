from copy import deepcopy

import pytest
from pydantic import ValidationError

from app.ai.field_mapping_contract import MappingContext, MappingRequest, material_sha256
from tests.ai.mapping_fixtures import mapping_case


def test_contract_and_canonical_hash():
    request, context = mapping_case()
    assert MappingRequest.model_validate(request).model_dump() == request
    assert MappingContext.model_validate(context).model_dump() == context
    material = request["materials"][0]
    assert material_sha256(dict(reversed(list(material.items())))) == material_sha256(material)
    changed = deepcopy(material)
    changed["value"] += " "
    assert material_sha256(changed) != material_sha256(material)


@pytest.mark.parametrize(
    "change",
    [
        lambda r: r.update(extra=True),
        lambda r: r.update(contract_version="v2"),
        lambda r: r["materials"].append(deepcopy(r["materials"][0])),
        lambda r: r["bindings"].append(deepcopy(r["bindings"][0])),
        lambda r: r["bindings"][0].update(material_refs=["absent"]),
        lambda r: r["bindings"][0]["material_refs"].append("answer-1"),
        lambda r: r["materials"][0].update(value=False),
        lambda r: r["materials"][0].update(answer_binding=None),
        lambda r: r["materials"][0]["answer_binding"].update(draft_ref="other"),
        lambda r: r["materials"][0].update(answer_application_ref=None),
        lambda r: r["materials"][1].update(value={"name": "nested"}),
        lambda r: r["materials"][1].update(value=3.14),
        lambda r: r["materials"][1].update(evidence_refs=[]),
        lambda r: r["materials"][1].update(answer_binding=r["materials"][0]["answer_binding"]),
        lambda r: r["materials"][1].update(file=r["materials"][2]["file"]),
        lambda r: r["materials"][2].update(value="local-path"),
        lambda r: r["materials"][2].update(file=None),
        lambda r: r["materials"][2]["file"].update(path="C:/secret.pdf"),
        lambda r: r["materials"][2]["file"].update(extension="../pdf"),
        lambda r: r["materials"][2]["file"].update(size_bytes=-1),
        lambda r: r["materials"][2]["file"].update(size_bytes=True),
    ],
)
def test_invalid_request_rejected(change):
    request, _ = mapping_case()
    change(request)
    with pytest.raises(ValidationError):
        MappingRequest.model_validate(request)


@pytest.mark.parametrize(
    "change",
    [
        lambda c: c["materials"].append(deepcopy(c["materials"][0])),
        lambda c: c["verified_bindings"].append(deepcopy(c["verified_bindings"][0])),
        lambda c: c["length_policies"].append(deepcopy(c["length_policies"][0])),
        lambda c: c["length_policies"][0].update(mode="guess"),
    ],
)
def test_duplicate_or_unknown_context_rejected(change):
    _, context = mapping_case()
    change(context)
    with pytest.raises(ValidationError):
        MappingContext.model_validate(context)

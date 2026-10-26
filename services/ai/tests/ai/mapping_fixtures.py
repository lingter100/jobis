"""직접 만든 합성 자료만 사용한다. 실제 프로필·파일·지원서는 포함하지 않는다."""

from app.ai.field_mapping_contract import material_sha256
from tests.ai.form_fixtures import binding, case, field, seal


def refresh(request, context):
    seal(request["form"], context["form"])
    for material in request["materials"]:
        if material["kind"] == "answer":
            material["answer_binding"] = binding(request["form"], material["material_ref"])
    context["materials"] = [
        {"material_ref": m["material_ref"], "revision": m["revision"], "sha256": material_sha256(m)}
        for m in request["materials"]
    ]


def mapping_case():
    form, form_context = case()
    form["snapshot"]["fields"].extend([field("name", "profile"), field("resume", "attachment")])
    form_context["verified_field_refs"] = ["essay-1", "name", "resume"]
    materials = []
    for ref, kind, value in [
        ("answer-1", "answer", "합성 지원 동기입니다.\n둘째 줄."),
        ("name-1", "profile", "합성 사용자"),
        ("file-1", "file", None),
    ]:
        materials.append(
            {
                "material_ref": ref,
                "owner_id": form["application"]["owner_id"],
                "revision": "material-v1",
                "kind": kind,
                "value": value,
                "file": {"file_ref": "synthetic-file", "sha256": "a" * 64, "size_bytes": 1000, "extension": "pdf"}
                if kind == "file"
                else None,
                "answer_binding": None,
                "answer_application_ref": form["application"]["application_ref"] if kind == "answer" else None,
                "evidence_refs": ["synthetic-source-" + ref],
            }
        )
    request = {
        "contract_version": "field-mapping.v1",
        "form": form,
        "materials": materials,
        "bindings": [
            {"field_ref": f, "material_refs": [m]}
            for f, m in [("essay-1", "answer-1"), ("name", "name-1"), ("resume", "file-1")]
        ],
    }
    context = {
        "form": form_context,
        "materials": [],
        "verified_bindings": [
            {"field_ref": b["field_ref"], "material_ref": b["material_refs"][0]} for b in request["bindings"]
        ],
        "length_policies": [{"field_ref": "essay-1", "mode": "unicode_code_points", "whitespace": "preserve"}],
    }
    refresh(request, context)
    return request, context

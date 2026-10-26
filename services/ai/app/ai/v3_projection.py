"""검증한 v3 필드의 서비스 후보 변환. 승인·저장은 호출 계층 책임이다."""

import copy

from .v3_payload import UNITS


def _unknown():
    return {"value": None, "state": "unknown", "evidence_ids": []}


def project_fields(label, request):
    result = {"company": {"name": label["company_name"], "type": label["company_type"]}, "title": label["title"]}
    result["positions"] = [
        dict(job, position_ref=f"{request.snapshot.snapshot_id}:job:{i}") for i, job in enumerate(label["jobs"])
    ]
    result["schedule"] = {
        key: dict(label[source], timezone=_unknown())
        for key, source in (("application_open", "start"), ("application_close", "end"))
    }
    url = label["application_url"]
    result["apply_link"] = copy.deepcopy(url)
    if url["state"] == "known":
        links = [
            link
            for link in request.snapshot.links
            if link.allowed and link.purpose == "application" and link.href == url["value"]
        ]
        result["apply_link"] = dict(url, value=links[0].link_id) if len(links) == 1 else _unknown()
    questions = {
        "status": "partial" if label["questions"]["status"] != "unreadable" else "unreadable",
        "scope": request.snapshot.scope,
        "form_revision": None,
        "items": [],
    }
    for i, item in enumerate(label["questions"]["items"]):
        question = copy.deepcopy(item)
        question.update(
            item_ref=f"{request.snapshot.snapshot_id}:q:{i}",
            required=_unknown(),
            min_length=_unknown(),
            applies_to=_unknown(),
        )
        if question["length_unit"]["state"] == "known":
            question["length_unit"]["value"] = UNITS[question["length_unit"]["value"]]
        questions["items"].append(question)
    result["questions"] = questions
    return {key: copy.deepcopy(result[key]) for key in request.requested_fields}

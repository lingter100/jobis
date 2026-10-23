"""읽기 전용 DB 스냅샷에서 덮어쓸 수 없는 후보 세트를 만든다."""

import hashlib
import html
import json
import math
import random
import re
import sqlite3
import unicodedata
from collections import Counter, defaultdict
from datetime import UTC, datetime
from pathlib import Path

from PIL import Image

from .contract import fingerprint

SEED = 20261022
NORMALIZER = "html-text-v2"
IT_TITLE = re.compile(r"개발|엔지니어|프로그래머|소프트웨어|백엔드|프론트|데이터|AI|QA|전산|developer", re.IGNORECASE)


def sha256(path):
    with Path(path).open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def write_json(path, value):
    Path(path).write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def write_jsonl(path, rows):
    with Path(path).open("x", encoding="utf-8", newline="\n") as stream:
        stream.writelines(json.dumps(row, ensure_ascii=False) + "\n" for row in rows)


def normalize(value):
    return re.sub(r"\s+", "", unicodedata.normalize("NFKC", value or "")).casefold()


def html_to_text(value):
    value = re.sub(r"(?is)<(script|style)\b.*?</\1>", " ", value or "")
    value = re.sub(r"(?i)<\s*(br|/p|/div|/li|/tr|/h[1-6]|/table)\b[^>]*>", "\n", value)
    value = html.unescape(re.sub(r"<[^>]+>", " ", value))
    value = re.sub(r"[^\S\n]+", " ", value)
    return re.sub(r"\s*\n\s*", "\n", value).strip()


def read_source(data_dir):
    db_path = Path(data_dir, "jobs.db").resolve()
    # backup API로 WAL까지 일관된 읽기 스냅샷을 확보한다. 원본 DB를 만들거나 수정하지 않는다.
    with (
        sqlite3.connect(db_path.as_uri() + "?mode=ro", uri=True) as source,
        sqlite3.connect(":memory:") as snapshot,
    ):
        source.backup(snapshot)
        snapshot.row_factory = sqlite3.Row
        rows = [
            dict(r)
            for r in snapshot.execute("""
            SELECT p.id, p.source, p.title, p.org, p.url, p.posted_date, p.due_date,
                   g.group_id, d.html
            FROM postings p JOIN posting_details d ON d.posting_id = p.id AND d.status = 'ok'
            LEFT JOIN posting_groups g ON g.posting_id = p.id ORDER BY p.id
        """)
        ]
        questions = {
            r[0]: json.loads(r[1]) for r in snapshot.execute("SELECT posting_id, questions FROM posting_questions")
        }
        digest = hashlib.sha256(snapshot.serialize()).hexdigest()
    if len({r["id"] for r in rows}) != len(rows):
        raise ValueError("posting_groups 중복: 공고당 하나의 원본 행을 확인하세요")
    return rows, questions, digest


def connected_groups(items):
    """기업·기존 묶음·원문/이미지 복제·검수한 템플릿의 전이적 연결을 보존한다."""
    parent = {item["id"]: item["id"] for item in items}

    def find(key):
        while parent[key] != key:
            parent[key] = parent[parent[key]]
            key = parent[key]
        return key

    seen = {}
    for item in items:
        keys = [
            ("company", normalize(item["org"])),
            ("old_group", item.get("old_group")),
            ("text", fingerprint(normalize(item["text"])) if item["text"] else None),
            ("image", item.get("image_sha256")),
            ("template", item.get("template_group")),
        ]
        for key in keys:
            if key[1] in (None, ""):
                continue
            if key in seen:
                a, b = find(item["id"]), find(seen[key])
                parent[max(a, b)] = min(a, b)
            else:
                seen[key] = item["id"]
    groups = defaultdict(list)
    for item in items:
        item["group"] = str(find(item["id"]))
        groups[item["group"]].append(item)
    return groups


def cap_families(rows, maximum=0.5, work24_maximum=0.4):
    """목표 건수가 아닌 최종 실제 분모로 비율을 검사한다. 부족하면 제거하고 보고한다."""
    result = list(rows)
    while result:
        counts = Counter(r["family"] for r in result)
        offenders = {
            family
            for family, count in counts.items()
            if count / len(result) > (work24_maximum if family == "work24" else maximum)
        }
        if not offenders:
            break
        result.pop(next(i for i in range(len(result) - 1, -1, -1) if result[i]["family"] in offenders))
    return result


def split_items(items, heldout_families, n_eval=200, n_holdout=50, n_dev=75, n_train=4000, n_pilot=30):
    if not 0 <= n_holdout <= n_eval or not 0 <= n_pilot <= n_dev:
        raise ValueError("invalid_split_targets")
    if any(n < 0 for n in (n_eval, n_holdout, n_dev, n_train, n_pilot)):
        raise ValueError("negative_split_target")
    groups = connected_groups(items)
    rng = random.Random(SEED)
    keys = sorted(groups)
    rng.shuffle(keys)
    heldout = {key for key, rows in groups.items() if any(r["family"] in heldout_families for r in rows)}
    assigned = set()

    def pick(count, allowed, per_org, split):
        result, companies = [], Counter()
        # 출처·형식 순환으로 단일 출처가 앞을 독점하지 않게 한다.
        queues = defaultdict(list)
        for key in keys:
            if key not in assigned and key in allowed:
                for row in groups[key]:
                    if split != "heldout" or row["family"] in heldout_families:
                        queues[(row["family"], row["mode"])].append(row)
        while len(result) < count and any(queues.values()):
            for stratum in sorted(queues):
                if not queues[stratum] or len(result) >= count:
                    continue
                row = queues[stratum].pop()
                company = normalize(row["org"]) or f"unknown:{row['id']}"
                if row["group"] in assigned or companies[company] >= per_org:
                    continue
                result.append(row)
                companies[company] += 1
        assigned.update(r["group"] for r in result)
        return result

    held = pick(n_holdout, heldout, 1, "heldout")
    known = pick(n_eval - n_holdout, set(keys) - heldout, 1, "eval")
    dev = pick(n_dev, set(keys) - heldout, 1, "dev")
    train = cap_families(pick(n_train, set(keys) - heldout, 3, "train"))
    splits = {"eval": held + known, "dev": dev, "pilot": dev[:n_pilot], "train": train}
    for name, rows in splits.items():
        for row in rows:
            row.setdefault("split", "dev" if name == "pilot" else name)
            row["evaluation_stratum"] = "heldout_family" if row in held else "known_family"
    return splits, {"eval": n_eval, "heldout": n_holdout, "dev": n_dev, "pilot": n_pilot, "train": n_train}


def tile_image(path, out_dir, item_id, tile_height=1400, overlap=200, max_tiles=16):
    with Image.open(path) as source:
        image = source.convert("RGB")
        starts = list(range(0, max(1, image.height - overlap), tile_height - overlap))
        if len(starts) > max_tiles:
            return [], "image_overflow_requires_sections"
        result = []
        for index, top in enumerate(starts):
            tile = image.crop((0, top, image.width, min(top + tile_height, image.height)))
            target = out_dir / f"{item_id}-{index}.png"
            tile.save(target)
            result.append(
                {
                    "id": f"image-{index}",
                    "path": str(target.resolve()),
                    "sha256": sha256(target),
                    "width": tile.width,
                    "height": tile.height,
                    "source_y": top,
                }
            )
    return result, None


def build_dataset(data_dir, out_dir, reviews_path=None, heldout_families=(), **targets):
    data_dir, out_dir = Path(data_dir).expanduser(), Path(out_dir).expanduser()
    rows, questions, db_sha = read_source(data_dir)
    reviews = json.loads(Path(reviews_path).read_text(encoding="utf-8")) if reviews_path else {}
    out_dir.mkdir(parents=True, exist_ok=False)
    (out_dir / "tiles").mkdir()
    items = []
    for row in rows:
        review = reviews.get(str(row["id"]), {})
        text = html_to_text(row.pop("html"))
        capture = data_dir / "posting_images" / f"{row['id']}.jpg"
        capture_sha = sha256(capture) if capture.exists() else None
        mode = review.get("input_mode", "text" if len(text) >= 300 else "image")
        if mode not in {"text", "image"}:
            raise ValueError("invalid_input_mode")
        images, reasons = [], []
        if mode == "image":
            if capture.exists():
                images, issue = tile_image(capture, out_dir / "tiles", row["id"])
                if issue:
                    reasons.append(issue)
            else:
                reasons.append("missing_image")
        if capture_sha is not None and sha256(capture) != capture_sha:
            raise ValueError("capture_changed_during_build: create a new version from stable input")
        if not text and mode == "text":
            reasons.append("empty_text")
        if len(text) > 12000:
            reasons.append("text_overflow_requires_sections")
        if review.get("input_reviewed") is not True:
            reasons.append("input_coverage_unreviewed")
        rights = review.get("rights", {})
        if rights.get("evaluate") != "allowed":
            reasons.append("evaluation_rights_unconfirmed")
        coverage = review.get("coverage", "unverified")
        scope = review.get("scope", "posting")
        if coverage not in {"complete", "partial", "requires_auth", "unreadable", "unverified"}:
            raise ValueError("invalid_coverage")
        if scope not in {"posting", "public_application_form", "authenticated_application_form"}:
            raise ValueError("invalid_scope")
        item = {
            **row,
            "old_group": row["group_id"],
            "text": text,
            "mode": mode,
            "family": review.get("family", "group" if row["source"].startswith("group:") else row["source"]),
            "template_group": review.get("template_group"),
            "group_reviewed": review.get("group_reviewed", False),
            "is_it": review.get("is_it", bool(IT_TITLE.search(row["title"] or ""))),
            "it_label_reviewed": "is_it" in review,
            "scope": scope,
            "coverage": coverage,
            "rights": rights,
            "documents": [{"id": "body", "text": text}],
            "images": images,
            "image_sha256": capture_sha,
            "rule_questions": questions.get(row["id"], []),
            "blocked_reasons": reasons,
            "normalizer": NORMALIZER,
            "review": review,
        }
        item["input_sha256"] = fingerprint(item)
        items.append(item)
    splits, requested = split_items(items, set(heldout_families), **targets)
    for name, selected in splits.items():
        write_jsonl(out_dir / f"manifest_{name}.jsonl", selected)
    write_jsonl(out_dir / "inventory.jsonl", items)
    actual = {name: len(selected) for name, selected in splits.items()}
    actual["heldout"] = sum(i["evaluation_stratum"] == "heldout_family" for i in splits["eval"])
    report = {
        "status": "candidate_not_frozen",
        "created_at": datetime.now(UTC).isoformat(),
        "db_snapshot_sha256": db_sha,
        "review_sha256": fingerprint(reviews),
        "seed": SEED,
        "normalizer": NORMALIZER,
        "targets": requested,
        "actual": actual,
        "shortfalls": {key: max(0, value - actual[key]) for key, value in requested.items()},
        "heldout_families": sorted(heldout_families),
        "gold_count": 0,
        "training_authorized": False,
        "near_duplicate_audit_required": True,
        "split_reports": {},
        "manifest_hashes": {},
    }
    for name, selected in splits.items():
        report["manifest_hashes"][name] = sha256(out_dir / f"manifest_{name}.jsonl")
        report["split_reports"][name] = {
            "families": dict(Counter(i["family"] for i in selected)),
            "modes": dict(Counter(i["mode"] for i in selected)),
            "it_count_heuristic_or_reviewed": sum(i["is_it"] for i in selected),
            "it_target_shortfall": max(
                0, math.ceil(len(selected) * (0.6 if name == "train" else 0.7)) - sum(i["is_it"] for i in selected)
            ),
            "blocked": dict(Counter(reason for i in selected for reason in i["blocked_reasons"])),
            "unreviewed_groups": sum(not i["group_reviewed"] for i in selected),
            "training_rights_allowed": sum(i["rights"].get("train") == "allowed" for i in selected),
        }
    write_json(out_dir / "build_info.json", report)
    return report

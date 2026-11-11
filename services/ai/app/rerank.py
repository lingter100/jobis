"""AI 정밀 추천: 맞춤 추천 상위 후보를 GPU 작업자의 8B 모델이 다시 판정해 순위를 바꾼다 (S15P31B103-348, EXP-0170).

EXP-0036에서 LLM 재순위가 상위 10개 관련도를 크게 올렸다(nDCG@10 0.580 → 8B 0.752). CPU 경로는 지연 기준을
넘지 못했다(EXP-0037~0039). 그래서 문장 해석 작업자(ADR-0147)가 Device0에 상주시킨 8B 모델을 함께 쓴다.

- 작업자에게는 서버가 만든 글만 보낸다: 구직자 글(조건·기술·핵심어·경험 앞부분)과 후보 공고 요약. 사용자 ID는 넣지 않는다.
- 모델 출력은 믿지 않는다. 점수는 0~10 범위의 수만 쓰고, 근거 문장은 보낸 공고 요약에 글자 그대로 있을 때만 보여 준다
  (EXP-0036: 8B 근거의 39%가 원문과 달랐다). 판단 문장도 근거가 확인된 것만 보여 준다.
- 정렬: 문장 핵심어 묶음(EXP-0168)을 먼저 두고, 묶음 안에서 점수 높은 순, 같은 점수는 기존 순위.
"""
import json
import re

CANDIDATES = 30            # 재순위할 추천 상위 공고 수 (EXP-0036과 같다)
MAX_SEEKER_CHARS = 1500    # 작업자 모델 길이(8192토큰) 안에 구직자 글 + 공고 요약 + 지침이 들어가게 자른다
MAX_EXPERIENCE_CHARS = 600
MAX_POSTING_CHARS = 1800
MAX_SENTENCE_CHARS = 150
MAX_REQUIREMENTS = 8
MAX_PREFERRED = 5
MIN_SCORED = 0.8           # 후보의 80% 이상에 점수가 있어야 재순위를 쓴다
MIN_EVIDENCE_CHARS = 6
CONDITION_KEYS = ("categories", "employmentTypes", "companyTypes", "regions")

_SPACE = re.compile(r"\s+")


def _norm(text):
    return _SPACE.sub(" ", str(text or "")).strip()


def _cut(text, limit):
    text = _norm(text)
    return text if len(text) <= limit else text[: limit - 1] + "…"


def seeker_text(conditions, profile):
    """구직자 글. EXP-0036 rerank_llm.user_text와 같은 형식에 문장 핵심어를 더했다."""
    profile = profile or {}
    cond = {key: list((conditions or {}).get(key) or []) for key in CONDITION_KEYS}
    skills = list(dict.fromkeys(s for s in (_cut(x, 40) for x in profile.get("skills") or []) if s))[:20]
    keywords = list(dict.fromkeys(k for k in (_cut(x, 30) for x in profile.get("keywords") or []) if k))[:10]
    lines = ["[구직자]", "조건: " + json.dumps(cond, ensure_ascii=False), "기술: " + (", ".join(skills) or "없음")]
    if keywords:
        lines.append("핵심어: " + ", ".join(keywords))
    budget = MAX_SEEKER_CHARS - len("\n".join(lines)) - len("\n경험: ")
    pieces = []
    for text in profile.get("experiences") or []:
        if budget < 20:
            break
        piece = _cut(text, min(MAX_EXPERIENCE_CHARS, budget))
        if not piece:
            continue
        pieces.append(piece)
        budget -= len(piece) + 3
    lines.append("경험: " + (" / ".join(pieces) or "없음"))
    return "\n".join(lines)


def posting_text(item, fact_of):
    """추천 결과 공고 하나의 요약: 회사·제목·추천 직무(최대 3개)의 분류·고용 형태·경력·근무지·자격요건·우대사항."""
    rec = item.get("recommendation") or {}
    types = {p.get("id"): p.get("employmentTypes") or [] for p in item.get("positions") or []}
    lines = ["[공고]", f"회사: {_cut(item.get('companyName'), 60)} ({item.get('companyType') or '-'})",
             f"제목: {_cut(item.get('title'), 120)}"]
    for pos in rec.get("positions") or []:
        fact = fact_of(pos.get("rowId")) or {}
        employment = ", ".join(types.get(pos.get("id")) or []) or "정보 없음"
        careers = ", ".join(fact.get("careers") or []) or "정보 없음"
        location = _cut(fact.get("location") or pos.get("location"), 80) or "정보 없음"
        lines.append(f"- 직무: {_cut(pos.get('name'), 80)} | 분류: {pos.get('category') or '-'} | 고용 형태: {employment}"
                     f" | 경력: {careers} | 근무지: {location}")
        reqs = [s for s in (_cut(x, MAX_SENTENCE_CHARS) for x in fact.get("requirements") or []) if s][:MAX_REQUIREMENTS]
        prefs = [s for s in (_cut(x, MAX_SENTENCE_CHARS) for x in fact.get("preferred") or []) if s][:MAX_PREFERRED]
        if reqs:
            lines.append("  자격요건: " + " / ".join(reqs))
        if prefs:
            lines.append("  우대사항: " + " / ".join(prefs))
    return "\n".join(lines)[:MAX_POSTING_CHARS]


def clean(result, count):
    """작업자 결과 → 후보 순서대로 {score, reason, evidence}. 형식이 틀리거나 점수 있는 후보가 적으면 None."""
    scores = result.get("scores") if isinstance(result, dict) else None
    if not isinstance(scores, list) or len(scores) != count or not count:
        return None
    out = []
    for raw in scores:
        raw = raw if isinstance(raw, dict) else {}
        score = raw.get("score")
        # 8B는 0~10 정수, 증류한 작은 리랭커는 0~10 실수를 준다(EXP-0177)
        valid = isinstance(score, (int, float)) and not isinstance(score, bool) and 0 <= score <= 10
        out.append({"score": (score if isinstance(score, int) else round(score, 2)) if valid else None,
                    "reason": _cut(raw.get("reason"), 120) if isinstance(raw.get("reason"), str) else "",
                    "evidence": _cut(raw.get("evidence"), 300) if isinstance(raw.get("evidence"), str) else ""})
    if sum(o["score"] is not None for o in out) < count * MIN_SCORED:
        return None
    return out


def _verified(got, text):
    """근거가 보낸 요약에 글자 그대로 있을 때만 (판단, 근거)를 돌려준다. 아니면 (None, None)."""
    evidence = _norm(got["evidence"])
    if len(evidence) >= MIN_EVIDENCE_CHARS and evidence in _norm(text):
        return (got["reason"] or None), evidence
    return None, None


def apply(items, judged, texts):
    """점수로 다시 정렬하고 recommendation.ai를 붙인다. 근거가 요약에 없으면 판단 문장·근거를 보여 주지 않는다."""
    ranked = []
    for base, (item, got, text) in enumerate(zip(items, judged, texts)):
        reason, evidence = _verified(got, text)
        ai = {"score": got["score"], "baseRank": base + 1, "reason": reason, "evidence": evidence}
        ranked.append({**item, "recommendation": {**item["recommendation"], "ai": ai}})

    def order(pair):
        base, item = pair
        rec = item["recommendation"]
        score = rec["ai"]["score"]
        return (not rec.get("keywordMatched", False), -(score if score is not None else -1), base)

    return [item for _, item in sorted(enumerate(ranked), key=order)]


def explanations(items, judged, texts):
    """공고별 판단·근거. 근거가 요약에 글자 그대로 있는 공고만 돌려준다."""
    out = []
    for item, got, text in zip(items, judged, texts):
        reason, evidence = _verified(got, text)
        if evidence:
            out.append({"id": item["id"], "reason": reason, "evidence": evidence})
    return out

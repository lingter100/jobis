"""EXP-0037: LLM 재순위 점수를 작은 크로스 인코더 리랭커로 증류한다 (GPU 서버, transformers).

학습:  python train_reranker.py --candidates candidates_train.jsonl --scores scores_train_32b.jsonl --model <학생> --out ckpt/<이름>
점수:  python train_reranker.py --score-only --model <체크포인트 또는 원본> --candidates candidates.jsonl --out scores_<이름>.jsonl
- 입력 쌍: 질의(구직자 요약·조건·기술·경험) / 문서(공고 요약). rerank_llm.py와 같은 정보를 쓴다.
- 손실: 교사 점수/10에 대한 MSE + 같은 구직자 안 모든 쌍의 점수 차이를 맞추는 MarginMSE(Hofstätter et al., 2020).
- 구직자 단위 90/10으로 나눠 검증 nDCG@10(교사 점수를 등급으로)이 가장 높은 epoch를 저장한다.
- 점수 출력은 rerank_llm.py와 같은 형식({"key", "score"} 0~10)이라 run_eval.py --rerank로 그대로 평가한다.
- --site-format (EXP-0177): 쌍의 글을 서버가 작업자에게 보내는 형식(app/rerank.py의 seeker_text·posting_text)으로 만든다.
  서비스에서 순위를 매길 때 받는 글과 학습한 글의 형식을 맞추기 위한 것이다. 같은 폴더나 app/에 rerank.py가 있어야 한다.
- --site-candidates (EXP-0177): rerank_site_collect.py 출력(질의별 seeker·items[].posting)을 그대로 학습 쌍으로 쓴다.
  이때 --scores는 rerank_offline.py 출력({"qid", "scores": [{score}, ...]})이다. 후보가 5개 미만인 질의는 뺀다.
"""
import argparse
import json
import math
import random
import time
from pathlib import Path


def query_text(persona):
    pr = persona["profile"]
    c = persona["conditions"]
    cond = " / ".join(f"{k}: {', '.join(v)}" for k, v in c.items() if v)
    return (f"{persona['summary']}. 조건: {cond or '없음'}. 기술: {', '.join(pr.get('skills') or [])}. "
            f"희망: {', '.join(pr.get('keywords') or [])}. 경험: {' '.join(pr.get('experiences') or [])}")


def doc_text(posting):
    parts = [f"{posting['company']} ({posting.get('companyType') or '-'}) {posting['title']}"]
    for p in posting["positions"]:
        parts.append(f"직무: {p['name']} | {p['category']} | {', '.join(p.get('employmentTypes') or []) or '고용 형태 정보 없음'}"
                     f" | 근무지: {p['location']}")
        if p.get("requirements"):
            parts.append("자격요건: " + " / ".join(p["requirements"]))
        if p.get("preferred"):
            parts.append("우대: " + " / ".join(p["preferred"]))
    return "\n".join(parts)


def site_pair(row):
    """학습 후보 한 쌍을 서버 형식의 (구직자 글, 공고 요약)으로 바꾼다. 학습 자료에 없는 경력 수준은 '정보 없음'으로 나온다."""
    try:
        from rerank import posting_text, seeker_text  # GPU 서버: 같은 폴더
    except ImportError:
        from app.rerank import posting_text, seeker_text  # 저장소
    persona, posting = row["persona"], row["posting"]
    positions = posting["positions"]
    item = {"companyName": posting["company"], "companyType": posting.get("companyType"), "title": posting["title"],
            "positions": [{"id": i, "employmentTypes": p.get("employmentTypes") or []} for i, p in enumerate(positions)],
            "recommendation": {"positions": [{"id": i, "rowId": i, "name": p["name"], "category": p["category"],
                                              "location": p.get("location")} for i, p in enumerate(positions)]}}
    facts = {i: {"requirements": p.get("requirements") or [], "preferred": p.get("preferred") or [],
                 "location": p.get("location")} for i, p in enumerate(positions)}
    return seeker_text(persona["conditions"], persona["profile"]), posting_text(item, facts.get)


def load(path):
    return [json.loads(line) for line in Path(path).read_text(encoding="utf-8").split("\n") if line.strip()]


def ndcg(pred, gold, k=10):
    order = sorted(range(len(pred)), key=lambda i: -pred[i])[:k]
    ideal = sorted(gold, reverse=True)[:k]
    dcg = sum((2 ** (gold[i] / 5) - 1) / math.log2(r + 2) for r, i in enumerate(order))
    idcg = sum((2 ** (g / 5) - 1) / math.log2(r + 2) for r, g in enumerate(ideal))
    return dcg / idcg if idcg else 0.0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--candidates", type=Path)
    ap.add_argument("--site-candidates", type=Path, help="EXP-0177: 사이트 수집 후보(글이 이미 서버 형식)")
    ap.add_argument("--scores", type=Path, help="교사 점수 (학습 때)")
    ap.add_argument("--model", required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--score-only", action="store_true")
    ap.add_argument("--epochs", type=int, default=3)
    ap.add_argument("--lr", type=float, default=2e-5)
    ap.add_argument("--max-length", type=int, default=512)
    ap.add_argument("--seed", type=int, default=20261027)
    ap.add_argument("--keep-layers", type=int, help="EXP-0038: 인코더 앞 N층만 남기고 학습 (층 줄이기)")
    ap.add_argument("--site-format", action="store_true", help="EXP-0177: 서버가 보내는 글 형식으로 학습·점수")
    a = ap.parse_args()
    import torch
    from transformers import AutoModelForSequenceClassification, AutoTokenizer
    torch.manual_seed(a.seed)
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    tok = AutoTokenizer.from_pretrained(a.model)
    model = AutoModelForSequenceClassification.from_pretrained(a.model, num_labels=1)
    if a.keep_layers:
        encoder = model.base_model.encoder
        encoder.layer = torch.nn.ModuleList(list(encoder.layer)[:a.keep_layers])
        model.config.num_hidden_layers = a.keep_layers
    model = model.to(dev)
    teacher = None
    if a.site_candidates:
        scored = {r["qid"]: r["scores"] for r in load(a.scores)}
        rows, teacher = [], {}
        for q in load(a.site_candidates):
            got = scored.get(q["qid"]) or []
            if len(q["items"]) < 5 or len(got) != len(q["items"]):
                continue
            for i, (item, score) in enumerate(zip(q["items"], got)):
                key = f"{q['qid']}#{i}"
                rows.append({"key": key, "persona": {"id": q["qid"]}, "pair": (q["seeker"], item["posting"])})
                teacher[key] = score.get("score")
    else:
        rows = load(a.candidates)

    def logits(batch, train=False):
        if a.site_format or a.site_candidates:
            pairs = [r["pair"] if "pair" in r else site_pair(r) for r in batch]
            # 구직자 글이 길 수 있어 긴 쪽부터 자른다(서비스의 점수 계산과 같다)
            enc = tok([q for q, _ in pairs], [d for _, d in pairs], truncation="longest_first",
                      max_length=a.max_length, padding=True, return_tensors="pt").to(dev)
        else:
            enc = tok([query_text(r["persona"]) for r in batch], [doc_text(r["posting"]) for r in batch], truncation="only_second",
                      max_length=a.max_length, padding=True, return_tensors="pt").to(dev)
        with torch.autocast(dev, dtype=torch.bfloat16, enabled=dev == "cuda"):
            out = model(**enc).logits.squeeze(-1).float()
        return out

    def score_rows(target):
        model.eval()
        res = []
        with torch.no_grad():
            for i in range(0, len(target), 64):
                res += torch.sigmoid(logits(target[i:i + 64])).tolist()
        return res

    if a.score_only:
        t0 = time.time()
        s = score_rows(rows)
        a.out.write_text("".join(json.dumps({"key": r["key"], "score": round(v * 10, 3)}, ensure_ascii=False) + "\n"
                                 for r, v in zip(rows, s)), encoding="utf-8")
        print(f"[score] {len(rows)}개 {time.time() - t0:.1f}초 ({dev})", flush=True)
        return

    if teacher is None:
        teacher = {r["key"]: r.get("score") for r in load(a.scores)}
    rows = [r for r in rows if teacher.get(r["key"]) is not None]
    groups = {}
    for r in rows:
        groups.setdefault(r["persona"]["id"], []).append(r)
    ids = sorted(groups)
    random.Random(a.seed).shuffle(ids)
    n_dev = max(1, len(ids) // 10)
    dev_ids, train_ids = ids[:n_dev], ids[n_dev:]
    opt = torch.optim.AdamW(model.parameters(), lr=a.lr, weight_decay=0.01)
    steps = a.epochs * len(train_ids)
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / (0.06 * steps)) * max(0.0, (steps - s) / steps))
    best, log = -1.0, []
    for epoch in range(a.epochs):
        model.train()
        random.Random(a.seed + epoch).shuffle(train_ids)
        total = 0.0
        for gid in train_ids:
            batch = groups[gid]
            target = torch.tensor([teacher[r["key"]] / 10 for r in batch], device=dev)
            pred = torch.sigmoid(logits(batch, train=True))
            mse = torch.mean((pred - target) ** 2)
            margin = torch.mean(((pred[:, None] - pred[None, :]) - (target[:, None] - target[None, :])) ** 2)
            loss = mse + margin
            opt.zero_grad()
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            sched.step()
            total += loss.item()
        dev_scores = []
        for gid in dev_ids:
            s = score_rows(groups[gid])
            dev_scores.append(ndcg(s, [teacher[r["key"]] for r in groups[gid]]))
        val = sum(dev_scores) / len(dev_scores)
        log.append({"epoch": epoch + 1, "loss": round(total / len(train_ids), 5), "dev_ndcg_vs_teacher": round(val, 4)})
        print(f"[train] {log[-1]}", flush=True)
        if val > best:
            best = val
            model.save_pretrained(a.out)
            tok.save_pretrained(a.out)
    (a.out / "train_log.json").write_text(json.dumps({"model": a.model, "train_personas": len(train_ids), "dev_personas": len(dev_ids),
                                                      "pairs": len(rows), "lr": a.lr, "max_length": a.max_length, "keep_layers": a.keep_layers, "epochs": a.epochs, "seed": a.seed,
                                                      "log": log, "best_dev_ndcg": best}, ensure_ascii=False, indent=1),
                                          encoding="utf-8")
    print("[train] DONE", flush=True)


if __name__ == "__main__":
    main()

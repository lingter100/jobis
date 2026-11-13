"""공고 하이브리드 시맨틱 검색·비슷한 공고 추천.  python -m app.semantic --update | --eval

- 임베딩: 다국어 문장 임베딩(paraphrase-multilingual-MiniLM-L12-v2, 384차원)을 ONNX로 CPU에서 돌린다(fastembed).
  상용 AI API·GPU 없이 동작한다 (ADR-0004). 모델은 data/models에 한 번 받아 둔다.
- 색인: 직무(공고 한 건)마다 '회사·직무명·직무 분류'를 벡터로 바꿔 posting_embeddings에 둔다.
  (원문 앞부분까지 넣으면 회사 소개 등 잡음이 섞여 Precision@10이 0.719 → 0.637로 떨어졌다.)
  글이 바뀌지 않았으면(text_hash 같음) 다시 계산하지 않는다 (증분 색인). 매일 수집 뒤 새 공고만 계산된다.
- 검색: 키워드 검색(BM25, 한글은 두 글자 단위)과 벡터 검색(코사인 유사도) 순위를 가중 RRF(Reciprocal Rank Fusion)로 합친다.
  단어가 정확히 같아야 하는 키워드 검색과, 뜻이 비슷하면 찾는 벡터 검색의 약점을 서로 메운다.
  가중치(키워드 1 : 벡터 0.5)는 --eval로 고른 값: BM25 0.881, 벡터 0.719, 1:1 0.850, 1:0.5 0.900 (2026-10-21, 진행 중 7,612 직무).
- 추천: 공고의 직무 벡터 평균과 가까운 다른 회사 공고 (kNN).
- 평가(--eval): 같은 질의 묶음으로 키워드·벡터·하이브리드의 Precision@10을 재서 고른 방법이 실제로 나은지 확인한다.
"""
import argparse
import hashlib
import json
import math
import re
import threading
import time
from collections import Counter, defaultdict

import numpy as np

from collector import db, details

MODEL_NAME = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
DIM = 384
RRF_K = 60
WEIGHTS = {"bm25": 1.0, "vector": 0.5}
CANDIDATES = 200

SCHEMA = """CREATE TABLE IF NOT EXISTS posting_embeddings (
  posting_id INTEGER PRIMARY KEY,
  model TEXT NOT NULL,
  text_hash TEXT NOT NULL,
  vector BLOB NOT NULL          -- float32 × DIM, 길이 1로 정규화
)"""

_model = None
_model_lock = threading.Lock()
# 서버 시작 때 백그라운드가 모델을 불러오는 중이면 True (main._warm). 그동안 추천은 모델을 기다리지 않는다(EXP-0167).
BACKGROUND_LOAD = False


def model():
    """임베딩 모델 (처음 부를 때 한 번 불러온다). CPU 1개 개발 서버에서 수 분 걸릴 수 있다."""
    global _model
    if _model is None:
        with _model_lock:
            if _model is None:
                from fastembed import TextEmbedding
                _model = TextEmbedding(MODEL_NAME, cache_dir=str(db.DB_PATH.parent / "models"))
    return _model


def available():
    """지금 바로 문장 임베딩을 쓸 수 있는가. 백그라운드 로딩 중이면 False (요청은 기다리지 않고 다른 순위를 쓴다)."""
    return _model is not None or not BACKGROUND_LOAD


def embed(texts):
    vectors = np.array(list(model().embed(list(texts))), dtype=np.float32)
    norms = np.linalg.norm(vectors, axis=1, keepdims=True)
    return vectors / np.maximum(norms, 1e-12)


def doc_text(posting, position):
    """직무 하나를 검색할 글: 회사·직무명·직무 분류 (키워드 검색은 고용 형태·기업 형태도)."""
    return " ".join(p for p in (posting["companyName"], position["name"], position["category"]) if p)


def keyword_text(posting, position):
    return f"{doc_text(posting, position)} {position['employmentType']} {posting['companyType']}"


def _positions(items):
    for posting in items:
        for position in posting["positions"]:
            yield posting, position


def update(con, items, log=print):
    """목록에 있는 직무 중 벡터가 없거나 글이 바뀐 것만 새로 계산한다."""
    con.execute(SCHEMA)
    pairs = list(_positions(items))
    known = dict(con.execute("SELECT posting_id, text_hash FROM posting_embeddings WHERE model = ?", (MODEL_NAME,)))
    todo = []
    for posting, position in pairs:
        text = doc_text(posting, position)
        digest = hashlib.sha1(text.encode()).hexdigest()[:16]
        if known.get(position["rowId"]) != digest:
            todo.append((position["rowId"], digest, text))
    t0 = time.time()
    for i in range(0, len(todo), 256):
        part = todo[i:i + 256]
        vectors = embed(t for _, _, t in part)
        con.executemany("INSERT INTO posting_embeddings(posting_id, model, text_hash, vector) VALUES(?,?,?,?) "
                        "ON CONFLICT(posting_id) DO UPDATE SET model=excluded.model, text_hash=excluded.text_hash, "
                        "vector=excluded.vector", [(pid, MODEL_NAME, h, v.tobytes()) for (pid, h, _), v in zip(part, vectors)])
        con.commit()
    if todo:
        log(f"[semantic] 벡터 {len(todo)}개 계산 {time.time() - t0:.1f}초")
    return {"positions": len(pairs), "embedded": len(todo), "seconds": round(time.time() - t0, 1)}


_HANGUL = re.compile(r"[가-힣]+")
_WORD = re.compile(r"[a-z0-9+#.]+")


def tokenize(text):
    """한글은 두 글자 단위(조사·띄어쓰기에 덜 흔들림), 영문·숫자는 단어 단위."""
    text = (text or "").lower()
    tokens = _WORD.findall(text)
    for run in _HANGUL.findall(text):
        tokens += [run] if len(run) == 1 else [run[i:i + 2] for i in range(len(run) - 1)]
    return tokens


class Index:
    """목록(묶인 공고) 하나에 대한 검색 색인. API 목록 캐시와 같은 수명으로 둔다."""

    def __init__(self, con, items):
        con.execute(SCHEMA)
        self.items = items
        pairs = list(_positions(items))
        self.owner = [posting for posting, _ in pairs]          # 직무 → 공고
        self.names = [position["name"] for _, position in pairs]
        texts = [keyword_text(posting, position) for posting, position in pairs]
        # BM25
        self.docs = [Counter(tokenize(t)) for t in texts]
        self.lengths = np.array([sum(d.values()) for d in self.docs], dtype=np.float32)
        self.avg_len = float(self.lengths.mean()) if len(self.docs) else 1.0
        df = Counter(tok for d in self.docs for tok in d)
        n = len(self.docs)
        self.idf = {tok: math.log(1 + (n - c + 0.5) / (c + 0.5)) for tok, c in df.items()}
        self.postings_of = defaultdict(list)
        for i, d in enumerate(self.docs):
            for tok in d:
                self.postings_of[tok].append(i)
        # 벡터 (계산된 직무만)
        stored = dict(con.execute("SELECT posting_id, vector FROM posting_embeddings WHERE model = ?", (MODEL_NAME,)))
        self.vec_rows = [i for i, (_, pos) in enumerate(pairs) if pos["rowId"] in stored]
        self.matrix = (np.frombuffer(b"".join(stored[pairs[i][1]["rowId"]] for i in self.vec_rows), dtype=np.float32)
                       .reshape(len(self.vec_rows), DIM)) if self.vec_rows else np.zeros((0, DIM), dtype=np.float32)

    def bm25(self, query, k1=1.5, b=0.75):
        scores = defaultdict(float)
        for tok in tokenize(query):
            idf = self.idf.get(tok)
            if idf is None:
                continue
            for i in self.postings_of[tok]:
                tf = self.docs[i][tok]
                scores[i] += idf * tf * (k1 + 1) / (tf + k1 * (1 - b + b * self.lengths[i] / self.avg_len))
        return sorted(scores, key=scores.get, reverse=True)[:CANDIDATES]

    def vector(self, query_vector):
        if not len(self.vec_rows):
            return []
        sims = self.matrix @ query_vector
        top = np.argsort(-sims)[:CANDIDATES]
        return [self.vec_rows[j] for j in top]

    def rank_positions(self, query, mode="hybrid"):
        lexical = self.bm25(query) if mode in ("hybrid", "bm25") else []
        # 새 수집 DB는 벡터 색인이 없다. 이때 조회만으로 모델을 다운로드하지 않고 키워드 결과를 제공한다.
        semantic = self.vector(embed([query])[0]) if self.vec_rows and mode in ("hybrid", "vector") else []
        fused = defaultdict(float)
        for ranking, weight in ((lexical, WEIGHTS["bm25"]), (semantic, WEIGHTS["vector"])):
            for rank, i in enumerate(ranking):
                fused[i] += weight / (RRF_K + rank + 1)
        return sorted(fused, key=fused.get, reverse=True)

    def search(self, query, limit=20, mode="hybrid"):
        """공고(묶음) 단위 결과. 같은 공고의 직무가 여러 개 걸리면 가장 높은 순위로 한 번만.
        matchedPositions에 걸린 직무 이름을 순위대로 붙인다 (묶음 제목만으로는 왜 나왔는지 안 보인다)."""
        out, matched = {}, defaultdict(list)
        for i in self.rank_positions(query, mode):
            posting = self.owner[i]
            if posting["id"] not in out:
                if len(out) >= limit:
                    continue
                out[posting["id"]] = posting
            matched[posting["id"]].append(self.names[i])
        return [{**posting, "matchedPositions": matched[pid][:3]} for pid, posting in out.items()]

    def similar(self, posting, limit=10):
        rows = [j for j, i in enumerate(self.vec_rows) if self.owner[i] is posting]
        if not rows:
            return []
        center = self.matrix[rows].mean(axis=0)
        center /= max(float(np.linalg.norm(center)), 1e-12)
        out, seen = [], {posting["id"]}
        for j in np.argsort(-(self.matrix @ center)):
            other = self.owner[self.vec_rows[j]]
            if other["id"] in seen or other["companyName"] == posting["companyName"]:
                continue
            seen.add(other["id"])
            out.append(other)
            if len(out) >= limit:
                break
        return out


# 평가 질의: (질의, 기대 직무 분류). 키워드가 분류 규칙과 같은 말(예: '백엔드')과,
# 같은 뜻의 다른 말(예: '머신러닝 모델링', '고객 응대')을 섞어 뜻으로 찾는 힘을 본다.
EVAL_QUERIES = [
    ("백엔드 개발자", "IT·인터넷"), ("인공지능 엔지니어", "IT·인터넷"), ("머신러닝 모델링", "IT·인터넷"),
    ("서버 프로그래머", "IT·인터넷"), ("데이터 분석가", "IT·인터넷"), ("재무 회계 담당", "경영·사무"),
    ("인사 총무", "경영·사무"), ("고객 응대 상담", "영업·고객상담"), ("B2B 영업", "영업·고객상담"),
    ("브랜드 마케팅", "마케팅·광고·홍보"), ("반도체 공정 연구", "연구개발·설계"), ("물류 센터 운영", "무역·유통"),
    ("건축 시공 관리", "건설"), ("생산 품질 관리", "생산·제조"), ("UX UI 디자이너", "디자인"), ("간호사", "전문·특수직"),
]


def evaluate(index, k=10):
    """질의마다 상위 k개 직무 중 기대 분류인 비율(Precision@k)의 평균. 분류는 규칙으로 붙인 약한 정답이다."""
    pairs = [pos for _, pos in _positions(index.items)]
    report = {}
    for mode in ("bm25", "vector", "hybrid"):
        scores = []
        for query, expected in EVAL_QUERIES:
            top = index.rank_positions(query, mode)[:k]
            scores.append(sum(pairs[i]["category"] == expected for i in top) / k if top else 0.0)
        report[mode] = round(sum(scores) / len(scores), 3)
    return report


def main():
    from datetime import date

    from app.job_postings import list_job_postings
    p = argparse.ArgumentParser(description="공고 시맨틱 검색 색인·평가")
    p.add_argument("--update", action="store_true", help="새 공고·바뀐 공고의 벡터 계산")
    p.add_argument("--eval", action="store_true", help="키워드·벡터·하이브리드 Precision@10 비교")
    p.add_argument("--query", help="검색해 보기")
    a = p.parse_args()
    con = details.connect()
    items = list_job_postings(con, since=date.today())
    if a.update:
        print(update(con, items))
    index = Index(con, items)
    if a.eval:
        print(json.dumps(evaluate(index), ensure_ascii=False))
    if a.query:
        for posting in index.search(a.query, 10):
            print(f"{posting['companyName']} | {posting['title'][:50]}")


if __name__ == "__main__":
    main()

"""자연어 추천 질의 GPU 작업자 (S15P31B103-331, ADR-0147).

GPU 서버는 들어오는 연결을 받지 못하므로 개발 AI 서비스의 /api/v1/nl-worker/next 를 long poll 해서
문장을 받아 오고, 8B 모델로 추천 조건 JSON을 만들어 /results/{id} 로 돌려준다.
같은 모델로 AI 정밀 추천 재순위(rerank)도 처리한다(S15P31B103-348, EXP-0170): 서버가 만든 구직자 글과 후보 공고
요약을 받아 공고마다 0~10점·판단·근거를 돌려준다. 가져갈 때 kinds=parse,rerank 로 처리할 수 있는 종류를 알린다.
NL_WORKER_RERANKER에 증류한 작은 리랭커(EXP-0177) 경로를 주면 순위 점수는 그 모델이 매기고, 8B는 문장 해석과
판단·근거 문장만 쓴다. 순위와 설명을 서로 다른 스레드가 가져가므로 설명을 쓰는 동안에도 순위는 밀리지 않는다.
전송 경로는 ADR-0143 작업자와 같다: HTTPS origin(기본 개발 사이트), 직접 연결이 막힌 망에서는
미리 구성된 SSH local forward 포트(NL_WORKER_CONNECT_PORT)로 접속하되 원래 Host·SNI·인증서 검증은 유지한다.
토큰은 NL_WORKER_TOKEN_FILE(기본 ~/.jobis-workers/nl.token, worker_token.py로 생성) 또는 NL_WORKER_TOKEN으로 받으며
출력·로그에 남기지 않는다. 서버에는 해시(NL_WORKER_TOKEN_SHA256)만 둔다.

  # 서버 연결 없이 모델 해석만 확인
  python nl_query_worker.py --test "서울 신입 AI 개발" "부산 공기업 사무직"
  # 작업자 실행 (Device0만 보이게)
  CUDA_VISIBLE_DEVICES=<Device0> python nl_query_worker.py   # 토큰 파일은 worker_token.py nl 로 만든다
"""
import argparse
import json
import os
import re
import sys
import threading
import time

CATEGORIES = ["경영·사무", "마케팅·광고·홍보", "무역·유통", "IT·인터넷", "생산·제조", "영업·고객상담", "건설", "금융",
              "연구개발·설계", "디자인", "미디어", "전문·특수직"]
EMPLOYMENT = ["신입", "경력", "정규직", "인턴", "계약직"]
COMPANY = ["대기업", "공기업", "중견기업", "기타기업"]
REGIONS = ["서울", "경기", "인천", "부산", "대구", "광주", "대전", "울산", "세종", "강원", "충북", "충남", "전북", "전남",
           "경북", "경남", "제주", "재택", "해외"]
DEFAULT_ORIGIN = "https://k15b103.p.ssafy.io:28443"
TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{43,128}\Z")


def schema(allowed=None):
    allowed = allowed or {"categories": CATEGORIES, "employmentTypes": EMPLOYMENT, "companyTypes": COMPANY,
                          "regions": REGIONS}

    def enum_list(values, most):
        return {"type": "array", "items": {"type": "string", "enum": list(dict.fromkeys(values))}, "maxItems": most}

    return {
        "type": "object", "additionalProperties": False, "required": ["conditions", "profile"],
        "properties": {
            "conditions": {
                "type": "object", "additionalProperties": False,
                "required": ["categories", "employmentTypes", "companyTypes", "regions"],
                "properties": {"categories": enum_list(allowed["categories"], 3),
                               "employmentTypes": enum_list(allowed["employmentTypes"], 3),
                               "companyTypes": enum_list(allowed["companyTypes"], 4),
                               "regions": enum_list(allowed["regions"], 5)}},
            "profile": {
                "type": "object", "additionalProperties": False, "required": ["skills"],
                "properties": {"skills": {"type": "array", "maxItems": 15,
                                          "items": {"type": "string", "minLength": 1, "maxLength": 40}}}},
        },
    }


SYSTEM = (
    "너는 채용 공고 추천 검색 조건을 만드는 도우미다. 구직자의 문장을 읽고 JSON만 출력한다.\n"
    "- conditions는 문장에 적혀 있거나 분명히 뜻하는 것만 고른다. 언급이 없으면 빈 배열로 둔다(추측 금지).\n"
    "- categories: 희망 직무 분야. 개발·데이터 분석·AI·보안은 IT·인터넷, 연구·설계·반도체는 연구개발·설계, "
    "행정·인사·회계는 경영·사무로 본다. employmentTypes: 신입/경력/정규직/인턴/계약직. companyTypes: 대기업/공기업/중견기업/"
    "기타기업(스타트업·중소기업 포함). regions: 시·도 이름(판교·분당·수원은 경기, 강남·여의도는 서울), 원격은 재택.\n"
    "- 'N년 했어요·N년 차'처럼 경험 연수가 있으면 employmentTypes에 경력을 넣는다.\n"
    "- profile.skills: 구직자가 가진 기술·도구·자격·역량 키워드(예: Python, Spring, 회계, 데이터 분석). 조건 단어는 넣지 않는다."
)
EXAMPLES = [
    ("판교 스타트업에서 백엔드 경력 3년, Java랑 Spring 써요",
     {"conditions": {"categories": ["IT·인터넷"], "employmentTypes": ["경력"], "companyTypes": ["기타기업"],
                     "regions": ["경기"]}, "profile": {"skills": ["Java", "Spring", "백엔드"]}}),
    ("공공기관 사무직 신입 자리 찾아요. 컴활 1급 있어요",
     {"conditions": {"categories": ["경영·사무"], "employmentTypes": ["신입"], "companyTypes": ["공기업"], "regions": []},
      "profile": {"skills": ["컴퓨터활용능력 1급"]}}),
]


# v2 (EXP-0165): 분야마다 뜻을 적어 IT·인터넷으로 쏠리는 것을 막고, 근거 없는 조건은 비우게 한다
SYSTEM_V2 = (
    "너는 채용 공고 추천 검색 조건을 만드는 도우미다. 구직자의 문장을 읽고 JSON만 출력한다.\n"
    "- 문장에 적혀 있거나 분명히 뜻하는 조건만 고른다. 근거가 없거나 애매하면 그 칸은 빈 배열로 둔다. 추측하지 않는다.\n"
    "- categories(희망 직무 분야, 최대 3개)는 아래 뜻으로 고른다. 꼭 맞는 분야가 없으면 비운다. IT·인터넷을 기본값으로 쓰지 않는다.\n"
    "  IT·인터넷: 소프트웨어·웹·앱 개발, 데이터 분석·AI, 정보보안, 클라우드·인프라\n"
    "  연구개발·설계: 연구원·R&D, 반도체·회로·제품 설계, 임베디드·펌웨어, 기계·제어 설계\n"
    "  금융: 은행·증권·보험·자산운용 업무, 리스크·투자·계리\n"
    "  디자인: 시각·UI/UX·그래픽·일러스트·원화\n"
    "  마케팅·광고·홍보: 마케팅, 광고, 홍보·PR, 브랜드\n"
    "  미디어: 방송·PD·기자·영상 편집·출판\n"
    "  영업·고객상담: 영업, 고객센터·CS·상담원, 제약 영업(MR)\n"
    "  무역·유통: 무역, 물류·구매·유통·MD·매장 관리\n"
    "  생산·제조: 생산·품질·설비·공장·정비\n"
    "  건설: 건설·건축·토목·플랜트·현장·안전관리\n"
    "  전문·특수직: 의료·간호·약사·변호사 등 면허 직종, 교사·강사·보육, 요양·사회복지, 조리·영양사, 운전·배송, 경비·미화\n"
    "  경영·사무: 사무·행정·인사·총무·회계·재무·법무·기획·경리\n"
    "- employmentTypes: 신입(신입·졸업 예정·경력 무관), 경력('N년'·'N년 차'·경력직 등 경험 연수), 정규직, 인턴, "
    "계약직(계약직·기간제·프리랜서로 일하길 원할 때). 과거 경험을 말했을 뿐 원하는 고용 형태가 아니면 넣지 않는다.\n"
    "- companyTypes: 대기업, 공기업(공공기관·공사·공단), 중견기업, 기타기업(스타트업·중소기업). 기업 규모·성격이 문장에 없으면 비운다.\n"
    "- regions: 시·도 이름(판교·분당·수원·용인·화성·평택은 경기, 강남·여의도는 서울), 원격·재택은 재택, 해외 근무는 해외.\n"
    "- profile.skills: 구직자가 가진 기술·도구·자격증·역량 키워드. 지역·고용형태 같은 조건 단어는 넣지 않는다."
)
EXAMPLES_V2 = EXAMPLES + [
    ("치위생사 면허 있어요, 충남 천안 쪽 병원",
     {"conditions": {"categories": ["전문·특수직"], "employmentTypes": [], "companyTypes": [], "regions": ["충남"]},
      "profile": {"skills": ["치위생사 면허"]}}),
    ("아무 회사나 괜찮으니 일하고 싶어요",
     {"conditions": {"categories": [], "employmentTypes": [], "companyTypes": [], "regions": []},
      "profile": {"skills": []}}),
]
PROMPTS = {"v1": (SYSTEM, EXAMPLES), "v2": (SYSTEM_V2, EXAMPLES_V2)}

# AI 정밀 추천 재순위: EXP-0036 rerank_llm.py와 같은 지침(nDCG@10 0.580 → 8B 0.752). 출력 길이 상한만 줄였다.
RERANK_PROMPT = """당신은 채용 추천의 관련도 판정자다. 구직자 정보와 공고 하나를 읽고, 이 공고를 이 구직자에게 추천할 만한지 0~10점으로 매긴다.

기준
- 구직자의 경험·기술이 공고의 직무와 자격요건·우대사항에 실제로 맞는지 내용으로 판단한다. 단어가 겹치는 것만으로 높게 주지 않는다.
- 구직자가 정한 조건(희망 직무 분야·고용 형태·근무 지역·기업 형태)을 공고가 분명히 어기면 2점 이하로 준다. 공고에 정보가 없는 것은 위반이 아니다.
- 신입 구직자에게 여러 해 경력을 요구하는 공고는 낮게 준다.
- 9~10: 바로 지원할 만큼 잘 맞음, 6~8: 관련 있고 지원해 볼 만함, 3~5: 분야는 비슷하나 맞는 점이 약함, 0~2: 맞지 않음
- reason은 한국어 한 문장(60자 이내)으로, 구직자의 어떤 경험·기술이 공고의 어떤 요건과 맞거나 안 맞는지 쓴다.
- evidence는 공고 정보에 있는 문장 하나를 글자 그대로 옮긴다. 맞는 문장이 없으면 빈 문자열이다.
JSON 객체 하나만 출력한다."""
RERANK_SCHEMA = {"type": "object", "additionalProperties": False, "required": ["score", "reason", "evidence"],
                 "properties": {"score": {"type": "integer", "minimum": 0, "maximum": 10},
                                "reason": {"type": "string", "maxLength": 120},
                                "evidence": {"type": "string", "maxLength": 200}}}


def rerank_messages(seeker, posting):
    """서버가 만든 구직자 글·공고 요약(app/rerank.py)을 EXP-0036과 같은 모양으로 붙인다."""
    return [{"role": "system", "content": RERANK_PROMPT}, {"role": "user", "content": seeker + "\n\n" + posting}]


def explain_messages(seeker, posting, score=None):
    """판단·근거를 쓸 때의 입력. 이미 정해진 점수가 있으면 알려 주어 문장이 그 점수와 어긋나지 않게 한다(EXP-0177)."""
    out = rerank_messages(seeker, posting)
    if score is not None:
        given = round(score)
        out[1]["content"] += f"\n\n[판정 점수] {given}점. score에는 {given}을 적고, 이 점수에 맞는 reason과 evidence를 쓴다."
    return out


def rerank_result(text):
    """모델 출력 한 개 → {score, reason, evidence}. 깨진 출력은 점수 없음(서버가 다시 검증한다)."""
    try:
        got = json.loads(text)
    except (TypeError, ValueError):
        got = None
    got = got if isinstance(got, dict) else {}
    score = got.get("score")
    return {"score": score if isinstance(score, int) and not isinstance(score, bool) and 0 <= score <= 10 else None,
            "reason": str(got.get("reason") or "")[:120], "evidence": str(got.get("evidence") or "")[:200]}


SCORE_RE = re.compile(r'"score"\s*:\s*(\d{1,2})\s*[,}]')
SCORE_TOKENS = 10   # {"score":10,"reason":" 까지 들어가는 길이. 점수 뒤 구분 문자까지 나와야 점수로 읽는다


def score_only(text):
    """점수까지만 생성한 출력에서 0~10 점수를 읽는다. 점수 뒤 구분 문자가 없으면(잘림) 점수 없음."""
    found = SCORE_RE.search(text or "")
    score = int(found.group(1)) if found else None
    return score if score is not None and 0 <= score <= 10 else None


def explain_targets(scores, sizes, top):
    """요청별로 점수 상위 top개(동점은 기본 순서) 후보의 전체 위치를 돌려준다. 점수 없는 후보는 뺀다."""
    targets, at = [], 0
    for size in sizes:
        ranked = sorted((i for i in range(at, at + size) if scores[i] is not None), key=lambda i: (-scores[i], i))
        targets += sorted(ranked[:max(0, top)])
        at += size
    return targets


def messages(text, prompt="v2"):
    system, examples = PROMPTS[prompt]
    out = [{"role": "system", "content": system}]
    for q, a in examples:
        out += [{"role": "user", "content": q}, {"role": "assistant", "content": json.dumps(a, ensure_ascii=False)}]
    return out + [{"role": "user", "content": text[:1000]}]


class Reranker:
    """증류한 작은 리랭커(크로스 인코더, EXP-0037·0177). (구직자 글, 공고 요약) 쌍 → 0~10 점수.

    8B가 공고 요약을 읽는 데 드는 연산이 순위의 병목이었다(100명분 2,360쌍 29초). 같은 판정을 증류한 작은 모델은
    같은 양을 2~3초에 끝낸다. 길이 한도를 넘는 쌍은 긴 쪽부터 자른다(학습 때와 같다).
    """

    def __init__(self, path, max_length=512, batch=128):
        import torch
        from transformers import AutoModelForSequenceClassification, AutoTokenizer

        self.torch, self.max_length, self.batch = torch, max_length, batch
        self.tok = AutoTokenizer.from_pretrained(path)
        self.model = AutoModelForSequenceClassification.from_pretrained(path, num_labels=1, torch_dtype=torch.bfloat16)
        self.model = self.model.to("cuda").eval()

    def score(self, pairs):
        torch = self.torch
        enc = self.tok([q for q, _ in pairs], [d for _, d in pairs], truncation="longest_first", max_length=self.max_length)
        order = sorted(range(len(pairs)), key=lambda i: len(enc["input_ids"][i]))   # 길이가 비슷한 쌍끼리 묶어 채움 낭비를 줄인다
        out = [0.0] * len(pairs)
        with torch.inference_mode():
            for at in range(0, len(order), self.batch):
                part = order[at:at + self.batch]
                batch = self.tok.pad({"input_ids": [enc["input_ids"][i] for i in part],
                                      "attention_mask": [enc["attention_mask"][i] for i in part]}, return_tensors="pt").to("cuda")
                logits = self.model(**batch).logits.squeeze(-1).float()
                for i, value in zip(part, torch.sigmoid(logits).tolist()):
                    out[i] = round(value * 10, 2)
        return out


class Model:
    def __init__(self, path, gpu_mem, prompt="v2", reranker=None):
        self.prompt = prompt
        # 순위 스레드와 해석·설명 스레드가 LLM을 동시에 부르지 않게 한다
        self._llm_lock = threading.Lock()
        os.environ.setdefault("HF_HUB_OFFLINE", "1")
        from vllm import LLM, SamplingParams
        from vllm.sampling_params import StructuredOutputsParams

        # 재순위 입력(지침 + 구직자 글 1,500자 + 공고 요약 1,800자)이 들어가게 8192로 둔다(EXP-0036과 같다)
        self.llm = LLM(model=path, max_model_len=8192, gpu_memory_utilization=gpu_mem, limit_mm_per_prompt={"image": 0})
        self._params = lambda allowed: SamplingParams(
            temperature=0.0, max_tokens=400,
            structured_outputs=StructuredOutputsParams(json=schema(allowed), disable_any_whitespace=True))
        self._rerank_params = SamplingParams(
            temperature=0.0, max_tokens=250,
            structured_outputs=StructuredOutputsParams(json=RERANK_SCHEMA, disable_any_whitespace=True))
        self._score_params = SamplingParams(
            temperature=0.0, max_tokens=SCORE_TOKENS,
            structured_outputs=StructuredOutputsParams(json=RERANK_SCHEMA, disable_any_whitespace=True))
        self.explain_top = max(0, int(os.environ.get("NL_WORKER_EXPLAIN_TOP", "10")))
        self.reranker = Reranker(os.path.expanduser(reranker)) if reranker else None

    def _chat(self, prompts, params):
        with self._llm_lock:
            return self.llm.chat(prompts, params, use_tqdm=False)

    def parse(self, text, allowed=None, prompt=None):
        return self.parse_many([text], allowed, prompt)[0]

    def parse_many(self, texts, allowed=None, prompt=None):
        outs = self._chat([messages(t, prompt or self.prompt) for t in texts], self._params(allowed))
        results = []
        for out in outs:
            parsed = json.loads(out.outputs[0].text)
            # xgrammar는 uniqueItems를 지원하지 않아 중복은 여기서 지운다
            for key, values in parsed["conditions"].items():
                parsed["conditions"][key] = list(dict.fromkeys(values))
            parsed["profile"]["skills"] = list(dict.fromkeys(parsed["profile"]["skills"]))
            results.append(parsed)
        return results

    def rerank(self, seeker, postings, explain=None):
        """후보 공고들을 한 묶음으로 판정한다. 결과는 postings 순서대로."""
        return self.rerank_many([(seeker, postings, explain)])[0]

    def rerank_many(self, requests):
        """여러 요청 [(seeker, postings, explain), ...]의 후보를 모델에 한 묶음으로 넣는다. 결과는 요청·후보 순서대로.

        순위에는 점수만 필요하다. 출력 형식에서 점수가 가장 먼저 나오므로 모든 후보를 점수까지만 생성한다
        (같은 입력·같은 형식이라 점수는 끝까지 생성할 때와 같다, EXP-0176).
        explain은 요청마다 판단·근거까지 쓸 점수 상위 후보 수다. 0이면 점수만 돌려준다(화면이 순위를 먼저 보여 주고
        판단·근거는 explain 일감으로 따로 받는다). 알리지 않는 이전 서버 요청은 상위 explain_top개를 쓴다.
        작은 리랭커가 있으면 점수는 그 모델이 매긴다(0~10 실수, EXP-0177).
        """
        pairs = [(seeker, p) for seeker, postings, _ in requests for p in postings]
        if not pairs:
            return [[] for _ in requests]
        prompts = [rerank_messages(seeker, p) for seeker, p in pairs]
        small = self.reranker is not None
        if small:
            scores = self.reranker.score(pairs)
        else:
            outs = self._chat(prompts, self._score_params)
            scores = [score_only(out.outputs[0].text if out.outputs else "") for out in outs]
        scored = [{"score": s, "reason": "", "evidence": ""} for s in scores]
        targets = []
        if sum(s is None for s in scores) > len(scores) * 0.1:
            # 점수가 잘려 읽히지 않는 출력이 많으면(토큰 나눔이 예상과 다름) 이전처럼 끝까지 생성한다
            print("[nl-worker] 점수 읽기 실패가 많아 전체 생성으로 처리", flush=True)
            full = self._chat(prompts, self._rerank_params)
            scored = [rerank_result(out.outputs[0].text if out.outputs else "") for out in full]
        else:
            at = 0
            for _, postings, explain in requests:
                top = self.explain_top if explain is None else max(0, int(explain))
                targets += [at + i for i in explain_targets(scores[at:at + len(postings)], [len(postings)], top)]
                at += len(postings)
        if targets:
            asked = [explain_messages(*pairs[i], scores[i]) for i in targets] if small else [prompts[i] for i in targets]
            full = self._chat(asked, self._rerank_params)
            for i, out in zip(targets, full):
                got = rerank_result(out.outputs[0].text if out.outputs else "")
                scored[i] = {**got, "score": scores[i]}   # 순위는 1단계 점수로 정한다
        results, at = [], 0
        for _, postings, _ in requests:
            results.append(scored[at:at + len(postings)])
            at += len(postings)
        return results

    def explain_many(self, requests):
        """여러 요청 [(seeker, postings, scores), ...]의 공고마다 판단·근거를 끝까지 생성한다. 결과는 요청·공고 순서대로.
        scores는 화면에 이미 보이는 점수다(없으면 None). 있으면 그 점수에 맞는 문장을 쓰게 한다."""
        prompts = []
        for seeker, postings, given in requests:
            given = given if isinstance(given, list) and len(given) == len(postings) else [None] * len(postings)
            prompts += [explain_messages(seeker, p, s if isinstance(s, (int, float)) and not isinstance(s, bool) else None)
                        for p, s in zip(postings, given)]
        outs = self._chat(prompts, self._rerank_params) if prompts else []
        full = [rerank_result(out.outputs[0].text if out.outputs else "") for out in outs]
        results, at = [], 0
        for _, postings, _ in requests:
            results.append(full[at:at + len(postings)])
            at += len(postings)
        return results


def connection(origin, connect_port):
    import httpx

    if not connect_port:
        return origin, {}, {}
    configured = httpx.URL(origin)
    return (f"https://127.0.0.1:{int(connect_port)}", {"Host": configured.netloc.decode("ascii")},
            {"sni_hostname": configured.raw_host.decode("ascii")})


KINDS = "parse,rerank,explain"


def _each(jobs, batch, single, empty):
    """묶음으로 처리하고, 실패하면 하나씩 다시 해 본다. 그래도 실패한 일감은 empty 값으로 둔다."""
    try:
        return batch(jobs)
    except Exception as exc:  # noqa: BLE001 -- 한 묶음 실패로 작업자를 멈추지 않는다
        print("[nl-worker] 묶음 실패", jobs[0].get("kind", "parse"), type(exc).__name__, flush=True)
    out = []
    for job in jobs:
        try:
            out.append(single(job))
        except Exception as one:  # noqa: BLE001
            print("[nl-worker] 처리 실패", job.get("kind", "parse"), type(one).__name__, flush=True)
            out.append(empty)
    return out


def handle(model, jobs):
    """가져온 일감 묶음을 처리해 (일감 id, 결과)를 준비되는 대로 내놓는다. 같은 종류는 모델에 한 번에 넣는다.

    사용자가 기다리는 문장 해석·순위를 먼저 처리해 내놓고, 판단·근거(explain)는 그 뒤에 처리한다(EXP-0176).
    실패한 순위·설명은 빈 결과를 보내 서버가 기다리지 않게 하고, 문장 해석은 결과를 보내지 않는다(서버가 규칙으로 답한다).
    """
    parse = [j for j in jobs if j.get("kind", "parse") == "parse"]
    rerank = [j for j in jobs if j.get("kind") == "rerank"]
    explain = [j for j in jobs if j.get("kind") == "explain"]
    if parse:
        parsed = _each(parse, lambda js: model.parse_many([j["text"] for j in js], js[0].get("allowed")),
                       lambda j: model.parse(j["text"], j.get("allowed")), None)
        for job, result in zip(parse, parsed):
            if result is not None:
                yield job["id"], result
    if rerank:
        scored = _each(rerank, lambda js: model.rerank_many([(j["seeker"], j["postings"], j.get("explain")) for j in js]),
                       lambda j: model.rerank(j["seeker"], j["postings"], j.get("explain")), [])
        for job, scores in zip(rerank, scored):
            if not job.get("float"):
                # 실수 점수를 받는다고 알리지 않은 이전 서버는 0~10 정수만 받는다. 작은 리랭커 점수는 반올림해 보낸다.
                scores = [{**s, "score": round(s["score"])} if isinstance(s.get("score"), float) else s for s in scores]
            yield job["id"], {"scores": scores}
    if explain:
        written = _each(explain, lambda js: model.explain_many([(j["seeker"], j["postings"], j.get("scores")) for j in js]),
                        lambda j: model.explain_many([(j["seeker"], j["postings"], j.get("scores"))])[0], [])
        for job, scores in zip(explain, written):
            yield job["id"], {"scores": scores}


def serve(model, origin, token, connect_port):
    """일감을 가져와 처리한다. 작은 리랭커가 있으면 순위와 해석·설명을 서로 다른 스레드가 가져간다:
    8B가 설명을 쓰는 몇 초 동안 순위 요청이 대기열에서 기다리지 않게 하기 위해서다(EXP-0177)."""
    batch = max(1, min(16, int(os.environ.get("NL_WORKER_BATCH", "16"))))
    if model.reranker is None:
        return _loop(model, origin, token, connect_port, KINDS, batch)
    # 설명 한 묶음의 시간은 가장 긴 문장 길이에 묶여 있어 묶음을 키워도 거의 늘지 않는다(8건 3.1초, 16건 약 4초).
    # 100명 동시에서 위쪽 설명이 끝나는 시간은 8건 묶음 44초, 16건 묶음 31초였다(EXP-0177).
    # 그동안 문장 해석은 한 묶음이 끝날 때까지 기다리지만 해석 대기 한도(8초)보다 짧다.
    slow = max(1, min(16, int(os.environ.get("NL_WORKER_EXPLAIN_BATCH", "16"))))
    threading.Thread(target=_loop, args=(model, origin, token, connect_port, "rerank", batch), daemon=True).start()
    return _loop(model, origin, token, connect_port, "parse,explain", slow)


def _loop(model, origin, token, connect_port, kinds, batch):
    import httpx

    base, host, ext = connection(origin, connect_port)
    headers = {"x-nl-worker-token": token, **host}
    client = httpx.Client(verify=True, trust_env=False, follow_redirects=False, timeout=40)
    backoff = 1
    print("[nl-worker] 시작", origin, "(터널)" if connect_port else "", f"{kinds} 묶음 {batch}", flush=True)
    while True:
        try:
            r = client.get(f"{base}/api/v1/nl-worker/next", params={"wait": 20, "kinds": kinds, "batch": batch},
                           headers=headers, extensions=ext)
            if r.status_code == 204:
                backoff = 1
                continue
            if r.status_code != 200:
                raise RuntimeError(f"next HTTP {r.status_code}")  # 404면 토큰·설정 불일치
            body = r.json()
            jobs = body.get("jobs")
            if jobs is None:
                # 묶음을 모르는 서버는 일감 하나를 준다. 기다리지 않는 요청으로 쌓인 일감을 마저 가져온다.
                jobs = [body]
                while len(jobs) < batch:
                    more = client.get(f"{base}/api/v1/nl-worker/next", params={"wait": 0, "kinds": kinds},
                                      headers=headers, extensions=ext)
                    if more.status_code != 200:
                        break
                    jobs.append(more.json())
            started, marks = time.time(), {}
            kind_of = {j["id"]: j.get("kind", "parse") for j in jobs}
            for job_id, result in handle(model, jobs):   # 순위를 먼저 보내고 설명은 뒤에 보낸다
                client.post(f"{base}/api/v1/nl-worker/results/{job_id}", json=result, headers=headers, extensions=ext)
                marks[kind_of[job_id]] = time.time() - started
            # 질의 문장·구직자 글·공고 요약은 남기지 않는다
            count = {k: sum(v == k for v in kind_of.values()) for k in ("parse", "rerank", "explain")}
            size = {k: sum(len(j.get("postings") or []) for j in jobs if j.get("kind") == k) for k in ("rerank", "explain")}
            print(f"[nl-worker] 응답 {time.time() - started:.2f}초 (해석 {count['parse']}건, "
                  f"순위 {count['rerank']}건·후보 {size['rerank']}·{marks.get('rerank', 0):.2f}초까지, "
                  f"설명 {count['explain']}건·공고 {size['explain']})", flush=True)
            backoff = 1
        except Exception as exc:  # noqa: BLE001 -- 망·서버 재시작은 잠시 뒤 다시 붙는다
            print("[nl-worker] 연결 오류", type(exc).__name__, str(exc)[:80], flush=True)
            time.sleep(backoff)
            backoff = min(backoff * 2, 60)


def read_token():
    token = os.environ.get("NL_WORKER_TOKEN", "")
    path = os.path.expanduser(os.environ.get("NL_WORKER_TOKEN_FILE", "~/.jobis-workers/nl.token"))
    if not token and os.path.exists(path):
        with open(path) as f:
            token = f.read().strip()
    return token


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=os.environ.get("NL_WORKER_MODEL", "Qwen/Qwen3-VL-8B-Instruct"))
    ap.add_argument("--gpu-mem", type=float, default=float(os.environ.get("NL_WORKER_GPU_MEM", "0.22")))
    # v2가 기본(EXP-0165: v1은 IT·인터넷 쏠림 18문장, v2는 0문장)
    ap.add_argument("--prompt", choices=sorted(PROMPTS), default=os.environ.get("NL_WORKER_PROMPT", "v2"))
    ap.add_argument("--reranker", default=os.environ.get("NL_WORKER_RERANKER", ""),
                    help="증류한 작은 리랭커 경로(EXP-0177). 비우면 8B가 순위 점수도 매긴다")
    ap.add_argument("--test", nargs="*", help="서버 없이 문장 해석만 해 본다")
    a = ap.parse_args()
    token = read_token()
    if a.test is None and not TOKEN_RE.fullmatch(token):
        sys.exit("작업자 토큰(43자 이상 URL-safe 난수)이 필요하다: python worker_token.py nl")
    model = Model(a.model, a.gpu_mem, a.prompt, a.reranker)
    if a.test is not None:
        for text in a.test:
            t = time.time()
            print(json.dumps({"text": text, "parsed": model.parse(text), "sec": round(time.time() - t, 2)},
                             ensure_ascii=False), flush=True)
        return
    serve(model, os.environ.get("NL_WORKER_ORIGIN", DEFAULT_ORIGIN), token, os.environ.get("NL_WORKER_CONNECT_PORT"))


if __name__ == "__main__":
    main()

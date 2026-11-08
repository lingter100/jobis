"""자연어 추천 질의 GPU 작업자 (S15P31B103-331, ADR-0147).

GPU 서버는 들어오는 연결을 받지 못하므로 개발 AI 서비스의 /api/v1/nl-worker/next 를 long poll 해서
문장을 받아 오고, 8B 모델로 추천 조건 JSON을 만들어 /results/{id} 로 돌려준다.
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


def messages(text, prompt="v2"):
    system, examples = PROMPTS[prompt]
    out = [{"role": "system", "content": system}]
    for q, a in examples:
        out += [{"role": "user", "content": q}, {"role": "assistant", "content": json.dumps(a, ensure_ascii=False)}]
    return out + [{"role": "user", "content": text[:1000]}]


class Model:
    def __init__(self, path, gpu_mem, prompt="v2"):
        self.prompt = prompt
        os.environ.setdefault("HF_HUB_OFFLINE", "1")
        from vllm import LLM, SamplingParams
        from vllm.sampling_params import StructuredOutputsParams

        self.llm = LLM(model=path, max_model_len=4096, gpu_memory_utilization=gpu_mem, limit_mm_per_prompt={"image": 0})
        self._params = lambda allowed: SamplingParams(
            temperature=0.0, max_tokens=400,
            structured_outputs=StructuredOutputsParams(json=schema(allowed), disable_any_whitespace=True))

    def parse(self, text, allowed=None, prompt=None):
        return self.parse_many([text], allowed, prompt)[0]

    def parse_many(self, texts, allowed=None, prompt=None):
        outs = self.llm.chat([messages(t, prompt or self.prompt) for t in texts], self._params(allowed), use_tqdm=False)
        results = []
        for out in outs:
            parsed = json.loads(out.outputs[0].text)
            # xgrammar는 uniqueItems를 지원하지 않아 중복은 여기서 지운다
            for key, values in parsed["conditions"].items():
                parsed["conditions"][key] = list(dict.fromkeys(values))
            parsed["profile"]["skills"] = list(dict.fromkeys(parsed["profile"]["skills"]))
            results.append(parsed)
        return results


def connection(origin, connect_port):
    import httpx

    if not connect_port:
        return origin, {}, {}
    configured = httpx.URL(origin)
    return (f"https://127.0.0.1:{int(connect_port)}", {"Host": configured.netloc.decode("ascii")},
            {"sni_hostname": configured.raw_host.decode("ascii")})


def serve(model, origin, token, connect_port):
    import httpx

    base, host, ext = connection(origin, connect_port)
    headers = {"x-nl-worker-token": token, **host}
    client = httpx.Client(verify=True, trust_env=False, follow_redirects=False, timeout=40)
    backoff = 1
    print("[nl-worker] 시작", origin, "(터널)" if connect_port else "", flush=True)
    while True:
        try:
            r = client.get(f"{base}/api/v1/nl-worker/next", params={"wait": 20}, headers=headers, extensions=ext)
            if r.status_code == 204:
                backoff = 1
                continue
            if r.status_code != 200:
                raise RuntimeError(f"next HTTP {r.status_code}")  # 404면 토큰·설정 불일치
            job = r.json()
            started = time.time()
            try:
                result = model.parse(job["text"], job.get("allowed"))
            except Exception as exc:  # noqa: BLE001 -- 한 질의 실패로 작업자를 멈추지 않는다(서버는 규칙 해석으로 응답)
                print("[nl-worker] 해석 실패", type(exc).__name__, flush=True)
                continue
            client.post(f"{base}/api/v1/nl-worker/results/{job['id']}", json=result, headers=headers, extensions=ext)
            print(f"[nl-worker] 응답 {time.time() - started:.2f}초", flush=True)  # 질의 문장은 남기지 않는다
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
    ap.add_argument("--test", nargs="*", help="서버 없이 문장 해석만 해 본다")
    a = ap.parse_args()
    token = read_token()
    if a.test is None and not TOKEN_RE.fullmatch(token):
        sys.exit("작업자 토큰(43자 이상 URL-safe 난수)이 필요하다: python worker_token.py nl")
    model = Model(a.model, a.gpu_mem, a.prompt)
    if a.test is not None:
        for text in a.test:
            t = time.time()
            print(json.dumps({"text": text, "parsed": model.parse(text), "sec": round(time.time() - t, 2)},
                             ensure_ascii=False), flush=True)
        return
    serve(model, os.environ.get("NL_WORKER_ORIGIN", DEFAULT_ORIGIN), token, os.environ.get("NL_WORKER_CONNECT_PORT"))


if __name__ == "__main__":
    main()

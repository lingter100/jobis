"""GPU 로컬 vLLM 서버에 같은 요청을 동시에 N건 보내 처리 시간을 잰다.

중계·개발 서버를 거치지 않고 모델 서버 자체의 동시 처리만 본다. 합성 프롬프트만 쓰며
모델 출력 원문은 출력하지 않는다(토큰 수와 시간만 남긴다).

  python bench_model_concurrency.py --port 8893 --levels 1,2,4,8 --rounds 3
"""

import argparse
import json
import statistics
import threading
import time

import httpx

FIELDS = "\n".join(
    f"- ref_{i}: 입력칸 '{name}' (필수: {'예' if i % 2 else '아니오'}, 현재 값 없음)"
    for i, name in enumerate(["성", "이름", "영문 성", "영문 이름", "생년월일", "휴대전화", "이메일", "주소",
                              "최종 학력", "학교명", "전공", "졸업 연도", "학점", "자격증", "어학 점수",
                              "경력 회사", "경력 기간", "담당 업무", "지원 동기", "입사 후 포부"] * 4)
)
MESSAGES = [
    {"role": "system", "content": "너는 지원서 화면에서 다음 동작 하나를 JSON으로 고른다. "
                                  "형식: {\"action\":\"fill|click|done\",\"element_ref\":\"ref_N\",\"reason\":\"짧게\"}"},
    {"role": "user", "content": "합성 시험 화면이다. 아래 입력칸 중 아직 채우지 않은 첫 필수 칸을 고르고, "
                                "그 칸을 왜 골랐는지 한 문장으로 설명하라.\n" + FIELDS},
]


def one(client, url, max_tokens, out, index):
    started = time.monotonic()
    try:
        response = client.post(url, json={"model": "jobis-dom4b", "messages": MESSAGES, "temperature": 0,
                                          "seed": 214, "max_tokens": max_tokens,
                                          "response_format": {"type": "json_object"},
                                          "chat_template_kwargs": {"enable_thinking": False}})
        body = response.json()
        usage = body.get("usage", {})
        out[index] = {"ok": response.status_code == 200, "seconds": time.monotonic() - started,
                      "prompt_tokens": usage.get("prompt_tokens"), "completion_tokens": usage.get("completion_tokens")}
    except (httpx.HTTPError, ValueError) as error:
        out[index] = {"ok": False, "seconds": time.monotonic() - started, "error": type(error).__name__}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--levels", default="1,2,4,8")
    parser.add_argument("--rounds", type=int, default=3)
    parser.add_argument("--max-tokens", type=int, default=128)
    args = parser.parse_args()
    url = f"http://127.0.0.1:{args.port}/v1/chat/completions"
    with httpx.Client(trust_env=False, timeout=120) as client:
        one(client, url, args.max_tokens, [None], 0)  # 예열 1건은 결과에서 뺀다.
        for level in (int(v) for v in args.levels.split(",")):
            for round_index in range(args.rounds):
                out = [None] * level
                threads = [threading.Thread(target=one, args=(client, url, args.max_tokens, out, i))
                           for i in range(level)]
                started = time.monotonic()
                for thread in threads:
                    thread.start()
                for thread in threads:
                    thread.join()
                wall = time.monotonic() - started
                seconds = [row["seconds"] for row in out]
                tokens = sum(row.get("completion_tokens") or 0 for row in out)
                print(json.dumps({"port": args.port, "level": level, "round": round_index, "wall_s": round(wall, 3),
                                  "mean_s": round(statistics.mean(seconds), 3), "max_s": round(max(seconds), 3),
                                  "ok": sum(row["ok"] for row in out), "prompt_tokens": out[0].get("prompt_tokens"),
                                  "completion_tokens": tokens, "tokens_per_s": round(tokens / wall, 1)}), flush=True)


if __name__ == "__main__":
    main()

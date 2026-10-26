# TS-0003: JSONL을 splitlines()로 읽으면 공고 본문 속 U+2028에서 줄이 끊김

- **상태:** 완료
- **날짜:** 2026-10-23
- **영역:** ai
- **관련:** 커밋 `feat(ai): 공고 분석 v3 정답 생성·학습·비교 스크립트 추가`

## 증상

교사 모델 실행 스크립트가 모델을 불러오기 전에 멈췄다.

```
json.decoder.JSONDecodeError: Unterminated string starting at: line 1 column 126 (char 125)
```

같은 manifest를 `for line in open(...)`으로 읽으면 정상이었다.

## 환경

GPU 서버, Python 3.12. manifest는 `json.dumps(..., ensure_ascii=False)`로 한 줄에 한 공고를 썼다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | manifest가 중간에 잘림 | 파일 반복자로 전체 줄 파싱 → 정상 | 틀림 |
| 2 | 읽는 방식 차이 | `str.splitlines()`는 `\n` 외에 ` `, `\x85`, `\x0b` 등에서도 나눔. `{'t':'a b'}`로 재현: `splitlines()` 2줄, `split("\n")` 1줄 | 맞음 |

## 근본 원인

`ensure_ascii=False`로 쓴 JSON 문자열 안에 공고 본문의 U+2028(LINE SEPARATOR)이 그대로 들어간다. `read_text().splitlines()`가 이 문자에서 줄을 나눠 JSON 한 줄이 둘로 쪼개졌다.

## 해결

JSONL은 `split("\n")`(또는 파일 반복자)로 읽는다. `run_teacher.py`, `train_sft.py`, `compare_labels.py`에 적용했다.

## 재발 방지

노트북 폴더 README에 규칙으로 적었다.

## 배운 점

웹에서 수집한 텍스트에는 보이지 않는 줄 구분 문자가 섞인다. 줄 단위 형식(JSONL)을 읽을 때는 표준 개행만 기준으로 삼는다.

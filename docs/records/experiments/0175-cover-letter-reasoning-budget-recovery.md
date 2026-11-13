# EXP-0175: 자소서 추론 토큰 소진 복구 예산 비교

- **상태:** 완료
- **날짜:** 2026-11-11 (시작) ~ 2026-11-11 (완료)
- **영역:** ai
- **관련:** TS-0085, MR !221

## 1. 목적·질문

개발 환경의 첨삭 요청 1건에서 GMS가 `finish_reason=length`, `completion_tokens=2000`,
`reasoning_tokens=2000`을 반환해 사용자에게 `COVER_LETTER_AI_OUTPUT_TRUNCATED`가 노출됐다.
최종 답변이 아니라 내부 추론이 기존 2,000토큰 예산을 모두 사용한 경우에도 자동으로 복구할 수 있는지,
그리고 복구 예산을 4,000과 6,000 중 어디에 두어야 하는지 확인한다.

## 2. 가설

동일한 합성 첨삭 입력에서 2,000토큰은 추론만으로 소진될 수 있지만, 4,000토큰 이상이면 구조화 JSON까지
완료할 가능성이 높다. 평상시 예산은 유지하고 `finish_reason=length`일 때만 더 큰 예산으로 한 번 재호출하면
정상 요청의 비용은 늘리지 않으면서 사고 요청을 복구할 수 있다. 4,000토큰에서 중단이 한 번이라도 나오면
복구 예산은 6,000토큰을 채택한다.

## 3. 방법

- 비교 대상(기준선 포함): 같은 합성 첨삭 요청의 `max_completion_tokens` 2,000·4,000·6,000 비교와,
  현재 단일 호출 실패 처리 대비 조건부 1회 재호출.
- 바꾼 변수: 완료 토큰 예산과 `finish_reason=length` 후 재호출 여부만 바꾼다.
- 고정한 조건: 개발 서버 GMS 팀 키, `gpt-5.4-nano`, reasoning effort `low`, strict JSON Schema,
  `store=false`, 1,000자 제한, 같은 합성 문항·현재 답변·경험, 호출마다 독립 요청.
- 지표 정의: `finish_reason=stop` 성공률, 출력·추론 토큰 수, 최종 UTF-16 글자 수, 호출 지연,
  복구 호출 횟수, 대상 회귀 테스트 통과 여부.
- 표본 수: 예산별 실제 GMS 호출 3회(총 9회), 합성 회귀 테스트는 최초 중단 후 성공·재중단 각 1건과
  기존 오류 경계 전체.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 제공 개발 EC2의 AI Docker 컨테이너, CPU 경로 |
| 소프트웨어 | 현재 개발 배포 AI 이미지, Python·httpx, GMS Chat Completions API |
| 모델·체크포인트 | `gpt-5.4-nano`, SSAFY GMS 제공 버전 |
| 데이터 버전·해시 | 개인정보 없는 합성 첨삭 입력 v1; 실행 스크립트와 SHA-256을 결과에 기록 |
| 시드 | 공급자 시드 고정 기능을 사용하지 않음 |

## 5. 실행 절차

개발 AI 컨테이너 안에서 `GmsCoverLetterClient._request_payload`로 현재 배포와 같은 요청을 만들고,
`max_completion_tokens`만 2,000 → 4,000 → 6,000 순서로 세 번 교차했다. 합성 입력은 지원 동기 문항,
930자로 자른 배포 자동화 현재 답변, 같은 경험 1건이며 직렬화한 입력의 SHA-256은
`7b2bedd60536fa12f2a986a6700fe0948dd12e59ac639e4e69b1ecc2e36c0d2e`다. 각 호출에서 본문은 버리고
HTTP 상태, 종료 이유, 출력·추론 토큰, 답변 UTF-16 길이와 지연만 기록했다.

```bash
# 변경 전 기준선
services/ai/.venv/Scripts/python.exe -m pytest -q services/ai/tests/ai/test_cover_letter.py \
  -k incomplete_chat_completion_reports_truncation_without_logging_content

# 변경 후 회귀
services/ai/.venv/Scripts/python.exe -m pytest -q services/ai/tests/ai/test_cover_letter.py
services/ai/.venv/Scripts/python.exe -m ruff check \
  services/ai/app/ai/cover_letter.py services/ai/tests/ai/test_cover_letter.py
services/ai/.venv/Scripts/python.exe -m ruff format --check \
  services/ai/app/ai/cover_letter.py services/ai/tests/ai/test_cover_letter.py
```

## 6. 결과

| 조건 | 성공 | 평균 출력/추론 토큰 | 평균 답변 길이 | 평균 지연 |
| --- | ---: | ---: | ---: | ---: |
| 2,000토큰 | 3/3 `stop` | 623.7 / 91.7 | 441.0자 | 5,286ms |
| 4,000토큰 | 3/3 `stop` | 651.0 / 90.0 | 484.3자 | 5,371ms |
| 6,000토큰 | 3/3 `stop` | 713.7 / 111.0 | 536.7자 | 5,861ms |
| 변경 전 합성 `length` | 1회 호출 뒤 502 | 강제 중단 응답 | 결과 없음 | 대상 테스트 1건 통과, 1.36초 |
| 변경 후 합성 `length` → 정상 | 2K 실패 뒤 4K 성공 | 호출 2회 | 결과 반환 | 대상 포함 전체 32건 통과, 0.61초 |
| 변경 후 합성 `length` → `length` | 4K 복구 뒤 502 | 호출 2회로 제한 | 결과 없음 | 전체 32건에 포함 |
| 변경 코드 실제 GMS 합성 첨삭 | 성공 | 출력 952 / 추론 119 | 785자 | 7,433ms |

변경 전 대상 테스트는 `1 passed, 28 deselected`, 변경 후 자소서 AI 전체 테스트는
`32 passed`, Ruff·Ruff format·`git diff --check`는 모두 통과했다.
변경 파일을 배포하지 않고 개발 컨테이너의 표준입력으로 실행한 실제 GMS 합성 첨삭도 성공했다. 이 호출은
`finish_reason=stop`이어서 복구 분기는 실행하지 않았고, 부족 정보 4건을 반환해 자동 내용 보정 없이
785자 결과를 반환했다.

원본 결과 위치: `docs/records/worklog/kim-youngbin/logs/2026-11-11-cover-letter-token-budget-metrics.md`,
`services/ai/tests/ai/test_cover_letter.py`와 2026-11-11 로컬 명령 출력.

## 7. 해석

합성 입력은 2,000토큰에서도 모두 성공해 기본 예산을 일괄 4,000 또는 6,000으로 올릴 근거는 없었다.
실제 사고는 같은 2,000토큰에서 추론 토큰이 2,000까지 치솟은 드문 실행이므로 정상 경로는 유지하고
`finish_reason=length`에만 4,000토큰 복구를 적용하는 것이 비용 증가 범위를 가장 작게 제한한다.
4,000토큰이 3/3 성공했고 사전 기준의 실패 조건이 없어서 6,000토큰 복구는 채택하지 않았다.

## 8. 한계·위협 요인

- 실제 실패 요청의 문항·현재 답변·경험 원문은 개인정보 보호를 위해 재사용하지 않아 동일 입력 재현이 아니다.
- 예산별 3회로 희귀한 추론 토큰 급증 확률을 추정할 수 없다.
- 공급자 시드를 고정하지 못했으므로 예산 외 모델 변동이 답변 길이·지연에 섞였다.
- 자동 회귀 테스트는 `length` 응답을 합성하므로 공급자의 실제 추론 과정을 재현하지 않는다.
- 변경 코드의 실제 GMS 호출은 정상 종료 경로만 검증했으며 희귀한 `length` 복구를 실제 공급자에서 강제로
  재현하지 않았다.

## 9. 결론과 다음 행동

정상 요청의 기존 2,000토큰 하한은 유지한다. 전체 요청에서 최초 `finish_reason=length` 한 번에만 기본
예산의 두 배이자 최소 4,000토큰으로 같은 입력을 다시 호출하고, 12,000토큰 상한이어서 더 큰 예산을 줄 수
없거나 복구 호출도 중단되면 기존 502를 반환한다. 최초 생성과 내용 보정이 같은 75초 예산을 공유하고,
복구 기회도 전체 요청에서 한 번만 공유한다. 복구 뒤 내용 보정이 필요하면 4,000토큰을 유지하되 호출을 더
재시도하지 않도록 회귀 테스트로 고정한다. 별도 ADR이 필요한 새 제공자·모델·계약 결정은 없다.

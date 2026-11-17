# EXP-0188: 자소서 AI 공고 항목·경험 선택 지시·목표 분량 95%와 1차 계약 충족

- **상태:** 계획 (코드 변경과 합성 계약 검증 완료, 실제 GMS 전후 측정 전)
- **날짜:** 2026-11-16 (시작) ~
- **영역:** ai
- **관련:** EXP-0187, EXP-0169, ADR-0176

## 1. 목적·질문

EXP-0187의 실제 GMS 호출 2건은 모두 최초 답변이 계약을 한 번에 충족하지 못해 내용 보정 호출이 추가됐다.
`gpt-6.1-sol`은 호출당 안내 크레딧이 20이므로 요청마다 보정이 붙으면 요청당 40이 된다. 아래 두 가지를
바꾸면 최초 답변의 분량 초과와 보정 호출이 줄어드는지, 근거의 깊이는 유지되는지 확인한다.

1. 초안·첨삭 지시를 "공고 업무·자격을 폭넓게 반영"에서 "저장 경험으로 가장 잘 뒷받침할 수 있는 항목 한두 개와
   경험 하나 중심"으로 바꾼다.
2. 생성 목표 분량을 최대 길이의 97%에서 허용 범위(90~100%)의 가운데인 95%로 내린다.

## 2. 가설

- 다루는 항목과 경험을 고르게 하면 최초 답변이 짧아져 최대 길이 초과로 인한 보정이 줄어든다.
- 목표가 97%이면 상한까지 3%(700자 문항에서 21자)만 남는다. 모델은 글자 수를 어림으로 맞추므로 목표를
  가운데로 옮기면 위아래 여유가 같아져 초과가 줄어든다.
- 반대로 내용과 목표가 함께 줄어 최소 90% 미달로 인한 보정이 늘 수 있다. 어느 쪽이 큰지는 측정으로 판단한다.
- 사례당 공고 근거 ID 수는 EXP-0187의 8개·7개에서 1~3개로 줄어든다.

## 3. 방법

- 비교 대상(기준선 포함): 변경 전 `services/ai/app/ai/cover_letter.py`(작업 브랜치 HEAD)와 변경 후.
- 바꾼 변수: 초안 지시(`_DRAFT_INSTRUCTIONS`), 첨삭 지시(`_REVISE_INSTRUCTIONS`), 근거 ID를 실제로 다룬
  항목만 적게 하는 한 문장, 목표 분량 계산식(`_target_length`와 중앙 API `CoverLetterAiService.targetLength`의
  97 → 95). 최소 90%·최대 100%와 보정 로직은 바꾸지 않는다.
- 고정한 조건: `gpt-6.1-sol`, Responses API, reasoning effort `low`, `store=false`, 75초 공유 제한, 점검
  스크립트에 고정된 비개인 합성 공고 1건·경험 2건과 같은 문항.
- 지표 정의: 사례별 최초 답변 길이(`firstPassCharacters`), 보정 사유, GMS 호출 수, 전체 소요, 최종 길이,
  공고 근거 ID 수, 사용 경험 수, 실패 코드.
- 표본 수: 글자 수 한도 700자와 1,000자에서 초안·첨삭 각 1건을 변경 전후로 실행한다(총 8요청). 공급자
  시드를 고정할 수 없고 표본이 작으므로 방향만 확인한다.

두 변경을 함께 적용해 측정하므로 지시 변경과 목표 분량 변경 각각의 효과는 분리할 수 없다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 합성 계약 검증: 저장소 밖 Linux 작업 공간. 실제 GMS: Windows 개발 PC(예정) |
| 소프트웨어 | 합성 계약 검증: Python 3.13.18, pytest, httpx 0.28.1, pydantic 2.13.5, Ruff 0.16.9, OpenJDK 21.0.12 |
| 모델·체크포인트 | `gpt-6.1-sol`, SSAFY GMS 제공 버전 |
| 데이터 버전·해시 | `scripts/cover_letter_live_check.py`의 합성 공고·경험 |
| 시드 | 공급자 시드 미고정 |

## 5. 실행 절차

합성 계약 검증은 변경 파일과 테스트를 복사한 작업 공간에서 실행했다. 저장소에서는 아래로 다시 실행한다.

```bash
cd services/ai
uv run pytest tests/ai/test_cover_letter.py -q
uv run ruff check app/ai/cover_letter.py tests/ai/test_cover_letter.py
uv run ruff format --check app/ai/cover_letter.py tests/ai/test_cover_letter.py

cd services/api
mvn.cmd -Dtest="CoverLetterAiGatewayTest,CoverLetterAiIntegrationTest" test

cd apps/web
npm.cmd exec -- node --test tests/personal/cover-letter-ai.test.mjs
```

실제 GMS 전후 측정은 PowerShell에서 실행한다. 팀 키는 세션 환경 변수로만 전달하고 기록하지 않는다.
기준선은 AI 서비스 변경 파일만 잠시 되돌려 측정한다(점검 스크립트는 중앙 API를 거치지 않는다).

```bash
cd services/ai
git stash push -- app/ai/cover_letter.py
uv run python scripts/cover_letter_live_check.py --max-length 700 --json $env:TEMP\clc-before-700.json
uv run python scripts/cover_letter_live_check.py --max-length 1000 --json $env:TEMP\clc-before-1000.json
git stash pop
uv run python scripts/cover_letter_live_check.py --max-length 700 --json $env:TEMP\clc-after-700.json
uv run python scripts/cover_letter_live_check.py --max-length 1000 --json $env:TEMP\clc-after-1000.json
```

## 6. 결과

| 조건 | 자소서 AI 집중 테스트 | Ruff | AI·중앙 API 계산식 일치 |
| --- | --- | --- | --- |
| 기준선 | 39 passed | 통과 | 둘 다 97% |
| 변경 | 40 passed (초안 선택 지시 테스트 1건 추가) | 통과 | 최대 길이 0~10,000 전 구간에서 최소·목표 값 동일 |

- 계산식 일치는 수정한 Java 메서드 두 개를 떼어 컴파일한 결과와 Python 함수 결과를 전 구간 비교해 확인했다.
  700자 문항은 최소 630자·목표 665자, 1,000자 문항은 최소 900자·목표 950자다.
- 중앙 API JUnit과 웹 테스트는 목표 길이 고정값만 679 → 665로 바꿨으며 실행하지 않았다.

실제 GMS 전후 측정은 아직 실행하지 않았다. 실행 뒤 아래 표를 채운다.

| 조건 | 한도 | 사례 | 최초 답변 길이 | 보정 사유 | GMS 호출 | 전체 소요 | 최종 길이 | 공고 근거 ID 수 |
| --- | ---: | --- | ---: | --- | ---: | ---: | ---: | ---: |
| 기준선 | 700 | 초안 | | | | | | |
| 기준선 | 700 | 첨삭 | | | | | | |
| 기준선 | 1,000 | 초안 | | | | | | |
| 기준선 | 1,000 | 첨삭 | | | | | | |
| 변경 | 700 | 초안 | | | | | | |
| 변경 | 700 | 첨삭 | | | | | | |
| 변경 | 1,000 | 초안 | | | | | | |
| 변경 | 1,000 | 첨삭 | | | | | | |

참고로 EXP-0187의 변경 전 700자 실측은 초안·첨삭 모두 GMS 호출 2건, 전체 22.6초·23.1초, 최종 680자·659자,
공고 근거 ID 8개·7개였다. 당시에는 최초 답변 길이와 보정 사유를 기록하지 못했다.

원본 결과 위치: pytest·Ruff 표준 출력. 실제 GMS는 점검 스크립트 표준 출력과 `--json` 수치 요약(답변 원문 제외).

## 7. 해석

합성 계약 테스트는 새 지시와 목표 값이 요청에 실리고 기존 길이·근거·보정 계약이 그대로 통과함을 확인할
뿐이다. 두 변경이 실제 모델의 최초 답변 길이와 보정 빈도를 바꾸는지는 실제 GMS 측정 뒤에 해석한다.

## 8. 한계·위협 요인

- 실제 모델 효과를 아직 측정하지 않았다. 두 변경이 분량 미달 보정을 늘리거나 근거를 얕게 만들 수 있다.
- 합성 계약 검증은 저장소 밖 복제 환경에서 실행했고, 중앙 API JUnit과 웹 테스트는 실행하지 않았다.
- AI 서비스와 중앙 API의 목표 계산식은 함께 배포해야 한다. 한쪽만 배포되면 중앙 API가 모든 응답을 거부한다.
- 계획한 표본은 한도 2종·사례 2종의 단일 실행이라 성공률을 추정할 수 없고, 두 변경의 효과를 분리할 수 없다.
- 답변 품질은 수치 지표로 판단하지 않는다. 항목을 고르는 편이 지원자에게 유리하다는 전제는 검증하지 않았다.

## 9. 결론과 다음 행동

저장소 환경에서 AI·중앙 API·웹 테스트를 다시 실행하고, 실제 GMS 전후 측정으로 표를 채운 뒤 채택 여부를
결정한다. 분량 미달 보정이 늘면 선택 지시의 강도나 목표 값을 다시 조정한다.

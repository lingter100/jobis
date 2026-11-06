# EXP-0087: 입력과 첨부 배치 변화 학습 자료 보충

- **상태:** 완료 (CPU 수집·재실행·포장)
- **날짜:** 2026-10-30
- **영역:** ai
- **관련:** S15P31B103-214, ADR0086, EXP0084·0063

## 1. 목적·질문

추가 자료로 LoRA와 기존 평가셋 비교를 요청받았다. Device0 여유가 부족한 동안 기존 실패가 드러난 입력·첨부 위치 변화 자료를 우선 보충한다. GPU 점유 자체는 Jira에만 기록한다.

## 2. 가설

기존6개 train 구성에서 입력 칸을 나란히 두거나 간격·스크롤을 늘리는 시연은 고정 배치 반복보다 위치 변화 행동을 보충한다. 개선 여부는 이후 GPU 전후 평가에서 판단하며 CPU 스크립트 검증만으로 모델 성능을 주장하지 않는다.


## 3. 방법

- 기준선: EXP0086 train 자료와 EXP0084 배치 변경 dev1/4(3회), 고정8/8. 원래 평가 화면/JSONL/모델을 보존한다.
- 추가: columns(입력·첨부 두 열, 파일 칸 좌우 교대), long-form(세로 여백·스크롤·첨부 위치 변화) 두 train 전용 배치. 기존6 train 구성과 원래 사례 식별자/분할을 그대로 사용한다.
- 사전 시험: 각 variants4×6=24흐름, seed2740/2741. 실제 수집과 도구 변환 재실행, 파일 바이트·저장·새 context 재조회 모두 통과하면 본 수집 각 variants12×6=72흐름, seed2742/2743으로 확대한다. 사전 시험은 본 집계 제외.
- 본 수집 총144흐름, JPEG/PDF 둘 다/없음/사진만/문서만 네 조건. 새 실사이트나 독립 양식 추가로 계산하지 않는다.
- train 전용 배치만 허용하며 기존 standard CSS 생성과 dev/test를 바꾸지 않는다. 원문·Trace·화면은 Git 밖에 둔다.
- EXP0086 및 이전7묶음과 전체 모델 예제 중복을 제외하고 순증/완주/첨부 일치/스크롤 건수/분할 누출을 집계한다. 평가 결과에 따라 train 표본을 고르지 않는다.
- 이번 선택은 관찰한 dev 오류 유형을 참고한 데이터 개발이므로 dev는 완전히 독립적인 최종 성능 추정이 아니다. 이번 수집에서 test의 내용으로 변형을 설계하거나 test를 학습하지 않는다. 기존 고정 시험에는 이미 반복 평가한 test 사례가 포함되어 있으므로 새 독립 평가와 구분한다.


## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows CPU, GPU 사용 없음 |
| 소프트웨어 | 기존 Python·headless Playwright |
| 모델·체크포인트 | 실행하지 않음 |
| 데이터 버전·해시 | EXP0086 binary-expanded-v2 + 이번 자료, 출력 해시는 결과에 기록 |
| 시드 | 사전2740/2741, 본2742/2743 |

## 5. 실행 절차

```bash
python -m modeling.question_navigation.autonomous_prepare --out /private/main-columns --variants 12 --layout-seed 2742 --layout-profile columns --training-only --binary-attachments --baseline /private/binary-expanded-v2 --prompt-source /private/fara-source/_prompts.py
python -m modeling.question_navigation.autonomous_prepare --out /private/main-long-form --variants 12 --layout-seed 2743 --layout-profile long-form --training-only --binary-attachments --baseline /private/binary-expanded-v2 --prompt-source /private/fara-source/_prompts.py
```

## 6. 결과

| 조건 | 수집·변환 재실행 | 행동 수 |
| --- | --- | --- |
| columns 사전 | 24/24 | 329 (본 집계 제외) |
| long-form 사전 | 24/24 | 360 (본 집계 제외) |
| columns 본 | 72/72 | 986 |
| long-form 본 | 72/72 | 1076 |

본144흐름2062행동에서 중복16개를 제외해 **2046행동 순증**이다. 이전7증강 묶음과 EXP0086 자료까지 대조했다. 원래72개 사례의 두 배치 변형이며 신규 독립 사례/플랫폼은0이다. 제공 파일은 각72개(사진36·문서36), 총144개다. 저장·새 context·원본 첨부 바이트·모델 도구 재실행144/144 통과했다.

최종train5193/dev111/test110. 기존 평가 JSONL 바이트와 화면 해시는 그대로이며 출력 중복0·사례 분할 누출0이다. 전송ZIP은train5193/dev111,81647518bytes, SHA `225cf12f51cd2bf0503dcfdb637463d7f2dc01457af1e01705491e110bcb5cf9`, test 원문 제외다. report SHA `15800da5b90d5210814b046a8d4cb4848858924755a6aaa394b82e8e7b560887`. 현재 EXP0088 학습에는 넣지 않았다.

본 수집·포장 단일 명령 소요는 columns415.547초/long-form430.890초다. 모델 지연이 아니다. 관련 최종33시험/Ruff통과. 최초pytest는 부모 임시 폴더 미생성으로15설정오류가 났고 폴더 생성 후 재실행해 통과했다. 원래 standard CSS의 바이트 생성 결과와 새 배치의 train 전용 제한을 검사했다.

원본 결과 위치: `test-runs/214-layout-expansion-20261030/`의 main-columns/main-long-form, layout-expanded-v1, audit.json. 실행 실패/중간/사전 결과를 덮어쓰지 않았다.

## 7. 해석

단순 seed 추가와 달리 첨부 칸의 좌우 이동·세로 길이·스크롤 조건을 보충했다. 자료 전달과 저장이 재현됨을 확인했으며 모델 성능 향상은 아직 측정하지 않았다.

## 8. 한계·위협 요인

같은 자체 렌더러와 기존6 train 구성이다. 실제 채용 플랫폼·새 원본 사례 증가가 아니다. 알려진 dev 오류를 참고한 데이터 개발이므로 향후 최종 성능은 새로 고정할 독립 holdout과 실제 사이트로 별도 판단해야 한다. 기존 test는 회귀용으로 보존한다.

## 9. 결론과 다음 행동

이번 CPU 데이터 배치는 완료했다. EXP0088와 자료를 분리해 보존하고 이후 필요성은 학습 전후 실패 분석으로 판단한다. 팀원 작업·기존 분할·실사이트 계정은 변경하지 않았다.

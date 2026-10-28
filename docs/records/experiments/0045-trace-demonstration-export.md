# EXP-0045: Trace 시연 자료의 검증과 실제 임시저장

- **상태:** 완료 (변환기·실제 한 양식 시연; 모델 학습·제품 연결 제외)
- **날짜:** 2026-10-28
- **영역:** ai
- **관련:** S15P31B103-214, [ADR-0068](../../adr/0068-verified-browser-demonstrations.md), [EXP-0044](0044-question-navigation-baseline.md)

## 1. 목적·질문

승인된 문항 조회·입력·임시저장 시연에서 재현 가능한 학습 후보를 만들 수 있는지 확인한다.
ZIP 저장 성공과 업무 성공을 구분하고, 실제 개인 값을 모델 학습에 복사하지 않는다.
본 문서는 수행 후 정리했으며 사전 등록 실험으로 주장하지 않는다.

## 2. 가설

작업 중 채택한 가정은 Trace callId와 필드 재조회로 잘못된 입력·저장 시연을 제외할 수 있다는 것이다.
모델 정확도 향상 가설은 이번 시험에서 검증하지 않았다.

## 3. 방법

- 기준선: 진단 ZIP만 저장하는 ADR-0067 도구. 학습 JSONL 변환 기능 없음.
- 추가: 검수 episode/review와 Trace를 대조한 관찰→행동 변환.
- 사례: 현대오토에버 Greeting 지원 양식 1개, 시연 시도 2회. 기존 답변이 비었음을 확인하고 시험 문구만 입력.
- 확인: 원문 문항·선택 여부·최대 1,000자, 입력 즉시 재조회, 저장 요청 완료 뒤 reload 재조회.
- 별도 확인: 저장 전 로그인 상태만 복사한 새 headless 브라우저에서도 시험 문구가 조회되는지 확인.
- 회귀: 실패 호출·오래된 검수 해시·잘못된 필드/값·최종 제출·로그인 정보·중복/분할 혼입·ZIP 손상.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 사용자 Windows PC, GPU 사용 없음 |
| 소프트웨어 | Playwright MCP, 설치된 Chrome의 headless 실행; Python 테스트 3.11.15 |
| 모델·체크포인트 | Codex 시연·자체 검수; 학생 모델 호출/학습 없음 |
| 데이터 버전·해시 | application-demonstration.v1; 비공개 dataset-v1/report.json에 JSONL SHA-256 |
| 분할 | greeting 전체 dev; 이미 본 양식으로 독립 시험 성능을 계산하지 않음 |

## 5. 실행 절차

변환은 비공개 원본으로 아래 명령을 실행한다. 상대 경로는 services/ai 기준이다.

```bash
python -m modeling.question_navigation.demonstration_dataset --inputs /private/inputs.json --splits /private/splits.json --out /private/dataset-new
python -m pytest tests/test_demonstration_dataset.py tests/test_question_trace.py tests/test_question_navigation.py tests/test_question_inference.py tests/test_question_browser_bridge.py -q
```

사이트 저장 시험은 사용자 승인을 받은 기존 로그인으로 실행했다. 채용 페이지 진입 전에 로그인 상태를
전용 headless 컨텍스트에 전달하고, 로그인 입력·다른 서비스 탭은 기록하지 않았다.
원본에는 이후 요청의 인증 정보·개인 필드가 남을 수 있어 Git 밖에만 보관했다.

## 6. 결과

| 조건 | 결과 | 판정 |
| --- | --- | --- |
| 1차 | 입력 즉시 재조회 성공; 저장 직후 reload가 beforeunload dismiss로 실패 | 보존, 성공 시연으로 변환하지 않음 |
| 1차 후 별도 새 브라우저 | 첫 시험 문구 조회됨 | 저장은 확인했지만 1차 Trace의 reload 실패는 유지 |
| 2차 | 저장 응답 200 완료 후 reload, 변경한 시험 문구 일치 | 문항 읽기·입력·임시저장 3단계 승인 후보 |
| 2차 후 별도 새 브라우저 | 저장 전 로그인 상태로도 변경한 문구 조회됨 | 브라우저 메모리만의 유지와 구분 |
| 개발 자료 변환 | 실제 사례 1건, dev 3행; train/test 0행 | 자료 형식 검증, 학습 규모 확보 아님 |
| 회귀 | 40개 통과, Ruff 통과 | 변환·기존 평가 도구 회귀 확인 |

최종 제출 0회, 동의 체크 변경 0회. 사용자가 쓰던 브라우저·마우스·키보드를 조작하지 않았다.
해당 실제 공고에는 기능 검증용임을 명시한 임시 초안이 남았다.

원본 결과 위치:

- Git 밖 `test-runs/214-20261028/demonstrations/autoever-draft-01`: 첫 Trace와 실패 receipt
- 같은 위치의 `autoever-draft-02`: Trace, receipt, 새 컨텍스트 조회, 검수 episode/review
- 같은 위치의 `dataset-v1`: 3개 분할 JSONL과 집계/해시 보고서. 민감 ZIP·압축 원문은 포함하지 않음
- `pytest-demonstrations-reviewed`: 회귀 테스트 임시 출력

## 7. 해석

버튼 클릭 성공만 확인했다면 첫 시도의 재조회 실패를 놓쳤다. 저장 응답을 기다리고 실제 필드 값을
재조회해야 결과를 판단할 수 있었다. 변환기는 이 관계를 검사하지만 검수한 관찰의 의미까지 증명하지 않는다.

## 8. 한계·위협 요인

한 플랫폼·한 양식이며 조건부 문항·첨부·직무 선택·다른 기업 일반화는 미검증이다.
실제 개인 이력 대신 명시적인 시험 문구를 썼다. 개인정보 정규식은 완전한 비식별화 도구가 아니다.
문항 누락, 선택/필수 및 분량의 의미는 Codex가 확인했고 독립 사람 gold가 아니다.
학생 모델을 평가하거나 학습하지 않아 성능 향상·학습 비용·추론 속도에 관한 결론은 없다.

## 9. 결론과 다음 행동

검수 자료 변환 방식을 채택한다. 다음 수집에서는 플랫폼 계열별 분할을 먼저 고정하고
미관찰 사이트·다단계/조건부 양식을 추가한다. 충분한 시연과 독립 시험 범위가 확보된 뒤 GPU 학습을 비교한다.
제품 앱의 실행 권한·중앙 승인 자료 연결·임시저장 기능 완성은 174 후속과 구분한다.

# TS-0026: DOM 행동 계약과 편집기 재조회 보완

- **상태:** 완료 (실행 계약 수정, 의미 매칭 오답은 EXP-0066 후속)
- **날짜:** 2026-10-30
- **영역:** ai
- **관련:** S15P31B103-214, ADR-0080, EXP-0066

## 증상

- contenteditable 입력 후 `EXACT_FILL_MISMATCH`, 이후 저장은 맞아도 재조회 `reopened_dom_differs`.
- select에 fill을 선택해 `CONTROL_KIND_MISMATCH`.
- JSON에서 snapshot_id/reason이 빠져 `ACTION_SCHEMA_INVALID`.
- 이미 입력한 문항 반복 선택으로18행동 소진.

## 환경

Windows Python/Playwright 합성 양식, Device0 Qwen3.5-4B 기본 모델, 기존 vLLM0.32. 원본은 Git 밖 `test-runs/214-dom-first-20261030/`에 시행별 보존했다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 모델이 원문 줄바꿈을 바꿈 | 자료 ID 출력·DOM 값 대조 | 아님. textContent와 렌더된 줄바꿈 의미 차이 |
| 2 | 입력만 수정하면 재조회 해결 | innerText 입력 후 새 context 검사 | 불충분. 합성 복원도 textContent 사용 |
| 3 | 프롬프트만으로 타입 대응 | 반환 action/kind 비교 | 실패. 타입별 제약 필요 |
| 4 | JSON 밖 문장 출력 | v2 choices 검사 | 유효 JSON이나 anyOf 바깥 필수 필드 누락 |
| 5 | 새 관찰이면 반복 없음 | v3 has_value/선택 대조 | 이미 채운 필드 반복. 상태 제약 필요 |

## 근본 원인

렌더링/복원과 검증의 문자열 기준이 달랐고, 모델에게 DOM 타입·완료 상태까지 재판단하게 했다. 이 배포에서 확인한 구조화 출력의 anyOf 처리 한계도 있었다. 모델의 모든 환경에 일반화한 결론은 아니다.

## 해결

contenteditable 관찰·직후 검사·합성 저장/복원을 innerText로 맞췄다. 타입별 action과 미완료 상태의 저장을 제한하고 anyOf 각 분기에 전체5키·required·additionalProperties=false를 명시했다. 실행기 검증은 유지한다. 이후 확정 동작은 규칙, 미해결 필드 의미 대응만 모델에 맡기는 결합 경로를 비교했다. 의미 오답은 남았으므로 제품 자동 입력에 연결하지 않았다.

관련 코드: `modeling/form_agent/{dom,policy,executor,lab,evaluate}.py`. 해결 커밋: DOM/실행 `0fda06d`, 정책/평가/회귀 `01720c8`.

## 재발 방지

실제 Chromium으로 줄바꿈/이모지, 관찰 후 요소·값 변경, 제출/동의 차단, 승인/hash, 첨부 형식, 오래된 snapshot, 불투명 합성 ID, 확정 동작의 모델 호출 제외를 검사한다. 승인 기본값은 거절이다. 불완전 관찰·중복 필드를 중단하고 이전 단계 라벨만으로 새 빈칸을 완료 처리하지 않는다.

## 배운 점

JSON 형식·입력·저장·답변 의미는 별개다. 실행기 수정으로 해결한 일을 모델 정확도 개선으로 보고하지 않는다. 정답 하나로 schema 후보를 제한하거나 정답을 암시하는 ID를 주지 않는다.

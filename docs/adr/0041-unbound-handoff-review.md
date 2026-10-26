# ADR-0041: 원장 없는 인계 자료의 검수 전용 경로 분리

- **상태:** 제안 (소비자 검수 경로 적용, 생산자·중앙 API 합의 대기)
- **날짜:** 2026-10-23
- **관련 이슈:** S15P31B103-129

## 배경

받은 v3 표본 8건에는 실행 request_id/run_id/receipt와 중앙 snapshot ID가 없다. 수집 시각에도 시간대가 없다. 기존 posting-handoff.v1은 실행 ID와 신뢰 요청 원장을 필수로 요구하므로, receipt=null을 허용한다는 문서만으로는 이 자료를 검수할 수 없었다. 사용자는 누락 ID·실행 해시를 소급 생성하지 않고 기존 자료만 검증하도록 요청했다.

표본 sampling에는 기존 소비자가 거부하던 repetition_penalty와 banned_whitespace_tokens가 있다. raw·label·sampling을 삭제하거나 바꾸면 원본 및 canonical 해시 검증이 깨진다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| 임시 실행 ID·요청 원장 생성 | 기존 진입점 재사용 | 실제 실행·중앙 연결로 오인되며 사용자 지시에 위배 |
| 일반 서비스 요청의 필수 필드 완화 | 한 경로로 처리 | 서비스 저장 전 신뢰 경계까지 약화 |
| 명시적인 원장 없는 검수 경로 분리 | 원본 보존·누락 표시와 서비스 차단을 함께 유지 | 생산자 합의 전 소비자 확장임을 표시하고 별도 회귀 필요 |

## 결정

세 번째를 적용한다. posting-handoff.v1의 소비자 검수 전용 확장으로 binding=unbound를 명시한다. run_id와 각 request_id/receipt는 반드시 null이고 sample_id는 기존 행 폴더를 식별하는 보관용 이름이다. 서비스 식별자나 실행 증거가 아니다. UnboundSnapshot은 snapshot_id/observed_at=null, completeness=unknown이며 일반 Snapshot·IntakeRequest를 완화하지 않는다.

CLI는 --unbound를 명시한 경우에만 이 확장을 읽으며 --requests와 동시 사용을 금지한다. 기본 loader와 서비스 원장 검수는 해당 묶음을 거부한다. 검수 함수는 요청 객체·실행 해시·idempotency 키·중앙 후보를 만들지 않고 v3 형식·후처리 변화·원문 구간만 검사한다. 정상 형식 행도 needs_review이며 생산자 실패·출력 잘림·손상은 failed가 우선한다. 게시·학습·초안 준비·서비스 저장은 허용하지 않는다.

FileRef와 content_sha256 등은 이번 포장 자료의 무결성 해시다. 실행 당시 기록을 증명하지 않는다. raw·label·sampling은 그대로 보존하고, 이미지 근거는 verified 값과 무관하게 미확인이다. 원문 위치 일치와 인용의 유일성은 별도로 검사한다. complete+[]는 공고 본문 범위의 문항 없음이며 실제 양식은 124번에서 확인한다.

v3 sampling의 확인된 선택 필드 repetition_penalty/top_p/banned_whitespace_tokens를 v1 소비 계약에 추가 허용한다. 필수 두 필드와 기존 입력의 해시 규칙은 유지하고, 모든 필드를 canonical 해시에 포함한다. 알 수 없는 옵션·잘못된 타입/범위는 계속 거부한다. 이 확장은 기존 요청을 바꾸지 않고 이전에 거부하던 생산자 입력을 보존하여 검사한다.

## 결과

실자료 8건을 임의 ID 없이 검사할 수 있고 일반 서비스 경계는 유지된다. 이 결과는 worker→중앙 저장→조회 통합이나 모델 의미 정확도 검증이 아니다. source/posting/position의 중앙 ID 대응, 현재 요청 상태·조건부 쓰기·인증·재전송 억제는 윤선민 확인 후 연결한다. 모델 실행·원장 수집은 해당 소유자 범위이며 이번 작업에서 GPU나 생산자 코드를 변경하지 않는다.

과거 receipt·사라진 엔진 로그는 복구된 것처럼 채우지 않는다. runtime의 다른 실행 로그에서 확인한 값과 해당 실행에서 미확인인 값을 구분한다. 상세 규격과 실자료 확인 결과는 [인계 계약](../contracts/ai-handoff.md)에 남기고 원문·이미지·인계 폴더는 Git 밖에 둔다. ADR-0039의 일반 서비스 원장 경로는 유지한다.

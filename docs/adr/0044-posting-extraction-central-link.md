# ADR-0044: 공고 추출 결과의 중앙 연결 방식

- **상태:** 제안 (중앙 API 담당 초안, 김태민·윤홍준·인프라 담당 합의 대기. DB·코드 미적용)
- **날짜:** 2026-10-23
- **결정자:** 윤선민 (제안)

## 배경

김태민의 AI 소비자(125번 `adapt_v3`, 129번 인계 검수, ADR-0038·0039·0041)는 실제 서비스 연결을 위해 중앙 ID 대응, 권한 있는 요청 원장, 저장 직전 재검사, 원자적 재전송 억제, 서버 간 인증을 중앙 API에 요구한다. 2026-10-23 develop(`d8b3efd8`) 기준 중앙 API에는 인증(V1)과 경험(V2)만 있고 위 기능은 모두 없다. 서버 DB 설계(`server-schema.sql`)의 공고·수집 표도 실제 DB에 적용되지 않았다.

확인한 사실:

- 125번 어댑터는 `str(record["id"]) == request.posting_ref`를 검사하며, 현재 v3 record의 `id`는 수집기 SQLite `postings.id`다.
- 설계 DDL의 `job_posting`은 `company_id`·`title`이 필수라 추출 전에는 행을 만들 수 없다.
- 125번 snapshot 해시에는 이미지가 들어가지 않는다.
- 개발 서버 리버스 프록시는 `/api/*`만 API로 보낸다. Spring Security 오류 응답은 `ISO-8859-1`로 나가 한글 메시지가 깨진다.
- `system-design.md` §5.2는 정상 결과 자동 게시, ADR-0038은 구조 검증과 게시 승인 분리다.
- 실자료 8건에는 request_id·run_id·receipt·중앙 ID가 없다(ADR-0041).

## 검토한 선택지

| 항목 | 선택지 | 비고 |
| --- | --- | --- |
| 추출 요청의 대상 ID | ① `job_posting.id` ② 수집기 행 ID ③ 중간 연결 행 `posting_link.id` | ①은 추출 전 발급 불가, ②는 수집 DB에 종속 |
| request_id 발급 | ① 중앙 API ② AI 워크플로 ③ 웹 화면(system-design §5.4 개인 요청 방식) | 공개 공고 추출에는 사용자 화면이 없음 |
| 현재 입력 판단 | ① 해시만 비교 ② 불변 snapshot ID 비교 | 해시에 이미지가 빠져 ①만으로는 이미지 변경을 놓침 |
| 재전송 충돌 | ① 첫 결과 채택 ② 두 결과 모두 격리 | 129번 소비자는 ② |
| 게시 | A 자동 게시 / B 관리자 승인 / C 규칙 값만 자동 | 팀 결정 필요 |
| 서버 간 인증 | ① 서비스별 Bearer 토큰 ② mTLS ③ 네트워크 제한만 | 추가 지출 0원, 제공 EC2 단일 호스트 |

## 결정 (제안)

1. 추출 요청은 중간 연결 행 `posting_link.id`를 가리키고, `job_posting.id`는 게시 승인 시 발급한다. 수집 공고의 기준 키는 `(collector_source, collector_source_posting_id)`, 수집기 행 ID는 대조용 보조 키다. 호환 단계에서는 `posting_ref = str(collector_row_id)`로 내보내고, 소비자에 `collector_row_id` 칸이 생긴 뒤 `posting_link.id`로 바꾼다.
2. 직무는 배열 순번이 아니라 같은 공고 안의 정규화 직무명·고용형태·분류의 유일 일치로 매칭하고, 모호하면 검수 대상으로 둔다.
3. request_id는 중앙 API가 UUID로 발급한다. 상태는 ISSUED → COMPLETED / CANCELLED / EXPIRED이고 되돌리지 않는다.
4. snapshot은 불변이다. 텍스트·링크·이미지·normalizer 중 하나라도 바뀌면 새 snapshot ID를 발급하고, 저장 시 요청의 snapshot ID가 공고의 현재 snapshot과 같은지 비교한다. 원문은 canonical JSON 문자열로 저장한다.
5. 결과 저장은 한 트랜잭션에서 요청 → 공고 연결 순서로 행을 잠그고 상태·기한·현재 snapshot을 재검사한 뒤 `UNIQUE(request_id, output_sha256)`로 삽입한다. 같은 결과는 `200 duplicate`, 다른 결과는 `409`로 응답하고 두 결과 모두 격리한다. 이미 게시된 결과는 자동으로 내리지 않는다.
6. 구조 검증(어댑터), 의미 검수(관리자), 게시 승인을 별도 상태로 둔다. 어댑터의 `publication_allowed=false`는 바꾸지 않는다. 게시 방식(A·B·C)은 팀 결정 전까지 정하지 않으며 중앙 담당 권장안은 B다.
7. 내부 API는 `/api/internal/v1/**`에 두고 세션·CSRF와 분리된 필터 체인에서 서비스별 Bearer 토큰(서버는 해시만 보관)으로 인증한다. 외부 프록시에서 차단하고 같은 호스트의 컨테이너 내부 주소로 호출한다. GPU 작업자는 중앙 API를 직접 호출하지 않는다.
8. 공개 공고 원문·모델 출력은 중앙 DB의 관리자 전용 기록으로 두고 개인 자료와 섞지 않는다.

상세 규격·예시·질문 목록은 [공고 추출 결과 중앙 연결 계약](../contracts/ai-central-api.md)에 둔다.

## 결과

- 합의 전에는 DB 마이그레이션·내부 API·인증을 구현하지 않는다. 합의된 항목부터 이 ADR을 `승인`으로 바꾸거나, 달라진 항목은 새 ADR로 대체한다.
- 김태민에게 IntakeRequest `collector_row_id` 추가와 중앙 API 호출 클라이언트를 요청한다. 소비자 코드는 이 작업에서 수정하지 않는다.
- B 또는 C로 결정되면 `system-design.md` §5.2를 고친다.
- ADR-0018 운영 DB 교체 시 운영의 `collector_*`(ADR-0009) 보존 여부를 다음 master 배포 전에 확인해야 한다.
- 실자료 8건은 unbound로 유지하며 이 결정으로 ID를 부여하지 않는다.

# 공고 추출 결과 중앙 연결 계약 (초안)

> **상태: 제안.** 이 문서의 내부 API·테이블·상태·인증은 합의되거나 구현된 계약이 아니다. 중앙 API·AI 소비·모델 생산·배포 사이의 연결 초안이며, 합의 전에는 DB에 적용하지 않는다. 현재 작업자는 [자율 업무 선택 기준](../team-work-allocation.md)에 따라 Jira에서 확인한다. 결정 기록은 [ADR-0045](../adr/0045-posting-extraction-central-link.md)(제안).

- 작성: 윤선민 / 2026-10-23
- 기준 코드: `develop` `d8b3efd8` (2026-10-23 14:43 KST, MR !54 `40b08d68` 포함)
- 관련: [인계 계약](ai-handoff.md), [ADR-0038](../adr/0038-v3-cpu-intake-provenance.md)·[0039](../adr/0039-v3-handoff-preflight.md)·[0041](../adr/0041-unbound-handoff-review.md)·[0043](../adr/0043-form-preflight-boundary.md), [비즈니스 API 계약](api.md), [서버 DB 설계](../database/server-schema.sql), S15P31B103-129
- 범위: 공개 공고의 추출 요청·결과 저장 연결. 양식 revision·실제 문항 ID(124번), 개인 AI 요청(초안·첨삭)은 범위 밖이다.

## 0. 현재 상태 요약

| 구분 | 내용 |
| --- | --- |
| 중앙 API 구현됨 | `/api/v1/auth/*`(세션 쿠키·CSRF), `/api/v1/experiences`. Flyway V1(인증)·V2(경험) |
| 중앙 API 미구현 | 수집 출처·공고·직무 테이블과 API, 추출 요청 원장, 결과 저장, 서버 간 인증 |
| AI 소비자 구현됨 | `adapt_v3`(125), 인계 검수 CLI(129), 원장 없는 검수 `--unbound`(MR !54, ADR-0041) |
| 실자료 | 윤홍준 v3 표본 8건: 파일 무결성 확인, needs_review 6·failed 2, request_id/run_id/receipt·중앙 ID 모두 null. **중앙 연결 시험 근거가 아니며 이 문서는 8건에 ID를 부여하지 않는다** |

예시 표기: **[실제]** = 개발 서버에서 실제로 받은 응답, **[합성]** = 이 문서를 위해 작성한 예시. 해시 자리의 `<…>`는 유효한 값이 아니다. 토큰·비밀값·개인 정보는 넣지 않는다.

---

## 1. 식별자와 연결 규칙

### 1.1 식별자 정의

| 이름 | 소유 | 값 | 수명·주의 |
| --- | --- | --- | --- |
| `collector_source` | 수집기 | `postings.source` 문자열. 예: `work24`, `group:samsung` | 수집기 코드가 정함. 중앙 숫자 ID 아님 |
| `collector_source_posting_id` | 수집기 | `postings.source_id` 문자열 | 출처 사이트의 공고 번호 |
| `collector_row_id` | 수집기 | SQLite `postings.id`(= 공유 MySQL `collector_postings.id`, ADR-0009) | **올리기 DB 한 곳 안에서만** 유효. 수집 DB를 새로 만들면 바뀔 수 있으므로 보조 키로만 쓴다. 현재 v3 record의 `id`가 이 값 |
| `crawl_source.id` | 중앙 | BIGINT | 중앙 출처 ID |
| `crawl_source.source_key` | 중앙(제안 칸) | `collector_source`와 같은 문자열, UNIQUE | 설계 DDL의 `name`은 표시명이라 별도 칸 제안 |
| `posting_link.id` | 중앙(제안 표) | BIGINT | 수집 공고 1건 ↔ 중앙 연결 행. 추출 요청이 가리키는 대상 |
| `job_posting.id` | 중앙 | BIGINT | 게시 공고 ID. 설계 DDL 기준 `company_id`·`title`이 필수라 추출 전에는 만들 수 없음 |
| `job_posting_position.id` | 중앙 | BIGINT | 직무 ID. 배열 순번과 무관 |
| `posting_snapshot.id` | 중앙(제안 표) | 문자열 ID(중앙 발급) | 모델 입력 원문 묶음. 불변 |
| `request_id` | 중앙(제안) | UUID 문자열 | 추출 요청 1건 |
| v3 `job:0`, `q:0`, 125번 `item_ref` | 모델 출력·어댑터 | snapshot 안 순번 | **영구 ID 아님** |

### 1.2 권장안

1. 수집 공고의 기준 키는 `(collector_source, collector_source_posting_id)`다. 중앙은 이를 `posting_link`의 UNIQUE `(crawl_source_id, source_posting_key)`로 저장하고 `collector_row_id`는 대조용으로 함께 기록한다.
2. **중앙 ID 발급 시점**
   - `posting_link.id`: 수집기(또는 공유 표 읽기 작업)가 공고를 중앙에 처음 등록할 때 발급한다. 추출 요청은 이 ID를 가리킨다.
   - `job_posting.id`: 추출 결과가 게시 승인(3.4)을 통과해 처음 공고 행을 만들 때 발급하고 `posting_link.job_posting_id`에 연결한다. 회사·제목을 모르는 상태에서 빈 공고 행을 만들지 않는다.
   - 수동 등록 공고(`origin=MANUAL`)가 나중에 수집되면 설계 DDL의 정규화 URL 규칙으로 기존 `job_posting`에 연결한다(새로 만들지 않음).
3. **직무 매칭**: 같은 `job_posting` 안에서 새 결과의 직무를 기존 직무와 맞출 때 배열 순서를 쓰지 않는다.
   - 1차: 정규화 직무명(공백·괄호 표기 정리) + 고용형태 + 직무 분류가 모두 같고, 양쪽에서 각각 하나뿐일 때만 같은 직무로 본다.
   - 일치가 없으면 새 직무 후보, 둘 이상이면 매칭하지 않고 검수 대상(`NEEDS_REVIEW`)으로 둔다.
   - 기존 직무가 새 결과에 없으면 삭제하지 않고 해당 공고 버전에서 빠졌다고 기록한다(칸 이름 미정).
   - 직무 단위 추출 요청은 이미 발급된 `job_posting_position.id`가 있을 때만 `position_ref`로 쓴다. 없으면 `position_ref=null`(공고 전체 요청).
4. **125번 어댑터와의 호환**: 어댑터는 `str(record["id"]) == request.posting_ref`를 검사한다(`posting_intake.py` 91행). 지금 record의 `id`는 `collector_row_id`이므로 다음과 같이 명시적으로 나눈다.

| 단계 | `posting_ref`에 넣는 값 | 비고 |
| --- | --- | --- |
| 호환 단계(소비자 변경 전) | `str(collector_row_id)` | 원장 내보내기에서 이 대응을 명시. 중앙 ID로 간주하지 않음 |
| 소비자 변경 후(요청) | 중앙 `posting_link.id` 문자열 | IntakeRequest에 `collector_row_id` 칸을 추가하고 record.id 대조를 이 칸으로 옮김 |

5. 실자료 8건은 원장도 중앙 ID도 없으므로 unbound 상태 그대로 둔다. 연결 시험이 필요하면 구현 후 **새로 등록한 공고·새로 발급한 요청**으로 한다.

### 1.3 이유

- `collector_row_id`는 SQLite 자동 증가 값이라 수집 DB를 다시 만들거나 출처 간 묶음이 바뀌면 유지된다는 보장이 없다. 출처 번호 쌍은 출처가 바꾸지 않는 한 안정적이다.
- 설계 DDL의 `job_posting`은 회사·제목이 필수라, 추출 전 단계에 걸 수 있는 중간 키가 필요하다.
- 순번 매칭은 공고 수정으로 직무 순서가 바뀌면 다른 직무의 자소서 연결을 덮어쓴다.

### 1.4 미합의 사항

- `source_key`를 새 칸으로 둘지, `crawl_source.name`을 그대로 쓸지
- 출처 간 중복 묶음(수집기 `posting_groups`)을 중앙에서 공고 1건으로 합칠지. 합친다면 `posting_link` 여러 개 → `job_posting` 1개 구조가 되며 설계 DDL의 `job_posting.crawl_source_id` 단일 칸과 맞지 않음
- 직무명 정규화 규칙의 정확한 정의
- `posting_ref` 의미 변경(호환 단계 → 중앙 ID) 시점

### 1.5 담당자·필요한 코드 변경

| 담당 | 변경 |
| --- | --- |
| 중앙 API 작업 | `crawl_source`(+`source_key`), `posting_link` 마이그레이션, 등록 API |
| AI 소비 연결 작업 | IntakeRequest에 `collector_row_id`(또는 `collector_ref`) 추가, record.id 대조 대상 변경, 소비 계약 버전 올림 |
| 모델 생산 계약 확인 | record `id`가 `collector_row_id`라는 점을 생산자 계약에 명시 |

---

## 2. 원문 버전·해시·요청 생명주기

### 2.1 해시 구분

| 해시 | 정의 | 어디서 | 비고 |
| --- | --- | --- | --- |
| 원본 바이트 해시 | 수집한 HTML·PDF·이미지 **파일 바이트** SHA-256 | 수집기, 설계 `crawl_document.content_hash` | 변경 감지용 |
| 문서 텍스트 해시 | snapshot `documents[].text`의 UTF-8 SHA-256 | 125 `Document.sha256` | 정규화 후 텍스트. 원본 바이트 해시와 다름 |
| snapshot 해시 | `snapshot_sha256()` = documents·links·observed_attributes·scope·completeness·unread_reasons canonical JSON | 125 `Snapshot.content_sha256` | **이미지·normalizer_version·observed_at 미포함** |
| 모델 입력 해시 | `input_sha256(request)` = source/posting/position ref, snapshot ID·해시, normalizer_version, observed_at, images, visibility | 125 | 요청 식별 칸(`posting_ref` 등)이 들어가므로 ref 의미가 바뀌면 값도 바뀜 |
| messages 해시(생산자 제안) | 실제 모델 messages canonical 해시 | 윤홍준 제안, 미합의 | 위 입력 해시와 대입 불가. 별도 이름으로 보존 |
| 출력 해시 | `{raw, label}` canonical 해시 | 129 `handoff_review` 중복 판단 | 결과 재전송 비교용 |
| 재전송 키 | 125 `idempotency_key` = adapter 버전 + 입력 해시 + artifact + 정렬한 requested_fields | 125 | request_id와 별개 |

### 2.2 “현재 입력” 판단 기준(권장안)

- **snapshot은 불변**으로 둔다. 문서 텍스트·링크·관찰 속성·범위·완전성·미읽은 구간·**이미지 목록/이미지 해시**·normalizer_version 중 하나라도 바뀌면 새 `snapshot_id`를 발급한다. 같은 내용이면 기존 snapshot을 재사용한다(중앙이 `content_sha256` + `images_sha256` + `normalizer_version` 조합으로 중복 확인).
- `posting_link.current_snapshot_id`가 그 공고의 현재 입력이다.
- 결과 저장 시 `request.snapshot_id == posting_link.current_snapshot_id`이면 현재 입력이다. 해시도 다시 대조해 방어한다.
- snapshot 원문은 MySQL `JSON` 타입이 아니라 **canonical JSON 문자열 그대로**(MEDIUMTEXT) 저장한다. JSON 타입은 숫자·키 표현을 바꿀 수 있어 내보낸 뒤 소비자 해시 재계산이 어긋날 수 있다.

호환성: 현재 어댑터는 `current_snapshot_id`·`current_content_sha256`만 비교하고 이미지 변경은 snapshot 해시에 들어가지 않는다. “이미지가 바뀌면 새 snapshot_id” 규칙을 중앙이 지키면 **소비자 변경 없이** 이미지 변경도 오래된 입력으로 걸러진다. 소비자에 이미지 비교를 추가할지는 선택(요청 아님).

### 2.3 request_id와 상태 전이(권장안)

- 발급 주체: **중앙 API**. 호출자는 서비스 인증을 가진 AI 워크플로(`services/ai`)다. 사용자 세션으로는 발급할 수 없다.
- 형식: UUID 문자열(경험 API와 같은 `CHAR(36)`).
- 발급 중복 방지: 같은 `(posting_link_id, snapshot_id, artifact 해시, requested_fields)`로 진행 중 요청이 있으면 새로 만들지 않고 기존 요청을 돌려준다.
- `deadline_at`: 발급 시 설정. 기본값 미정(V-02·03 측정 후).

```text
ISSUED ──결과 저장──▶ COMPLETED
  │  └─취소─────────▶ CANCELLED
  │  └─기한 경과─────▶ EXPIRED   (조회·저장 시점에 같은 트랜잭션에서 전이)
  └─새 snapshot 등록─▶ (상태 유지, 저장 시 STALE_SNAPSHOT로 거부)
COMPLETED·CANCELLED·EXPIRED는 다시 ISSUED로 돌아가지 않는다.
결과 충돌(3.2)은 요청 상태와 별도로 결과 행의 검수 상태로 표시한다.
```

| 중앙 상태 | IntakeRequest `state` 내보내기 |
| --- | --- |
| ISSUED | `active` |
| CANCELLED | `cancelled` |
| EXPIRED | `expired` |
| COMPLETED | 내보내지 않음(호환성 변경 필요 여부는 미합의 — 현재 Literal에 없음) |

### 2.4 미합의 사항

- `deadline_at` 기본값, 만료 후 같은 입력 재요청 허용 여부
- 진행 중(DISPATCHED) 상태를 따로 둘지
- COMPLETED 요청을 원장 내보내기에 포함할지(포함하면 소비자 Literal 확장 = 호환성 변경)
- messages 해시를 artifact/receipt 어디에 둘지(모델 생산·AI 소비 계약)

### 2.5 담당자·필요한 코드 변경

| 담당 | 변경 |
| --- | --- |
| 중앙 API 작업 | `posting_snapshot`, `posting_extraction_request` 마이그레이션, 발급·조회·취소 API, 만료 전이 |
| AI 소비 연결 작업 | 원장 파일 대신 내보내기 API 응답을 `RequestRegistry`로 읽는 호출 클라이언트 |
| 수집 담당(확인) | snapshot 등록 시 이미지 해시·normalizer_version 제공 |

---

## 3. 결과 저장·중복·충돌·게시

### 3.1 저장 트랜잭션(권장안)

```text
BEGIN
 1. SELECT … FROM posting_extraction_request WHERE id = :request_id FOR UPDATE
 2. SELECT current_snapshot_id FROM posting_link WHERE id = :link_id FOR UPDATE
    (잠금 순서는 항상 요청 → 공고 연결. snapshot 등록 트랜잭션도 같은 순서)
 3. state = CANCELLED          → 거부 409 REQUEST_CANCELLED (메타데이터만 거부 기록)
    state = EXPIRED 또는 기한 경과 → EXPIRED로 전이 후 거부 409 REQUEST_EXPIRED
    snapshot_id ≠ current       → 거부 409 STALE_SNAPSHOT
    본문의 idempotency_key·입력 해시 ≠ 요청 발급 때 계산한 값 → 400 INPUT_MISMATCH
 4. INSERT posting_extraction_result (UNIQUE(request_id, output_sha256))
    - 성공 → 같은 요청에 다른 output이 이미 있는지 확인(3.2)
    - 유일성 위반 → 기존 행을 읽어 같은 결과로 응답(동일 재전송)
 5. 요청 state = COMPLETED (첫 결과일 때)
COMMIT
```

- 같은 요청에 동시에 두 결과가 오면 1번 잠금에서 직렬화된다. 잠금 없이 들어온 동일 재전송도 4번 유일성 제약이 막는다.
- 경험 API의 “존재 확인 후 INSERT”는 동시 재전송 때 PK 위반을 `409`로 돌려주므로 여기서는 유일성 위반을 잡아 기존 행을 다시 읽는다.
- 서로 다른 request_id인데 `idempotency_key`가 같은 결과(같은 입력의 재요청)는 기존 결과에 연결하고 새 결과로 세지 않는다.

### 3.2 재전송 구분

| 경우 | 판단 | 응답 | 저장 |
| --- | --- | --- | --- |
| 같은 request_id·같은 output 해시 | 동일 재전송 | `200`, `duplicate=true`, 기존 result_id | 추가 저장 없음 |
| 같은 request_id·다른 output 해시 | 충돌 | `409 CONFLICTING_RETRY_RESULT` | 두 번째 결과도 저장하고 **첫 결과·두 번째 결과 모두 `CONFLICT`로 격리** |
| 첫 결과가 이미 게시 승인됨 + 다른 결과 도착 | 충돌 | `409 CONFLICTING_RETRY_RESULT` | 게시는 자동으로 내리지 않고 관리자 확인 대상으로 표시 |

첫 결과도 격리하는 이유: 129번 소비자가 “같은 키·다른 raw/label은 두 결과 모두 conflict”로 처리한다. 먼저 도착했다는 이유로 첫 결과를 정답으로 고르면 소비자 판정과 어긋난다.

### 3.3 세 가지 판정 분리

| 단계 | 누가 | 저장 칸(제안) | 값 |
| --- | --- | --- | --- |
| 구조 검증 | 125 어댑터(AI 쪽) | `validation_outcome`, `candidate_valid` | `ok·needs_review·failed·cancelled` — 중앙은 제출된 값을 기록하고 자체 검사(상태·snapshot·해시)를 더함 |
| 의미 검수 | 관리자(사람) | `review_status` | `PENDING·ACCEPTED·REJECTED·CONFLICT` |
| 게시 승인 | 관리자 또는 정책 | `publication_status` | `NOT_PUBLISHED·PUBLISHED` |

어댑터의 `publication_allowed=false`는 그대로 둔다. 게시 여부는 중앙의 `publication_status`로만 정한다.

### 3.4 결정 안건: 자동 게시 vs 별도 게시 승인

`docs/system-design.md` §5.2-5는 “정상 결과는 자동 게시”, ADR-0038·인계 계약은 “구조 통과는 게시 승인이 아님”이다.

| 안 | 내용 | 장점 | 단점 |
| --- | --- | --- | --- |
| A | `candidate_valid=true`면 자동 게시 | 운영 부담 적음 | 의미 검증 없는 AI 값이 공개됨. ADR-0038과 충돌 |
| **B(권장)** | AI 추출값은 관리자 의미 검수·게시 승인 후 게시 | ADR-0038·인계 계약과 일치, 관리자 기능 요구(WF-ADM-04)와 맞음 | 관리자 작업량 증가 |
| C | 규칙(RULE) 추출값은 자동 게시, AI 추출값만 승인 | 기존 수집 공고 흐름 유지 | 한 공고에 두 경로가 섞여 화면 표시 규칙이 복잡 |

B 또는 C로 정하면 `system-design.md` §5.2를 고쳐야 한다(해당 변경 작업에 포함). 팀 결정 전에는 어느 쪽도 구현하지 않는다.

### 3.5 담당자·필요한 코드 변경

| 담당 | 변경 |
| --- | --- |
| 중앙 API 작업 | `posting_extraction_result` 마이그레이션, 결과 제출 API(트랜잭션), 관리자 검수·게시 API(안건 결정 후) |
| AI 소비 연결 작업 | 어댑터 결과를 결과 제출 API로 보내는 클라이언트, 409 응답별 처리 |
| 팀 | 3.4 안건 결정 |

---

## 4. 인증·오류·기록 보관

### 4.1 서버 간 인증(권장안)

- 경로: `/api/internal/v1/**`. 개발 서버 확인 결과 리버스 프록시는 `/api/*`만 API로 보내고 `/internal/*`은 웹으로 보낸다([실제] `GET /internal/v1/...` → 웹 `404` HTML). 그래서 별도 접두사 대신 `/api/internal/`을 쓰되 **프록시에서 외부 접근을 막고** 같은 EC2의 컨테이너 내부 주소로만 호출한다.
- 별도 Spring Security 필터 체인: 세션 쿠키·CSRF를 쓰지 않고 `Authorization: Bearer <서비스 토큰>`만 받는다. 사용자 세션 쿠키로는 내부 경로에 접근할 수 없다.
- 서비스별 토큰: 호출자마다 다른 토큰. 서버는 토큰 원문이 아닌 SHA-256 해시를 환경 변수로 받아 상수 시간 비교한다. 값은 Jenkins credential·서버 env 파일에만 둔다(문서·Git·예시에 넣지 않음).

| 호출자(principal) | 권한 |
| --- | --- |
| `ai-workflow` (`services/ai`) | 요청 발급·조회·취소, 결과 제출, 원장 내보내기 |
| `collector` | 공고 등록, snapshot 등록 |
| 관리자 사용자(세션, `ROLE_ADMIN`) | 검수·게시 승인, 원장·결과 열람 |

- GPU 작업자는 중앙 API를 직접 호출하지 않는다. 결과는 `services/ai`가 검증한 뒤 제출한다. GPU 계정 비밀번호를 서비스 인증으로 쓰지 않는다.
- 인프라 담당과 맞출 것: 프록시의 `/api/internal/` 외부 차단, 컨테이너 간 호출 주소, 토큰 해시 env 이름(예: `INTERNAL_TOKEN_SHA256_AI_WORKFLOW`, 이름 미정)과 Jenkins credential 등록, 토큰 교체 절차.

### 4.2 오류 형식

현재 구현 `ApiError`는 `{code, message, timestamp, details}`다. `docs/contracts/api.md`의 “`{code, message}`” 설명은 실제와 다르므로 고친다.

**[실제]** 개발 서버(`d8b3efd8`), 2026-10-23 14:57 KST, 쿠키 없이 `GET /api/v1/auth/me`:

```http
HTTP/1.1 401
Content-Type: application/json;charset=ISO-8859-1
```
```json
{"code":"AUTHENTICATION_REQUIRED","message":"???? ?????.","timestamp":"2026-10-23T05:57:43.755297832Z","details":{}}
```

- 발견한 결함: Spring Security 오류 응답(`SecurityConfig.writeError`)이 `ISO-8859-1`로 나가 한글 메시지가 `?`로 깨진다. 컨트롤러 예외(`GlobalExceptionHandler`)는 확인하지 않았다. 별도 `fix(api)` 작업으로 처리한다.
- `/api/v1/` 아래 없는 경로도 로그인 전에는 `401 AUTHENTICATION_REQUIRED`가 나간다([실제] `GET /api/v1/internal/x`).

추출 전용 오류 코드(제안, 인계 계약 용어 기준):

| HTTP | code | 상황 |
| --- | --- | --- |
| 400 | `INVALID_REQUEST` | 필드 검증 실패(기존 코드) |
| 400 | `MALFORMED_JSON` | 본문 파싱 실패(현재 전용 처리 없음 → 추가) |
| 400 | `INPUT_MISMATCH` | 제출 본문의 입력 해시·재전송 키가 발급 요청과 다름 |
| 401 | `SERVICE_AUTH_REQUIRED` | 서비스 토큰 없음·불일치 |
| 403 | `SERVICE_FORBIDDEN` | 토큰은 유효하나 권한 밖 동작 |
| 404 | `EXTRACTION_REQUEST_NOT_FOUND` | 없는 request_id |
| 409 | `REQUEST_CANCELLED` | 취소된 요청에 결과 제출 |
| 409 | `REQUEST_EXPIRED` | 만료된 요청에 결과 제출 |
| 409 | `STALE_SNAPSHOT` | 요청 이후 원문(snapshot)이 바뀜 |
| 409 | `CONFLICTING_RETRY_RESULT` | 같은 요청에 다른 결과 |
| 409 | `INVALID_STATE_TRANSITION` | 완료된 요청 취소 등 |
| 413 | `PAYLOAD_TOO_LARGE` | 요청·결과 2MB, receipt 16KB 초과(125번 제한과 같은 값 제안) |

동일 재전송은 오류가 아니라 `200` + `duplicate=true`다. 공통 `DataIntegrityViolationException` 처리(계정 경로는 `ACCOUNT_CONFLICT`, 그 밖은 `DATA_CONFLICT`)를 추출 패키지에서 쓰지 않도록 전용 처리기를 둔다.

### 4.3 기록 보관(권장안)

| 자료 | 성격 | 위치 | 열람 | 보존 |
| --- | --- | --- | --- | --- |
| snapshot(공개 공고 원문 텍스트·링크) | 공개 자료 | 중앙 DB `posting_snapshot`(canonical 문자열) | 관리자, `ai-workflow` | 공고·결과가 참조하는 동안 |
| 결과 raw·label·receipt·issues | 공개 공고의 모델 출력 | 중앙 DB `posting_extraction_result` | 관리자만(공개 API 노출 금지) | 게시·반려 결정 후 기간 미정(제안: 반려·충돌·오래된 결과의 raw는 90일 후 삭제, 해시·판정은 유지) |
| 거부된 제출(취소·만료·오래된 입력) | 메타데이터 | 중앙 DB, 본문 미저장 | 관리자 | 결과 행과 같음 |
| 개인 이력·자소서·지원서 | 개인 자료 | 이 원장에 넣지 않음 | — | 기존 개인 영역 규칙(WF-NFR-02) |

- 요청은 `visibility=public`만 받는다. 개인 자료가 들어간 snapshot은 거부한다.
- ADR-0018에 따라 개발 DB가 운영으로 복사되므로 개발에서 만든 시험 결과도 운영에 들어간다. 시험 요청은 표시 칸(예: `is_test`)으로 구분하는 방안을 제안한다.

### 4.4 미합의 사항

- 서비스 토큰 방식 자체(대안: mTLS, IP 제한만), 토큰 env 이름·교체 주기
- 결과 raw 보존 기간, 관리자 외 열람자
- 시험 데이터 구분 방식

### 4.5 담당자·필요한 코드 변경

| 담당 | 변경 |
| --- | --- |
| 중앙 API 작업 | 내부 필터 체인, 오류 코드·처리기, ISO-8859-1 결함 수정(별도 작업), `api.md` 오류 형식 정정, `.env.example`에 env 이름만 추가 |
| 인프라 담당 | 프록시 차단, 컨테이너 간 주소, Jenkins credential |
| AI 소비 연결 작업 | 서비스 토큰을 env로 읽어 헤더에 넣는 클라이언트(값 로그 금지) |

---

## 5. 공유 DB와 마이그레이션

### 5.1 `collector_*` 공유 표(ADR-0009, 제안 상태)에 대한 DB 담당 의견

- 중앙 API는 `collector_*`에 **쓰지 않는다**. 읽기가 필요하면 `collector_postings`의 `(source, source_id, id)`만 읽어 `posting_link`를 만드는 일괄 작업으로 한정한다.
- 장기적으로는 수집기가 내부 API(`collector` principal)로 등록하고 `collector_*`는 ADR-0009 결과 절에 적힌 대로 정리 계획을 세운다.
- **확인 필요(위험)**: `docs/cicd/verification.md`에 따르면 `collector_*` 17개 표는 운영 Azure에 있다. ADR-0018은 master 배포 때 개발 DB 전체로 운영 DB를 교체하고 “운영에만 있는 행과 테이블은 제거”한다. 개발 DB에 `collector_*`가 없으면 다음 운영 배포에서 공유 공고 표가 지워질 수 있다. 다음 master 배포 전에 배포·수집 진행 작업과 확인해야 한다. 이 문서는 확인 결과를 가정하지 않는다.

### 5.2 필요한 중앙 테이블(제안)

| 순서 | 표 | 목적 | 선행 조건 |
| --- | --- | --- | --- |
| 1 | `crawl_source`(+`source_key`) | 출처 | 1.4 `source_key` 합의 |
| 2 | `posting_link` | 수집 공고 ↔ 중앙 연결, `current_snapshot_id` | 1 |
| 3 | `posting_snapshot` | 불변 입력 원문 | 2.2 합의 |
| 4 | `posting_extraction_request` | 요청 원장 | 2.3 합의 |
| 5 | `posting_extraction_result` | 결과·검수·게시 상태 | 3.2·3.3 합의 |
| 6 | 설계 DDL의 `company`·`job_category`·`job_posting`·`job_posting_position`·`job_posting_question`·`job_posting_version`·`job_posting_field_evidence` | 게시 공고 | 3.4 안건 결정 |

- 한 Flyway 버전에 한 묶음씩 넣는다. 정확한 V 번호는 구현 시점의 develop 기준으로 정한다(지금 확정하지 않음).
- 설계 DDL을 수동 적용한 DB가 있으면 실행하지 말고 먼저 대조한다(`api.md` 경험 API 주의와 같은 원칙).
- 이미 적용된 V1·V2는 고치지 않는다. 변경은 새 버전 파일로만 한다(`docs/cicd/database-promotion.md`).

### 5.3 커뮤니티 V2 충돌(해당 작업에서 처리)

- develop: `V2__create_experience_tables.sql`(성동현, `fffa45b4`). 로컬 작업 브랜치 `feature/S15P31B103-84-community`: `V2__create_community_tables.sql`.
- 커뮤니티 브랜치는 GitLab에 push된 적이 없어 Jenkins가 개발·운영 DB에 적용했을 수 없다(원격 브랜치 목록 확인). 개발 서버 release SHA는 develop `d8b3efd8`.
- 아직 적용되지 않은 마이그레이션이므로 develop 병합 전에 다음 번호로 바꾸면 된다. 로컬 DB에 커뮤니티 V2를 실행했다면 그 로컬 DB만 다시 만든다. 공유 DB에 적용된 이름은 바꾸지 않는다.
- 이 정리는 커뮤니티 작업(84번)에서 한다.

---

## 6. 내부 API 초안

모든 예시는 **[합성]**이다. 내부 API는 snake_case를 쓴다. snapshot 등은 canonical 해시 대상이라 키 이름을 바꾸면 소비자 해시 재계산이 깨지기 때문이다(기존 `/api/v1/*`의 camelCase와 다름 — 미합의).

| method·path | 호출자 | 동작 |
| --- | --- | --- |
| `POST /api/internal/v1/posting-links` | collector | 수집 공고 등록 또는 기존 연결 반환 |
| `POST /api/internal/v1/posting-links/{link_id}/snapshots` | collector | snapshot 등록(같은 내용이면 기존 ID), 현재 snapshot 갱신 |
| `POST /api/internal/v1/extraction-requests` | ai-workflow | 요청 발급 |
| `GET /api/internal/v1/extraction-requests/{request_id}` | ai-workflow, 관리자 | 상태·현재 snapshot 여부 조회 |
| `POST /api/internal/v1/extraction-requests/{request_id}/cancel` | ai-workflow | 취소 |
| `POST /api/internal/v1/extraction-requests/{request_id}/results` | ai-workflow | 결과 제출 |
| `GET /api/internal/v1/extraction-requests/registry?state=active&limit=100` | ai-workflow | `posting-requests.v1` 내보내기 |

### 6.1 최소 흐름

```text
수집기 ─①공고 등록─▶ 중앙: posting_link 발급
수집기 ─②snapshot 등록─▶ 중앙: snapshot_id, current 갱신
AI 워크플로 ─③요청 발급─▶ 중앙: request_id(ISSUED), deadline_at
AI 워크플로 ─④원장 내보내기─▶ posting-requests.v1 → GPU 작업자에 request_id 전달
GPU 작업자 ─record·receipt─▶ AI 워크플로 ─⑤adapt_v3 검증
AI 워크플로 ─⑥결과 제출─▶ 중앙: 트랜잭션 재검사 후 저장, COMPLETED
AI 워크플로 ─⑦상태 조회─▶ 중앙
관리자 ─⑧의미 검수·게시 승인─▶ 중앙 (3.4 안건 결정 후)
```

### 6.2 요청 발급

```http
POST /api/internal/v1/extraction-requests
Authorization: Bearer <ai-workflow 토큰>
Content-Type: application/json
```
```json
{
  "posting_link_id": 1201,
  "snapshot_id": "snp_01HZX0000000000000000000",
  "position_id": null,
  "requested_fields": ["company", "title", "positions", "schedule", "apply_link", "questions"],
  "expected_artifact": {
    "schema_version": "posting-extract.v3",
    "prompt_version": "teacher-v3.1",
    "model_id": "<모델 ID>",
    "code_revision": "<40자리 git sha>",
    "model_revision": "<40자리 revision>",
    "prompt_sha256": "<64 hex>",
    "schema_sha256": "<64 hex>",
    "config_sha256": "<64 hex>"
  }
}
```

`201 Created`(새로 발급) / `200 OK`(같은 조건의 진행 중 요청 재사용):

```json
{
  "request_id": "6f1c2a4e-1b7d-4c3e-9a55-0d2b7e8f9a10",
  "state": "ISSUED",
  "posting_link_id": 1201,
  "collector_ref": { "source": "work24", "source_posting_id": "K151000000", "collector_row_id": 4202 },
  "snapshot_id": "snp_01HZX0000000000000000000",
  "input_sha256": "<64 hex>",
  "deadline_at": "2026-10-23T07:00:00Z",
  "created_at": "2026-10-23T06:00:00Z",
  "reused": false
}
```

### 6.3 상태 조회

```json
{
  "request_id": "6f1c2a4e-1b7d-4c3e-9a55-0d2b7e8f9a10",
  "state": "ISSUED",
  "snapshot_id": "snp_01HZX0000000000000000000",
  "current_snapshot_id": "snp_01HZX0000000000000000000",
  "is_current_input": true,
  "deadline_at": "2026-10-23T07:00:00Z",
  "results": []
}
```

### 6.4 결과 제출

```http
POST /api/internal/v1/extraction-requests/6f1c2a4e-1b7d-4c3e-9a55-0d2b7e8f9a10/results
Authorization: Bearer <ai-workflow 토큰>
```
```json
{
  "adapter_version": "posting-intake.v1",
  "idempotency_key": "<64 hex>",
  "input_sha256": "<64 hex>",
  "output_sha256": "<64 hex: {raw,label} canonical>",
  "validation_outcome": "needs_review",
  "candidate_valid": false,
  "issues": [{ "code": "FORM_SCOPE_UNCONFIRMED", "path": "questions", "severity": "review" }],
  "record": { "id": 4202, "status": "ok", "finish_reason": "stop", "raw": "<원출력 문자열>", "label": {} },
  "receipt": { "receipt_version": "posting-intake.v1", "request_id": "6f1c2a4e-1b7d-4c3e-9a55-0d2b7e8f9a10", "run_id": "<run id>", "input_sha256": "<64 hex>", "raw_sha256": "<64 hex>", "label_sha256": "<64 hex>", "artifact": {} },
  "normalized_candidate": null
}
```

정상(첫 저장) `201 Created`:

```json
{ "result_id": 88, "request_id": "6f1c2a4e-1b7d-4c3e-9a55-0d2b7e8f9a10", "request_state": "COMPLETED", "duplicate": false, "review_status": "PENDING", "publication_status": "NOT_PUBLISHED" }
```

동일 재전송 `200 OK`:

```json
{ "result_id": 88, "request_id": "6f1c2a4e-1b7d-4c3e-9a55-0d2b7e8f9a10", "request_state": "COMPLETED", "duplicate": true, "review_status": "PENDING", "publication_status": "NOT_PUBLISHED" }
```

다른 결과 충돌 `409 Conflict`:

```json
{ "code": "CONFLICTING_RETRY_RESULT", "message": "같은 요청에 다른 결과가 이미 있습니다. 두 결과를 모두 검수 대상으로 격리했습니다.", "timestamp": "2026-10-23T06:10:00Z", "details": { "request_id": "6f1c2a4e-1b7d-4c3e-9a55-0d2b7e8f9a10", "existing_result_id": "88", "new_result_id": "91" } }
```

취소 `409 Conflict`:

```json
{ "code": "REQUEST_CANCELLED", "message": "취소된 요청의 결과는 저장하지 않습니다.", "timestamp": "2026-10-23T06:10:00Z", "details": { "request_id": "6f1c2a4e-1b7d-4c3e-9a55-0d2b7e8f9a10" } }
```

만료 `409 Conflict`:

```json
{ "code": "REQUEST_EXPIRED", "message": "기한이 지난 요청입니다. 새 요청을 발급해 주세요.", "timestamp": "2026-10-23T07:00:01Z", "details": { "request_id": "6f1c2a4e-1b7d-4c3e-9a55-0d2b7e8f9a10", "deadline_at": "2026-10-23T07:00:00Z" } }
```

원문 변경 `409 Conflict`:

```json
{ "code": "STALE_SNAPSHOT", "message": "요청 이후 공고 원문이 바뀌었습니다. 현재 원문으로 다시 요청해 주세요.", "timestamp": "2026-10-23T06:10:00Z", "details": { "snapshot_id": "snp_01HZX0000000000000000000", "current_snapshot_id": "snp_01HZX0000000000000000001" } }
```

인증 실패 `401 Unauthorized`:

```json
{ "code": "SERVICE_AUTH_REQUIRED", "message": "서비스 인증이 필요합니다.", "timestamp": "2026-10-23T06:10:00Z", "details": {} }
```

### 6.5 원장 내보내기 `posting-requests.v1`

응답 본문은 김태민 `RequestRegistry`(`handoff_review.py`)가 그대로 읽을 수 있는 형식이다. 최대 100건(소비자 제한과 같음).

| IntakeRequest 필드 | 중앙 출처 | 호환 단계 값 |
| --- | --- | --- |
| `request_id` | `posting_extraction_request.id` | 같음 |
| `source_id` | `crawl_source.source_key` | 수집기 `source` 문자열 |
| `posting_ref` | (변경 후) `posting_link.id` | **`str(collector_row_id)`** — 어댑터 record.id 대조 때문 |
| `position_ref` | `job_posting_position.id` 문자열 또는 null | 첫 단계는 null |
| `visibility` | 고정 `public` | 같음 |
| `snapshot` | `posting_snapshot.canonical_json` 원문 | 같음 |
| `current_snapshot_id` | `posting_link.current_snapshot_id` | 같음 |
| `current_content_sha256` | 현재 snapshot의 `content_sha256` | 같음 |
| `expected_artifact` | 요청 발급 때 저장한 값 | 같음 |
| `requested_fields` | 요청 발급 때 저장한 값 | 같음 |
| `state` | ISSUED→`active`, CANCELLED→`cancelled`, EXPIRED→`expired` | COMPLETED는 제외 |
| `deadline_at` | `deadline_at`(UTC, `Z` 포함) | 같음 |

**[합성] 시험 전용** `requests.json` 예시 — 실제 원장이 아니며 실자료 8건과 무관하다. 해시 자리는 그대로 실행되지 않는다.

```json
{
  "registry_version": "posting-requests.v1",
  "requests": [
    {
      "request_id": "synthetic-6f1c2a4e",
      "source_id": "work24",
      "posting_ref": "4202",
      "position_ref": null,
      "visibility": "public",
      "snapshot": {
        "snapshot_id": "synthetic-snp-1",
        "content_sha256": "<64 hex>",
        "normalizer_version": "synthetic-normalizer-1",
        "observed_at": "2026-10-23T15:00:00+09:00",
        "scope": "posting",
        "completeness": "complete",
        "documents": [{ "document_id": "body", "text": "합성 공고 본문", "sha256": "<64 hex>" }],
        "links": [],
        "observed_attributes": [],
        "unread_reasons": [],
        "images": []
      },
      "current_snapshot_id": "synthetic-snp-1",
      "current_content_sha256": "<64 hex>",
      "expected_artifact": { "schema_version": "posting-extract.v3", "prompt_version": "teacher-v3.1", "model_id": "<모델 ID>", "code_revision": null, "model_revision": null, "prompt_sha256": null, "schema_sha256": null, "config_sha256": null },
      "requested_fields": ["company", "title"],
      "state": "active",
      "deadline_at": null
    }
  ]
}
```

실제 API 구현 후에는 새로 등록한 시험 공고와 새로 발급한 시험 요청으로 발급·조회·저장·동일 재전송·충돌·취소·만료·원문 변경을 각각 검증한다. 합성 파일 통과를 연결 완료로 표시하지 않는다.

---

## 7. 구현 순서

### 7.1 중앙 API 작업

| 순서 | 항목 | 선행 합의 |
| --- | --- | --- |
| C0 | Security 오류 응답 UTF-8 결함 수정, `api.md` 오류 형식 정정 | 없음 |
| C1 | 내부 필터 체인·서비스 토큰·내부 오류 처리기 | 4.1, 인프라 |
| C2 | `crawl_source`·`posting_link`·`posting_snapshot` 마이그레이션 + 등록 API | 1.4, 2.2 |
| C3 | `posting_extraction_request` + 발급·조회·취소·만료 | 2.3 |
| C4 | `posting_extraction_result` + 결과 제출 트랜잭션 | 3.1·3.2 |
| C5 | 원장 내보내기 API | 6.5 |
| C6 | 통합 시험(MySQL): 동시 재전송·충돌·취소 경쟁·만료·원문 변경 | C1~C5 |
| C7 | 관리자 검수·게시 API, 게시 공고 테이블 | 3.4 결정 |

### 7.2 AI 소비 연결 작업 — 요청 사항

| 순서 | 항목 | 선행 |
| --- | --- | --- |
| K1 | IntakeRequest에 `collector_row_id` 추가, record.id 대조 대상 변경(소비 계약 버전 올림) | 1.4 합의 |
| K2 | 서비스 토큰 env로 중앙 내부 API를 부르는 클라이언트(발급·조회·취소·결과 제출·원장 내보내기) | C1·C3·C5 |
| K3 | 409 응답별 처리(취소·만료·원문 변경·충돌), 동일 재전송 `duplicate=true` 처리 | C4 |
| K4 | 개발 서버에서 새 시험 요청으로 연결 시험 | C6, K2·K3 |

모델 생산 계약: record `id`와 `collector_row_id` 관계, messages 해시 위치, 앞으로의 receipt 기록 확인.

---

## 8. 합의가 필요한 질문

1. `crawl_source`에 `source_key` 칸을 새로 둘까, `name`을 그대로 쓸까?
2. 출처 간 중복 묶음을 중앙에서 공고 1건으로 합칠까?
3. `posting_ref`를 호환 단계에서 `collector_row_id`로 두고, K1 이후 `posting_link.id`로 바꾸는 순서에 동의하나?
4. snapshot 불변 규칙(이미지·normalizer 변경도 새 snapshot)에 동의하나?
5. request_id를 중앙이 UUID로 발급하는 데 동의하나? 진행 중 상태를 따로 둘까?
6. `deadline_at` 기본값과 만료 후 재요청 규칙은?
7. COMPLETED 요청을 원장 내보내기에 포함할까(소비자 Literal 확장)?
8. 충돌 시 첫 결과도 격리하는 규칙, 이미 게시된 결과는 자동으로 내리지 않는 규칙에 동의하나?
9. 3.4 게시 안건: A·B·C 중 무엇으로 할까?
10. 서비스 토큰 방식과 `/api/internal/` 경로·프록시 차단에 인프라 담당이 동의하나?
11. 결과 raw 보존 기간과 열람 범위는?
12. 내부 API를 snake_case로 둘까?
13. ADR-0018 운영 DB 교체 때 운영의 `collector_*`가 유지되는지 누가 언제 확인할까?

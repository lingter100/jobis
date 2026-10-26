# 인증 양식과 중앙 직무 연결 소비 계약

S15P31B103-172 / ADR-0053. **AI 소비 코드 구현, 중앙/runner 제공자·실서비스 연결 미구현**.
171 공개 자동 작업은 그대로 유지한다. 이 문서는 현재 배포된 새 HTTP API 안내가 아니다.

## 실행 경계

1. 중앙은 회원 인증과 지원 작업 소유권을 확인하고 직무·분기를 확정한다.
2. runner는 해당 사용자의 사이트 세션을 보유하고, 사람이 로그인/필요한 선택을 마친 뒤 읽는다.
   `form_dom_reader.js`는 `page.evaluate(reader, exactFormSelector)`에 전달할 순수 읽기 함수다.
   암호·입력 value·checked·전체 HTML·쿠키를 반환하지 않고 클릭/입력/저장/제출도 하지 않는다.
3. runner가 `session-form-capture.v1` 봉투에 소유자·opaque session/job ref·출처·원문 직무 키·URL,
   관찰 시각·실제 선택 목록·단계별 최소 DOM 메타데이터·미관찰 사유를 넣는다.
   로그인 화면의 password control, 숨김/비활성/커스텀 필드, 없는/모호한 form을 구분한다.
4. AI는 별도 인증된 중앙 응답을 조회한 뒤 `prepare_for_application(...)`으로 묶는다.
   caller의 principal/job은 인증된 서버 작업에서 주입한다. capture의 owner/job을 그대로 사용하지 않는다.
5. 반환 `status=prepared`는 private snapshot 준비이며 저장/검수/초안 완료가 아니다. `stored=false`다.
   권한 있는 중앙 저장·재조회와 현재 버전 갱신 후 기존 `assess_form`으로 다시 판정한다.

세션 파일/쿠키·비밀번호는 runner 밖으로 전달하지 않는다(ADR-0011·0012). query/fragment 토큰이
포함된 URL은 받지 않는다. 사이트 adapter가 고정된 양식 식별 URL을 제공해야 한다.
보이는 textarea도 이력서 대안일 수 있어 중앙의 field_kinds 검수가 없으면 `other`다.
조건부 제어기의 selected value는 reader가 수집하지 않으며 runner의 승인된 분기 문맥으로 전달한다.
개인 응답 내용으로 분기되는 경우 임의로 모든 경우를 열어보거나 답을 만들어 입력하지 않는다.

## 중앙 제공자가 구현해야 할 계약 (제안, 현재 endpoint 없음)

`GET /internal/application-form-bindings/{applicationRef}` — 서버 간 인증, no-store.
`form_binding_client.load_binding`은 HTTPS·고정 내부 경로, 10초 timeout, 500KB 제한,
리다이렉트 금지와 정확한 application/principal/job·유효기간 검증을 구현했다.

```json
{
  "contract_version": "central-form-binding.v1",
  "binding_ref": "central-binding",
  "binding_revision": "binding-v1",
  "application": {
    "application_ref": "central-application", "owner_id": "member-id",
    "posting_ref": "central-posting", "position_ref": "central-position", "branch_ref": "central-branch"
  },
  "runner_job_ref": "authorized-job", "session_ref": "opaque-session-ref",
  "source_key": "source:posting", "source_position_key": "source:position",
  "application_url": "https://careers.example.test/apply/42",
  "issued_at": "2026-10-26T05:00:00+00:00", "expires_at": "2026-10-26T05:05:00+00:00",
  "selections": [{"key": "job", "value": "engineering"}],
  "expected_stage_refs": ["essay"], "field_kinds": {},
  "context": {
    "principal_id": "member-id", "application_ref": "central-application",
    "posting_ref": "central-posting", "position_ref": "central-position", "branch_ref": "central-branch",
    "current_form_revision": null, "current_form_sha256": null,
    "observation_accepted": false, "coverage_verified": false,
    "verified_evidence_refs": [], "verified_field_refs": []
  }
}
```

예시는 합성이다. 발급자가 소유·활성 세션·사이트·출처/중앙 대응·선택 분기를 조회해야 한다.
public caller가 context 검수 플래그·소유자·중앙 IDs를 임의 지정할 수 있는 endpoint로 만들면 안 된다.
binding 변경/세션 해제·직무/분기 변경 때 옛 작업의 제출을 거부해야 한다.
binding_revision과 현재 양식 version을 검사하고 저장하는 트랜잭션은 중앙 제공자의 책임이다.

## 반환·변경 처리

- `prepared`: 기존 private `FormRequest` + 별도 preflight 결과. 미확인 범위·원문 제약 보존.
- `needs_binding`: 중앙 API/응답/유효기간/출처-직무 대응 불가. ID를 추정하지 않는다.
- `forbidden`: 사용자·세션·실행 작업 불일치. 개인 snapshot을 반환하지 않는다.
- `needs_auth`: 인증 필요·로그인 화면 관찰. 빈 문항으로 취급하지 않는다.
- `needs_form`: 선택 분기 변경·추가/누락 단계·접근 실패. 잘못된 직무에 붙이지 않는다.
- `failed`: 계약·해시·크기·시간 오류. 원문/비밀 예외를 외부 응답으로 보내지 않는다.

projection의 내용 revision은 시각을 제외한다. content_sha256은 기존 preflight 규칙대로 시각까지
포함한다. 중앙 현재 버전과 다르면 stale_form, 옛 초안은 needs_reconfirmation이다.
HTML maxlength의 UTF-16 한도를 임의로 글자/바이트 규칙으로 승격하지 않으며, semantic rule은
원문 메타데이터와 별도의 검수를 거친 뒤 중앙에 저장한다. 이 코드만으로 ready/no_questions가 되지 않는다.

## 실제 연결에 남은 항목

| 제공 영역 | 필요한 기능 | 현재 상태 |
| --- | --- | --- |
| runner | 사용자 로그인 원격 화면·암호화 세션·세션 해제·작업 권한·선택 단계·사이트별 adapter | 모든 원격 브랜치에서 구현 없음 |
| 중앙 API/DB | 지원 작업/공고/직무 식별자와 source 대응, private 관찰 저장·현재 버전·소유권 | 설계만 있으며 구현 없음 |
| 우리 AI | 위 최소 메타데이터 소비·연결 대조·사전검사 투영 | 본 변경 구현, 합성 회귀 |
| 실제 사이트 | 사용자 본인의 로그인 세션으로 한 직무/분기 확인·중앙 저장·UI 조회 | 제공 기능 이후 수행 필요 |

개발 배포에 모듈이 포함돼도 자동으로 활성화되지 않는다. 기존 공개 관찰 테이블에 private 결과를
넣지 않고, fixture·임의 중앙 ID를 실제 데이터로 저장하지 않는다. 이 의존성이 끝날 때까지 172는 진행 중이다.

## 대기업 문항을 미리 확인하는 경로

1. 해당 채용의 공식 공고·첨부·작성 가이드에서 문항이 공개됐는지 먼저 확인한다.
   [기아 2025 작성 가이드](https://career.kia.com/krecu/DOC/KIA_Intern%28Tech%29_ApplyGuide_2025.pdf)는
   공식 가이드가 배포되는 예다. 과거 자료이므로 현재 2026 공고의 문항 정답으로 사용하지 않는다.
2. [삼성E&A FAQ](https://www.samsungena.com/kr/careers/join-us/careers-faq?target=all)는 삼성채용에서
   회원가입 후 지원서를 작성한다고 안내한다. 로그인 뒤에만 제공되는 현재 문항은 해당 세션으로 확인한다.
3. 외부 취업 사이트/과거 기출은 준비용 후보로만 보존한다. 회사·채용 회차·직무·관찰 시각·출처가
   맞고 실제 양식과 대조될 때까지 현행 지원 문항으로 확정하지 않는다.

자체 채용 사이트마다 구조·직무 분기·필수 제약·로그인 흐름이 달라 사이트별 adapter와 회귀가 필요하다.
공고 추출 모델 정확도는 인증 폼 문항 수집률이 아니며, 현재 대기업 호환성 수치는 측정하지 않았다.

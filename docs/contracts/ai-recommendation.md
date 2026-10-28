# 명시 조건 추천 CPU 계약

S15P31B103-121 · 2026-10-23 · 작성 이력: 김태민 · [ADR-0042](../adr/0042-explicit-condition-recommendation.md).

`recommendation-cpu.v1`은 구현한 내부 Python 계약이다. 중앙 API 담당과 합의한 HTTP 계약, 실제 인증·개인 자료 조회·추천 화면 연결은 아니다. `recommend(request, context, now=시간대_있는_datetime)`를 호출하며 파일·DB·HTTP·모델·GPU 부작용은 없다.

## 1. 호출 책임과 경계

`services/ai/app/ai/recommendation.py`가 진입점이다. 타입은 [recommendation_contract.py](../../services/ai/app/ai/recommendation_contract.py)에 있다. 기존 `app/semantic.py`·수집기·생산자·Spring API를 변경하지 않았다.

- `context`는 인증된 호출 계층이 신뢰한 저장소에서 읽는다. 요청 본문의 사용자 ID를 복사해서 만들면 안 된다. `principal_id`, `profile_id`, `current_profile_revision`을 담는다. 소유·revision 문자열 대조 자체는 인증·접근 제어 구현이 아니다.
- `profile`은 `owner_id`, `profile_id`, `revision`, `conditions`만 받는다. 이력 전문·자소서·첨부·쿠키·이메일은 계약에 없다. 불필요한 필드는 거부한다. 조건 값도 개인 정보일 수 있어 함수는 입력·검증 예외를 출력하거나 저장하지 않는다.
- 후보의 현재 snapshot/입력 해시·게시 상태·근거 의미 확인 상태는 호출자가 저장소에서 읽어 전달한다. `semantic_verified=true`는 모델 자기 신고와 다르다. 이 함수는 원문 해시 재계산·서명·의미 검수·중앙 원장 조회를 대신하지 않는다.
- 125번 `candidate_valid`나 129번 unbound 자료를 `approved`로 자동 변환하지 않는다. 현재 실자료 8건에 이 추천을 적용하거나 실제 승인된 것으로 표시하지 않았다.
- 모든 ref는 호출자가 확정한 이름공간 안의 불투명 식별자다. 수집기 번호·합성 ID·직무 배열 순번을 중앙 영구 ID로 만드는 코드가 아니다. source 간 충돌 없는 중앙 매핑이 선행해야 한다.

## 2. 입력

| 필드 | 규격 |
| --- | --- |
| `contract_version` | `recommendation-cpu.v1` |
| `profile` | 위 소유·버전과 명시 조건 목록. 최대 3개, 조건 ID·field 각각 유일 |
| `profile.conditions[]` | `condition_id`, `field=location/employment_type/job_category`, `allowed_values`(1~32개, 중복 없음) |
| `retrieval_method` | 기존 호출자가 실제 사용한 `bm25/vector/hybrid`. 단순 입력 선언이며 함수가 검색을 실행하지 않음 |
| `candidates` | 최대 1,000개, 공고·직무 단위. 빈 목록 허용 |
| `limit` | 1~100. 공고 제외 판정 이후 적용 |

후보마다 아래 값이 필요하다. 전체 요청은 JSON UTF-8 2MB, context는 4KB를 넘으면 거부한다.

| 후보 필드 | 규격 |
| --- | --- |
| `candidate_id`, `posting_ref`, `position_ref` | 비어 있지 않은 불투명 문자열. candidate ID와 `(posting_ref, position_ref)` 중복 거부 |
| `snapshot_id`, `current_snapshot_id` | 추천 내용에 대응하는 입력 버전과 현재 저장소 입력 버전 |
| `input_sha256`, `current_input_sha256` | 이미지 등 전체 모델 입력을 식별하는 해시. 문서 1개 해시와 혼용 금지 |
| `visibility` | `public/private`. private는 제외 |
| `publication_state` | `approved/pending/withdrawn`. approved만 사용. 승인 방식은 중앙 게시 정책 합의 사항 |
| `availability` | 저장소의 현재 `open/closed/unknown`. closed 제외, unknown 확인 필요 |
| `source_rank` | 기존 검색의 1부터 시작하는 순위. 1~1,000,000 정수, 중복 거부. 확률 아님 |
| `evidence_refs` | 해당 후보·snapshot의 허용 근거 참조 목록 |
| `facts` | 지원하는 조건 field를 키로 하는 SetFact. 없는 field는 미확인 |
| `opens_at`, `closes_at` | 아래 TimeFact. 모르면 null 값을 가진 unknown 사실을 명시 |

SetFact는 `state=known/unknown/not_stated/conflicting`, `values`, `complete`, `semantic_verified`, `evidence_refs`를 가진다. known만 값 목록을 갖고, 나머지는 null이다. `complete=true`는 해당 직무/분기의 선택지 집합을 전부 확인했음을 뜻한다. 의미 확인 true에는 known과 근거가 필요하며, 모든 근거는 후보의 허용 목록에 있어야 한다. 이 목록 대조만으로 근거 진실성을 증명하지 않는다.

TimeFact는 같은 state·semantic_verified·evidence_refs에 `value`, `precision`을 가진다. known은 `precision=instant`와 시간대 있는 ISO 시각 또는 `precision=date`와 YYYY-MM-DD를 받는다. 다른 상태는 value/precision이 null이다. 채용 시 마감·상시 채용처럼 시각을 확정할 수 없으면 시각 값을 생성하지 않는다.

한 조건의 허용 값은 OR, 조건끼리는 AND다. `서울`과 `수도권`을 같은 값으로 추정하지 않는다. 범위·동의어 변환은 추후 공통 코드 계약에서 다룬다. 공고가 서로 다른 직무·지원 분기의 값을 섞지 않도록 입력 생산자가 먼저 범위를 맞춰야 한다.

## 3. 처리·반환

1. 개인 소유·프로필 ID와 현재 revision 대조. 타인 자료는 `forbidden/PROFILE_ACCESS_DENIED`, 옛 revision은 `stale_profile/PROFILE_REVISION_CHANGED`이며 후보 결과를 반환하지 않는다.
2. 전체 계약 검사. 중복 순위·직무·잘못된 사실·근거 참조 등은 `failed/INVALID_REQUEST`로 전체 요청을 거부한다. 원문을 포함하는 예외는 반환하지 않는다.
3. 명시 조건이 없으면 `needs_profile/EXPLICIT_CONDITIONS_REQUIRED`. 임의 추천 목록을 채우지 않는다.
4. 비공개·미승인·구버전·마감·모집 전·뒤집힌 일정 후보 제외.
5. 확인된 값과 겹치면 `matched`. 겹치지 않고 전체 선택지 확인까지 끝났으면 `mismatched`로 제외. 미상·부분 읽기·미검증은 `unknown`으로 유지.
6. 조건이 모두 일치하고 마감·모집 상태도 확인됐으면 `matches_requested_conditions`, 그렇지 않으면 `needs_confirmation`. 날짜만 있는 마감은 어제/오늘/미래 모두 자동 시각 판정을 하지 않는다.
7. 전달된 순위를 유지해 `limit`개 반환한다. 미확인 후보를 별도로 가점/감점하지 않는다. 실패 분모를 숨기지 않도록 제외·검사·반환 건수를 구분한다.

정상 반환에는 `status=ok/empty`, `code=null`, `profile_id/profile_revision`, `evaluated_at`, `retrieval_method`, `items`, `excluded`, `counts`가 있다. `scope=supplied_candidates`는 전체 검색 corpus에 대한 결과가 아님을 명시한다. 후보 결과에는 입력 ref·버전·해시·순위, 조건별 상태/근거, 이유 코드가 있다. 제외 목록은 내부 진단용이며 웹 응답 형식으로 그대로 노출하지 않는다.

`eligibility=not_assessed`, `draft_ready=false`는 항상 유지한다. 지역·고용·직무 조건 일치가 경력·자격·모든 필수 조건 충족이나 최종 지원 가능성을 뜻하지 않는다. 합격 확률·인기 점수·자소서 문항 준비 여부를 생성하지 않는다.

## 4. 사용·검증

```python
from datetime import datetime, timezone
from app.ai.recommendation import recommend

# server_context와 request는 인증/저장소 연동 후 내부에서 구성한다.
result = recommend(request, server_context, now=datetime.now(timezone.utc))
```

`services/ai`에서 `python -m pytest tests/ai/test_recommendation.py -q`로 합성 회귀를 실행한다. [시험 자료](../../services/ai/tests/ai/recommendation_fixtures.py)는 직접 만든 가상 자료이며 실제 공고·프로필·검색 관련도 정답이 아니다. 기존 BM25 구현과 메모리 DB의 합성 공고를 조합한 순위 소비 시험도 포함한다. 모델 다운로드·임베딩 추론·학습은 실행하지 않는다.

기존 검색의 `rank_positions` 결과를 전달할 때는 확인된 직무 ID 매핑으로 후보를 구성하고 그 순위만 `source_rank`에 넣어야 한다. `Index` 생성은 DB 색인 테이블을 사용할 수 있으므로 이 순수 함수가 내부에서 생성하지 않는다. 운영 조회·색인 갱신·전역 ID 매핑은 이번에 연결하지 않았다.

## 5. 남은 연결 조건

- 중앙 API: 프로필 소유·revision·현재 공고/원문·게시/의미 검수 상태의 인증된 조회와 안정적인 ID 매핑. 전송 및 결과 반환 직전에 버전 변경 재검사.
- 검색 소비: 공개 승인된 corpus만 검색하도록 호출 계층에서 제한. 공개 검색 URL·로그에 개인 이력 전문을 넣지 않고 최소 검색어 구성 및 사설 호출 계약 합의.
- 현재 함수는 전달된 최대 1,000건만 필터링한다. 기존 검색의 후보 상한 밖 공고를 찾거나 corpus 전체 recall을 보장하지 않는다. 필요 시 조건 선필터·후보 확대는 후속 성능/관련도 검증으로 결정.
- 실제 사용자 관련도 판정과 필수 조건 위반률·unknown 비율·최신성 평가. 합성 회귀 개수를 모델 정확도로 표현하지 않는다.
- 웹 추천 이유·확인 필요 표시, 경험 활용 검색어·추가 자격 조건, 124번 양식 확인 연결. 본 모듈은 HTTP 라우터에 등록하지 않았다.

121번은 이 조건들이 남아 진행 중이다. 129번 답변 대기 중의 CPU 구현 완료와 실제 개인화 추천 서비스 완료를 구분한다.

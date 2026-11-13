# 214 문항 탐색 평가 도구

제품의 범용 수집 완료 구현이 아니라, 기존 공고 모델의 실제 지원 문항 탐색·추출 능력을
비교하기 위한 격리된 시험 도구다. 기존 PC 앱·팀원 모델은 수정하지 않는다.
판단 기준은 ADR-0067과 EXP-0044를 따른다. 실제 3개 양식에서 기본/공고 학습 4B와 기본 8B를 비교했다.
8B도 비문항 오인과 잘못된 탐색 링크 선택이 있어 범용 자동화 완료로 판단하지 않는다.

## 고정 관찰 추론

GPU 서버 내부의 loopback 모델 API만 호출한다. 사례의 원문 해시를 확인하고 raw·실패·지연을 함께 남긴다.
v1 원래 프롬프트와 v2 개선 프롬프트/엄격 JSON 조건을 구분한다. 모델 경로는 실행자가 확인해 지정한다.

```bash
python -m modeling.question_navigation.inference --input /private/cases.jsonl --out /private/run1.jsonl --model-ref <fixed-model-path> --profile v2
```

행은 id, target, observation, source_sha256을 가진다. 해시는 contract.digest(observation)이다.
도구가 실제 브라우저를 자동 탐색하는 것은 아니며 제안을 반환한다. 공고 귀속·클릭 권한·실행 후 검증은 별도다.
원문 인용 일치는 자소서 문항이라는 의미 판정이나 전체 수집 완료를 보장하지 않는다.

## 작업별 진단 Trace

Playwright Test의 설정만 바꾸는 방식이 아니라, 평가 코드의 전용 컨텍스트에 직접 기록을 시작한다.
현재 MCP 브라우저처럼 GitLab/GPU/채용 사이트 탭을 함께 가진 컨텍스트에는 사용하지 않는다.
로그인을 마친 작업 전용 컨텍스트에서 필요한 구간만 감싼다. 아래 함수는 행동을 실행하거나 정답을 만들지 않는다.

```python
from modeling.question_navigation.trace_capture import record_trace

async with record_trace(dedicated_context, "/private/jobis-traces") as folder:
    # 승인된 기존 평가 코드 실행. 로그인 입력은 이 구간 밖에서 처리한다.
    ...
```

screenshots/snapshots는 켜고 sources는 끈다. 실패해도 trace.zip 보존을 시도한다. 캡처가 성공해도
workflow_outcome은 unverified이며, 실제 저장·재조회 결과는 별도 증거로 남겨야 한다.
원본은 DOM·입력값·요청 정보를 포함할 수 있다. Git 밖 비공개 위치에 두고 외부 업로드·학습 자동 편입은 하지 않는다.
로그인 후 기록을 시작해도 인증 정보가 완전히 제거되는 것은 아니다. 별도 비식별 검토가 필요하다.

```bash
python -m modeling.question_navigation.trace_capture --trace /private/run/trace.zip --out /private/unpacked-new
python -m playwright show-trace /private/run/trace.zip
```

압축 해제기는 경로 탈출·링크·중복·용량을 검사하고 기존 폴더를 덮어쓰지 않는다.
JSON inspection은 파일 해시와 사건 수만 보여주며, 추출된 원본 자체를 비식별화하지 않는다.
Trace는 브라우저 API/DOM/네트워크 기록이다. 모델의 입력·판단·수정 사유나 업무 정답은 자동으로 포함되지 않는다.
실제 데이터로 학습하려면 자료 이용 범위, 행동-관찰 대응, 결과 검증, 민감 정보 제거를 별도로 해결해야 한다.
진단 도구 자체는 학습 JSONL을 만들지 않는다. 2026-10-28 사용자 후속 결정에 따른
검수본 변환은 아래 별도 도구와 ADR-0068을 따른다. 원본 manifest의 `training_use=not_approved`는
검수되지 않은 민감 원본에 대한 상태이며 변환 성공으로 원본 전체를 사용 가능 처리하지 않는다.

## 검수한 시연의 JSONL 변환

```bash
python -m modeling.question_navigation.demonstration_dataset --inputs /private/inputs.json --splits /private/splits.json --out /private/dataset-new
```

`inputs.json`은 `episode`, `review`, `trace`의 로컬 파일 경로를 가진 객체 배열이다.
`splits.json`은 `{"greeting":"dev","synthetic-form":"train"}`처럼 플랫폼 계열과 분할의 대응이다.
한 플랫폼 계열 전체를 한 분할로 고정하며 같은 공고 그룹·Trace를 여러 분할로 복제하지 않는다.
출력은 train/dev/test.jsonl과 report.json이다. 기존 출력 폴더를 덮어쓰지 않는다.
실패 사례가 있으면 CLI는 종료 코드 2를 반환하고 입력 인덱스·고정 사유를 남긴다.
ZIP을 해제한 민감 파일은 출력 묶음에 포함되지 않으며 원본 ZIP은 입력 위치에 유지된다.

episode의 `schema_version`은 `application-demonstration.v1`이다.
필수 메타데이터는 episode_id, site_family, group_id, environment(live/synthetic), teacher,
trace_sha256, steps이다. 이름·회사 URL 대신 비개인 식별자를 사용한다.
steps의 항목은 다음 필드를 가진다.

| 필드 | 내용 |
| --- | --- |
| id / call_id | 단계 ID / 실제 Trace before·after의 callId |
| observation.text | 개인 값과 사후 결과를 제외한 행동 전 문항·안내 |
| observation.elements | id, role, label, selector_sha256; 해시는 `contract.digest(selector)` |
| observation.reference_keys | 실제 값 대신 사용할 `answers.q1`, `profile.full_name` 등의 참조 |
| action | extract(result), fill(element_id/value_ref), click(element_id), save_draft(element_id) |
| verification | status=verified 및 아래 실제 재조회 callId |

fill은 `read_call_id`의 inputValue가 실제 fill 값과 같은지 확인한다.
save_draft는 `reload_call_id`, `fields=[{fill_call_id,read_call_id}]`를 요구한다.
일반 click은 동작 후 본문 읽기의 read_call_id를 요구하며 의미상 올바른 이동 여부는 검수자가 확인한다.
extract는 해당 callId의 본문 읽기와 기존 문항 계약의 인용을 대조한다. max_length·필수 여부·전체 누락 없음은
Trace 대조만으로 판정하지 않는다. select/첨부/최종 제출은 지원하지 않는다.

review는 `episode_sha256=contract.digest(episode)`, reviewer_kind(agent/human)와
personal_data_removed, observation_precedes_action, task_scope_checked, source_checked의 확인값 true를 가진다.
이 값들은 검수 결과를 기입하는 것이며 파일을 생성했다는 이유로 자동 true 처리하면 안 된다.
내용이 바뀌면 해시가 달라져 재검수가 필요하다. 합성 예시는 tests/test_demonstration_dataset.py에 있다.

내보낸 messages는 관찰 → 행동 JSON의 지도학습 후보이며 teacher의 내부 추론을 포함하지 않는다.
원본 개인 입력값은 참조로 치환하므로 런타임에서 중앙 승인 자료에 연결하는 실행기가 별도로 필요하다.
실제 사이트 성공률·분기 누락·독립 시험·개인정보 검수까지 자동 보장하는 학습기는 아니다.

## 일반 Chrome 시험 연결 (설치 승인 대기)

현대자동차의 Google 로그인은 자동화 브라우저에서 거절됐다. 사용자가 일반 Chrome에서
직접 로그인한 뒤 시험 확장을 연결하는 방식을 준비했다. 로그인 차단 우회, 쿠키 복사,
Google 화면 자동화는 하지 않는다. 사용자 Chrome에는 아직 설치하지 않았다.

### 권한과 동작

- 호스트 권한: `https://talent.hyundai.com/*`, `http://127.0.0.1:18471/*`만.
- 기능 권한: `scripting`, `declarativeNetRequest`. 쿠키·디버거·전체 사이트·activeTab 권한 없음.
- 실행기가 만든 별도 비활성 탭에서만 관찰·탐색한다. 원래 사용 중인 탭을 조작하지 않는다.
- 관찰은 보이는 문구·요소 라벨·분량 속성이다. 입력칸의 값은 읽지 않으며 이메일·휴대전화는 가린다.
  그 외 개인정보가 모두 자동 제거된다는 보장은 없다. 실제 평가 원문은 Git에 넣지 않는다.
- 관찰 자료는 PC 실행기로 전달된다. 모델 비교에 필요한 문항·구조만 검토 후 팀 GPU에 전달한다.
  로그인 정보·작성 답변·개인 이력은 학습/평가 입력에 포함하지 않는다.
- 저장·제출·동의 버튼은 실행 금지다. 시험 탭의 POST/PUT/PATCH/DELETE와 WebSocket을 차단한다.
  조회용 POST가 필요한 화면도 차단되므로, 이 경우 미관찰로 기록한다.
  GET 요청의 부수 효과까지 일반적으로 증명하는 장치는 아니며 접근 경로를 함께 검토한다.
- 연결 코드는 30분만 유효하다. 종료 버튼은 시험 탭을 닫고 차단 규칙을 제거한다.
- 확장은 모든 현대자동차 탭에서 실행할 수 있는 호스트 권한 자체를 가진다. 현재 코드가 자기 탭에만
  실행하는 제한과 Chrome이 부여하는 사이트 권한을 혼동하지 않는다.

### 사용자가 승인한 뒤 설치

1. 일반 Chrome에서 현대자동차 채용에 직접 로그인한다.
2. `chrome://extensions`에서 사용자가 직접 개발자 모드와 **압축해제된 확장 프로그램을 로드**를 선택한다.
3. 이 문서 옆의 `browser_extension` 폴더를 선택한다. 권한을 확인하고 사용자 본인이 설치한다.
4. 실행자가 PC 연결 서버를 시작하고 보여 준 일회용 코드를 확장 팝업에 입력한다.
5. **30분 연결**을 누른다. 실제 시험이 끝나면 **연결 종료** 후 확장을 제거한다.

설치·권한 허용·로그인은 사용자가 직접 수행한다. 보안 경고를 숨기거나 비활성화하지 않는다.
원래 브라우저의 로그인 상태가 새 배경 탭에 적용되는지는 실제 사이트 시험에서 확인해야 한다.

실행자 명령 (`services/ai`, 연결 파일은 Git 밖 개인 디렉터리):

```powershell
python -m modeling.question_navigation.browser_bridge --control-file C:\private-run\214-connection.json
```

실행 파일의 제어 코드는 채팅·로그·Git에 공개하지 않는다. 팝업에는 별도의 `pair` 코드만 입력한다.
연결 서버가 재시작되면 코드도 바뀐다. 현재 확장은 평가용이며 배포·상시 연결 기능이 아니다.

## 평가

고정 reference의 모든 ID를 분모에 남긴다. 출력 누락은 실패로 계산하고, 중복/미등록 ID는 거절한다.
로그인·조건 때문에 보지 못한 reference는 `questions: null`, `review_status: unobserved`다.
`source_checked`는 agent의 원문 대조이며 독립 사람 정답을 의미하지 않는다.

```powershell
python -m modeling.question_navigation.score --reference C:\private-run\reference.jsonl --predictions C:\private-run\predictions.jsonl --out C:\private-run\scores.json
python -m pytest tests/test_question_navigation.py -q
```

실제 비교의 원문 해시·정확도·누락·속도·메모리·개입은 EXP-0044에 기록했다.
현대자동차 Google 로그인 후 연결과 범용 제품 연결은 미검증이다. 새 실제 현대오토에버 기록과 CPU 결과 자료는 EXP-0079을 참고한다.

## 결과를 검증한 지원 업무 자료 (ADR-0078)

`outcome_dataset.py`는 원본 개인 자료·필드·저장 후 재조회를 대조하는 CPU 도구다.
`application-outcome.v1`의 `questions`, `field_mapping`만 지도학습 messages로 내보낸다.
`persisted_result`는 실제 값으로 계산한 `verification-receipts.jsonl`로 분리한다.
이 기록을 학습 예제로 합치거나 `observed_equal` 같은 정답을 입력에 넣지 않는다.
기존 Trace 행동 변환기와 별개이며 GPU 학습이나 제품 자동 지원 실행기는 아니다.

원본은 Git 밖에 둔다. 입력은 아래 JSON 파일이다.

| 파일 | 내용 |
| --- | --- |
| manifest | sources: 키별 path/size/sha256, 선택 offset(큰 로그의 바이트 구간); bindings: 승인 자료 참조 → 근거 |
| cases | schema_version/id/task/category/site_family/group_id/origin, input, target, proof |
| review | cases_sha256/manifest_sha256(기존 contract.digest), reviewer_kind, 검수 항목 true |
| splits | 플랫폼 계열 → train/dev/test; 같은 지원 흐름은 분할 불가 |
| private-values | 내보낼 수 없는 실제 개인 값의 문자열 배열 |

근거 참조는 `{source, pointer?, start?, end?}`이며 pointer는 JSON Pointer, start/end는
Unicode code point 구간이다. 바이너리 원본은 source에 `encoding: sha256`으로 무결성만 확인한다.
검수자는 실제 원문·권한·필드 문맥·개인정보를 확인하고 `source_checked`, `personal_data_removed`,
`field_scope_checked`, `authorization_checked`를 기록한다. 검수 파일 자동 생성은 검수가 아니다.
원본/사례가 바뀌면 해시 검수가 무효가 된다. 에이전트 자체 검수는 독립 사람 gold가 아니다.

- questions: 관찰 text/condition → 문항 text, max_length/length_unit, required, count_spaces, condition.
  필수 표시와 분량은 관찰의 실제 구간에 연결한다. 본문을 관찰했다고 조건부 문항 전체를 관찰한 것은 아니다.
  공백 포함 여부는 기본 null이다. 원문에 공백포함/공백제외가 명시됐을 때만 `proof.spaces[qid]`로
  해당 문항의 구간을 연결해 bool을 사용한다. 서로 충돌하는 표시나 단순 별표는 근거가 아니다.
- `none_observed`와 빈 questions는 **현재 보이는 양식에서 서술형 문항을 관찰하지 못했다**는 뜻이다.
  전체 지원 과정의 문항 부재를 뜻하지 않는다. 입력 text는 검수한 observation 전체와 같아야 하고
  `proof.visible_form_reviewed=true`가 필요하다. 파일 업로드 항목을 본문 문항으로 세지 않는다.
- 분량은 `최대 N자`, `N자 이내`, `1 ~ 500 자`의 실제 표시를 확인한다. 범위의 상한을 사용한다. `0/800` 같은 단위 없는 카운터는
  숫자만으로 글자 제한이라고 단정하지 않는다. `proof.counter_samples[qid]`의 value/display 근거로
  실제 한글 입력 후 카운터와 글자 수를 대조한다. byte/word와 구별할 수 없는 표본은 거절한다.
- field_mapping: field(id/label/kind, 선택 section) + 자료 후보(ref/label/kind/status) → material_ref와 decision.
  fill/select/upload/verify_existing/leave_empty/needs_review를 구분한다. 읽기 전용 값은 입력 동작으로 가르치지 않는다.
  radio는 select, number는 fill로 보존한다. custom button 선택 상태의 근거가 불충분하면 정답에서 제외한다.
  개인 값은 references로 연결하고, 그 값의 실제 비교는 비공개 proof에서 한다.
- 쓰기/기존 값 확인은 binding/readback, mode(exact/whitespace/date_separator/phone_digits), level과
  save_time/reopen_time/read_time 근거를 요구한다. 시간은 timezone이 있는 ISO 형식이며 저장 < 재진입 ≤ 읽기다.
- `persistence_mode=observed_draft`는 저장 동작 성공을 주장하지 않고, 저장된 초안 목록을 관찰한 뒤
  같은 지원서를 다시 열어 값을 대조한 경우다. `save_time`과 혼용할 수 없고 `readback_stage=draft`만 허용한다.
  `draft_checkpoint`는 원본 `{at,url,snapshot}`의 참조이며, `saved_marker`와 `application_link`가
  그 화면에 실제로 있어야 한다. 저장 표시·작성 중 상태, 같은 출처의 링크와 `reopened_url` 일치,
  관찰 < 재진입 ≤ 읽기를 검사한다. 재조회 값 대조와 사람/에이전트 원문 검수는 기존과 동일하다.
  이 관찰을 자동저장 엔진 확인이나 실패한 수동 저장 클릭의 성공으로 해석하지 않는다.
- level은 field_value, section_text, attachment_name, file_sha256, image_loaded다.
  image_loaded는 사진 동일성을 증명하지 않으므로 입력 매핑 정답으로 쓰지 않는다.
  구역 텍스트가 같아도 내부 입력값 모두가 같다고 해석하지 않는다.
- `file_sha256`은 `mode=exact`, 소문자 64자리 해시와 원본 전체 파일을 요구한다.
  기대값 binding은 `{"source": "original_file"}`만 포함하며 source의 encoding은 sha256이어야 한다.
  문자열로 복사한 해시, offset/부분 범위, 파일명·성공 여부는 바이너리 일치 근거가 아니다.
  유효한 해시 불일치나 누락은 확인 기록으로 남길 수 있지만 성공 매핑으로 수용하지 않는다.
- 연월만 저장하는 양식은 명시적인 `mode=year_month`로 비교한다. 원본 일자와 양식 연월은
  유효한 날짜인지 검사하고 연월만 비교한다. 결과의 `comparison_mode`를 보존하며 일자까지 일치한 것으로 해석하지 않는다.
- receipts의 readback_stage는 draft/submitted_readonly를 구분한다. 제출된 지원서는 읽기 자료일 뿐 새 저장 시연이 아니다.

```powershell
python -m modeling.question_navigation.outcome_dataset --manifest C:\private-run\manifest.json --cases C:\private-run\cases.json --review C:\private-run\review.json --splits C:\private-run\splits.json --private-values C:\private-run\private-values.json --out C:\private-run\dataset-v1
```

출력 디렉터리는 새 경로여야 한다. 원본의 모든 해시를 먼저 검사하며 중복 예제·분할 누출·검수 불일치는 거절한다.
`report.json`의 training_examples/verification_receipts와 training_unobserved_categories를 함께 확인한다.
`groups`는 통과한 회사/지원 흐름 그룹만 세며, 거절 사례를 포함한 시도 수는 `attempted_groups`다.
두 종류를 합친 accepted나 범주가 한 번 등장한 사실은 전체 지원서 또는 모델의 정확도가 아니다.
개인정보 자동 검사는 보조이며 원본 Trace·프로필·첨부·검수용 private-values는 학습 messages에 넣지 않는다.

## 새 실행의 단계 기록

`workflow_capture.record_workflow`는 로그인 완료 후 한 페이지만 있는 전용 Playwright 컨텍스트에서 사용한다.
기존 사용 중인 브라우저와 분리한 headless 컨텍스트를 사용하고, 로그인이 필요할 때만 별도 창을 요청한다.
Trace는 snapshots/screenshots를 켜고 sources를 끈다. 네트워크 자료 등에 세션 정보가 남을 수 있으므로
원본은 민감 자료로 취급한다. password 필드를 단계 값에서 제외해도 전체 개인정보 제거를 보장하지 않는다.

```python
from modeling.question_navigation.workflow_capture import record_workflow

# page는 로그인 뒤 전용 컨텍스트의 페이지. 승인 자료는 호출자가 안전하게 읽는다.
async with record_workflow(page, private_root, site="platform", group="application") as recorder:
    field = page.locator(observed_selector)
    await recorder.step({"kind": "fill", "target": "q1", "material_ref": "answers.q1"}, lambda: field.fill(approved_answer))
    await recorder.step({"kind": "save_draft", "target": "임시저장"}, lambda: page.get_by_role("button", name="임시저장", exact=True).click())
    await recorder.step({"kind": "reopen", "mode": "reload"}, lambda: page.reload())
    saved = await recorder.step({"kind": "verify_saved", "target": "q1"}, lambda: field.input_value())
    assert saved == approved_answer
```

각 step은 실행 전·후 관찰, 행동의 자료 참조, 실제 시각과 성공/실패를 즉시 `workflow.json`에 남긴다.
관찰이 실패하면 완료로 올리지 않고 예외를 전달한다. 종료 시 Trace를 보존한다.
호출자가 원래 예외를 처리해야 하며 기록기는 실행 콜백의 권한을 대신 검증하지 않는다.
step 밖 호출의 의미 행동은 자동 생성되지 않는다. 전체 Codex 도구 호출을 전역으로 녹화하는 설정도 아니다.
원본의 `training_use=not_approved`는 검수 전에 유지한다. 실패 기록은 남기되 성공 정답으로 내보내지 않는다.

2026-10-28 EXP-0081 추가 묶음은 실제 신규 WINS 156단계와 기존 원본 대조를 포함한다.
2026-10-29 EXP-0055 확정 변환본은166개 학습/평가 예제와34개 저장 확인 기록이며, 개인정보 패턴이 감지된1개는 거절됐다.
train76/dev33/test57이며 기존 분할은 유지했다. 추가5개는 공개 지원 양식 문항 묶음이다. 전체 입력·저장 흐름 수로 세지 않는다.
SK쉴더스 로그인 뒤 저장본은 `observed_draft`로 연결했다. 수동 저장 호출은 실패했으므로
기존 save_time을 성공 호출로 채우지 않았다. 자세한 근거와 보류 사항은 EXP-0081을 따른다.
한 사용자 자료이며 WINS의 미확인 필수 항목, 사진 동일성, 모든 조건부 분기와 범용 행동 정책 검증은 남아 있다.
raw 단계 수를 검증된 행동 학습 예제 수로 세지 않으며, 새 녹화와 과거 원본 재사용을 구분한다.

### 원본 단계와 Trace 호출 후보 연결

`workflow_trace_index.py`는 기록된 시작/종료 시각을 Trace의 wallTime/monotonicTime과 대조한다.
단일 호출, 복합 호출, 시간 모호, 실패, 인증/동의 경계를 분리한다. 입력값·URL·파일명·세션·selector 원문은
출력하지 않으며 원본 해시와 호출 근거 키만 보존한다. 같은 Trace 중복 입력과 시계 기준 누락은 거절한다.

```powershell
python -m modeling.question_navigation.workflow_trace_index --workflow C:\private-run\workflow.json --trace C:\private-run\trace1.zip C:\private-run\trace2.zip --out C:\private-run\trace-index-new
```

반드시 해당 workflow에서 녹화한 Trace만 지정한다. 시간 연결만으로 같은 의도/필드/자료를 증명하지 않으며,
`single_call_needs_review`도 검수된 행동 정답이 아니다. 복합 단계는 원자 호출마다 실제 사전 관찰과 승인 자료를
대조해야 한다. `training_examples=0`, `training_use=not_approved`를 유지한다. 실제195단계의 연결 결과와
시계 정밀도 한계는 EXP-0082를 참고한다. 과거 단계의 없는 관찰이나 호출을 새로 만들어 채우지 않는다.

SK쉴더스 추가 원본은 전체 해제 크기가200MiB 한도를 넘어 그대로는 거절됐다. 원본을 보존하고 호출 줄만
복사한 진단 파생본의 원본/멤버/줄 해시를 함께 보관했다. 파생본은 화면 재현이나 정책 학습용이 아니며,
화면·자료·실제 저장 검수는 전체 원본을 기준으로 한다. 한도를 무조건 늘리거나 실패 호출을 성공으로 바꾸지 않는다.
EXP-0055부터 입력 검수기는 원본 ZIP에서 `.trace` 멤버만 그대로 읽는다. 이미지·네트워크 본문은 해제하지 않으며,
선택한 멤버의200MiB 한도와 전체 항목의 경로/중복/암호화 검사는 유지한다. 출력에 전체 ZIP 해시와
`trace_read_scope=original_trace_members_only`를 남긴다. calls-only 파생본을 실제 관찰 근거로 승격한 것은 아니다.

### 사전 관찰·승인 자료·저장 결과와 연결한 입력 행동

`grounded_fill_dataset.py`는 위 인덱스와 별도의 검수 경로다. 기존 `application-demonstration.v1` episode에
각 step의 `grounding`을 추가한다. `observation_call_id`는 실제 사전 ariaSnapshot/innerText/textContent 호출,
`observation_source`는 동일 원문을 가리키는 outcome manifest 참조, `segments`는 모델에 보여줄 원문 부분 문자열,
`outcome_case_id`는 같은 사이트/초안의 승인 자료와 저장 재조회가 검증된 필드 매핑 사례다.

- 검수 파일은 episode/manifest/cases의 canonical hash와 기존 review 체크를 모두 가진다.
- 입력→동일 selector의 inputValue, 승인 원본→실제 fill 값, 결과 사례의 저장/재조회 값과 시간 순서를 검사한다.
- 반복행을 구별할 관찰 문맥 없이 동일 모델 입력에 다른 자료 참조를 정답으로 붙이면 거절한다. 중복 예제도 거절한다.
- 모델 messages에는 원본 값·파일·selector를 넣지 않는다. 알려진 개인 값과 패턴 검사를 병행한다.
- 파일/사진 업로드·선택·탐색은 아직 지원하지 않는다. 입력 검수36개는 WINS test26/HRDMS train5/SK dev5이며
  전체 지원 완주 또는 독립 지원서36개를 뜻하지 않는다. 자체 검수이며 독립 사람 gold가 아니다.

```powershell
python -m modeling.question_navigation.grounded_fill_dataset --episode C:\private-run\episode.json --review C:\private-run\review.json --trace C:\private-run\trace.zip --manifest C:\private-run\manifest.json --cases C:\private-run\cases.json --splits C:\private-run\splits.json --private-values C:\private-run\private-values.json --out C:\private-run\actions-new
```

기존 플랫폼 분할을 그대로 사용하고 새 출력 폴더만 허용한다. 원본과 출력의 SHA는 report에 보존한다.
원문 발췌의 의미·필드 대응·승인 범위는 검수자가 확인해야 한다. 자세한 실측은 EXP-0080를 따른다.

### 현재 자료의 파일럿 범위

결과 예제의 문항/필드 대응과 입력 행동은 서로 다른 과제다. 2026-10-29 추가 수집 후 입력 행동의 학습 분할은12개다.
탐색 학습6개와 별도 업로드 시험2개도 있으나 범용 브라우저 조작 학습 자료가 충분하다는 의미로 사용하지 않는다. 기존 `inference.py`의
navigation/extraction 입력 계약과 outcome JSONL도 같지 않다. 학습 전에 과제별 입력/출력·채점을 연결한다.

## 결과 과제의 기본4B/8B·LoRA 파일럿

`outcome_pilot.py`는 검수한 결과 JSONL의 문항·자료 매핑을 비교한다. 행동 시연이나 실제 지원 브라우저를 실행하지 않는다. 사전 승인된 Device0 사용 창에만 실행한다. 팀원 프로세스가 있으면 중단하며 공용 모델/환경/체크포인트를 수정하지 않고 새 출력 폴더를 만든다.

```bash
python -m modeling.question_navigation.outcome_pilot --data /private/dataset --model /private/cached-model --out /private/preflight01 --preflight-only
python -m modeling.question_navigation.outcome_pilot --data /private/dataset --model /private/cached-model --out /private/run01
```

`--memory-fraction`은 PyTorch 프로세스 할당 상한이며 기본0.24다. 8B 파일럿은 사전 확인 후0.45를 사용했다. 이 값은 추론 서비스의 상주 메모리 예약이나 다른 두 모델과의 동시 부하 검증을 대신하지 않는다. **32B는 사용자 결정에 따라 실행하지 않는다.** 모델/출력 경로를 서로 분리한다.

첫 실행 설정은 ADR-0076/EXP-0055와 실행 전 계획에 고정한다. 기본·학습·학습 후 모두 같은 JSON 출력 계약을 사용한다. 원본 train/dev/test 파일은 수정하지 않는다. 토큰 예산 초과나 답변 경계 불일치는 자동 잘라내기 대신 중단한다. 입력 부분의 loss는 제외하며 train만2에포크 학습한다. dev/test는 학습에 사용하지 않고 모델 선택도 하지 않는다.

필요 환경: 해당 로컬 모델을 읽을 수 있는 PyTorch·Transformers·PEFT. CPU 채점 테스트는 GPU 라이브러리 없이 실행할 수 있다. 실제 사전검사 버전과 모델 revision은 실행 기록을 확인한다. 로더·학습/생성 실패는 `events.jsonl`의 failed와 실행 로그를 보존한다.

`base-{dev,test}.jsonl`, `lora-{dev,test}.jsonl`과 요약에 JSON 문법, 엄격 전체 정답, 매핑 참조/동작, 문항 원문 누락/추가·메타데이터, 실패 포함p50/p95를 기록한다. JSON 문법 유효성은 계약이나 의미 정답을 보장하지 않는다. 프로세스별 관찰 VRAM과 PyTorch allocated/reserved 피크는 별도다. 이 작은 고정 시험을 서비스 전체 정확도나 브라우저 완주율로 표현하지 않는다.
4B는 첫 기준선이며 최종 모델 확정이 아니다. 지원 자동화 후보는4B/8B이고 공고 추출·추천 모델을 변경하지 않는다. 실행 범위는 ADR-0076, 수집 실측은 EXP-0055를 따른다.

### 원본 예측의 별도 CPU 감사

```bash
python -m modeling.question_navigation.outcome_pilot_report --data /private/dataset --run /private/run01 --out /private/audit-new.json
```

예측·정답을 수정하지 않고 과제별 지연, 매핑의 필수3개 필드 일치, 추가 JSON 키만 있는 실패, 문항이 있는데 빈 배열을 낸 경우를 분리한다. ID만 제외한 문항 완전일치도 따로 표시하며 문항 원문·순서·메타데이터는 완화하지 않는다. 기존 엄격 채점과 원본 해시는 그대로 보존한다. 예측 누락/중복/분할 불일치를 거절하므로 분모가 줄어들지 않는다.

첫 파일럿의 출력 지시와 gold 문항 ID가 train1개/dev1개에서 다르다. 엄격 원문 비교는 선택·분량 표시를 본문에서 분리한 답도 실패로 세므로 이 숫자를 단순 인식률로 부르지 않는다. 반대로 문항이 있는 화면에서 빈 배열을 내는 문제는 형식 차이로 설명할 수 없다. 이 계약 문제와 문항/매핑의 불균형을 고친 새 버전은 기존 결과를 덮어쓰지 않고 별도 검증한다.


## 로그인 없는 자료 확보 (ADR-0086 / EXP-0056)

`public_browser_data`는 공식 Mind2Web train을 고정 revision으로 받아 원격 SHA-256과 크기를 검사한다.
원본 README/출처/분할을 남기고 현재 정답과 미래 행동을 입력에서 제외한 다음 행동 자료로 변환한다.
변환 결과는 내용·개인정보·길이·모델 형식 검수 전 `quarantine`이며 학습 준비 완료 자료가 아니다.
Fara 같은 화면 정책에 HTML 전용 자료를 그대로 학습하지 않는다. 공식 test/세션/점수 pickle은 받지 않는다.

```powershell
python -m modeling.question_navigation.public_browser_data download --out C:\private-run\mind2web-train
python -m modeling.question_navigation.public_browser_data convert --source C:\private-run\mind2web-train --out C:\private-run\mind2web-dom-v1
python -m modeling.question_navigation.local_form_lab --variants 4 --out C:\private-run\local-forms-v1
```

부분 다운로드는 `.partial`로 보존한다. 무결성이 확인된 기존 원본은 재사용하며, 불완전 파일을 자동 덮어쓰지 않는다.
기존 변환/합성 실행 폴더를 덮어쓰지 않는다. 위 경로는 예시이며 실제 원본/화면/Trace는 Git 밖에 둔다.

`local_form_lab`는 실제 채용 사이트 없이 합성 자료와 임시 loopback 서버로 headless Playwright를 실행한다.
조건부 첨부, 반복행, 한국어 문항, 선택, 스크롤, 파일 업로드, 저장, 새 context 재조회의 결과를 기록한다.
파일 내용은 서버가 수신한 바이트에서 계산한 SHA와 원본을 대조한다. OS 마우스/키보드와 실제 사이트 계정을 쓰지 않는다.
화면/DOM/과거 행동/정답 행동은 보존하지만 입력에는 현재/미래 정답이나 저장 결과를 넣지 않는다.

이것은 **스크립트 정답 시연**이며 모델 완주율이 아니다. 같은 렌더러의8개 구성/변형을 독립 플랫폼이나 실지원 건수로 세지 않는다.
기존 실제 채용 데이터 분할과 별도이며 모델별 메시지/도구 계약 변환·이미지 검수 후에만 학습에 넣는다.
Fara1.5-4B/MolmoWeb-4B/UI-TARS 후보 선정과 실제 정확도 검증은 별개다. 이번 CPU 수집기는 GPU 모델을 실행하지 않는다.

## 화면·자료 참조 행동의 자율 학습 시험 (EXP-0083)

후속 EXP-0084의 `visual_action_pool`은 여러 증강 묶음에서 원래 사례마다 완주 시연 하나를 고른다.
원본 해시·분할 누출·프롬프트 계약을 검사하고, 고정 seed로 선택하므로 입력 폴더 순서에 영향받지 않는다.
전체 시연을 유지하며 같은 사례의 CSS 변형을 독립 사례로 세지 않는다. 원본과 기존 분할은 덮어쓰지 않는다.

```bash
python -m modeling.question_navigation.visual_action_pool --source /private/visual-material-v1 --source /private/augmentation/visual-data --out /private/balanced-v1 --seed 214
```

출력의 `report.json`에 선택한 묶음·원본 해시·분할별 사례와 행동 수가 남는다. `test.jsonl`은 로컬 평가용이며 GPU 학습 전송에는 포함하지 않는다.

공개 MiniWoB 자료는 별도 `miniwob_action_dataset`으로 변환·재실행한다(EXP-0085).
좌표 클릭과 `material_input(public.text)`로 실행해 원래 완료 채점·원문 입력·사전/사후 관찰을 대조한다.
인증·외부 네트워크·GPU 없이 실행하며 실패 자료와 중복 제외 내역은 보존한다.

```bash
python -m modeling.question_navigation.miniwob_action_dataset --source /private/miniwob-source --batch /private/miniwob-batch-v1 --batch /private/miniwob-batch-v2 --prompt-source /private/fara-source/_prompts.py --out /private/miniwob-material-v2
```

완료 뒤 달력 애니메이션 때문에 관찰이 다르면 최대1초 기다려 재검사한다. 새 행동·모델 피드백은 없다.
원점수1은 공개 합성 과제의 스크립트 재현 성공이며 실제 모델 평가나 지원서 저장 성공이 아니다.
기존 합성 양식·실사이트 분할과 별도로 유지하고 새 GPU 학습 실험에서 사용 여부를 먼저 정한다.

GPU 대기 중에는 `--training-only`로 학습 자료만 보충한다. 공개 과제 수집기의 `--seed-start`는 이전 seed와 겹치지 않게 지정한다. JPEG/PDF 합성 첨부는 `local_form_lab --binary-attachments`로 수집하며, 원래 첨부 파일 해시와 저장된 바이트를 대조한다.

```bash
python -m modeling.question_navigation.miniwob_collection --source /private/miniwob-source --out /private/train-new --seeds 100 --seed-start 60 --training-only
python -m modeling.question_navigation.autonomous_prepare --out /private/attachment-expansion --variants 30 --layout-seed 2731 --training-only --binary-attachments --baseline /private/balanced-v1 --exclude /private/previous-augmentation/visual-data --prompt-source /private/fara-source/_prompts.py
```

학습 전용 단일 명령에는 기존 dev/test를 가진 `--baseline`이 필요하다. 수집→변환 재실행→기존/신규 중복 제외→고정 평가 원문 유지→train/dev ZIP 생성을 수행한다. 원래 JSONL/이미지와 이전 ZIP은 덮어쓰지 않는다. 기존 자료를 기준으로 별도 검수한 추가 묶음만 합칠 때는 다음 도구를 쓴다.

```bash
python -m modeling.question_navigation.visual_action_extend --baseline /private/frozen-data --addition /private/verified-train-addition --exclude /private/earlier-variant --out /private/extended-data
```

`report.json`에서 새 학습 예제 수·중복 제외 수·원래 사례 수와 dev/test 원문 해시 보존을 확인한다. 원래 분할 정책은 유지하며 실제 확대된 사례 목록은 `case-splits.json`과 그 해시에 기록한다. 추가 묶음에 dev/test 행이나 기존 평가 사례/예제가 있으면 거절한다. 공개 조작은 지원서 저장과 별도로 집계하며, JPEG/PDF 첨부 검증도 파일 내용 이해 학습을 뜻하지 않는다(EXP-0086).

추가 배치 `--layout-profile columns`(입력/첨부 두 열)와 `--layout-profile long-form`(세로 여백/스크롤)은 `--training-only --layout-seed`와 함께만 사용한다. 기본 `standard`의 CSS와 기존 평가 분할은 유지한다. 동일 사례의 배치 변형이며 독립 플랫폼으로 세지 않는다(EXP-0087).

GPU 학습은 기본적으로 다른 프로세스가 있으면 거절한다. 사용자와 여유 공간을 조정한 경우에만 `--allow-shared-gpu --max-memory-gib 50`처럼 상한을 명시한다. 시작 전 상한+8GiB의 여유를 확인하고, `--memory-probe-only`로 긴 대화8개 실제 학습 연산을 먼저 검증할 수 있다. 이 시험은 어댑터를 저장하지 않는다. 본 학습은 별도 출력 디렉터리에서 다시 시작하고 전체 프로세스 사용량도 별도 감독한다. CPU 사후 결합과 동일 평가 비교를 마치기 전 제품에 적용하지 않는다(ADR-0079, EXP-0088).

`visual_action_dataset`는 합성 정답 시연의 중복 화면 번호/해시/원래 분할을 검사한다. 입력·선택·첨부는
원문 값을 새로 생성하는 대신 자료 참조와 화면 좌표를 선택하는 도구로 바꾼다(ADR0068).
변환한 동작은 새 브라우저에서 실제 재실행해 저장된 값과 파일 해시, 새 context 재조회까지 통과해야 내보낸다.
모델에는 현재 화면 한 장과 이전 행동만 들어간다. 저장 후 종료 정답은 파생 라벨로 표시한다.

```bash
python -m modeling.question_navigation.visual_action_dataset --source /private/local-forms --out /private/visual-data --prompt-source /private/reviewed-fara/_prompts.py
CUDA_VISIBLE_DEVICES=0 python -m modeling.question_navigation.visual_action_train --data /private/visual-data --model /private/fara-snapshot --out /private/lora-new
python -m modeling.question_navigation.visual_action_pilot --out /private/base-new --prompt-source /private/reviewed-fara/_prompts.py --material-mode --endpoint http://127.0.0.1:8892 --cases grant-000 grant-001 grant-002 grant-003 archive-000 archive-001 archive-002 archive-003 --max-steps 24
python -m modeling.question_navigation.visual_action_report --before /private/base-new --after /private/lora-eval-new --out /private/comparison-new.json
```

GPU 사용 허가와 기존 프로세스 확인 후 실행한다. 첫 샘플의 비전 입력과 정답 토큰 마스크는 `--encode-only`로
CPU 검사할 수 있다. LoRA는 언어부 attention projection에만 적용하고 비전 인코더는 동결한다.
그렇더라도 screenshot pixel_values는 실제 모델 입력이다. train만2epoch 학습하고 매 epoch dev loss로
checkpoint를 선택한다. test 파일은 학습 스크립트가 읽지 않는다. 가중치·출력·공용 환경을 덮어쓰지 않는다.
선택된 어댑터를 별도 모델 폴더에 결합한 뒤 **동일한** 목표/프롬프트/예산으로 다시 평가한다.

`--endpoint`는 같은 호스트의 loopback 서버 또는 별도 승인한 로컬 포워딩용이다. 생략하면 CPU 실행기와
GPU 서버 사이 전달 큐를 열며 `bridge.json`에 주소를 기록한다. 현재 Jupyter 연결 시험은 인증된 브라우저의
메모리 연결을 통해 전달했고 쿠키/토큰을 파일로 내보내지 않았다. 이 실험용 큐를 공개 서비스에 노출하지 않는다.
모델별 pure inference 지연과 큐 전달/도구 대기는 구별한다. 요청 실패 응답도 지연 통계에 포함한다.

같은 렌더러의 가족별 분할에는 공통 화면이 남는다. 합성 시험에서 성공해도 실제 플랫폼 일반화는 미검증이다.
집계기는 제품 자동 승격을 허용하지 않는다. 제품 연결에는 사용자 소유권/승인 버전/현재 양식 바인딩,
실제 문항 근거, 최종 제출 차단을 기존 계약으로 별도 검증해야 한다. 이 모듈은 제품 입력 경로를 교체하지 않는다.

### 공개 합성 기본 조작의 보충

```bash
python -m modeling.question_navigation.miniwob_collection --source /private/reviewed-miniwob-source --out /private/miniwob-new --seeds 20
python -m modeling.question_navigation.miniwob_collection --source /private/reviewed-miniwob-source --out /private/miniwob-next --seed-start 20 --seeds 40
```

소스 commit `33c3b4ddef8c6eb67c57a29663d844b1eda7e614`의 MIT 라이선스와 파일별 해시 manifest를 요구한다.
검토한 HTML/core/common 파일만 로컬에서 실행하고 외부 요청을 차단한다. 모델 입력에 내부 정답 변수는
포함하지 않는다. 실제 브라우저의 화면 지시문을 읽어 행동한 뒤 본래 완료 플래그/원점수1을 확인한다.
모델 학습 계약 변환 전 격리 자료이며, 공식 벤치마크 점수·실제 지원·영구 저장 검증과 별도로 집계한다.
후속 묶음은 `--seed-start`로 기존 seed와 분리한다. 과제별 train/dev/test 배정은 그대로 유지한다.
서로 다른 seed라도 목표·화면·정답이 같을 수 있으므로 후속 학습 전 내용 중복 검사는 별도로 수행한다.

### CPU 무인 수집·재실행·포장

```bash
python -m modeling.question_navigation.autonomous_prepare --out /private/cycle-new --prompt-source /private/reviewed-fara/_prompts.py --variants 4 --layout-seed 2716
```

한 번 실행하면 합성 양식 수집, 화면/행동 무결성 검사, 변환 행동의 실제 재실행, 입력·첨부·저장·재조회
대조, train/dev 전송 ZIP 생성을 순서대로 수행한다. GPU나 외부 계정에 접근하지 않는다.
`cycle.json`에 단계·실패·원본 해시를 남기고 실패 자료를 자동 통과시키거나 기존 폴더를 덮어쓰지 않는다.
시험 JSONL/화면은 로컬에 보존하고 학습 전송 ZIP에서는 제외한다. ZIP에 남는 report의 test 해시는 계보 확인용이다.
배치 seed를 바꾼 자료는 같은 사례의 시각 증강이며 독립 사이트 수가 늘어난 것으로 집계하지 않는다.
포장 완료는 데이터 준비 상태이며 학습/제품 배포 완료가 아니다. GPU 학습에는 별도 사용 가능 확인이 필요하다.

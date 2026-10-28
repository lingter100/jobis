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
현대자동차 Google 로그인 후 연결과 범용 제품 연결은 미검증이다. Trace 저장·재조회는 합성 양식에서 검증했다.

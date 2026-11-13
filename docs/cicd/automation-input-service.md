# 기존 개발 서비스에서 지원서 자동 입력 사용하기

이 문서는 **현재 develop의 웹·PC 앱과 기존 개발 DB `jobis_dev`**를 연결하는 안내다. 별도 DB나 시험용 화면을 만들지 않는다. 추가 모델 학습도 하지 않는다.

**2026-11-06 연결 확인:** Jenkins develop #134가 `9fa2d03d`를 배포했다. 기존 개발 DB, 실제 개발 계정, 공개 다운로드 앱 `0.1.0-preview.261`, 기존 GPU 모델 두 개의 연결을 확인했다. 앱을 종료했다가 다시 열어도 계정과 PC 연결이 유지됐다. **이 연결 확인은 실제 지원서의 모든 항목 입력·저장 완료를 뜻하지 않는다.** 범위별 결과는 [EXP-0132](../records/experiments/0132-packaged-repeat-material-flow.md) §9.22와 [배포 검증 기록](verification.md)에 있다.

**일반 문항 경로 추가 확인:** Jenkins #138/develop `ecf06f12`, 공개 앱 `0.1.0-preview.264`에서 LG 외 공고의 웹 요청→PC→기존 모델→중앙 부분 관찰 저장→새 앱 연결 재조회를 확인했다. 같은 작업의 로컬 화면 캡처도 동작했다. 시험한 나인하이어 공고의 문항 수는0이므로 전체 문항 확인 성공으로 보지 않는다. 상태 GET의 잠금 충돌도 후속 보완 대상이다. 연결 성공·실사이트 한계·수정 결과는 [EXP-0160](../records/experiments/0160-generic-question-model-preview.md)과 [TS-0079](../records/troubleshooting/0079-generic-question-schema-dom.md)에 구분해 기록한다.

## 사용자가 시작하는 순서

문항 조회는 공고 상세의 **자소서 문항 보기** 또는 자소서 편집기의 **실제 지원 문항 확인**에서 시작한다.
먼저 본인 공고·직무에 저장한 문항을 표시하고, 새 확인이 필요할 때 PC에 작업을 보낸다. LG 공식 조회와
그 외 사이트의 범용 모델 조회는 같은 화면·중앙 저장을 사용한다. 새 앱의 `generic-question.v1`과
`local-work-preview.v1` 식별자를 확인한다. 일반 웹에서는 진행 상태를, 작업 중인 PC 앱에서는
**현재 작업 화면 보기**로 화면도 확인할 수 있다. 창 전환·마우스·키보드 점유는 없고 로그인 화면은 제외한다.
관찰한 단계의 문항만 표시하며, 로그인·동의·지원서 작성이 필요한 미확인 단계는 완료로 표시하지 않는다.

이력 관리에 저장한 학력·경력·자격·어학과 사진·증빙은 중앙 자료를 계속 재사용한다. 지원할 때마다 다시 등록하지 않는다. 이번 지원에 쓸 항목만 선택한다. 다른 시험 DB의 목업이나 다른 회원의 자료를 현재 계정으로 자동 복사하지 않는다. 자기소개서는 기존 자소서 관리에서 저장한 답변을 가져오며, 입력 중 내용을 새로 만들거나 줄이지 않는다.

1. 기존 Jobis 계정으로 로그인하고 **이력 관리(`/career-profile`)**에서 저장된 학력·경력·자격·어학·활동 등을 확인한다. 같은 이름의 항목도 학교·회사·날짜가 어느 이력에 속하는지 구분한다. 사진과 증빙은 실제 용도에 맞게 등록한다. 어학 성적표는 명시적인 어학 증빙 용도를 사용하며, 용도가 불명확한 `OTHER` 파일을 임의로 바꾸어 선택하지 않는다.
2. 기존 **자동 지원(`/auto-apply`)**에서 공고와 직무를 고른다. 이번 지원에 사용할 이력 항목, 저장된 자기소개서 답변, 사진·첨부만 선택하고 미리보기 원문을 확인한다. 해당 지원과 무관한 답변이나 파일은 선택하지 않는다.
3. 최신 Jobis PC 앱을 실행해 같은 계정을 연결한다. 화면의 PC 목록에서 본인 기기가 **연결됨**으로 표시되고 자동 입력 지원이 확인될 때까지 기다린다. 웹에 로그인한 것과 채용 사이트에 로그인한 것은 별개다.
4. 회사·직무·PC·자료 범위를 확인하고 **「이 자료로 PC 자동 입력 승인」**을 누른다. 학력·경력은 한 이력의 학교·전공·날짜를 묶어 다룬다. 사이트의 학위·순서 지시를 우선하고, 확인된 일반 반복 양식에 지시가 없으면 이번에 승인한 저장 이력의 표시순서를 사용한다. 원본이 모호하면 멈춘다.
5. 채용 사이트 로그인이 필요하면 **PC 앱이 따로 연 창**에서 직접 로그인한다. 다른 브라우저 창의 로그인은 자동으로 연결되지 않는다. 새 동의나 추가 인증이 필요할 때도 화면 안내를 따른다.
6. PC가 진행하는 동안 상태를 확인한다. 승인·기기 수신·화면 입력·첨부 전송·임시저장·새 연결 재조회는 서로 다른 단계다. **승인 성공이나 입력 확인만으로 저장 완료라고 판단하지 않는다.** 최종 제출은 자동 실행하지 않는다.

처음에는 양식을 읽어 확인하는 기존 경로도 사용할 수 있다. 자료 선택이나 미리보기만으로 입력을 시작하지 않는다. 기존 지원서에 값이 있으면 원문과 대조하며, 다른 값과 충돌할 때 덮어쓰지 않는다.

문항 화면은 공고·직무에 저장된 내용을 먼저 표시한다. PC 문항 요청은 최근 같은 범위를 DB에서 재사용하고 새 확인이 필요할 때만 수집한다. 로그인 후 문항은 본인 기록에만 보관하며, PC 앱의 보호된 로그인 세션을 사용한다. 문항 원문은 5분 뒤에도 남지만 최신 확인이 필요하다고 구분한다. 범용 모델이 찾은 부분 문항은 확인할 후보이며, 빈 결과는 '지원서에 문항이 없다'는 확정이 아니다. 공개 양식과 로그인 문항의 현재 연결 범위는 [ADR-0144](../adr/0144-question-cache-and-local-login.md)와 [ADR-0145](../adr/0145-generic-question-model-and-local-preview.md)를 참고한다. 일반 모델이 있다는 이유만으로 모든 사이트에서 이 흐름이 검증됐다고 판단하지 않는다.

2026-11-06 인증 사전 점검에서 개발 API의 메일 관련 설정 두 개가 미지정이었다. 코드 기본값은 `SIGNUP_EMAIL_VERIFICATION_REQUIRED=true`, `EMAIL_VERIFICATION_ENABLED=false`이므로 정상 신규 가입에 필요한 메일 인증을 현재 설정으로 완료할 수 없다. 이번 연결 검증에서는 이 정책이나 SMTP를 바꾸지 않고, 사용자가 기존 개발 계정으로 직접 로그인한 뒤 진행한다. 다른 환경의 시험 계정이 개발 DB에도 있다고 가정하거나 비밀번호를 추측해 재시도하지 않는다. 가입·메일 발송을 실제 호출한 결과가 아니라 설정과 코드로 확인한 제약이다.

## 중단되었을 때

| 화면 또는 상황 | 다음 행동 |
| --- | --- |
| PC 연결 대기·업데이트 필요 | 최신 앱과 같은 계정의 PC 연결부터 확인한다. 새 작업을 반복 생성하지 않는다. |
| 로그인 필요·만료 | 앱이 연 로그인 창에서 처리한 뒤 기존 입력·저장 상태를 먼저 확인한다. |
| 자료 불확실·기존 값 충돌·선택 미완료 | 해당 항목을 확인한다. 모델이 골랐다는 이유로 다른 자료를 강제로 넣지 않는다. |
| 모델 연결 또는 토큰 한도 오류 | 운영자가 모델/relay 상태를 확인할 때까지 멈춘다. 원문을 잘라 넣거나 완료한 입력을 다시 시작하지 않는다. |
| 입력·파일 전송 후 응답 유실, 저장 여부 불확실 | **입력·업로드·저장을 반복하지 않는다.** 원래 기록을 유지하고 제공되는 읽기 재조회로 확인한다. |
| 보관된 화면에서 이어가기 가능 | 같은 화면·승인 범위·확인된 현재 값이 유지된 경우에만 제품의 재개 기능을 사용한다. 앱 종료·만료·미확정 동작 때문에 재개가 거절되면 강제로 새 권한을 만들지 않는다. |

파일명 표시 확인과 파일 원본 바이트 일치는 다르다. 화면 표시만 확인된 첨부는 부분 확인이며, 전체 지원서 완료로 올리지 않는다. 이전 전송 복구가 지원되는 양식도 새 승인과 원래 전송 증거가 필요하다. 복구한 항목은 새 입력·새 업로드와 구분한다.

## 서비스가 연결되는 구조

```text
기존 웹 / 웹 포함 PC 앱
  → 기존 develop 중앙 API → 기존 jobis_dev · 비공개 첨부 저장소
  → develop AI → AI 내부 loopback 8893/8894 → 인증된 메모리 큐
                                                ↑
                               GPU 작업자가 HTTPS로 작업 수신
                                                ↓
                             기존 두 4B 모델의 tokenize / 추론
```

채용 사이트의 로그인과 실제 입력·임시저장은 사용자 PC가 맡는다. 모델 응답은 실행 허가가 아니며, 중앙 승인 범위·단발 요청 허가·원문/파일 대조를 계속 적용한다. 채용 사이트 쿠키와 자료 암호키를 GPU relay 인증에 재사용하지 않는다.

GPU에서 개발 HTTPS로 직접 연결할 수 없는 현재 환경은 전용 SSH의 **GPU loopback 30443 → 개발 서버 loopback 28443** 전달을 사용한다. 작업자의 원래 HTTPS 주소·Host·SNI·인증서 검증은 유지한다. 전용 계정은 그 목적지의 local forwarding만 허용하며 쉘·PTY·원격 forwarding·X11·agent 전달을 허용하지 않는다. GPU 모델 포트를 인터넷에 공개하거나 TLS 검증을 끄지 않는다. 근거는 [ADR-0143](../adr/0143-authenticated-gpu-outbound-relay.md)을 따른다.

## 운영자가 보존할 것과 설정할 것

대상은 기존 develop뿐이다. 기존 Flyway **V1–28과 checksum을 보존하고 V29–47을 추가**한다. 적용된 migration을 수정·재번호화하거나 `repair`로 맞추지 않는다. 통합 시 미배포 214 migration을 재배치한 경위는 [ADR-0142](../adr/0142-service-integration-migration-history.md)를 확인한다.

현재 DB 연결·회원·자료·기기 기록과 `CAREER_STORAGE_ENCRYPTION_KEY`, 내부 인증용 `FORM_OBSERVATION_TOKEN`을 보존한다. 기존 배포 절차는 API 쓰기를 잠시 멈추고 `/var/lib/jobis/dev/backups`에 SQL과 암호화 첨부의 쌍 백업을 만든 뒤 교체한다. DB와 파일을 따로 복원하지 않는다. 자세한 내용은 [이력 첨부 저장·복구](career-attachments-storage.md)에 있다.

비밀값은 Git·명령 예시·로그에 넣지 않는다. `/etc/jobis/dev.env`와 `/etc/jobis/dev-ai.env`의 소유권·권한을 보존하고, 아래 이름의 설정만 검토한다.

| 위치 | 필요한 설정 |
| --- | --- |
| 중앙 API | `FORM_WORKSPACE_ENABLED`, `FORM_CHECK_ENABLED`, `WEB_ACTION_PROGRAM_ENABLED` 활성화. `FORM_WORKSPACE_AI_URL`은 기존 AI 컨테이너 연결을 사용한다. |
| API와 AI 내부 인증 | 양쪽 `FORM_OBSERVATION_TOKEN`이 설정되어 있고 같은지 **값을 출력하지 않고** 확인한다. |
| AI 파일 자료 모델 | `MATERIAL_MATCH_ENABLED=true`, `MATERIAL_MATCH_POLICY=order_consensus`; `MATERIAL_MATCH_ENDPOINT=http://127.0.0.1:8894/v1`, `MATERIAL_MATCH_MODEL=jobis-dom4b`, `MATERIAL_MATCH_MODEL_REF=C1-mixed-v3b-3c59739f36be8ea9`. |
| AI 행동 모델 | `WEB_ACTION_ENABLED=true`; `WEB_ACTION_MODEL_ENDPOINT=http://127.0.0.1:8893/v1`, `WEB_ACTION_MODEL=jobis-dom4b`, `WEB_ACTION_MODEL_REF=C1-complex-v4-e1-35c03a06948fd218`. |
| AI 텍스트 자료 모델 | `TEXT_MATERIAL_MATCH_ENDPOINT=http://127.0.0.1:8893/v1`, `TEXT_MATERIAL_MATCH_MODEL=jobis-dom4b`, `TEXT_MATERIAL_MATCH_MODEL_REF=C1-complex-v4-e1-35c03a06948fd218`, `TEXT_MATERIAL_MATCH_PRESENTATION=generated-leaf.v1`. |
| AI 입력 형식 | `WEB_ACTION_MODEL_FORMAT=v4`, `WEB_ACTION_FORMAT_MANIFEST`, `WEB_ACTION_FORMAT_MANIFEST_SHA256`. 정확한 모델 ref·형식 코드·CPU 바이트 parity가 일치해야 한다. |
| AI relay | `AUTOMATION_MODEL_RELAY_ENABLED=true`, 새 전용 `AUTOMATION_MODEL_RELAY_TOKEN`, `WEB_CONCURRENCY=1`. 여러 AI worker로 임의 증설하지 않는다. |
| GPU 작업자 | `AUTOMATION_MODEL_RELAY_ORIGIN`은 기존 개발 HTTPS, 같은 새 전용 `AUTOMATION_MODEL_RELAY_TOKEN`. 현재 SSH 경로에서는 `AUTOMATION_MODEL_RELAY_CONNECT_PORT=30443`을 **GPU 작업자에만** 준다. |

두 모델은 같은 별칭을 사용해도 역할과 `model_ref`가 다르다. 행동·텍스트·파일 모델을 응답 내용이나 특정 사례에 따라 바꿔 연결하지 않는다.

개발 AI 컨테이너의 메모리·메모리와 swap 합계 상한은 `compose.dev.yml`에서 각각 **4GiB**로 둔다. 기존 2GiB에서는 공개 공고·검색 자료를 준비하는 실행 중 OOM 종료(137)와 반복 재시작을 확인했다. 재시작 없이 한도를 늘린 뒤 실제 사용량이 2GiB를 넘었고 같은 배포 앱의 공고 조회가 회복됐다. GPU의 두 모델 VRAM 예산 30GiB와는 다른, EC2의 시스템 메모리다. 운영 컨테이너의 기존 설정은 변경하지 않았다. 자세한 실패 가설·측정은 TS-0078에 있다.

호스트 `/etc/jobis/model-format`을 AI 컨테이너의 `/app/model-format`에 읽기 전용으로 연결한다. manifest는 `/app/model-format/214/source-group-product-v1/binding.json`, 같은 디렉터리의 `parity.json`을 참조한다. 현재 승인된 binding SHA256은 `82d3402f2df7e180450d968d26ee0f52f08f1813f08646d813076c276230c243`이다. 파일·모델·코드가 바뀌면 기존 증거로 통과시키지 않는다.

## GPU 두 모델과 작업자 실행

배정 GPU의 소유자가 기존 두 4B 가중치를 사용한다. 감독기 [automation_model_supervisor.py](../../services/ai/scripts/automation_model_supervisor.py)의 비공개 설정에는 모델별 `cmd`, `identity`, 전체 `files` SHA를 기록한다. 가중치나 비밀 설정을 저장소에 추가하지 않는다.

먼저 CPU 검사만 수행한다. `MODEL_CONFIG`는 검토한 설정 파일, `VERIFY_STATE`는 새 증거 디렉터리의 절대 경로다.

```bash
python services/ai/scripts/automation_model_supervisor.py "$MODEL_CONFIG" \
  --state-dir "$VERIFY_STATE" --verify-only
```

이 명령은 파일·해시 검증만 하며 GPU·모델·HTTP를 실행하지 않는다. 운영자의 기동 승인 후 **다른 새 디렉터리**를 `MODEL_STATE`로 지정한다.

```bash
python services/ai/scripts/automation_model_supervisor.py "$MODEL_CONFIG" \
  --state-dir "$MODEL_STATE" --run
```

감독기는 Device 0의 여유 31GiB 이상을 확인하고 old(8894) → new(8893) 순서로 시작한다. 두 프로세스 그룹의 합계는 **30GiB 이하**, 모델 길이는 8192, 각 GPU utilization은 0.10이다. 기존 PID를 인수하거나 다른 사용자의 프로세스를 종료하지 않는다. 준비되면 `ready.json`에 기록하지만 이는 모델 서버 준비 상태일 뿐 제품 사용·저장 완료 승인이 아니다.

작업자는 [automation_model_relay_worker.py](../../services/ai/scripts/automation_model_relay_worker.py)를 사용한다. 보호된 환경 설정 주입 후 다음 순서로 확인한다.

```bash
python services/ai/scripts/automation_model_relay_worker.py \
  --model-state-dir "$MODEL_STATE" --check-config
# 설정·모델 준비·SSH 연결 확인 후, 운영자 승인으로 실행
python services/ai/scripts/automation_model_relay_worker.py \
  --model-state-dir "$MODEL_STATE"
```

개발 서비스 작업자는 감독기의 실제 `--run` 디렉터리를 `--model-state-dir`로 반드시 지정한다. `--check-config`는 현재 상태·프로세스 신원을 검사하지만 네트워크·모델은 호출하지 않는다. 작업자는 시작·작업 수신·모델 호출 직전에 manifest SHA와 감독기/모델의 PID·시작 시각·프로세스 그룹을 대조한다. 준비 상태 해제·감독기 종료·PID 재사용을 감지하면 모델 호출 없이 종료하고, 다른 감독기를 자동 채택하지 않는다. 이미 실행된 두 모델을 사용할 뿐 모델 서버나 학습을 시작하지 않는다. API 경로는 `/api/v1/automation-model-relay/{next,result,health}`이고 전용 토큰이 필요하다.

정상 종료는 모델 감독기에 SIGTERM/SIGINT를 보내거나 다음 파일을 만든다.

```bash
touch "$MODEL_STATE/stop.request"
```

감독기는 자신이 시작한 모델 그룹만 정리한다. 모델 종료·연속 health 실패·메모리 초과 때도 준비 상태를 내리고 종료하며, 자동 재시작하지 않는다. 작업자는 감독기 상태에 결합되어 중단하지만 **SSH 터널까지 감독기가 종료하는 것은 아니다.** 운영자가 각각의 소유 프로세스를 기록하고 작업자 → 모델 → 전용 터널 순서로 종료한다. 세 프로세스가 자동으로 함께 복구된다고 가정하지 않는다.

## 자동 재시작 (ADR-0160)

감독기와 작업자는 스스로 재시작하지 않는다. 사람이 없어도 다시 올라오게 하려면 상주 실행기 [automation_model_keepalive.py](../../services/ai/scripts/automation_model_keepalive.py)로 둘을 띄운다. 실행기는 감독기·작업자·SSH 전달을 자식으로 시작하고, 끝나면 정리한 뒤 **새 실행 디렉터리**로 다시 시작한다. 감독기와 작업자의 검사는 그대로 거친다.

비공개 설정 파일(저장소에 넣지 않는다)에는 파이썬 경로, 감독기 설정 경로, 기준 디렉터리, 선택적인 SSH 전달 argv를 적는다. 형식은 스크립트 머리말을 따른다.

```bash
# 설정만 검사 (아무것도 시작하지 않음)
python services/ai/scripts/automation_model_keepalive.py "$KEEPALIVE_CONFIG" --check-config
# 작업자 환경 변수(토큰·주소·전달 포트)를 주입한 셸에서 상주 실행
nohup setsid python services/ai/scripts/automation_model_keepalive.py "$KEEPALIVE_CONFIG" >/dev/null 2>&1 &
# 멈추기. 다시 시작하려면 이 파일을 지운다
touch "$KEEPALIVE_BASE/stop.request"
```

- 수동으로 띄운 감독기·작업자가 이미 있으면 먼저 정상 종료한 뒤 실행기를 시작한다. 포트 8893·8894가 점유돼 있으면 감독기가 뜨지 못하고 실행기는 기다리기만 한다. 실행기는 직접 띄우지 않은 프로세스를 끝내지 않는다.
- GPU 여유가 31GiB 미만이면 5분 간격으로 다시 확인한다. 다른 사용자의 프로세스를 밀어내지 않는다.
- 진행 기록은 기준 디렉터리의 `keepalive.jsonl`(시각·사건·사유 코드), 각 실행의 증거는 `run-<시각>-<번호>/` 아래에 남는다. 실행 디렉터리는 자동으로 지우지 않으므로 운영자가 오래된 것을 정리한다.
- 실행기 자체가 죽거나 서버가 재부팅되면 다시 띄워야 한다. 상시 실행 등록(cron `@reboot` 등) 가능 여부는 GPU 환경에서 확인한 뒤 정한다.
- 추천(`nl_query_worker.py`)·공고 분석(`daily_analysis_worker.py`) 작업자도 설정의 `services`에 넣으면 함께 지킨다. 각 항목은 이름, 절대 경로로 시작하는 argv, 작업 디렉터리, 비밀이 아닌 환경 변수다. `gpu_workers.sh`가 주던 값(`CUDA_VISIBLE_DEVICES`, `CUDA_DEVICE_ORDER`, `HF_HUB_OFFLINE`, `HF_HOME`, `~/.jobis-workers/env`의 포트 등)을 같은 값으로 적고, 파이썬은 `envs/vllm`의 것을 쓴다. 옮기기 전에 `bash gpu_workers.sh stop`으로 기존 작업자를 내린다. 둘을 함께 쓰면 작업자가 두 벌 돈다.
- 자동 입력 모델 없이 작업자만 지키려면 `modelConfig`를 뺀다.
- 2026-11-12 기준 GPU 서버 적용 전이다. 적용한 뒤 `keepalive.jsonl`의 `worker_started`와 아래 3번의 왕복 확인으로 동작을 확인한다.

## 배포 후 정상 여부 확인

1. Jenkins 개발 배포 결과와 서비스 SHA, 최신 다운로드 앱의 버전·SHA가 맞는지 확인한다. 설치 파일 포장 성공만으로 서비스 연결을 통과시키지 않는다. [앱 자동 배포](desktop-preview.md)를 따른다.
2. 기존 `jobis_dev`의 V1–28 checksum·자료 보존과 V29–47 적용을 확인한다. API·AI·웹 health가 정상이어도 모델까지 연결됐다고 판단하지 않는다.
3. 감독기 `ready.json`, 두 loopback 모델, SSH 연결과 인증된 relay health를 확인한다. 토큰·본문 대신 상태와 안전한 오류 코드만 기록한다. 운영자가 승인한 한 번의 요청으로 개발 HTTPS → AI → GPU → 응답의 왕복을 따로 확인한다.
4. 기존 웹·앱의 로그인, 이력/답변/파일 조회, 본인 PC 연결, 승인 미리보기를 확인한다. 화면을 확인하는 동안 새 입력 작업을 생성하지 않는다.
5. 사용자가 승인한 실제 작업 하나에서 남은 항목만 진행한다. 입력 확인·파일 전송·임시저장·새 연결 원문 재조회·첨부 검증 수준을 각각 기록한다. 완료한 작업을 시험 편의로 다시 입력하지 않는다.

배포나 모델 연결이 실패하면 진행을 멈추고 해당 구간부터 확인한다. relay 재시작으로 사라진 요청을 복원해 다시 추론하거나, 저장 응답이 불확실한 작업을 새 작업으로 재전송하지 않는다. 원래 작업과 증거를 보존한 뒤 읽기 재조회 또는 제품이 허용하는 명시적 복구 경로를 사용한다. **최종 제출은 이 절차의 범위가 아니다.**

## 실제 지원 페이지 직접 수정

`local-browser-control.v1`이 포함된 Windows 앱의 일반 문항 확인·범용 지원서 입력에서 `직접 수정하기`를 누르면 현재 동작이 끝난 뒤 같은 실제 브라우저 창이 열린다. 새 창에 세션을 복제하지 않으므로 미저장 값·첨부를 유지한다. 사용자가 조작하는 동안 AI는 기다린다. 끝나면 Jobis 앱으로 돌아와 `AI 작업 이어가기`를 누른다. 실제 창에 대한 기능이며 캡처 이미지는 아니다.

이전 모델 판단은 버리고 화면을 다시 읽는다. 기존 AI 확인값·반복 이력이 바뀌면 확인 필요로 보존하며 승인 원문을 임의로 바꾸지 않는다. 문항 확인의 서버 쓰기 제한과 입력 작업의 저장·첨부 검증은 그대로 적용한다. 직접 수정만으로 저장 완료라고 표시하지 않는다. 기존 LG 전용 문항 경로·별도 재조회에는 창 인계가 연결되어 있지 않으므로 지원 불가를 안내한다. 설치본·서비스 연결 검증 수준은 EXP-0161을 따른다.

# 공고 v3 인계 자료와 CPU 검수

- 작성 이력: 김태민 / S15P31B103-129. [ADR-0039](../adr/0039-v3-handoff-preflight.md).
- 목적: 윤홍준의 모델 산출물을 원본 그대로 받아 125번 서비스 어댑터와 연결한다. 이 문서는 요청할 인계 규격이며 팀원이 이미 합의·제공했다는 뜻이 아니다.
- 지금은 기존 자료를 받는다. 이 인계를 위해 새 학습·라벨 생성·GPU 추론을 요청하지 않는다. 원본·코드·확인된 버전을 먼저 받아도 검수를 시작할 수 있다. 누락된 실행 기록은 null/미확인으로 남기고 과거 결과에 맞춰 새로 만들지 않는다.

## 1. 모델 생산 작업에서 인계받을 것

처음에는 같은 모델·같은 실행 설정의 기존 결과 **5~10건**이면 연결 시험에 충분하다. 정상, 문항 없음/부분 확인, 이미지 근거, 실패 또는 출력 잘림이 있다면 각각 포함한다. 발생하지 않은 실패를 실제 실패처럼 만들 필요는 없다. 수천 건 전체나 모델 가중치를 복사할 필요도 없다. 이는 연결 시험 수량이며 정확도 평가용 표본 수가 아니다.

| 받을 자료 | 필요한 내용 | 아직 없을 때 |
| --- | --- | --- |
| 코드와 실행 방법 | GitLab 브랜치/MR·정확한 commit, v3 schema/prompt/postprocess/worker 파일 경로, 실행 인자·환경 재현 방법. 코드 commit에 포함되지 않은 변경 표시 | 서버 파일 경로와 현재 파일을 우선 인계하되 commit 확인 전 실행 출처 미확인 |
| 모델에 실제로 넣은 입력 | 공고/source/선택 직무 ref, snapshot ID, 최종 정규화 텍스트, 이미지/타일 파일과 해시, 관찰 링크·허용 목적, 수집 시각·scope·읽지 못한 범위, normalizer 버전. resize/crop/타일과 원본 대응 | 현재 페이지를 다시 긁어 옛 실행 원문으로 대체하지 않음. 정확한 입력을 못 찾으면 미확인 |
| 수정하지 않은 출력 | JSONL 원본 또는 각 행의 JSON: id/model/prompt_version/sampling/status/error/finish_reason/raw/label, 토큰·시간·통계도 있는 그대로. 실패·잘린 행을 제외하지 않음 | 성공 결과만 골라 전체 성공률로 보고하지 않음 |
| 지정 artifact와 파일 | 모델 ID+immutable revision, 코드 commit, 공통 prompt/템플릿 원문, 생성 JSON Schema, sampling JSON, 실행 환경·전처리 설명. dtype/quantization/context/image 설정·vLLM/모델 라이브러리 버전 | 표시명/폴더명만으로 모델 revision을 추정하지 않음. 확인된 항목만 채움 |
| 독립 실행 기록 receipt | 실행 당시 request_id/run_id/input_sha256/raw_sha256/label_sha256/artifact를 연결한 기록. 요청 전 지정한 입력·모델 버전과 실행 뒤 raw/label을 연결 | 기존 결과에서 소급 작성 금지. receipt=null로 인계하면 needs_review로 보존 |

prompt·스키마는 **생산자 실제 파일**이다. 소비자 Pydantic 요청 스키마를 모델 생성 스키마 대신 보내지 않는다. raw 문자열 안의 공백·줄바꿈·후처리 전 값도 보존한다. 모델의 verified 표시와 사람 검수 여부는 별개다. 사람 검수가 있다면 원문 독립 검수인지 교사 출력을 고친 검수인지 구분해 추가 메모로 전달한다.

기존 JSONL을 행별 JSON 파일로 포장하는 일과 파일 SHA 계산은 우리 쪽에서도 할 수 있다. 포장은 원출력·receipt를 보존하며 의미·누락 값·실행 이력을 만들어 채우는 작업이 아니다. 계정 비밀번호, 쿠키, 토큰, 개인 이력·지원서, 가중치 전체는 인계 묶음에 넣지 않는다.

## 2. 중앙 API 담당과 맞출 것

중앙 API와 아래 소비 계약을 확인한다. 실제 endpoint·DB 변경은 관련 Jira 업무에서 구현·검증하며 고정 담당자를 두지 않는다.

| 확인 항목 | 우리 소비 계층에 필요한 값/동작 |
| --- | --- |
| 식별자 | source/posting/position의 중앙 ID와 수집 ID 대응. snapshot 내 job:0/q:0은 영구 ID가 아님 |
| 요청 원장 | 권한 있는 호출자가 발급한 request_id, 요청 필드, 실행 당시 snapshot/artifact, 현재 원문 ID/해시, 취소·만료 상태 |
| 쓰기 경계 | 저장 직전에 현재 revision·취소 상태를 다시 대조하는 조건부 쓰기. 검수 CLI의 파일 snapshot만으로 DB 최신성을 보장하지 않음 |
| 재전송 | 원자적 idempotency 키 저장·유일성, 동일 재전송 응답, 같은 키의 서로 다른 결과 처리. 현재 배치 내 중복 검사는 영구 중복 억제가 아님 |
| 권한·검수 | producer 호출 인증, 내부 audit 열람 범위·보존 기간, 의미 검수 후 게시 승인. GPU 계정 비밀번호를 서비스 인증으로 사용하지 않음 |
| 실제 양식 | 양식 revision·문항/필드 ID·직무 분기 연결은 124번. 본문 문항 없음으로 초안 준비 완료를 만들지 않음 |

## 3. 파일 묶음 규격

압축 해제된, 검수 도중 수정하지 않는 로컬 폴더를 받는다. CLI는 압축을 풀거나 스크립트·모델을 실행하지 않는다. 하나의 묶음은 하나의 run/artifact다. 다른 모델·설정은 별도 묶음으로 둔다.

```text
handoff/
  manifest.json
  prompt.txt
  schema.json
  sampling.json
  runtime.json
  rows/0/snapshot.json
  rows/0/record.json
  rows/0/receipt.json       # 없으면 manifest에서 null
  images/...              # snapshot에 선언한 이미지가 있으면 필요
requests.json             # 별도 신뢰 경로에서 받은 원장; handoff 밖에 둠
```

manifest 필드:

| 필드 | 값 |
| --- | --- |
| bundle_version | `posting-handoff.v1` |
| bundle_id / run_id | 묶음 ID / 실행 ID |
| data_kind | `real` 또는 `synthetic`. 생산자 선언이며 실자료임을 독립 증명하지 않음 |
| artifact | [125번 Artifact](../../services/ai/app/ai/intake_contract.py): schema_version/prompt_version/model_id와 코드·모델 revision 및 prompt/schema/config 해시. 미확인은 null |
| artifact_files | prompt/schema/sampling/runtime_notes 각각 FileRef 또는 null |
| samples | request_id, snapshot(FileRef), record(FileRef), receipt(FileRef 또는 null), images 배열 |
| images 항목 | image_id와 file(FileRef). snapshot.images의 ID/해시와 일치해야 함 |

FileRef는 `{ "path": "rows/0/record.json", "sha256": "파일 바이트 SHA-256 64자리", "size_bytes": 실제바이트수 }`다. 예시의 설명 문자열은 유효한 해시가 아니므로 그대로 실행하지 않는다. 경로는 폴더 내부 상대 경로, 구분자는 `/`다. 절대 경로·상위 경로·symlink·Windows 장치 경로는 거부한다. 일반 이미지 파일 16MB, JSON/프롬프트 2MB, manifest 1MB, 참조 파일 합계 64MB, 묶음당 최대 100건이다. 더 크면 원본을 잘라 버리지 말고 묶음을 나눈다.

파일 전송 해시는 **바이트 그대로** 계산한다. artifact.prompt_sha256도 UTF-8 prompt 파일 바이트 기준이다. artifact.schema_sha256은 생성 스키마 JSON의 canonical 해시, config_sha256은 sampling JSON 전체의 canonical 해시다. canonical 규칙은 `ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False` 직렬화 UTF-8 SHA-256이다. v1 sampling은 temperature/max_tokens를 필수로 받고, v3 인계에서 확인한 선택 필드 repetition_penalty/top_p/banned_whitespace_tokens도 원형 그대로 검증·해시에 포함한다. 추가 실행 환경은 runtime.json에 근거 범위를 표시한다. 이 도구는 runtime 메모 내용이나 가중치·Git commit의 실행 당시 진실을 검증하지 않는다.

snapshot은 [Snapshot](../../services/ai/app/ai/intake_contract.py), record/receipt는 [모듈 사용법](../../services/ai/app/ai/README.md)을 따른다. JSON의 중복 키·NaN은 허용하지 않는다. JSONL 인계 시 원래 파일도 따로 보존하고 행별 JSON으로 포장한다.

우리 쪽 requests.json은 `{"registry_version":"posting-requests.v1","requests":[IntakeRequest, ...]}` 구조다. 실제 요청 발급 계층에서 얻은 값만 사용한다. 생산자 묶음 안의 요청 파일을 단순 복사해 밖에 두거나 결과와 일치하게 작성하면 신뢰 경계가 생기지 않는다. 파일의 위치 분리는 실수를 막는 장치이며 인증이 아니다. CLI는 원장의 현재 DB 상태를 직접 읽지 않는다.

## 4. 우리 쪽 검수 절차

1. 원본 인계 폴더와 별도 요청 목록을 읽기 전용으로 보관한다. 실행 출처가 없는 기존 결과는 누락을 그대로 표시한다.
2. `services/ai`에서 실행한다. 출력은 Git 밖이나 기존 제외 경로 `services/ai/data/` 아래의 접근 제한된 위치를 사용한다. 폴더는 미리 만들고 매번 새 보고서 이름을 준다.

```powershell
python -m app.ai.handoff_cli --bundle <인계폴더> --requests <별도원장.json> --report <새검수보고서.json>
```

3. 합성 계약 시험에만 `--allow-synthetic`을 붙인다. 기본 실행은 synthetic 묶음을 거부한다. 도구는 정상 검수 0, 검수 필요 2, 파일/규격/실행 오류 1을 반환한다.
4. 보고서에서 candidate/needs_review/failed/cancelled/duplicate/conflict 집계와 미도착 request_id를 확인한다. 파일 무결성이 깨지면 묶음 전체를 처리하지 않는다. 한 묶음 안에서 같은 키·같은 raw/label은 중복, 같은 키·다른 raw/label은 **두 결과 모두** conflict로 처리한다.
5. report의 audit에는 원문/원출력이 있다. 저장 경로의 OS 접근 권한은 호출자가 관리하며 Git·공개 API·일반 로그에 올리지 않는다. 기존 보고서나 입력은 덮어쓰지 않는다. 쓰기 실패 시 부분 보고서는 삭제하지 않으므로 새 이름으로 재실행한다.

검수는 파일 해시·현재 전달받은 요청 목록·v3 형식·근거 위치 확인이다. 이미지 해시는 확인하지만 OCR·의미 정확도·실행 사실·실제 폼 완전성은 판정하지 않는다. `publication_allowed`, `training_allowed`, `persisted_to_service`는 항상 false다. 별도 DB 저장·승인·원자적 재전송 억제는 129번의 남은 실제 연결 범위다.

## 5. 지금 준비된 범위와 남은 조건

- 준비: 인계 파일 검사, 별도 요청 목록과 125번 어댑터 일괄 연결, 중복·상충·미도착 결과 구분, CPU CLI와 합성 파일 회귀.
- 실제 v3 표본 8건 인계·검수 완료 범위는 아래 7장에 기록한다. 아직 필요: 생산자 규격 합의, 중앙 API 인증/원장/저장 계약 및 실제 연결 시험. 없는 과거 실행 기록은 소급 생성하지 않는다.
- 합성 시험 통과를 실제 모델 정확도나 129번 전체 완료로 표시하지 않는다. 팀원 작업 파일·GPU 실행·학습은 이 준비에 포함하지 않는다.

## 6. 실행 원장 없는 기존 자료의 검수 전용 확장

[ADR-0041](../adr/0041-unbound-handoff-review.md)에 따른 소비자 확장이다. 일반 posting-handoff.v1 서비스 요청 규칙은 유지한다. `--unbound`를 명시했을 때만 다음 자료를 읽고, 기본 loader와 `--requests` 경로에서는 거부한다. 두 CLI 옵션은 동시에 사용할 수 없다.

| 필드 | 검수 전용 값·의미 |
| --- | --- |
| bundle_version / binding | posting-handoff.v1 / unbound |
| bundle_id | 보관 묶음 이름. 실행 ID 아님 |
| run_id | 반드시 null |
| sample_id | 기존 행 폴더 같은 보관용 이름. 중앙 공고·요청 ID 아님 |
| request_id / receipt | 모두 반드시 null. receipt.json을 새로 만들지 않음 |
| snapshot.snapshot_id / observed_at | null. 임의 snapshot ID·시간대 추가 금지 |
| snapshot.normalizer_version | 확인 값 또는 null |
| snapshot.scope / completeness | posting / unknown. 전체 지원 양식의 완전성 추정 금지 |
| documents / images | 당시 manifest text와 실제 입력 타일. 문서 ID body는 생산자 근거의 이름, image_id는 원래 타일 경로 |
| hashes / FileRef | 포장한 파일 무결성만 확인. 실행 증거·receipt 해시가 아님 |

`python -m app.ai.handoff_cli --bundle <묶음> --unbound --report <새보고서.json>`으로 실행한다. `unbound_cpu_review` 보고서는 원래 record를 audit에 보존한다. 원장·실행 ID·idempotency 키·서비스 후보를 만들지 않는다. 정상 형식은 needs_review이며 생산자 실패·출력 잘림·손상은 failed가 우선한다. 성공 라벨이 없는 행의 근거 검사는 해당 없음으로 해석한다.

## 7. 2026-10-23 실제 표본 검수

대상은 윤홍준이 전달한 posting-extract-v3-20261023 ZIP의 기존 32B 결과 8건이다. 원문·이미지·인계 폴더·상세 보고서는 Git 밖에 보관한다. 새 GPU 추론·라벨 생성·학습·재수집·생산자 코드 변경은 하지 않았다. 수량은 연결 사례이며 모델 정확도·전체 성공률 평가에 사용하지 않는다.

| 검사 | 결과 |
| --- | --- |
| FILES.sha256 | 85개 파일의 크기·SHA 일치, 누락·목록 밖 파일 0. 문서의 84개/문서 제외 설명과 달리 HANDOFF.md도 실제 목록에 포함 |
| 포장 보존 | 8행 record.jsonl 바이트 전체를 record.json에 그대로 복사. raw·label·manifest text 전부 동일. 입력 타일 10개 보존 |
| 누락 receipt | 정상 형식 6건 needs_review. request_id/run_id/receipt 모두 null |
| 실패 보존 | 6_150, 7_16801의 failed/length/label=null 유지, failed 2건 |
| 텍스트 구간 | 성공 라벨 6행의 57개 근거 모두 text[start:end]==quote. 실패 2행은 label=null이므로 위치 검사 불가 |
| 이미지 | 2_4202의 2개와 3_5018의 1개, 총 3개 근거 미확인 유지. OCR·의미 검증 안 함 |
| 사실 강등 | 4_3622의 requirements 2개, 5_1857의 preferred 2개 모두 known→unknown 보존, stats.downgraded와 일치 |
| 문항 범위 | complete+[] 4건은 본문 문항 없음으로 표시. 문항 있는 2건도 실제 양식·form_revision 미확인, 초안 준비 불가 |
| 코드 대조 | run_teacher.py는 5e89bfb 파일과 바이트 일치, extract_v3.py는 CRLF→LF 대조 시 일치. 프로세스가 로드한 코드의 독립 증거는 아님 |

5_1857에는 원문 구간은 맞지만 같은 인용이 여러 위치에 나오는 근거가 있다. 이를 ambiguous로 유지하며 근거 위치 일치를 사실의 의미 정확도로 승격하지 않는다. runtime의 dtype·quantization 등은 별도 실행 로그에서 확인한 설정임을 표시했다. 실제 선택 구조화 출력 엔진·가중치 해시·금지 토큰 ID 목록은 미확인으로 유지한다. sec_per_item은 배치 평균이며 단건 속도로 보고하지 않는다.

소비자는 이미 v3 기준이다. v2를 새로 변환하지 않고 다음 실제 인계 차이만 처리했다.

| 기존 소비 경로 | 실제 v3 자료 | 처리 |
| --- | --- | --- |
| sampling 두 필드만 허용 | repetition_penalty, banned_whitespace_tokens 추가 | 확인된 선택 필드 타입·범위 검사, 원형·전체 canonical 해시 보존 |
| 실행/요청 ID와 시간대 필수 | 실행 원장·중앙 ID 없음, 시각은 timezone 없는 문자열 | 검수 전용 unbound 확장, 서비스 경로 필수 조건 유지 |
| 모델 raw와 후처리 근거가 다름 | raw: source/quote; label: kind/document_id/start/end/verified | 기존 v3 형식·후처리 규칙 유지, Unicode 구간 별도 검사 |

### 담당자 확인 요청

| 담당·파일/계약 | 필요한 이유 | 입력·출력 예시 또는 확인 사항 |
| --- | --- | --- |
| 윤홍준: HANDOFF.md 3장 | 파일 목록 설명 정정 | 보충 인계로 해소: 85개·HANDOFF.md 포함. 원본은 수정하지 않고 정정 근거만 별도 보존 |
| 윤홍준: posting_meta.json의 fetched_at/captured_at | 당시 시각을 임의 시간대로 해석하지 않기 | 캡처 3건은 +09:00의 생산자 측정 근거 수신. fetched_at은 미확인. 아래 8장에 증거 범위와 observed_at=null 유지 이유 구분 |
| 윤홍준: 향후 실행기 인계 계약 | 과거 기록 생성 없이 새 실행부터 추적 가능하게 하기 | 실행 기록 개선 제안 수신. 적용·합의 전이며 이번 8건 receipt는 계속 null |
| 윤홍준: 코드·환경 증거 | 다른 실행 로그/재구성을 실제 실행 증거로 오인하지 않기 | 해당 실행/다른 실행/미확인 구분 수신. 소실 로그·금지 토큰 목록·가중치 해시는 미확인 유지, 복구 불가 자료 재요청 안 함 |
| 윤선민: source/posting/position 대응·요청 원장·저장 API | 서비스 연결 및 조건부 쓰기 검증 | 수집 postings.id + source/source_id는 대응 후보. 중앙 posting_id/position_id와 동일하다고 확정하지 않음. jobs 배열 순번은 영구 ID 아님 |

이번 기준 develop에는 docs/records 규칙이 없으며, 인계 문서도 engineering-records 브랜치를 미푸시 상태로 설명한다. 번호 충돌을 피하려고 기존 인계 계약과 Jira에 비원문 검수 요약을 남긴다. 작업 기록 규칙이 통합되면 그 형식에 맞춘다. 129번 전체는 중앙 서비스 연결 검증이 남아 진행 중이다.

## 8. 보충 인계의 증거 범위

2026-10-23 `공고추출v3_인계보충_129.zip`을 별도로 받았다. `ADDENDUM.sha256`의 HANDOFF-addendum.md·tz_check.json 2개 해시가 일치하며, 기존 원본 85개와 포장 manifest가 바뀌지 않았음을 다시 확인했다. 원문·압축 파일·측정 자료는 Git 밖에 보존한다. 아래는 새 실행 승인이나 과거 실행 기록 복구가 아니라 기존 자료의 해석 범위다.

| 항목 | 소비자 대조 결과·한계 | 소비 처리 |
| --- | --- | --- |
| 파일 수 | 원본 FILES.sha256은 HANDOFF.md 포함 85개, 자기 자신 제외. ZIP은 목록까지 86개 파일이라는 정정 수신 | 기존 무결성 검수 결과 유지 |
| 캡처 시각 | 생산자가 기존 캡처 5,385건의 DB 시각과 파일 mtime을 비교해 +9시간을 보고. 보충 표본 8건의 시각은 인계 posting_meta와 일치하며 캡처가 있는 2_4202·3_5018·7_16801의 제공 mtime과 차이는 각각 32,400초 | 이 3건의 captured_at은 생산자 측정에 근거한 +09:00 해석으로 별도 보존. 전체 5,385건을 소비자가 직접 재측정했다고 표시하지 않음 |
| DB 대응 | tz_check의 DB SHA-256 앞 16자리와 기존 build_info의 같은 필드가 일치 | 전체 DB 바이트·전체 해시를 독립 검증한 것으로 표시하지 않음 |
| 다른 시각 | fetched_at·posting 시각·built_at·결과 created_at은 직접 시간대 근거 없음. 기록 함수가 같다는 사실만으로 당시 PC 설정을 확정할 수 없음 | timezone 미확인 유지 |
| 현재 실행의 증거 | 표본 record의 model/prompt_version/sampling/status/raw/label 등은 원본과 대조 가능. 배치 크기·GPU PID·메모리·실행 경로는 생산자의 당시 관찰 보고 | 새로 측정한 단건 속도·GPU 사용량이나 독립 실행 receipt로 승격하지 않음 |
| 다른 실행의 증거 | dtype·quantization·context·backend auto 등은 별도 실행 로그. eval_train 로그 앞부분도 중복 실행의 초기화라는 설명 수신 | 이번 실행의 초기화 증거로 사용하지 않음. 가중치 해시·실제 선택 엔진·금지 토큰 목록·실제 messages는 계속 미확인 |

기록 코드 `40b08d6`의 collector/db.py는 timezone 없는 지역 시각을 쓰고, details.py는 캡처 파일 저장 후 captured_at을 기록한다. 이 코드 경로는 대조했지만 수집 PC의 역사적 원자료를 직접 읽은 것은 아니다. 원문 HTML의 fetched_at과 이미지 captured_at은 별개 관찰 시각이며, 이번 표본에서도 값이 다르다. 이미지 시각 하나로 텍스트까지 포함한 snapshot 전체 관찰 시각을 채우지 않는다.

따라서 [ADR-0041](../adr/0041-unbound-handoff-review.md)의 unbound 계약을 유지한다. snapshot.observed_at/request_id/run_id/receipt는 null, 분류는 needs_review 6건·failed 2건 그대로다. 보충 자료를 이용해 기존 runtime·snapshot·manifest를 덮어쓰지 않는다. 단순 사실 보충으로 기존 결정이 바뀌지 않아 새 ADR은 만들지 않는다.

### 향후 실행 기록 제안과 기존 소비 계약의 차이

보충 문서 3장은 생산자의 개선 **제안**이며 실행기 구현·양쪽 합의 완료가 아니다. [ADR-0039](../adr/0039-v3-handoff-preflight.md)와 현재 [intake_contract](../../services/ai/app/ai/intake_contract.py)의 해시 정의를 변경하지 않는다. 실행별 파일 분리·실패 보존·실제 messages와 엔진 설정 기록 방향은 유용하지만 다음 차이를 맞춘 후 별도 승인된 실행에 적용한다.

| 생산자 제안 | 현재 소비 계약 | 담당자와 맞출 내용 |
| --- | --- | --- |
| input_sha256 = 실제 messages의 canonical 해시 | input_sha256(request)는 source_id/posting_ref/position_ref/snapshot_id/content_sha256/normalizer_version/observed_at/images/visibility 객체의 canonical 해시 | 두 해시는 서로 대입할 수 없음. messages 해시는 별도 이름(예: messages_sha256)으로 실행 artifact에 보존하는 방안을 협의. Receipt에 미합의 필드를 임의 추가하지 않음 |
| nullable request_ref·item_id | Receipt는 request_id/run_id와 Artifact 객체가 필수, 일반 인계도 실제 요청 원장 필요 | 중앙 발급/외부 ID 대응 확정 후 명시 변환. 원장 없는 과거 8건은 unbound 유지. request_ref를 중앙 ID로 자동 간주하지 않음 |
| raw_sha256·label_sha256 | raw는 공백·줄바꿈 그대로 UTF-8 해시, label은 전체 canonical JSON 해시 | 메시지 안 문자열·JSON 파일 전체 바이트의 해시와 구분. label=null인 실패를 성공 receipt로 만들지 않고 실패 행을 보존. 향후 실패 실행 증거의 형식은 별도 합의 |
| 모델 revision·설정 로그·환경 파일 | Artifact는 schema/prompt/model ID, code/model revision, prompt/schema/config 해시를 함께 대조 | run manifest의 파일·값과 기존 Artifact/FileRef의 명시 대응 필요. 같은 설정의 다른 실행 로그로 누락 값을 채우지 않음 |
| 개별 요청 메트릭과 묶음 평균 분리 | 현재 sec_per_item은 생산자 배치 평균으로만 보존 | 새 단건 메트릭이 기록되기 전 p50/p95나 사용자 응답 지연을 계산하지 않음 |

소비 검증을 통과시키려고 위 해시를 결과 인계 시점에 새로 맞추는 것은 실행 증거가 아니다. 합의한 입력·messages·artifact 대응은 **실행 당시** 기록해야 한다. 실제 input_sha256 정의는 위 함수가 단일 기준이고 canonical 직렬화는 3장을 따른다. 현재 129번의 다음 선행 조건은 중앙 ID·요청 원장·인증·저장 계약이며, 해당 합의 전 생산자 코드를 소비자 쪽에서 변경하지 않는다.

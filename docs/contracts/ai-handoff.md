# 공고 v3 인계 자료와 CPU 검수

- 담당: 김태민 / S15P31B103-129. [ADR-0039](../adr/0039-v3-handoff-preflight.md).
- 목적: 윤홍준의 모델 산출물을 원본 그대로 받아 125번 서비스 어댑터와 연결한다. 이 문서는 요청할 인계 규격이며 팀원이 이미 합의·제공했다는 뜻이 아니다.
- 지금은 기존 자료를 받는다. 이 인계를 위해 새 학습·라벨 생성·GPU 추론을 요청하지 않는다. 원본·코드·확인된 버전을 먼저 받아도 검수를 시작할 수 있다. 누락된 실행 기록은 null/미확인으로 남기고 과거 결과에 맞춰 새로 만들지 않는다.

## 1. 윤홍준에게 받을 것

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

윤선민에게는 코드를 대신 수정해 달라고 단정하기보다 아래 소비 계약을 확인한다. 실제 endpoint·DB 변경은 해당 담당자가 반영한다.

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

파일 전송 해시는 **바이트 그대로** 계산한다. artifact.prompt_sha256도 UTF-8 prompt 파일 바이트 기준이다. artifact.schema_sha256은 생성 스키마 JSON의 canonical 해시, config_sha256은 sampling JSON의 canonical 해시다. canonical 규칙은 `ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False` 직렬화 UTF-8 SHA-256이다. v1 sampling은 temperature/max_tokens이며 추가 실행 설정은 runtime.json에 원형 보존하고 인계 때 검토한다. 이 도구는 runtime 메모 내용이나 가중치·Git commit의 진실을 검증하지 않는다.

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
- 아직 필요: 실제 v3 자료와 실행 기록 인계, 생산자 규격 합의, 중앙 API 인증/원장/저장 계약 및 실제 연결 시험.
- 합성 시험 통과를 실제 모델 정확도나 129번 전체 완료로 표시하지 않는다. 팀원 작업 파일·GPU 실행·학습은 이 준비에 포함하지 않는다.

# EXP-0079: 기본 Qwen3 VL 8B의 개발 공고 전체 항목 검증

- **상태:** 완료 (v4 대체 검증 실패)
- **날짜:** 2026-10-30
- **영역:** ai
- **관련:** ADR-0084, EXP-0078, TS-0047, develop MR146 (`ee048324`)

## 1. 목적·질문

develop의 공고 분석·SQL 저장·표 표시 코드를 유지하고 모델을 로컬 기본 Qwen3-VL 8B로 실행해 전체 20개 의미 항목을 검증한다. 별도 시제품의 문단 분류 프롬프트는 사용하지 않는다. 목적·가설·방법은 추론 전에 작성했다.

20개는 공고 공통 7개(제목·회사명·회사유형·접수시작·접수마감·지원주소·지원문항)와 직무별 13개다. 직무별 기존 7개(직무명·경력·고용형태·근무지·인원·자격요건·우대사항)에 급여·근무시간·사회보험·퇴직금·복리후생·담당업무 6개가 추가됐다. 목록의 문장이나 상태·근거 ID를 별도 항목으로 세지 않는다. 화면의 16개 표 칸과 모델의 20개 의미 항목은 다른 집계다.

## 2. 가설

동일 develop 입력·v4 스키마·후처리를 쓰면 기본 8B에서도 SQL과 표 소비가 가능할 것이다. 없는 조건은 미기재/미상으로 남아야 한다. 형식 통과와 실제 정확도·누락을 구분한다.

## 3. 방법

- 비교: 같은 기본 8B의 `extract_v35`와 `extract_v4`. 기존 중앙 팀 결과는 읽기 전용 기준값으로 보존.
- 고정: develop `ee048324a4331939ae685ad014f9d36e6c56af01`, 저장 원문, 기존 `html_to_text`·목록 정보 입력, 프롬프트·스키마·후처리, temperature 0, seed 0, 순차 1건.
- 표본: 생성 전에 고정한 실제 DB 텍스트 2건(A: 일부 조건 미기재, B: 추가 6개 조건 기재), 이미지 1건(C). 이미지에는 모델/OCR을 호출하지 않음.
- 지표: stop·계약 통과, 원문 근거·누락, SQL 왕복 동일성, API/브라우저 분기, 토큰·초/건.
- 저장: 현재 develop이 읽는 팀 공용 MySQL은 변경하지 않음. 기존 개발 MySQL 안에 전용 임시 스키마와 그 스키마에만 권한을 가진 계정을 만들고 TLS 이름 검증을 유지한 터널로 시험. 종료 후 스키마·계정·터널 삭제 확인.
- 원문·원출력·화면 이미지는 Git 제외 `.codex-build/qwen-v4-validation/`에만 보관. 생성 값을 수작업으로 보정하지 않음.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 로컬 | Windows, RTX 4070 Laptop 8GB, RAM 63.5 GiB, Python 3.14 |
| 모델 | Qwen3-VL-8B-Instruct Q4_K_M, 기존 준비 파일 |
| 모델 SHA-256 | `67d1659bfe71b89d50b45a4ad1a9e5b997e5bb16ce5da66a6a6167abd569e9e2` |
| 실행기 | llama.cpp `b11901-5320c87ff`, CUDA 12.4, context 8192, parallel 1 |
| 최종 생성 설정 | temperature 0, seed 0, max_tokens 5600, repeat_penalty 1.0, 공백 전용 탭·개행 토큰 338개 bias -100 |
| 토큰 검증 | GGUF 어휘 151936개에서 팀 실행기와 같은 조건으로 선정, 서버 detokenize와 후보 전체 문자열 일치 |
| 웹·DB | develop 정적 웹 46페이지 빌드, 설치된 Chrome headless, MySQL 8.4 임시 스키마 |
| 차이 | 팀 학습 체크포인트·vLLM 대신 기본 GGUF 양자화 모델·llama.cpp. 컨텍스트/출력 상한도 다르므로 H200 동등성 비교가 아님 |

고정 원문 HTML SHA-256:

| 사례 | SHA-256 |
| --- | --- |
| A | `e65423a9a6152b997266daf18054b9cee47f595fb1beb678f3ffafd1d458b24a` |
| B | `44f88220a8c13c43b5500af178ce68f6ffdaab8022e55b7784168e205d6306bb` |
| C | `1f47d3a90bfbdde45328c2673040f5054367213e162f7e812b2f3743ccfa6124` |

## 5. 실행 절차

실험 디렉터리의 임시 Python 실행기를 사용했다. 접속 설정·원문은 커밋하지 않았으므로 아래 명령은 해당 로컬 산출물과 새 임시 DB 준비가 필요하다. 완료 후 임시 계정은 폐기했다.

```text
python -X utf8 .codex-build/qwen-v4-validation/snapshot.py
python -X utf8 .codex-build/qwen-v4-validation/infer.py extract_v35 extract_v4
python -X utf8 .codex-build/qwen-v4-validation/probe.py
python -X utf8 .codex-build/qwen-v4-validation/whitespace.py
python -X utf8 .codex-build/qwen-v4-validation/infer_faithful.py extract_v35 extract_v4
python -X utf8 .codex-build/qwen-v4-validation/prepare.py
python -X utf8 .codex-build/qwen-v4-validation/publish_check.py
python -X utf8 .codex-build/qwen-v4-validation/browser_check.py
python -X utf8 .codex-build/qwen-v4-validation/cleanup_sql.py
```

실제 `ext.postprocess` → `validate_label` → `collector.analysis.import_file` → `shared_db.publish` → `central_analysis.read` → `FormatService.status`를 호출했다. 추가 raw 감사와 생산자 후처리의 통과 여부를 별도로 기록한다. v3가 원출력 오류를 미상으로 강등한 것은 raw 계약 성공이 아니다.

웹/API는 서비스 코드 수정 없이 별도 로컬 포트에서 실행했다. 검증 사본의 재수집을 막도록 API lifespan을 끄고 실제 FormatService를 등록했다. HTTP 응답을 가짜 결과로 치환하지 않았다. 로그인·지원·로고 수집은 시험 범위 밖이며 인증 API 대체 서버는 띄우지 않았다.

## 6. 결과

### 최종 동일 설정 비교

| 계약·사례 | 후처리 결과 | 시간(초) | 입력/출력 토큰 | 관찰 |
| --- | --- | ---: | --- | --- |
| v3 A | 형식 통과, raw 감사 실패 | 36.999 | 1749 / 1045 | 근거 6개 중 1개 확인, 5개 불일치, 16개 사실 미상 강등 |
| v3 B | 형식 통과 | 68.808 | 1845 / 1753 | 근거 17개 중 11개 확인, 6개 불일치, 6개 사실 미상 강등 |
| v4 A | 실패 | 57.862 | 응답 미수신 | HTTP 500, 실행기 로그 `The model produced output that does not match the expected peg-native format` |
| v4 B | 실패 | 94.403 | 2302 / 2570 | raw 감사 `InvalidOutput: jobs[0].work_hours.evidence_ids`, 실제 후처리 `ValueError: 잘못된 근거 참조` |
| 이미지 C | 추론 제외 | 해당 없음 | 0 | 이미지 1개, 표 0개, `modelCalls=0` |

v4 B는 20개 의미 항목의 구조와 새 6개 항목 값을 출력했지만 근무시간이 존재하지 않는 근거 ID를 참조했다. 계약 통과는 **0/2**다. 값이 있다는 이유로 표 생성 성공으로 세지 않는다. 원문에 있는 연차휴가 등이 복리후생 결과에서 빠졌고, 목록 공고 주소를 지원 주소로 넣는 문제도 관찰했다. 전체 정확도나 팀 학습 모델의 실패율로 일반화하지 않는다.

### 선행 실패 시도

- 최초 nested `response_format.json_schema.schema`, max_tokens 4800, 공백 토큰 제한 없음: v3 A/B 후처리 통과(raw 감사 전), v4 A HTTP 500(185.284초), v4 B 중복/빈 근거(117.335초).
- direct `response_format.schema`로 바꾼 시도: v3/v4 모두 raw 구조 실패. 이 실행기에서 지정 스키마가 강제되지 않았다. 본 비교의 성공률에 섞지 않았다.
- 상수 한 개를 요구하는 probe: nested/json_object.schema/top-level json_schema는 상수 일치, direct json_schema.schema는 다른 구조 생성. nested를 복구하고 공백 토큰 조건을 맞춘 뒤 최종 비교를 실행했다(TS-0047).

### SQL·화면·정리

- 실제 import: ok 0, failed 2. SQL 게시: 공고 3 + 원문 3 + 실패 분석 2 = **8행**, 삭제 0.
- 원문 HTML·raw 왕복 일치, 분석 상태·label 저장/중앙 조회 일치. 실패 두 건의 label은 null 유지.
- 실제 표 API: A/B `error`·표 결과 없음, C `ready`·이미지 1개·표 없음.
- 1440px/390px에서 3건씩 총 6개 화면 확인. 실패 결과로 생성된 표 없음, 이미지 로드 완료, pageerror 0, 가로 넘침 없음. 실패 시 현 develop의 저장 원문 fallback 표시.
- 성공 표본이 없어 16칸 표에 실제 v4 성공 결과가 채워지는 종단 검증은 **통과하지 못함**. 기존 합성 데이터 EXP-0078로 대체하지 않음.
- 임시 DB·계정 삭제, 전용 API·웹·터널 종료. 기존 로컬 모델·시제품·앱 서버 유지. 공용 분석 3건 전후 동일. 서비스 코드·공개 develop 설정·운영 데이터 변경 없음.

원본 산출물: `.codex-build/qwen-v4-validation/`의 `snapshot.json`, `*-response.json`, `*-faithful.jsonl`, `pipeline-*.jsonl`, `verification-summary.json`, `format-results.json`, `browser-results.json`, `cleanup-results.json`. 비밀·원문 제외 요약: 작업 일지의 `logs/qwen8b-verification.json`.

## 7. 해석

로컬 하드웨어에서 추론과 SQL/소비 경계 검증은 가능하다. 하지만 현재 기본 8B의 v4 결과는 두 표본 모두 사용 가능한 결과가 되지 못했다. SQL이나 화면 이전의 출력/근거 계약에서 차단됐고 실패 상태 보존은 정상이다.

## 8. 한계·위협 요인

텍스트 2건과 이미지 분기 1건의 한정 검증이다. 원문 대조는 agent 검수이며 독립 사람 gold가 아니다. 팀 학습된 8B 체크포인트·H200·vLLM, 다중 직무·이미지 OCR·대규모 처리량은 검증하지 않았다. 캐시 상태 미통제와 실패 응답 토큰 누락으로 성능 우열을 결론 내리지 않는다.

## 9. 결론과 다음 행동

**검증 완료, 기본 8B로 즉시 대체할 근거는 확보하지 못함.** 생성 결과를 고치거나 검증기를 완화하지 않았다. 다음 구현에서는 실행기 출력 형식과 모델의 근거 ID 일관성을 보완한 뒤 고정 표본을 다시 실행해야 한다. 공개 develop 모델 연결이나 공용 결과는 교체하지 않는다.

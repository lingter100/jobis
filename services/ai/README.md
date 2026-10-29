# AI·수집 서비스

Python + FastAPI를 사용한다. 실제 추론·학습은 승인 후 미배정 SSAFY 공용 GPU의 오픈소스 모델로 제공한다. GPU 배정 전에는 공개 수집·계약·시험 응답·평가 자료를 준비한다. 상용 API 대체 경로는 구현하지 않는다.

- 수집: 공개 목록 발견·HTML/텍스트 PDF 읽기·정규화·변경 감지. 결과는 내부 API를 통해 저장한다.
- AI: 공고/문항 해석, 개인 자료 추출, 경험 매칭, 초안·첨삭, 경력기술서·양식 매핑을 역할별 규격으로 연결한다.
- 자료: API가 권한을 확인한 선택 자료만 처리한다. 개인 중간 본문은 로그·지속 큐·학습 데이터에 보관하지 않는다. 사용자가 요청한 최종 결과의 개인 DB 저장은 API 책임이다.
- 도구: 텍스트 PDF는 pypdf. 이미지/Vision·정확한 모델·추론 엔진은 할당 자원에서 측정한다. LangGraph·Redis/Celery·벡터 DB는 초기 필수 의존성이 아니다.

2026-10-27부터 개인별 고정 담당 없이 [Jira에서 업무를 선택](../../docs/team-work-allocation.md)한다. [AI·수집 기술 연결 계획](../../docs/ai-collection-work-plan.md)과 [시스템 설계서](../../docs/system-design.md)의 모듈 경계는 유지한다. 공용 `app/main.py`·의존성·잠금 파일도 선택한 업무에 필요하면 수정하고, 진행 중인 작업과 충돌·영향을 확인한다.

- **스택:** Python 3.11+ · FastAPI · Playwright · httpx, 의존성은 `uv` + `pyproject.toml` ([ADR-0008](../../docs/adr/0008-job-posting-collector.md))
- **상태:** 공고 수집기 + 채용달력용 공고 API 동작. 자소서 기능은 미구현.
- **실수집 근거:** [2026-10-22 랠릿 449건 검증](../../docs/collection/2026-10-22-validation.md). 다른 출처·공유 MySQL·GPU 추론의 검증 결과와 구분한다.

## 구성

### 기업 로고 자동 확보

`collector.run`과 `collector.daily`는 목록 수집 후 로고를 확보한다. 데모데이 공고의 `hiringOrganization.logo`와 기업명을 먼저 대조하고, 잡알리오 공고는 연결된 ALIO 기관 공시에서 CI 파일을 보완한다. 해당 정보가 없으면 기업 DB의 공식 홈페이지를 사용한다.
별도 실행은 `uv run python -m collector.company_logos`이다. 새 환경 변수·추가 외부 유료 API는 없다.
초기 확보량을 늘릴 때는 `uv run python -m collector.company_logos --limit 200 --budget 600`처럼 범위를 지정할 수 있다.

고용24 민간연계 공고는 원본 지원 링크를 따라 기업명을 대조한다. 사람인은 동적 기업 영역의 동일 프로필·기업명이 확인된 로고, 잡코리아는 현재 공고의 `CORP_INFO`가 연결한 기업 프로필 로고, 원티드는 현재 공고 ID·기업명이 일치하는 `logo_image`, 캐치는 기업명 일치 JSON-LD를 사용한다. 플랫폼 헤더·배너·추천 기업 이미지는 사용하지 않는다. 사람인 동적 조회는 기존 Playwright 브라우저 설치가 필요하며 공개 화면만 읽고 로그인·지원 동작은 하지 않는다.

서로 다른 채용 사이트에서 같은 기업의 로고 URL을 제공하면 직접 확인한 원본 기업 정보를 중계 사이트의 이전 정보보다 우선한다. 같은 출처 기업 ID가 확인된 경우에만 최신 확인 시각의 로고를 선택하며 식별이 다른 기업의 충돌은 계속 제외한다. 영문 병기는 정규화하고 한국어 지점·계열 표기는 유지한다. 처리 시도가 있었던 배치는 최대 1초 후 다음 누락 기업을 처리하고, 처리할 항목이 없으면 기본 60초 대기를 적용한다. 호스트 요청 간격·접근 제한·실패 재시도 TTL은 유지한다. 로고가 공개되지 않았거나 원본 공고가 삭제된 기업까지 실제 로고 표시를 보장하지 않는다.

고용24 자체 등록(VALIDATION)은 공고 번호·기업명·기업 영역의 이미지 alt를 확인해 `.corp_logo`와 홈페이지를 읽는다. 사람인 연계(CSI)는 공개 화면의 읽기 전용 HTML 요청을 먼저 사용하고, 현재 공고 번호와 기업 프로필을 다시 대조한다. 인증·사용자 쿠키·신청 동작은 사용하지 않는다. 같은 기업·제공처는 한 시간에 최대 두 개의 공고를 확인하며 다른 제공처는 계속 시도한다. 직접 로고와 홈페이지가 모두 실패하면 URL별 재시도 시각을 보존해 두 경로를 무한 반복하지 않는다.

로컬 전체 보완은 공개 기업명 JSON 배열을 준비해 `python -m app.public_preview --upstream https://api.example.com --database data/public-preview.db --logo-companies companies.json`으로 실행할 수 있다. DB 옆 `company_logos/backfill-progress.json`에 실제 파일 연결 수·남은 기업·순회 위치를 기록한다. 같은 입력·수집 버전으로 재시작하면 위치를 이어 간다. `sweepComplete`는 한 번의 순회 종료일 뿐이며, `allResolved`가 참이고 `remainingCount`가 0일 때만 전체 연결 완료다. 전체 보완 중에도 공개 목록·상세 API와 화면 우선 보완은 유지한다.

- 기업명의 법인 표기·공백·대소문자만 정규화한다. 동일 이름의 홈페이지가 여러 곳이거나 같은 홈페이지를 여러 기업이 공유하면 자동 연결하지 않는다. 채용 플랫폼의 로고도 제외한다.
- 공개 HTTPS 주소만 검증한 IP로 연결한다. 홈페이지 탐색은 같은 호스트의 로고 이미지·사이트 아이콘만 후보로 삼는다. 공고가 기업 로고로 직접 명시한 원티드 정적 CDN은 해당 이미지 호스트의 robots 규칙과 공개 이미지 응답을 확인해 사용한다. SVG·배너를 강제로 변환하지 않으며 읽을 수 없는 자료는 제외한다.
- 래스터 이미지는 최대 256px PNG로 재인코딩한다. SVG는 도형·색상을 보존하되 스크립트·이벤트·외부 참조·문서 엔터티를 제거한다. 수집 DB 옆 `company_logos/`에 저장하며 `index.json`에는 기업명·홈페이지·확인 시각·원본 주소·파일 해시가 남는다. 수집 DB와 같은 비공개 데이터 볼륨에서 관리하며 Git에 넣지 않는다.
- 기관 공시·랠릿 실제 기업 로고 근거 보완과 이미지 확보는 각각 최대 20개 기업, 기업 사이에서 60초 예산을 확인한다. 이미지 요청 제한은 8초이며 진행 중인 한 기업 처리나 기존 수집기의 기관 공시 요청은 예산을 넘길 수 있다. 기관 근거 보완의 시도·성공·실패는 `sourceEvidence`로 반환한다. 성공 이미지는 30일, 실패 이미지는 1시간 동안 반복 수집하지 않는다. 기존 성공 파일은 갱신 실패 시 보존한다.
- 공고 API는 저장 로고가 있는 기업에만 `logoUrl`을 추가하고 `/api/v1/company-logos/<sha256>.png` 또는 `.svg`에서 제공한다. 공고 조회·이미지 조회에서는 외부 사이트를 요청하지 않는다. 로고 자료가 갱신되면 목록 캐시도 다시 만든다. SVG 응답에는 sandbox CSP와 nosniff 헤더를 적용한다.
- 웹 목록·상세는 자동 확보 로고 → 기존 정적 로고 → 기업명 첫 글자 순서로 표시한다. 홈페이지 미등록·수집 금지·이미지 미발견 기업은 자동으로 채워지지 않는다.
- `--export-web ../../apps/web`를 지정하면 검증된 저장 로고를 웹의 초기 정적 자산으로 내보낸다. 서버의 새 로고 API가 아직 배포되지 않은 경우에도 확보한 로고를 표시한다. 출처 주소는 `source-company-logos.json`에 남기며 생성 자산은 공고 본문·개인 자료를 포함하지 않는다.

검증 결과와 제한은 [EXP-0039](../../docs/records/experiments/0039-company-logo-collection.md)에 기록한다.

```text
collector/            공고 수집기 (출처별 수집 → SQLite 저장 → 출처 간 중복 묶기)
  run.py              실행 진입점
  db.py               postings / runs / watch_targets 표, 마감일 형식 통일
  net.py              robots.txt(RFC 9309) 준수 + 호스트별 1초 간격
  dedup.py, orgmap.py 같은 회사 + 제목 유사도 + 마감일로 출처 간 같은 공고 묶기
  career.py           신입/경력, 제한경쟁(장애·보훈) 구분
  details.py          공고 원문 수집 (HTTP·API·브라우저, CONTENT_VERSION), 선택 기능으로 화면 캡처
  original.py         브라우저 없이 원문 그대로 가져오기 (고용24 안의 원래 공고 iframe, 잡알리오)
  daily.py            매일 실행: 잠금·시간 제한·보고서·정리·알림
  health.py           매일 실행이 멈췄는지 바깥에서 감시
  cleanup.py          오래된 원문·캡처 정리
  shared_db.py        팀 공유 MySQL로 수집 결과 올리기(publish)·내려받기(pull)
  analysis.py         공고 분석 모델 묶음 결과 넣기·조회 (posting_analysis 표)
  attachments.py      공고 첨부파일(PDF·HWP·HWPX·DOCX)에서 자소서 문항·글자 수 읽기 (잡알리오)
  alert.py            팀 웹훅 알림 (Mattermost·Slack)
  sources/            출처별 수집 (아래 표)
  sources/groups/     그룹사 채용 사이트 플러그인 (규칙: groups/base.py)
app/                  FastAPI 서버
  job_postings.py     수집 DB → 웹 JobPosting 형식 변환 (중복 묶음은 한 건으로 합침)
  main.py             API
tests/                단위 시험
```

## 실행

```bash
cd services/ai
uv sync
uv run playwright install chromium              # 그룹사·고용24 화면 수집용 브라우저 (1회)

uv run python -m collector.daily                # 매일 자동 실행용 (잠금·보고서·정리·알림 포함, 아래 "매일 운영")
uv run python -m collector.run                  # 전체 출처 수집 → 중복 묶기 → 원문 수집 (처음엔 수 시간)
uv run python -m collector.run --skip-details   # 원문 수집 없이 목록만
uv run python -m collector.run groups rallit    # 일부 출처만
uv run python -m collector.dedup                # 중복 묶기만 다시 (run 끝에서 자동 실행)
uv run python -m collector.details --workers 4  # 원문만 따로 (--active-only: 마감 전만, --capture: 화면 캡처도)
uv run python -m collector.details --report     # 캡처 품질 점검 (실패 이유, 짧은 캡처)
uv run python -m collector.attachments          # 마감 전 잡알리오 공고 첨부에서 자소서 문항 읽기 (매일 실행에 포함)
uv run python -m collector.discover_careers     # 회사 홈페이지에서 채용 플랫폼 찾기 (ATS 감시 대상 확장)

uv run uvicorn app.main:app --reload --port 8000
uv run pytest
```

키는 저장소 루트 `.env`에 넣습니다 (`.env.example` 참고). 키가 없는 출처는 건너뛰고 `runs` 표에 실패로 남깁니다.

## 배포 이미지와 준비 상태

저장소 루트에서 `docker build --target test services/ai`로 잠금 파일 기준 테스트를 실행하고, `docker build --target runtime -t jobis-ai services/ai`로 배포 이미지를 만든다. 런타임은 Python 3.12, UID/GID `10001:10001`, 내부 포트 `24482`이며 `AI_PORT`로 변경할 수 있다. 기존 상세 공고 조회에 필요한 Chromium도 이미지에 포함한다.

`/app/data`를 환경마다 별도 영속 볼륨으로 연결한다. `COLLECTOR_DB_PATH=/app/data/jobs.db`를 기준으로 SQLite, `posting_images/`, `image_cache/`, `models/`를 함께 보존한다. 서버 시작 시 없는 기본 표를 만들며, `/health`는 필수 표가 조회되지 않으면 HTTP 503을 반환한다. 정상 응답의 `postings: 0`은 빈 DB를 뜻하며 실제 공고 수집·동기화 성공을 의미하지 않는다. 공고를 내려받는 명령은 아래의 `collector.shared_db pull`이고 자동 수집 운영은 한 곳에서만 수행한다. 전체 배포 절차는 [CI/CD 운영 문서](../../docs/cicd/README.md)를 따른다.

## 팀 공유 데이터 (공유 MySQL)

수집은 한 곳(수집 담당 PC, 이후 EC2)에서만 돌리고, 결과를 팀 공유 MySQL의 `collector_*` 표로 올립니다.
팀원은 수집을 돌리지 않고 내려받기만 하면 같은 공고 데이터로 API·웹을 띄울 수 있습니다. ([ADR-0009](../../docs/adr/0009-collector-shared-mysql.md))

**팀원 (처음 한 번 + 최신으로 맞출 때마다)**

```bash
# 저장소 루트 .env에 COLLECTOR_MYSQL_* 접속 정보를 넣습니다 (값은 팀 채널에서 받기, 커밋 금지)
cd services/ai
uv sync
uv run python -m collector.shared_db pull      # 바뀐 것만 받음. 처음엔 약 25초 (공고 1.2만 건 + 원문)
uv run uvicorn app.main:app --port 8000        # 이후 apps/web에서 npm run dev → http://localhost:3000/calendar
```

**수집 담당**

```bash
uv run python -m collector.shared_db publish   # 바뀐 행만 올림 (매일 실행은 .env에 COLLECTOR_PUBLISH=1이면 자동)
uv run python -m collector.shared_db status    # 공유 DB와 로컬 행 수, 최근 올리기 기록
```

- 처음 내려받을 때는 로컬 수집 표를 비우고 받습니다. 직접 수집해 둔 데이터가 있으면 공유 데이터로 바뀝니다.
- 내려받은 DB에서는 올리지 않고, 올리는(수집) DB에는 내려받지 않습니다. `--reset`은 처음부터 다시 받기입니다.
- 원문 캡처 이미지(`data/posting_images/`)는 공유하지 않습니다. 웹은 원문 HTML을 먼저 보여 줍니다.
- `collector_*` 표는 Spring 수집 API가 생기기 전까지의 임시 공유 영역입니다. 팀 ERD 표(`job_posting*`·`crawl_*`)와는 별개입니다.

## 매일 운영

스케줄러가 **하루 한 번 이상 `collector.daily`**, **매시간 `collector.health`**만 부르면 됩니다.

| 단계 | 하는 일 |
| --- | --- |
| 잠금 | 앞 실행이 돌고 있으면 건너뜀. 4시간 넘게 멈춘 실행은 정리 (`data/daily.lock`) |
| 목록 수집 | 출처별 새 공고 추가, 이미 있는 공고는 마지막 확인일 갱신. 마감일·제목이 바뀌면 `changed_at` 기록 |
| 중복 묶기 | 출처 간 같은 공고 묶기 (1만 건 1초 안쪽) |
| 원문 | 마감 전 공고 중 새 공고, 받은 뒤 바뀐 공고, 받은 지 7일 지난 공고, 옛 규칙(`CONTENT_VERSION`)으로 받은 공고만. 브라우저로 읽는 공고는 페이지당 90초·전체 45분까지(넘으면 다음 실행) |
| 자소서 문항 | 마감 전 잡알리오 공고의 입사지원서·공고문 첨부(PDF·HWP·HWPX·DOCX)에서 문항과 글자 수 제한을 읽음. 묻는 문장, 글자 수가 붙은 주제("지원동기/포부 500자"), 서식 파일의 주제 목록, 세로쓰기 표까지. 공고문 구획 제목·결격사유·면접 평가요소는 제외. 읽은 파일은 다시 받지 않음 |
| 정리 | 마감 후 90일 지난 공고의 원문·캡처 삭제 (`python -m collector.cleanup --dry-run`으로 미리 보기) |
| 공유 DB | `COLLECTOR_PUBLISH=1`이면 바뀐 행을 팀 공유 MySQL로 올림. 실패하면 경고·알림, 다음 실행이 이어서 올림 |
| 화면 품질 | 진행 중 공고·기업 분류율·원문·문항·조기 마감 수를 API 변환 그대로 세어 보고서에 남김. 지난 정상 보고서보다 30% 넘게 줄면 경고 (`python -m collector.quality`) |
| 보고서 | `data/reports/run_날짜_시각.md/.json` (최근 60개만 보관) |
| 경고·알림 | 출처 실패, 지난번엔 받았는데 이번엔 0건, 그룹사 사이트 총계 미달, 원문 오류 5% 초과, 시간 초과(기본 150분) → 보고서 맨 위 + `COLLECTOR_ALERT_WEBHOOK` + 종료 코드 1 |
| 멈춤 감시 | `collector.health`: 마지막 정상 보고서가 26시간보다 오래되면 알림 (6시간에 한 번) |

**자동 실행 등록** (수집을 돌리는 한 곳에서만. 기본 하루 3번 07:10·13:10·19:10 + 매시간 멈춤 감시)

```bash
# Windows 작업 스케줄러 (지금은 수집 담당 PC). 로그: data/logs/daily.log, health.log
powershell -ExecutionPolicy Bypass -File infra/scheduler/register-windows.ps1 -DryRun   # 등록할 내용 보기
powershell -ExecutionPolicy Bypass -File infra/scheduler/register-windows.ps1           # 등록
powershell -ExecutionPolicy Bypass -File infra/scheduler/register-windows.ps1 -Remove   # 해제

# Linux(EC2 배정 후): infra/scheduler/crontab.example 을 crontab -e 에 붙여 넣고 경로를 맞춘다
```

- 꺼져 있던 PC를 켜면 놓친 실행을 한 번 돌리고, 앞 실행이 아직 돌면 새 실행은 건너뛴다(`data/daily.lock`).
- 수집 PC를 EC2로 옮길 때는 `data/jobs.db`를 그대로 옮기고 `.env`의 `COLLECTOR_PUBLISH=1`도 옮긴다. 두 곳에서 동시에 올리지 않는다.

### 새 공고 판단

날마다 같은 공고가 다시 보이고, 같은 공고가 여러 사이트에 올라온다. 아래 순서로 "새 공고"를 정한다.

| 단계 | 기준 | 결과 |
| --- | --- | --- |
| 출처 안 | `(출처, 출처 공고 번호)`가 처음이면 새 행, 이미 있으면 `last_seen`만 갱신 (`db.upsert`) | `first_seen` = 처음 본 시각 |
| 내용 변경 | 마감일·제목이 바뀌면 `changed_at` 기록 → 원문을 다시 받음 | 새 공고로 세지 않음 |
| 출처 사이 | 같은 회사 + 제목 유사도 + 마감일로 같은 공고 묶기 (`dedup`) | 묶음 중 가장 먼저 본 때가 그 공고의 `firstSeenAt`. 다른 사이트에 먼저 올라온 공고는 새 공고가 아님 |
| 회사 채용 묶음 | 같은 회사·같은 날 공고를 한 채용으로 묶음 (`bundle`) | 직무가 더해지면 `lastAddedAt`이 바뀌어 다시 새 공고로 잡힘 |
| 사라짐 | 전체 목록을 받는 출처에서 마감 전에 사라지면 조기 마감 | `조기 마감` 태그 |

- API: 모든 공고에 `firstSeenAt`·`lastAddedAt`, 직무에 `firstSeenAt`. `GET /api/v1/job-postings?newSince=2026-10-21` 은 그날 이후 새 공고만 준다 (NEW 표시·관심 기업 알림용).
- 보고서: `## 오늘 새 공고 N건`에 기업 형태별 수와 대기업·공기업 위주 예시 10건.

## 공고 원문 수집 (다음 수집 때도 그대로 쓰는 구조)

공고 원문은 **화면을 찍지 않고 원래 HTML을 그대로 가져옵니다.** 회사가 올린 공고 이미지는 원본 파일 주소를
그대로 써서 잘리지 않고 원래 해상도로 보입니다(예: 폭 4592px 공고 이미지).

```text
collector.run ──▶ 출처별 목록 ──▶ 중복 묶기 ──▶ details.run(active_only)
                                                 │ 대상: 원문이 없거나 옛 규칙(CONTENT_VERSION)으로 가져온 공고
                       ┌─────────────────────────┼──────────────────────────┐
                 HTTP (original.py)        목록 데이터·상세 API          브라우저 (별도 스레드)
                 고용24 → 안에 실린 사람인·   카카오, 랠릿(지원서 질문)    LG·KT·한화·삼성 등 화면을 JS로 그리는 사이트
                 잡코리아 원래 공고, 잡알리오                              extract_content.js로 본문 영역
                 공고당 0.1~0.3초                                          
                       └─────────────────────────┴──────────────────────────┘
                                                 ▼
                     details.sanitize (허용 태그만, http 이미지는 https로) ──▶ posting_details(html, version)
```

- **원문 규칙 버전** `details.CONTENT_VERSION`: 가져오는 방법을 고쳐 결과가 달라지면 1 올립니다. 다음 `collector.run`이 옛 버전으로 가져온 공고만 다시 가져옵니다. 바뀐 내용은 상수 위 주석에 적습니다.
- **열 때 바로**: 아직 원문이 없는 공고는 API가 열리는 순간 가져옵니다(고용24 등은 1초 안).
- **속도**: 같은 사이트에 1초에 한 번만 요청합니다. 공고가 가장 많은 고용24 때문에 전체 새로 받기는 약 3시간 걸립니다. 매일 수집에서는 새 공고만 받습니다.
- **robots.txt**: 막은 주소는 열지 않습니다. 고용24 안에 실린 원래 공고 주소를 막은 경우(인크루트)에는 고용24 요약을 씁니다.
- **화면 캡처(선택)**: `--capture`로 원문 화면을 JPEG로 찍을 수 있습니다(`CAPTURE_VERSION`, `capture_prep.js`, `--report`). 원문 HTML이 없을 때만 웹이 캡처를 보여 줍니다.

## 출처

| 이름 | 출처 | 방식 | 키 |
| --- | --- | --- | --- |
| `groups` | 삼성·SK·LG·현대차·롯데·한화·CJ·포스코·KT·카카오·네이버·HD현대·신세계·현대백화점·한국은행 등 그룹 채용 사이트, 우아한형제들·토스·LINE(한국 근무)·넷마블·엔씨소프트·당근 회사 채용 사이트 | Playwright로 허용된 페이지를 열고 페이지가 받는 목록 응답만 읽음. 대기업집단이 아닌 회사(`NON_GROUP_COMPANIES`)는 대기업으로 분류하지 않음 | 없음 |
| `alio` | 잡알리오(공공기관) | 공식 API + 번호 빈칸 확인 + 웹 목록 교차 확인 | `DATA_GO_KR_KEY` (없으면 웹 목록만) |
| `work24` | 고용24 웹 (사람인·잡코리아 등 연계 공고). IT 검색어 + 기업형태(대기업·중견·공공·외국계)별 검색. 고용24가 매긴 기업형태를 기업 분류로 씀 | Playwright | 없음 |
| `work24_api` | 고용24 공채속보·공채기업정보 | 공식 API | `WORK24_KEY_RECRUIT` |
| `rallit`, `demoday` | IT·스타트업 채용 플랫폼 | 화면이 쓰는 목록 / 상세 JSON-LD | 없음 |
| `ats`, `careerlink`, `applyin` | 그리팅·마이다스 recruiter·커리어링크·어플라이인 회사별 채용 사이트 (2026-10-21 기준 105곳) | 발견한 회사 사이트를 감시. 회사명은 제목 [회사] 머리말, 없으면 그 주소를 적은 공고들의 회사명 | 없음 (감시 대상은 이미 모은 공고 원문·원본 데이터에 적힌 주소에서 발견) |

수집 원칙 (`sources/groups/base.py`): robots.txt가 막은 주소는 부르지 않습니다. 사이트에 표시된 총계보다 적게 받으면 오류로 남기고, 응답을 못 받으면 0건으로 넘기지 않고 예외를 던집니다.
봇 차단(Cloudflare 등)이 걸린 사이트는 우회하지 않습니다.

## 시맨틱 검색·추천 ([ADR-0013](../../docs/adr/0013-posting-hybrid-semantic-search.md))

- 다국어 문장 임베딩(paraphrase-multilingual-MiniLM, 384차원)을 ONNX로 CPU에서 돌린다. 상용 AI API·GPU 없음
- 직무마다 '회사·직무명·분류'를 벡터로 바꿔 `posting_embeddings`에 둔다. 글이 같으면 다시 계산하지 않는다 (증분, 매일 실행에 포함)
- 검색은 BM25(한글 두 글자 단위)와 벡터 순위를 가중 RRF(1 : 0.5)로 합친다. 추천은 공고 직무 벡터 평균의 kNN
- 벡터 색인이 없는 초기 DB에서는 키워드 검색만 동작하고 유사 공고 추천은 빈 결과다. API 시작·검색만으로 임베딩 모델을 내려받지 않는다. 실제 하이브리드 검색은 아래 색인 명령 실행 후 검증한다.
- `uv run python -m app.semantic --update --eval --query "AI 백엔드 신입"` 으로 색인·평가·검색해 볼 수 있다

| 방법 (진행 중 7,612 직무, 질의 16개) | Precision@10 |
| --- | --- |
| BM25 | 0.881 |
| 벡터 | 0.719 |
| 하이브리드 (채택) | **0.900** |

## API

| 메서드 | 경로 | 내용 |
| --- | --- | --- |
| GET | `/health` | 서버·DB 상태 |
| GET | `/api/v1/job-postings?since=YYYY-MM-DD&until=YYYY-MM-DD` | 채용달력 공고 목록 `{items: JobPosting[], total}`. 기본 since = 60일 전 |
| GET | `/api/v1/job-postings/sources` | 출처별 마지막 수집 결과 (실패·0건 확인용) |
| GET | `/api/v1/job-postings/{id}` | 공고 한 건 (웹 상세 화면용, 지난 공고 포함) |
| GET | `/api/v1/job-postings/search?q=&limit=` | 하이브리드 시맨틱 검색 (진행 중 공고) |
| GET | `/api/v1/job-postings/{id}/similar` | 비슷한 공고 추천 |
| GET | `/api/v1/job-postings/{id}/analysis` | 공고 분석 모델 결과(posting-extract.v3, 직무 공고별). **개발용 미리보기, 검수 전** (아래 "공고 분석 결과") |
| GET | `/api/v1/images/{hash}.jpg` | 원문의 큰 이미지 축소본 (폭 1080px JPEG) |

`JobPosting` 형식은 `apps/web/src/features/job-posting/types.ts`와 같습니다.

- 같은 공고가 여러 출처에 있으면 한 건으로 합칩니다. 대표는 구조화된 정보가 많은 출처(잡알리오 API > 그룹 사이트 > 공채속보 > 회사 채용 사이트 > 플랫폼 > 고용24 웹)이고, `tags`에 확인된 출처를 모두 적습니다.
- 자소설닷컴처럼 **공고 하나 = 회사의 채용 한 건**으로 묶습니다. 같은 회사(그룹사 채용 사이트는 같은 그룹, 예: "SK그룹") 공고 중 시작일 또는 마감일이 같은 것끼리 이어서 한 공고의 `positions`(직무 목록)로 만듭니다. 출처가 달라도 묶고, 직무마다 `applyUrl`·접수기간이 있습니다. 수시 공고만 모이면 "회사 수시채용"으로 가장 최근 직무 날짜에 표시합니다.
- 공고 한 건 조회에는 직무마다 원문 캡처 `imageUrl`, 본문 `content`(정화한 HTML), `contentStatus`, 문항 `questions`가 들어 있습니다. 아직 받지 않은 공고는 앞쪽 직무 2개를 그 자리에서 받습니다.
- **원문 캡처**: 원래 채용 사이트의 공고 영역을 보이는 그대로 찍은 JPEG입니다(`data/posting_images/`, git 제외, 한 장 평균 약 200KB). 우리가 다시 그리지 않아 원문과 똑같이 보입니다. `GET /api/v1/posting-images/{번호}.jpg`
- 목록은 수집 DB가 바뀌지 않으면 계산·직렬화 결과를 재사용하고 gzip으로 보냅니다.
- 마감일이 없으면 수시채용(`isRolling`)으로 보고, 마지막 수집에서 보인 날이 `since` 이후일 때만 내려줍니다.
- 기업 형태: 잡알리오·공공기관 사이트 = 공기업, 그룹사 = 대기업, 공채속보는 고용24 기업 구분, 나머지 = 기타기업.
- 직무 분류: 제목과 출처의 직무 필드를 키워드로 분류합니다(단서가 없으면 경영·사무).
- 출처에 시작일이 없으면(랠릿·LG 등) 처음 수집한 날을 쓰고 `시작일 미표기` 태그를 붙입니다.
- 출처가 주지 않는 값은 지어내지 않습니다. 자소서 문항(`questions`)은 랠릿 사전 질문과 잡알리오 첨부 입사지원서에서 읽은 것만 있고, 없으면 빈 배열입니다. 조회수 등은 0입니다.
- 그룹 채용 사이트·랠릿·회사 채용 사이트(recruiter·그리팅)처럼 매번 전체 목록을 받는 출처에서 마감일 전에 사라진 공고는 마지막으로 보인 날 마감으로 보이고 `조기 마감` 태그를 답니다.
- 마감 시각: 출처 원본 데이터에 마감일과 같은 날의 시각이 있으면 그 시각(예: 17:00), 없으면 그날 23:59:59.
- 고용24 IT 검색어로 받은 공고는 제목에 검색어가 있을 때만 내려줍니다 (검색어는 제목에서만 찾음, 영문은 단어 단위). 기업형태 검색으로 받은 공고는 그대로 둡니다.
- 같은 사이트에 번호만 다르게 다시 올린 같은 공고(이름·접수기간이 같음)는 직무 목록에 한 번만 보입니다.
- 원문의 고용24 화면 장식 이미지(복리후생 아이콘·로고)는 빼고, 이미지는 `loading=lazy`·`decoding=async`로 그립니다. 목록은 한 번 압축해 두고 서버가 뜰 때 미리 계산합니다.
- 그룹 채용 사이트 공고도 계열사(SK하이닉스, SK텔레콤 …)별로 묶습니다. 회사명은 법인 표기(주식회사·(주))·영문 괄호·지점 표기를 뺀 이름입니다.

## 공고 분석 결과 (개발용 미리보기)

다른 기능(자소서 문항·요건, 경험 매칭, 자동 지원 매핑, 공고 화면)이 공고 분석 결과를 입력으로 개발할 수 있게, GPU 서버에서 진행 중 공고를 묶음으로 분석한 결과를 수집 DB의 `posting_analysis` 표로 제공한다.

- 모델: Qwen3-VL-4B 증류 모델 + v3.5 후처리(ADR-0049 제안, EXP-0020·0021). 검수 정답 120건 엄격 정확도 85.3%(v3.3 83.0%). 자격요건·우대사항·문항은 아직 채점 전이다.
- 넣기(수집 담당): `uv run python -m collector.analysis import labels_serving.jsonl --manifest manifest_serving.jsonl --run 20261026` → `collector.shared_db publish`가 다른 표와 함께 올린다. **올리기는 실제 수집을 돌리는 한 곳의 DB에서만 한다.** 오래된 로컬 DB에서 올리면 그 DB에 없는 최신 공고가 공유 DB에서 지워진다(ADR-0009).
- 받기(팀원): 평소처럼 `uv run python -m collector.shared_db pull` 후 `GET /api/v1/job-postings/{id}/analysis`. 공유 DB에 아직 없으면 받은 결과 파일을 자기 로컬 DB에 바로 `import`해도 된다(올리지 않는다).
- 분석한 DB와 행 번호가 다르면 `import`가 출처+공고 주소로 다시 맞추고, 못 맞춘 공고는 넣지 않는다.
- 응답: `positions[]`마다 `status`(ok / failed / pending), `label`(posting-extract.v3), `model`·`promptVersion`·`postprocessVersion`·`run`, `inputMatchesPosting`(분석할 때 본 공고 주소가 지금과 같은지). 분석 전 공고는 `pending`이다.
- **검수 전 결과다.** `known`은 모델이 "공고에 있다"고 한 값이지 검증 완료가 아니다. 이미지 근거(`verified=false`)는 확인 필요로 표시한다. 서비스 게시는 어댑터 검증(`app.ai.posting_intake`)과 게시 판정(ADR-0037·0045)을 거쳐야 하며, 이 API는 그 경로를 대신하지 않는다.
- 분석 결과는 실행 시점의 수집 DB 행 번호 기준이다. 새 공고는 다음 묶음 분석에서 채운다.

## 공고 추출 오프라인 준비

[노트북·CLI 안내](notebooks/pilot_20261022/README.md)와 `modeling/posting_extract`에 CPU 데이터 분할·후보 라벨 검증을 통합했다. GPU 추론·학습은 미실행이며 CLI 기본은 dry run이다. 실제 평가와 서비스 연결 완료를 뜻하지 않는다.

## 기업정보 조회

`FSC_API_KEY`는 루트 `.env`에 공공데이터포털 일반 인증키(Decoding)로 설정한다.
`AI_CORS_ORIGINS=http://localhost:3000,http://127.0.0.1:3000`으로 웹의 두 로컬 주소를 허용할 수 있다.
`uv run uvicorn app.main:app --host 127.0.0.1 --port 8000` 실행 후 웹 `/companies/`에서 실제 기업을 검색한다.
이 조회는 수집 DB 없이 동작한다. 채용공고 연결에는 별도로 수집 DB가 필요하다.

`GET /api/v1/companies?keyword=삼성전자&page=1`은 기업명 2~60자, 페이지 1~1000을 받는다.
공식 원본의 과거 이력은 법인등록번호별 최신 갱신 행만 남긴다. 한 검색당 원본 1,000행까지만 처리하며 초과하면 `truncated=true`를 반환한다.
메모리 캐시 1시간·최대 100개 검색어를 사용한다. 키 미설정은 503, 제공기관 연결·응답 오류는 502이다.
원본 오류와 키를 로그·클라이언트에 전달하지 않는다. 상세 정보의 빈 값·0 직원 수는 미제공이다.

이번 사용자 지정 기업정보 연동 범위에서 `app/companies.py`, 등록부, `.env.example`, 관련 시험·문서를 함께 반영한다.
비즈니스 API가 실행 가능해지면 조회 중계를 해당 담당자와 협의해 이관한다. 결정: [ADR-0019](../../docs/adr/0019-fsc-company-information.md).

기업 상세 보강: `GET /api/v1/companies/{법인등록번호}/insights`는 같은 공식 서비스의 기업개요와 연결대상 종속기업을 조회한다. 직원 수 자료 이력은 갱신일과 함께 별도 표시하고 최신 행에 과거 업종을 섞지 않는다. 종속기업은 조회된 최신 기준일만 선택하며, 조회 실패 시 기본정보와 직원 이력을 유지한다. 평균 근속기간은 제공기관 문자열을 그대로 표시한다. 급여·재무금액은 단위와 산정기간을 확인하기 전에는 표시하지 않는다. 종속기업 정보는 본사 자체 사업이나 채용 중인 계열사로 간주하지 않는다.

기업 둘러보기는 `GET /api/v1/companies/discover?page=1`을 사용한다. `app/company_directory.py`는 공식 API에서 법인등록번호를 확인한 24개 초기 탐색 기업이며 인기·추천 순위가 아니다. 기본 목록 전체와 바로보기 8개를 반환하고, 기업명 검색 결과와 분리한다. 실제 기업 기본정보는 식별자로 다시 조회·캐시하며 일부 실패는 `unavailableCount`로 알린다. 모든 타일은 검색어 변경 없이 기업 상세를 연다.

기업명 검색 결과는 중복 법인을 제거한 뒤 한 페이지에 최대 24개씩 반환한다. 응답의 `pageSize`와 실제 목록 길이에 맞춰 웹에서 페이지를 표시한다.

기업 목록은 현재 채용공고의 접수 상태와 분리한다. 공고 DB 없이도 기업 기본정보를 탐색할 수 있다. `app/company_directory.py`의 `EMPLOYERS`는 공식 자료로 법인 식별자를 확인한 62개 탐색 대상이며, 검색 결과는 이 목록으로 제한한다. 기본 목록은 그중 기존 24개 기업을 유지한다. 개별 매장·대리점·유통점과 과거 동명 은행 법인은 탐색 대상에 포함하지 않는다. 현재 채용 중이라는 표시나 전체 고용주를 포괄한다는 의미는 아니며, 새 기업은 공식 자료와 식별자를 확인하여 목록에 추가한다. 검색 건수와 페이지는 필터 후 결과를 사용한다.


### 신규 공고 로고 자동 보완

AI API가 실행되면 `LogoWorker`가 요청 처리와 별개로 시작되어, 배치가 끝난 뒤 60초 간격으로 최대 20개 기업의 로고를 보완한다. 수집 종료 때의 기존 보완도 유지하며 두 작업은 같은 파일 잠금으로 중복 갱신을 막는다. 새 기업·미확보 기업을 오래된 로고 갱신보다 먼저 처리한다. 정상 저장은 30일 재사용하고 실패는 1시간 뒤 재시도한다. 기관 공시 조회 실패도 1시간 건너뛰어 뒤 기업이 밀리지 않게 한다. 작업 중 기관 조회와 이미지 확보 각각의 시간 예산은 30초이며, 진행 중 네트워크 요청은 자체 타임아웃까지 걸릴 수 있다.

원문의 `JobPosting.hiringOrganization`과 기업명이 일치하면 문자열 또는 `ImageObject` 형태의 로고를 사용한다. ALIO 공식 CI·단일 공식 홈페이지 경로도 유지한다. 파일은 API 서버의 수집 DB 옆 `company_logos/`에 보관하고, 목록·상세의 `logoUrl`로 전달한다. 동일 기업의 신규 공고는 저장 파일을 재사용한다. 서버 재시작·웹 재빌드 없이 다음 목록/상세 조회에서 반영된다. 현재 열어 둔 화면을 지속적으로 자동 새로고침하지는 않는다.

이 기능은 AI API 서버 코드와 파일 캐시가 함께 배포되어야 작동한다. 로컬 공개 API 중계도 표시 중인 실제 기업을 별도 작업 큐로 보완하며 원격 DB를 수정하지 않는다. 출처가 로고/홈페이지를 제공하지 않거나 접근을 막은 기업은 자동 확보할 수 없으므로 기업명 대체 표시를 유지한다. 수집 제한 우회나 기업명만으로 동명 회사 로고를 추측하지 않는다.


### 채용형태와 현재 화면 보완

`employmentTypes`는 모집 경력(신입·경력)과 원문에서 확인한 고용형태(정규직·인턴·계약직)를 포함한다. JobPosting의 `employmentType`, ALIO의 `hireTypeNmLst` 등 명시 필드를 읽으며, 비정규직·무기계약직·정규직 전환형 인턴을 구별한다. 모르는 직무를 신입으로 기본 지정하지 않는다. ALIO 웹 목록의 공식 ‘고용형태’ 열도 원본 `hireTypeNmLst`에 저장한다. 기관 상세 표의 ‘채용구분’은 별도 `recrutSeNm`이다.

랠릿은 상세 API의 기업명·공고 번호를 대조한 `companyLogo`를 사용한다. 목록의 `companyRepresentativeImage`와 상세의 대표 이미지 목록·`partnerLogo`는 기업 로고로 사용하지 않는다. 같은 공식 홈페이지와 저장 로고를 다른 공고에서도 재사용한다.

`GET /api/v1/job-posting-metadata?ids=<쉼표로 구분한 공고 ID>`는 한 번에 최대 24개의 저장된 로고·채용형태만 반환한다. 웹은 현재 표시 중인 공고만 조회하며, 보완 중인 경우 10초 간격으로 최대 18회 재조회한다. 조회 실패나 구 버전 서버의 404는 기존 목록·원문·문항·지원 주소를 유지한다. 메타데이터만으로 공고 본문을 덮어쓰지 않는다.

로컬 DB 접속 설정이 없어 공개 개발 공고로 화면을 검증할 때에는 `python -m app.public_preview --upstream <공개 HTTPS API 원점> --database <별도 로컬 SQLite 경로>`를 사용할 수 있다. 127.0.0.1:8000에만 바인딩하며 공개 공고·공고 이미지 경로만 중계한다. 인증·개인 자료 API, 원격 DB 쓰기, 쿠키·인증 헤더 전달을 지원하지 않는다. `--upstream`에는 사용자 정보·쿼리·경로가 없는 공개 서버 원점만 지정한다. 표시 중인 ALIO/Demoday/랠릿 공고의 원문 기업명을 대조하여 별도 로컬 DB와 파일에 보완하고, 그룹사 등 다른 출처는 이미 검증된 정적 로고를 우선 사용한다. 이 미리보기 실행과 실제 개발 서버 배포를 구분한다.

검증: [EXP-0041](../../docs/records/experiments/0041-posting-employment-logo-preview.md).

### 신규 기업의 공식 홈페이지 연결

공고에 직접 로고가 없으면 기존 FSC_API_KEY로 기업정보 API를 조회한다. 정규화한 법인명이 정확히 일치하는 단일 법인의 최신 홈페이지만 저장한다. 동명 법인·유사 이름·홈페이지 미제공은 보류한다. 검토한 별칭과 홈페이지는 collector/employer_registry.json에서 재사용한다.

표시 중인 기업은 작업자에 우선 요청하며, 이후 수집된 공고도 주기 작업에서 처리한다. 확인된 홈페이지는 30일, 조회 장애는 1시간, 미확인 자료는 24시간 이후 다시 확인한다. 공식 홈페이지 이동은 HTTPS·공개 주소·대상 robots·회사 표시를 확인한다. 홈페이지가 직접 제공하는 로고·인라인 SVG·아이콘을 검증해 파일로 저장한다. 접근 제한이나 근거 없는 기업은 이름 대체 표시를 유지한다. API와 로고 파일 경로는 Nginx에서 AI 서비스로 전달해야 한다.

검증: [EXP-0042](../../docs/records/experiments/0042-employer-homepage-logo-discovery.md).

### 중간 수집 페이지와 실제 지원처

Demoday 공고는 기업명이 일치하는 JobPosting과 원문의 지원 버튼을 함께 확인한다. 원문이 원티드 개별 공고를 하나만 명시하면 originalApplyUrl에 추적 매개변수를 제거한 HTTPS 주소를 저장한다. API 변환과 표시 보완은 해당 직무에 이 주소를 사용한다. 수집 출처·ID는 이력 보존을 위해 유지한다. 새 수집과 기존 행의 제한된 주기 보완에 모두 적용하며, 링크가 여럿이거나 미확인이면 원래 주소를 유지한다. 메타데이터 지원 주소 보완도 기존 Demoday 주소 → 검증한 원티드 개별 공고만 허용한다. 로컬 미리보기의 보완은 중앙 DB 변경·배포 완료를 의미하지 않는다.

검토된 개별 접수 주소는 `collector/reviewed_application_links.json`에 기업명·직무 ID·근거 URL·확인일로 관리한다. 기업명과 직무가 정확히 일치하고 현재 주소가 고용24/ALIO/CATCH인 경우만 대체한다. 기업 전체나 다른 공고 ID에는 확대하지 않는다. `applicationClosed`는 접수 사이트에서 마감을 직접 확인한 직무에만 전달하며 웹은 ‘접수 마감 확인’을 표시하고 문항 조회 버튼을 비활성화한다. 현재 등록은 2026-10-28 검토한 기업은행·분당서울대병원·카카오헬스케어 9개 직무 행이며, 이후 모든 기업을 자동 검증했다는 의미가 아니다.

### 공통 지원처 추적과 기존 공고 재검증

`collector/application_resolver.py`는 기업명이나 개별 공고 번호를 등록하지 않고 고용24·CATCH·Demoday·ALIO의 공개 지원 링크를 최대 5단계까지 추적한다. 고용24의 채용정보 제공처 버튼, CATCH의 ApplyURL, Demoday의 application_url 및 실제 지원 버튼, ALIO의 공고 URL을 읽는다. 기업 원문 확인·공개 HTTPS·DNS/redirect 재검증·robots 준수·응답 크기/단계 제한을 적용한다. JS를 실행하거나 차단을 우회하지 않는다.

결과는 각 실제 공고 DB 행의 `raw.applicationResolution`에 버전·최초 출처·확인 시각·추적 경로·상태·확인된 목표 주소로 보존한다. 신규 기업과 기존 행 모두 API 시작 작업자(배치당 최대 10건/시간 예산 30초, 배치 종료 후 60초 간격)와 일일 수집 단계(최대 30건/60초)에서 같은 규칙으로 처리한다. 현재 보이는 공고는 메타데이터 요청으로 우선 처리한다. 미해결·접속 제한은 1분→5분→1시간 간격으로 후속 처리하며, 확인된 결과는 24시간 뒤 재확인한다. 만료된 후속 처리와 신규 확인을 번갈아 배정해 신규 공고 때문에 재처리가 밀리지 않게 한다. 일괄 완료로 간주하지 않는다. 기존 원문/출처 ID는 보존하고 개인 자료를 읽거나 지원서를 제출하지 않는다.

웹 직무의 `applicationLinkStatus`는 resolved(기업/전용 접수처), platform(채용 플랫폼 접수), closed(접수 마감), offline(이메일·방문 등), review(미확정), blocked(접근 제한), error(조회 오류), pending(확인 대기)을 구분한다. 실제 주소를 못 찾은 경우 원래 공고 확인 주소를 유지하고 ‘실제 지원처 확인 필요’를 표시한다. 회사 홈페이지 첫 화면·목록·서로 다른 복수 지원 주소를 접수처로 추정하지 않는다. 같은 공고를 여러 출처에서 합칠 때 확인된 실제 접수 주소를 대표 출처와 독립적으로 선택한다.

기존 수동 검토 등록부는 과거 검증 근거를 보존하는 보조 자료다. 신규 기업의 처리에 등록부 추가가 필요하지 않다. 로컬 미리보기도 같은 공통 작업자를 사용하지만 원격 DB를 쓰지 않는다. 배포된 서버에 이 코드가 실행되어야 중앙 서비스에서도 재검증이 시작되며, 로컬 검증을 중앙 배포로 보고하지 않는다.

검증: [EXP-0043](../../docs/records/experiments/0043-application-destination-resolution.md).

지원처 추적 v2는 `located`(원문 근거로 실제 모집 주소 확보, 대상 접속 상태 별도)를 추가한다. 서버의 403/robots 제한 때문에 원문에 명시된 정확한 모집 주소까지 버리지 않는다. 근거 URL·accessStatus를 보존하고 접근 제한을 우회하지 않으며, 위치만 확인한 주소를 접수 진행 중으로 단정하지 않는다. 홈페이지 첫 화면은 같은 기업·동일 직무의 링크를 좁혀 탐색하고, 원문이 부족하면 같은 기업의 직무 핵심어가 충분히 일치하는 다른 수집 출처(최대 2개)를 다시 추적한다. 다른 부서·직무는 대입하지 않는다.

이미 검토된 정확한 공고의 근거와 원 수집기의 DETAIL 주소 계약도 보조 근거로 재사용한다. 기업별 새 예외를 계속 추가하는 방식과 구분하며, 기업명 누락·주소 ID 불일치에는 적용하지 않는다. 기존 마감 확인은 접근 실패만으로 해제하지 않는다. 횟수·다음 확인 시각은 raw에 저장해 재실행 후에도 후속 처리한다. `collect(...,force=True)`는 검증된 한정 표본의 즉시 재처리용이며 일반 작업자는 주기를 준수한다. 검증: [EXP-0044](../../docs/records/experiments/0044-application-resolution-followup.md).

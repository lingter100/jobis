# AI·수집 서비스

Python + FastAPI를 사용한다. 실제 추론·학습은 승인 후 미배정 SSAFY 공용 GPU의 오픈소스 모델로 제공한다. GPU 배정 전에는 공개 수집·계약·시험 응답·평가 자료를 준비한다. 상용 API 대체 경로는 구현하지 않는다.

- 수집: 공개 목록 발견·HTML/텍스트 PDF 읽기·정규화·변경 감지. 결과는 내부 API를 통해 저장한다.
- AI: 공고/문항 해석, 개인 자료 추출, 경험 매칭, 초안·첨삭, 경력기술서·양식 매핑을 역할별 규격으로 연결한다.
- 자료: API가 권한을 확인한 선택 자료만 처리한다. 개인 중간 본문은 로그·지속 큐·학습 데이터에 보관하지 않는다. 사용자가 요청한 최종 결과의 개인 DB 저장은 API 책임이다.
- 도구: 텍스트 PDF는 pypdf. 이미지/Vision·정확한 모델·추론 엔진은 할당 자원에서 측정한다. LangGraph·Redis/Celery·벡터 DB는 초기 필수 의존성이 아니다.

수집 경로는 윤홍준, 나머지 AI 계약·시험·평가는 김태민이 담당한다. [시스템 설계서](../../docs/system-design.md)와 [역할 경계](../../docs/team-work-allocation.md)를 따른다.

- **스택:** Python 3.11+ · FastAPI · Playwright · httpx, 의존성은 `uv` + `pyproject.toml` ([ADR-0008](../../docs/adr/0008-job-posting-collector.md))
- **상태:** 공고 수집기 + 채용달력용 공고 API 동작. 자소서 기능은 미구현.

## 구성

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
| 원문 | 마감 전 공고 중 새 공고, 받은 뒤 바뀐 공고, 받은 지 7일 지난 공고, 옛 규칙(`CONTENT_VERSION`)으로 받은 공고만 |
| 자소서 문항 | 마감 전 잡알리오 공고의 입사지원서·공고문 첨부에서 번호 붙은 문항과 글자 수 제한을 읽음. 읽은 파일은 다시 받지 않음 |
| 정리 | 마감 후 90일 지난 공고의 원문·캡처 삭제 (`python -m collector.cleanup --dry-run`으로 미리 보기) |
| 공유 DB | `COLLECTOR_PUBLISH=1`이면 바뀐 행을 팀 공유 MySQL로 올림. 실패하면 경고·알림, 다음 실행이 이어서 올림 |
| 보고서 | `data/reports/run_날짜_시각.md/.json` (최근 60개만 보관) |
| 경고·알림 | 출처 실패, 지난번엔 받았는데 이번엔 0건, 그룹사 사이트 총계 미달, 원문 오류 5% 초과, 시간 초과(기본 150분) → 보고서 맨 위 + `COLLECTOR_ALERT_WEBHOOK` + 종료 코드 1 |
| 멈춤 감시 | `collector.health`: 마지막 정상 보고서가 26시간보다 오래되면 알림 (6시간에 한 번) |

**스케줄러 예시** (어떤 방식을 쓸지는 팀 결정, ADR-0008 참고)

```bash
# Windows 작업 스케줄러 (매일 07:00, 매시간 감시)
schtasks /Create /TN "B103\CollectorDaily"  /SC DAILY  /ST 07:00 /TR "cmd /c cd /d <저장소>\services\ai && uv run python -m collector.daily"
schtasks /Create /TN "B103\CollectorHealth" /SC HOURLY           /TR "cmd /c cd /d <저장소>\services\ai && uv run python -m collector.health"

# Linux cron
0 7 * * *  cd <저장소>/services/ai && uv run python -m collector.daily  >> data/daily.log 2>&1
0 * * * *  cd <저장소>/services/ai && uv run python -m collector.health >> data/health.log 2>&1
```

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
| `groups` | 삼성·SK·LG·현대차·롯데·한화·CJ·포스코·KT·카카오·네이버·한국은행 등 그룹 채용 사이트 | Playwright로 허용된 페이지를 열고 페이지가 받는 목록 응답만 읽음 | 없음 |
| `alio` | 잡알리오(공공기관) | 공식 API + 번호 빈칸 확인 + 웹 목록 교차 확인 | `DATA_GO_KR_KEY` (없으면 웹 목록만) |
| `work24` | 고용24 웹 (사람인·잡코리아 등 연계 공고). IT 검색어 + 기업형태(대기업·중견·공공·외국계)별 검색. 고용24가 매긴 기업형태를 기업 분류로 씀 | Playwright | 없음 |
| `work24_api` | 고용24 공채속보·공채기업정보 | 공식 API | `WORK24_KEY_RECRUIT` |
| `rallit`, `demoday` | IT·스타트업 채용 플랫폼 | 화면이 쓰는 목록 / 상세 JSON-LD | 없음 |
| `ats`, `careerlink`, `applyin` | 그리팅·마이다스 recruiter·커리어링크·어플라이인 회사별 채용 사이트 | 발견한 회사 사이트를 감시 | 없음 (감시 대상은 위 출처에서 발견) |

수집 원칙 (`sources/groups/base.py`): robots.txt가 막은 주소는 부르지 않습니다. 사이트에 표시된 총계보다 적게 받으면 오류로 남기고, 응답을 못 받으면 0건으로 넘기지 않고 예외를 던집니다.
봇 차단(Cloudflare 등)이 걸린 사이트는 우회하지 않습니다.

## API

| 메서드 | 경로 | 내용 |
| --- | --- | --- |
| GET | `/health` | 서버·DB 상태 |
| GET | `/api/v1/job-postings?since=YYYY-MM-DD&until=YYYY-MM-DD` | 채용달력 공고 목록 `{items: JobPosting[], total}`. 기본 since = 60일 전 |
| GET | `/api/v1/job-postings/sources` | 출처별 마지막 수집 결과 (실패·0건 확인용) |
| GET | `/api/v1/job-postings/{id}` | 공고 한 건 (웹 상세 화면용, 지난 공고 포함) |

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
- 그룹 채용 사이트 공고도 계열사(SK하이닉스, SK텔레콤 …)별로 묶습니다. 회사명은 법인 표기(주식회사·(주))·영문 괄호·지점 표기를 뺀 이름입니다.

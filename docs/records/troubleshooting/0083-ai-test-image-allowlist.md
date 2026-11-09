# TS-0083: AI 시험 이미지 허용 목록 누락으로 develop 배포 중단

- **상태:** 해결 (수정 MR !188, 배포 회복 확인 대기)
- **날짜:** 2026-11-09
- **영역:** ai
- **관련:** S15P31B103-332, MR !179·!188, ADR-0148, `services/ai/.dockerignore`, `services/ai/Dockerfile`

## 증상

- !178(자연어 추천)·!179(매일 공고 분석)를 develop에 병합한 뒤, 개발 사이트 `/.well-known/jobis-release.json`의 revision이 그 전 병합(9439831d, !173)에 머물렀다.
- 새 API는 응답하지 않았다.
  - `POST /api/v1/job-postings/recommendations/parse` → AI `404 {"detail":"Not Found"}`
  - `/api/v1/analysis-worker/pending` → Spring `401 AUTHENTICATION_REQUIRED`
- GitLab 커밋 상태는 `jenkinsci/branch: failed`였다(develop #153: f1bfbd6b, 이어서 30271387도 실패). 실패는 병합 후 약 3분 만에 났다.
- Jenkins 콘솔은 로그인이 필요해 확인하지 못했다.

## 환경

- CI: `infra/deploy/ci.sh dev`. 런타임 이미지를 만들기 전에 `docker build --target test`로 웹·API·AI 시험 이미지를 만든다. 시험이 실패하면 배포하지 않는다.
- AI 시험 이미지는 `services/ai/.dockerignore`의 허용 목록(`*` 제외 후 `!` 허용)과 Dockerfile test 단계의 `COPY` 목록에 있는 파일만 담는다.

## 원인 추적

1. **가설: 웹 lint 실패** → 아니다. `apps/web`에서 `npm run lint`를 돌리니 오류 0(경고 1, 팀원 파일)이었다.
2. **가설: 로컬과 CI의 테스트 차이** → 맞다.
   - CI 시험 이미지와 같은 파일 구성(app, collector, modeling, tests, 허용된 scripts·notebooks)을 임시 폴더에 만들어 `pytest --collect-only`를 실행했다.
   - 결과: `ModuleNotFoundError: No module named 'daily_analysis_worker'`, `1 error during collection`
3. 로컬 전체 시험(2,365 passed)이 통과한 이유: 작업 폴더에는 `notebooks/posting_extract`의 모든 파일이 있었기 때문이다.

## 근본 원인

!179에서 추가한 `tests/test_daily_analysis_worker.py`는 `notebooks/posting_extract/daily_analysis_worker.py`를 import하고, 이 파일은 다시 `build_site_manifest.py`·`build_serving_manifest.py`를 import한다. 세 파일 모두 AI 시험 이미지의 허용 목록과 COPY 목록에 없었다. 그래서 CI에서 시험 수집이 실패했고, 배포가 중단됐다.

## 해결

`services/ai/.dockerignore`에 세 파일을 허용하고, Dockerfile test 단계에서 COPY했다(MR !188, 커밋 fa30ceaa).
- 같은 파일 구성으로 다시 실행하니 수집 오류가 사라지고 2,369 passed였다.
- 남은 2건은 CI만 넣어 주는 PC 모듈(`pc_observation` 빌드 컨텍스트)이 시뮬레이션에 없어서 난 실패다.
- 런타임 이미지는 바뀌지 않는다.

## 재발 방지

- `services/ai/notebooks/` 아래 진입점을 시험하는 테스트를 추가하면 `.dockerignore`·Dockerfile test `COPY` 목록을 같은 커밋에서 함께 고친다.
- 로컬 검증에 "CI 파일 구성 재현 후 `pytest --collect-only`"를 더한다. Docker가 있으면 `docker build --target test services/ai`가 가장 정확하다.

## 배운 점

로컬 전체 시험 통과는 CI 통과가 아니다. 이미지가 허용 목록으로 파일을 고르는 저장소에서는, 새 파일이 이미지에 들어가는지부터 확인해야 한다.

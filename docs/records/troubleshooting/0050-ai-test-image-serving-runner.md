# TS-0050: AI 시험 이미지의 공용 실행기 누락

- **상태:** 완료 — 시험 이미지 파일 누락 해결, 후속 개발 배포는 별도 확인 대기
- **날짜:** 2026-11-02
- **영역:** ai
- **관련:** MR !152, develop `bbb70299734dcd509208e7631fedb5fb02e756e2`, Jenkins `jobis/develop` #113, 해결 커밋 `47f6ee84`, [EXP-0085](../experiments/0085-posting-gpu-rollout.md)

## 증상

MR !152 병합 후 자동 실행된 Jenkins #113이 AI 시험 이미지의 `RUN pytest -q` 단계에서 실패했다. 결과는 `1391 passed, 9 skipped, 1 warning, 14 errors in 30.81s`이며 전체 Jenkins 실행 시간은 65.565초였다. 14개 오류는 모두 `tests/test_serve_batch.py`의 공통 fixture 준비 중 같은 파일을 읽다가 발생했다.

```text
FileNotFoundError: [Errno 2] No such file or directory: '/app/notebooks/posting_extract/serve_batch.sh'
```

로그에는 `Build desktop preview`, `Backup and deploy`, `Publish desktop preview` 단계가 앞선 실패 때문에 생략됐다고 표시됐다. 따라서 #113에서 develop 배포는 수행되지 않았다. 병합 완료와 배포 완료를 구분한다.

## 환경

- 실패 대상: develop `bbb70299`, Jenkins #113, `services/ai/Dockerfile`의 `test` 단계.
- 기반 이미지: Python 3.12 `slim-bookworm`; 저장소 잠금 파일로 개발 의존성을 설치하고 `pytest -q`를 실행한다.
- 신규 회귀: `services/ai/tests/test_serve_batch.py`. 실제 저장소의 Bash 진입점을 임시 디렉터리에 복사한 뒤 GPU 대기·Python 추론을 시험용 대체 함수로 검증한다. 실제 GPU나 모델 호출을 필요로 하지 않는다.
- 근거: 비공개 `.codex-build/posting-gpu-rollout/jenkins113.json`, `jenkins113.log`. 공고·모델 출력·비밀 설정은 기록에 포함하지 않았다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | 시험 이미지에 Bash 실행기 파일이 포함되지 않아 공통 fixture가 실패한다 | 14개 setup 오류의 경로를 대조하고, fixture의 `SCRIPT.read_bytes()`와 Dockerfile `COPY` 목록을 확인 | 맞음. Python 추출·검증 파일만 복사하며 `serve_batch.sh`는 빠져 있었다 |

관찰된 14개 오류는 테스트 본문에 도달하기 전 공통 fixture의 파일 읽기 단계에서 발생했다.

## 근본 원인

저장소 전체 파일을 읽는 로컬 시험과 Docker 시험 단계의 파일 구성이 달랐다. 신규 회귀가 `serve_batch.sh`를 직접 읽도록 추가됐지만, 시험 이미지의 명시적 복사 목록에는 해당 Bash 파일이 추가되지 않았다. 따라서 로컬 회귀 통과가 Docker 시험 이미지의 실행 가능성을 보증하지 못했다.

## 해결

`test` 단계의 `COPY`에 `notebooks/posting_extract/serve_batch.sh`만 추가하고 주석을 맞췄다. `.dockerignore`, runtime 단계, 실행기·모델·프롬프트·분류 검증 코드는 변경하지 않았다.

Dockerfile과 같은 파일 선택을 임시 로컬 디렉터리에 복사해 기존 14개 회귀를 재실행했다. 수정 전에는 `serve_batch.sh`가 없으며 `14 errors in 0.63s`, 수정 후에는 파일이 포함되며 `14 passed in 7.18s`였다. 이 결과는 **파일 배치 재현 시험이며 Docker 이미지 빌드 결과가 아니다**. 원본 집계·로그는 비공개 `docker-stage-packaging-before/after.json`·`.log`에 보존했다.

해결 커밋은 `47f6ee84`(`fix(ai): 시험 이미지의 공용 배치 실행기 누락 수정`)이다. 이후 격리한 Linux Docker 환경에서 실제 `--target test` 빌드를 수행해 종료 코드 0, 전체 52.11초, `1405 passed, 9 skipped, 1 warning in 38.06s`를 확인했다. 테스트를 생략하지 않고 누락된 14개의 시험을 모두 통과시켰다.

Docker 검증 근거는 비공개 `.codex-build/posting-gpu-rollout/ci153-build.json`과 대응 로그에 보존했다. 빌드 context SHA-256은 `fdc1962a2ecc83e11355b13dd6b508639a133f95ae5b378b71674d5970746550`, 로그 SHA-256은 `9c9b8cd81f99d2720f543e150fe291053d8231bbb6c1e59bff5c8d6187d61f1f`다. 앞선 Jenkins 실행과 격리 Docker 시험의 전체 시간은 실행 범위가 달라 성능 개선 수치로 비교하지 않는다.

시험 이미지 누락 문제는 해결했다. 후속 MR·Jenkins 개발 배포·공개 release 검증은 아직 확인 전이며 별도 결과로 기록한다. #113의 실패 기록을 후속 성공으로 덮어쓰지 않는다.

## 재발 방지

- 실제 저장소 파일을 읽는 회귀를 추가하면 시험 단계의 명시적 `COPY` 목록도 함께 확인한다.
- 기존 `test_serve_batch.py`의 14개 준비 실패가 해결됐는지 Docker 시험 단계에서 확인한다. fixture를 건너뛰거나 오류를 숨기는 방식으로 통과시키지 않는다.
- Jenkins 성공, 실제 배포 SHA, 공개 release·health 확인을 구분하여 기록한다. 로컬 시험이나 병합만으로 개발 배포 완료를 보고하지 않는다.

## 배운 점

컨테이너 내부 경로의 `FileNotFoundError`는 모델 실행이나 분류 오류가 아니라 빌드 입력 누락일 수 있다. 같은 fixture에서 반복된 오류를 먼저 묶어 확인하면 14개의 독립 기능 실패로 잘못 해석하지 않을 수 있다.

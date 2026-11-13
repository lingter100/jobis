# EXP-0182: 개발 배포 선배포·후검사 전환과 빌드 캐시 개선

- **상태:** 진행 중
- **날짜:** 2026-11-13 (시작) ~ YYYY-MM-DD (완료)
- **영역:** infra
- **관련:** ADR-0166, `Jenkinsfile`, `infra/deploy/ci.sh`, `services/ai/Dockerfile`, `services/api/Dockerfile`, `apps/web/Dockerfile`

## 1. 목적·질문

develop에 병합한 뒤 개발 서버에 반영되기까지 12~35분이 걸린다. 병합이 이어지면 앞 빌드가 끝날 때까지 기다리는 시간도 더해진다. 병합에서 개발 서버 반영까지를 3분 안팎으로 줄일 수 있는지 확인한다.

## 2. 가설

실행 전에 쓴다.

- **H1 (AI 캐시):** AI Dockerfile에서 Chromium·의존성 설치를 코드 복사 앞으로 옮기면, 코드만 바뀐 재빌드에서 설치 단계가 다시 돌지 않는다. 런타임 이미지 재빌드 시간이 기존의 절반 이하가 된다.
- **H2 (API 분리):** 실행 jar를 시험 없이 만들면 API 런타임 이미지 재빌드가 시험 포함 빌드보다 크게 짧아진다(서버 기준 시험 약 460~490초 제외).
- **H3 (이미지 유지):** 커밋 SHA 라벨과 provenance 기록을 빼면, 내용이 같은 재빌드의 이미지 ID가 같다. 그러면 Compose가 바뀌지 않은 서비스의 컨테이너를 다시 만들지 않는다.
- **H4 (전체):** develop에서 이미지 빌드 → 배포 → 검사·EXE 순서로 바꾸면, Jenkins 시작부터 배포 상태 확인 통과까지가 웹·AI 변경에서 약 3분, API 변경에서 약 4분 이하가 된다.

## 3. 방법

- 비교 대상(기준선 포함): 기준선은 변경 전 Jenkins develop #214~#233의 실제 소요 시간과 #226·#231·#233·#228 콘솔 로그의 단계별 시간이다. 변경 뒤는 같은 Jenkins의 병합 후 빌드다.
- 바꾼 변수: Dockerfile 단계 순서(AI·API·웹), 이미지 라벨·provenance, 런타임 이미지 병렬 빌드, develop의 단계 순서(선배포·후검사).
- 고정한 조건: 빌드 서버, 시험 내용, 배포 스크립트의 백업·상태 확인·복원 절차, master(운영)의 검사 후 배포 순서.
- 지표 정의:
  - 배포 반영 시간: Jenkins 빌드 시작부터 `Backup and deploy` 단계 종료까지(초).
  - 재빌드 시간: 코드 한 줄을 바꾼 뒤 `docker build`가 끝날 때까지(초). 로컬 측정은 기존/변경의 상대 비교에만 쓴다.
  - 이미지 ID 유지: 변경 없는 재빌드 두 번의 `docker image inspect --format '{{.Id}}'` 값이 같은지.
- 표본 수: 기준선 Jenkins 20건(단계 분석 4건). 로컬 재빌드는 조건별 1회. 변경 뒤 Jenkins는 병합 후 첫 빌드부터 기록한다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 빌드 서버: 제공 EC2 4 vCPU·메모리 약 15GiB. 로컬: 20 CPU·메모리 약 15.4GiB(Docker 할당) |
| 소프트웨어 | 로컬 Docker 29.7.2(buildx v0.36.1). 서버는 Jenkins 로그상 buildx `docker` driver |
| 모델·체크포인트 | 해당 없음 |
| 데이터 버전·해시 | 기준 코드 `origin/develop` 9b2fc835 |
| 시드 | 해당 없음 |

## 5. 실행 절차

기준 코드는 `origin/develop` 9b2fc835, 변경은 브랜치 `feature/dev-fast-deploy`다. 기존 Dockerfile은 `git show origin/develop:<경로>`로 꺼내 `-f`로 지정했다.

```bash
# 1) 캐시 준비: 기존·변경 Dockerfile로 각각 한 번 빌드
docker build --target runtime -f <기존 Dockerfile> -t exp/ai-old-runtime services/ai
docker build --target runtime -t exp/ai-new-runtime services/ai
docker build --target test --build-context pc_observation=apps/desktop/src -f <기존 Dockerfile> -t exp/ai-old-test services/ai
docker build --target test --build-context pc_observation=apps/desktop/src -t exp/ai-new-test services/ai
docker build --target runtime -f <기존 Dockerfile> -t exp/api-old services/api
docker build --target runtime -t exp/api-new services/api

# 2) 코드 한 줄 변경 뒤 같은 명령을 다시 실행해 시간을 잰다
printf '
# exp rebuild marker
' >> services/ai/app/main.py
printf '
# exp rebuild marker
' >> services/api/src/main/resources/application.yml

# 3) 변경 없는 재빌드의 이미지 ID 비교 (provenance 유무)
docker build -q --target runtime --provenance=false -t exp/ai-id:a services/ai   # b도 같은 명령
docker build -q --target runtime -t exp/ai-id:c services/ai                      # d도 같은 명령
docker image inspect --format '{{.Id}}' exp/ai-id:a exp/ai-id:b exp/ai-id:c exp/ai-id:d

# 4) 배포 스크립트·알림 검사
bash infra/deploy/ci.sh dev build   # 서버에서 실행. 로컬은 Linux 컨테이너에서 개별 시험만 실행했다
```

측정 뒤 표시용 변경은 `git checkout`으로 되돌렸다.

## 6. 결과

### 기준선 (변경 전, Jenkins develop)

성공 16건의 중앙값은 약 1,020초, 최대는 #226의 2,117초다. 빌드는 한 번에 하나만 실행돼 앞 빌드가 끝난 직후 다음 빌드가 시작됐다(#231 → #232 → #233).

| 빌드 | 바뀐 범위 | 검사·이미지 | 데스크톱 EXE | 백업·배포 | 합계 |
| --- | --- | --- | --- | --- | --- |
| #226 | 전체 재빌드 | 1,526초 | 462초 | 113초 | 2,116초 |
| #231 | AI 위주 | 725초 | 501초 | 114초 | 1,356초 |
| #233 | 웹 위주 | 263초 | 516초 | 116초 | 911초 |
| #228 | 전부 캐시 적중 | 37초 | 33초 | 111초 | 200초 |

단계 안의 주요 시간(#226·#231·#233 로그):

| 항목 | 시간 |
| --- | --- |
| API `mvn clean verify` (시험 878개) | 459.2초, 489.3초(#227) |
| 데스크톱 portable 압축 (EXE 310,650,912바이트) | 382초 |
| AI pytest (2,467~2,493개) | 152.4초, 175.3초 |
| AI 시험 이미지 Chromium 설치 | 57.4초, 69.2초 |
| AI 런타임 이미지 apt·Chromium 설치 | 59.2초, 77.5초 |
| 큰 이미지 계층 내보내기(이미지당) | 70.7~87.4초 |
| 웹 lint / `next build` / `chmod -R` | 42~47초 / 48~58초 / 약 21초 |
| 배포 중 API·AI healthy 대기 | 56초 |

웹만 바뀐 #233과 전부 캐시가 맞은 #228에서도 API·AI·웹 컨테이너가 모두 `Recreated`였다. 모든 이미지에 커밋 SHA 라벨과 provenance 기록이 붙어 이미지 ID가 매번 달라졌기 때문이다.

원본 결과 위치: Jenkins `jobis/develop` #214~#233 콘솔 로그(보존 20건).

### 로컬 재빌드 (2026-11-13, 코드 한 줄 변경 뒤)

| 대상 | 기존 Dockerfile | 변경 Dockerfile | 다시 실행된 주요 단계 |
| --- | --- | --- | --- |
| AI 런타임 이미지 | 138초 | 4초 | 기존: apt·Chromium 설치 105.7초 + 계층 내보내기 24.0초. 변경: 코드 복사만, 내보내기 0.5초 |
| AI 시험 이미지 | 206초 | 77초 | 기존: 개발 의존성·Chromium 설치 96.6초 + pytest 72.2초 + 내보내기 24.9초. 변경: pytest 71.5초 + 내보내기 1.1초 |
| API 런타임 이미지 | 213초 | 12초 | 기존: `mvn clean verify` 208.9초(시험 921개). 변경: 시험 없는 `package` 7.0초 |

AI pytest는 두 조건 모두 `2493 passed, 9 skipped`였다. 시험 없이 만든 API jar는 68,188,137바이트로 기존 jar와 크기가 같고 Spring Boot로 시작했다(DB가 없어 연결 단계에서 종료).

### 이미지 ID 유지 (변경 없는 재빌드)

| 조건 | 첫 빌드 ID | 두 번째 빌드 ID | 같음 |
| --- | --- | --- | --- |
| `--provenance=false`, 라벨 없음 | `sha256:97e61847…` | `sha256:97e61847…` | 예 |
| 기본값(provenance 포함) | `sha256:d8412e7a…` | `sha256:400ff57a…` | 아니오 |

### 그 밖의 확인

- 웹 런타임 이미지(lint 제외): 로컬 첫 빌드 79초, 통과. Nginx 사용자(UID 101)로 읽지 못하는 파일 0개, 배포 SHA 파일 생성 확인.
- 웹 시험 이미지(lint): 50초, 통과.
- 모의 배포 시험(`test-deploy.sh`)과 `infra/deploy`·`infra/jenkins`·`infra/scheduler`·`infra/desktop` unittest: Linux 컨테이너에서 통과.
- `infra/jenkins/test-notifications.groovy`: 기존 알림 상태와 배포 뒤 작업 분기(통과·시험 실패·앱 실패·새 커밋 양보·대기 유지) 통과. Jenkins 클래스 두 개는 시험용 대체 클래스로 실행했다.
- 실제 Jenkins의 선언형 문법 검사(`pipeline-model-converter/validate`): `Jenkinsfile successfully validated.`

원본 결과 위치: 로컬 측정 로그는 작업 PC의 임시 폴더에 있어 보존하지 않는다. 위 표가 요약본이다.

### 변경 뒤 Jenkins (병합 후)

MR !276 병합 커밋 `9edc0a16`의 Jenkins develop #235. Dockerfile이 바뀐 직후라 런타임 이미지 캐시가 맞지 않는 빌드다.

| 단계 | 시간 |
| --- | --- |
| Checkout | 8초 |
| Build images (배포 스크립트 검사 + 런타임 이미지 4개 동시 빌드) | 215초 |
| Backup and deploy | 112초 |
| **빌드 시작 → 개발 서버 배포 완료** | **335초** |
| Verify after deploy (서비스 시험 ∥ 데스크톱 EXE 생성·게시) | 601초 |
| 전체 | 939초, `SUCCESS` |

- 배포 뒤 서비스 시험: 통과. AI `2493 passed, 9 skipped`(214.48초, EXE 생성과 동시에 실행). API 시험 이미지는 소스가 그대로라 캐시에서 재사용됐다.
- 데스크톱 EXE `0.1.0-preview.348` 생성·게시 완료. 배포 완료 약 10분 뒤다.
- Mattermost 전송은 배포 직후 1회였다. 배포 뒤 작업이 통과해 두 번째 알림은 보내지 않았다.
- 모든 이미지가 새로 만들어진 빌드라 API·AI·웹·실행기 컨테이너가 모두 `Recreated`였다. 바뀌지 않은 서비스의 컨테이너 재사용은 이 빌드로 확인할 수 없다.
- 같은 조건(전체 재빌드)의 기준선 #226은 배포 완료까지 약 2,108초였다.

캐시가 맞는 빌드의 시간과 컨테이너 재사용은 다음 병합에서 측정해 추가한다.

## 7. 해석

- **H1 지지(로컬):** AI 런타임 재빌드가 138초에서 4초가 됐다. 설치 단계가 캐시에서 재사용됐고, 큰 계층을 다시 만들지 않아 내보내기 시간도 24초에서 0.5초로 줄었다.
- **H2 지지(로컬):** API 런타임 재빌드가 213초에서 12초가 됐다. 차이는 시험 실행 시간이다.
- **H3 지지(로컬):** provenance 기록을 빼면 변경 없는 재빌드의 ID가 같았고, 넣으면 매번 달랐다. 서버에서 바뀌지 않은 서비스가 다시 만들어지지 않는지는 배포 로그로 확인해야 한다.
- **H4 미확인:** 서버 실측이 필요하다. 배포 단계는 DB 백업 전에 API를 멈췄다가 다시 띄우므로 API 준비 대기(기준선 56초)는 남는다. 배포 단계가 약 110초로 유지되면 전체는 3분을 조금 넘을 수 있다.

## 8. 한계·위협 요인

- 로컬 측정은 20 CPU PC에서 조건별 1회다. 4 vCPU 서버의 절대 시간과 다르며 전후 상대 비교에만 쓴다.
- 서버의 이미지 ID 유지와 컨테이너 재사용은 병합 전에는 확인할 수 없다. ID가 달라져도 동작은 기존(전부 다시 만들기)과 같다.
- 병합 뒤 첫 빌드는 Dockerfile 변경으로 캐시가 맞지 않아 느리다. 효과는 두 번째 빌드부터 측정한다.
- Jenkins의 실제 병렬 실행·중단 동작은 모의 시험으로만 확인했다. 새 커밋에 양보하는 동작은 서버에서 처음 실행된다.
- 서버에서 런타임 이미지 3~4개를 동시에 빌드할 때의 자원 경합은 측정하지 않았다.

## 9. 결론과 다음 행동

# TS-0007: 개발 수집의 통신 도구 누락과 원문 부분 실패

- **상태:** 완료 (원인 분류·운영 보완; 외부 제한과 반복 empty 해결은 후속)
- **날짜:** 2026-10-26
- **영역:** infra
- **관련:** S15P31B103-161, [ADR-0050](../../adr/0050-collector-error-recovery.md), [EXP-0017](../experiments/0017-collector-detail-retry.md)

## 증상과 환경

첫 개발 전체 수집 10:20:04~11:10:37 KST: 신규 2,033건, 관찰 갱신 7,298건, 원문 600건 중 ok597/empty2/error1, source_health 오류4로 degraded.
개발 CPU 작업자 1 CPU/2GiB/PID256/shm256MiB, 기존 details 브라우저 workers=2. 학습/GPU 실행 없음.

- fss: `robots.txt 받기 실패(접속 불안정, 다음 실행에 재시도): curl: [Errno 2] No such file or directory: 'curl'`.
- gscaltex/krx/posco: robots 정책의 `User-agent: * Disallow: /` 차단.
- recruiter 원문 행15494: `Page.wait_for_timeout: Page crashed`.
- recruiter 행15678/15679: empty, 원래 예외 없음.
- careerlink/applyin: 0건 성공으로 반환하지만 watch_targets 실제 대상 0개. career_discovery도 0개.

## 가설과 확인

1. fss 파서 문제로 단정하지 않고 이미지 의존성을 확인했다. 실제 API 이미지에 curl이 없었고 Dockerfile도 설치하지 않았다. 단, 원래 httpx/urllib 접속 실패까지 설치만으로 해결된다고 볼 수 없다.
2. Page crashed가 메모리 부족인지 처음에는 미확인이었다. 11:07:16 KST kernel의 `Memory cgroup out of memory: Killed process ... (chrome-headless)`를 확인했다. 해당 시각은 원문 오류 기록과 일치하지만 종료된 컨테이너의 사후 inspect 정보는 없으므로 상세 메모리 peak/컨테이너 ID 대응은 미확인이다.
3. 3건을 단일 작업자로 한 번씩 재검증했다. 18.68초에 error1→ok1, empty2→empty2. 무조건 재시도하면 모두 회복된다는 가설은 기각했다. 실패 사본·해시·전후 상태는 private 볼륨에 보존했다.
4. 같은 DB를 쓰는 API는 UTC, 정기 작업자는 Asia/Seoul이었다. producer db.now()는 naive datetime이어서 앞으로의 기록부터 컨테이너 시간대를 일치시킨다.

## 해결과 검증

- curl을 runtime 이미지에 설치하고 빌드 시 실행 여부 검사.
- 출처 분류/읽기 전용 inspect, 미설정 출처의 degraded 판정.
- 최대 10개 error/empty 행의 제한 재검증, 공통 잠금·사전 사본·부분 결과 보존. ok/blocked/없는 행은 전체 요청 거부.
- 일반 요청 예외 처리에 운영 종료 신호가 삼켜지지 않도록 분리.
- 정기 원문 workers=1, API TZ=Asia/Seoul. 과거 시각 수정·GPU/모델/파서 변경 없음.
- Linux 운영 회귀 26개 통과(최종 코드 CI에서 재확인). Windows AI CPU 회귀 610 passed/5 skipped. Windows 배포 모의 시험은 flock 부재로 실행 불가이며 Linux CI에서 수행한다.
- 배포 후 curl 실제 존재·시간대·분류·API 건강 상태와 실제 revision을 다시 확인한다. 설치만으로 fss 수집 성공을 주장하지 않는다.

## 남은 작업과 인계

| 우선순위 | 항목 | 다음 행동 / 완료 기준 |
| --- | --- | --- |
| 1 | 반복 empty 2건 | 홍준에게 개발 source/source_id, 원문 URL, 전후 receipt를 비공개 전달. 당시 원문 유지, 기존 파서가 빈 값을 반환하는 이유 확인. 원문 존재/삭제/로그인 필요 등을 구분한 결과 필요 |
| 2 | fss 외부 통신 | curl 설치 후 robots 접근 재확인. 통신/정책 제한이 남으면 허용된 접근/대체 API 여부 확인, 우회하지 않음 |
| 3 | 차단 3개 출처 | 허용된 공식 공급/기존 다른 출처의 중복 커버리지 또는 지원 제외 합의. 정책 차단 상태 유지 |
| 4 | careerlink/applyin 대상 0 | 회사 홈페이지 탐색 결과의 platform/host 인계와 출처 근거 확인 후 기존 seed/run 경로 검증. 모델 기다릴 필요 없음 |
| 5 | 전체 배치 운영 | 다음 전체 실행에서 workers=1의 처리량·메모리·잔여 원문 수 측정. 목록 단계와 원문 단계의 잠금 분리 검토 |
| 6 | 과거 시각 혼재 | 작성자/배포 시각으로 정정 가능한 행 범위를 확인한 후 별도 백업·정정. 모든 값에 9시간을 일괄 더하지 않음 |

## 재발 방지와 한계

상태 분류·명시 재시도·잠금·실패 이력·운영 중단은 회귀 테스트로 보호한다.
생산자 내부 _browser_fill 호출 규격 변경 시 소비 경로도 함께 확인해야 한다.
원문/예외 사본에는 접근 권한과 보존 기간 정책이 필요하며 Git이나 공개 API에 노출하지 않는다.
전체 출처 정상화와 모델 추출 정확도는 이 운영 보완의 완료 판정에 섞지 않는다.

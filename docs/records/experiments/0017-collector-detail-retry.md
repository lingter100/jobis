# EXP-0017: 원문 실패 3건의 단일 작업자 재검증

- **상태:** 완료
- **날짜:** 2026-10-26
- **영역:** infra
- **관련:** S15P31B103-161, [ADR-0050](../../adr/0050-collector-error-recovery.md), [TS-0007](../troubleshooting/0007-collector-runtime-errors.md)

## 목적과 사전 가설

첫 정기 수집에서 남은 recruiter 원문 error 1건·empty 2건이 같은 파서의 제한 재시도로 회복되는지 확인한다.
Page crashed는 일시적일 수 있지만 메모리 부족으로 확정할 근거는 없다. empty는 반복될 수 있다.
성공률 개선이나 모델 정확도 실험으로 일반화하지 않는다.

## 방법과 환경 (실행 전 기록)

- 기준선: 138번 첫 전체 실행 10:20:04~11:10:37 KST, 원문 600건 중 ok 597 / empty 2 / error 1.
- 고정 표본: 개발 SQLite 행 15494(error), 15678(empty), 15679(empty). 중앙 ID가 아니다.
- 고정: 기존 생산자 파서, 원문 URL·목록 입력, 개발 데이터 볼륨, CPU 1·메모리 2GiB·shm 256MiB, capture=False, GPU 없음.
- 변경: 실패 3건만 순차적으로 브라우저 작업자 1개로 한 번씩 재검증(기존 전체 배치 작업자 2개).
- 지표: 행별 전후 status, 시각, 전체 경과 시간, 재시도 보고서/사전 사본 SHA-256.
- 표본 수 3. 외부 사이트와 실행 시각은 달라지므로 엄밀한 동시 대조 실험이 아니다.
- 실행 경로: `run-collector.sh retry-details --posting-ids 15494,15678,15679`. 5분 제한, 기존 수집/API 작업과 공통 잠금.
- runtime 코드 SHA-256과 실제 개발 이미지 revision은 실행 증거에 기록한다. 학습·추론·새 모델 없음.
- 원문/예외를 포함한 사전 사본은 개발 볼륨 `collector_operations/retries/<attempt>/before.json`에만 보존한다. Git에는 집계와 코드만 넣는다.

## 결과

2026-10-26 11:32:15~11:32:33 KST, 18.68초. 배포 이미지 78862c7, 후보 운영 코드 SHA-256 `0925ecff9d595c3a0aa01e2cc082f6a278a536c9b47cbd2f2cd7b1c08555bcc0`.

| 개발 행 | 이전 | 재검증 | 해석 |
| --- | --- | --- | --- |
| 15494 | error (Page crashed) | ok v3 | 해당 원문 1건 회복 |
| 15678 | empty | empty v3 | 재시도만으로 해결되지 않음 |
| 15679 | empty | empty v3 | 재시도만으로 해결되지 않음 |

attempt `ad4594968c594e6c905b8b0f8e6da294`, 사전 사본 SHA-256 `9818d6fbdff893a516b7e01a8b090e8844e76900a95d725d1e9dae069425f9f4`.
보고서는 degraded/종료 1이며 전체 수집의 degraded와 last_success_at은 그대로 유지됐다.
로컬 증거: workspace `test-runs/collector-161-retry-start.json`, `collector-161-retry-result.json` (Git 제외).
원래 오류 시각 11:07:16 KST에 커널의 Chromium memory-cgroup OOM 종료 기록도 확인했다. 동시성 감소가 유일한 회복 원인이라는 증거는 아니며 사이트 시각 차이도 있다.
정기 원문 작업자는 이 결과와 OOM 증거를 바탕으로 1개로 낮춘다. 전체 600건 처리량/메모리 회귀는 아직 측정하지 않았고 다음 예약 실행의 후속이다.

## 판정과 다음 행동

ok만 회복으로 센다. empty/error/blocked는 원인 확인 또는 담당자 인계 대상으로 유지한다.
재시도 성공이 전체 출처 수집 성공 시각을 갱신하지 않는지도 확인한다.

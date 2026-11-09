# 개발 공고 공급 운영

관련: S15P31B103-138, [ADR-0046](../../docs/adr/0046-ec2-development-collection-operation.md).

기존 `collector`의 목록·중복 묶기·원문 수집을 EC2에서 실행하고 개발 API가 읽는
`jobis-dev_ai-data`의 SQLite에 반영한다. 학습·GPU·추출 모델·공유 MySQL 쓰기를 호출하지 않는다.
기존 `collector.daily`의 문항 첨부 처리·검색 임베딩·오래된 자료 삭제는 이 운영 작업에 포함하지 않는다.
수집 파서와 기존 원문 수집 실패를 새로 구현해서 대체하지 않는다.

## 활성화

develop 배포를 확인한 후 서버 관리자 권한으로 한 번 실행한다.

```bash
sudo bash /var/lib/jobis/dev/current/collector/install-server-collector.sh
```

첫 활성화는 현재 공고 DB의 SQLite 온라인 백업과 `quick_check`를 수행한다. 백업 성공 후에만
`/app/data/collector_operations/owner.json`을 기록한다. 초기 백업은 자동 삭제하지 않는다.
이후 `pull-public-data.sh dev`는 같은 작업 잠금을 잡고 소유 기록을 검사해 옛 공유 DB로 덮어쓰는 것을 거부한다.
기존 PC·GPU DB와 운영 사이트 DB는 이 작업에서 변경하지 않는다.

설정 파일은 `/etc/jobis/dev-collector.env`(root:jobis-builder, 0640)다.
기본 출처는 `rallit,alio,groups,work24,demoday,ats,careerlink,applyin`이다.
고용24 공식 API를 추가하려면 `WORK24_KEY_RECRUIT` 설정과 실제 응답을 먼저 확인한다.
키는 이 파일에만 보관하고 로그·Git에 넣지 않는다. 잡알리오는 키가 없으면 기존 웹 수집을 사용한다.
`COLLECTOR_PUBLISH=0`, 개발 DB 경로, GPU 비노출, 외부 알림 비활성은 실행 스크립트가 강제한다.

## 실행·확인

- 수집: 한국 시간 07:10·13:10·19:10, 최대 2분 분산. 재부팅 후 놓친 실행을 한 번 수행한다.
- 상태 확인: 매시간. 마지막 전체 성공이 12시간보다 오래됐거나 최신 실행이 실패/부분 성공이면 실패 종료한다.
- 실행 제한: CPU 1개, 메모리 2 GiB, PID 256, 원문 최대 600건/회, 브라우저 단계 15분 예산, 전체 90분 제한.
- 원문은 진행 중 공고의 누락·변경·7일 이상 된 자료부터 기존 수집기의 순서로 처리한다. 한도 밖 자료는 다음 실행으로 남는다.
- 하나의 별도 컨테이너와 SQLite 작업 잠금으로 실행이 겹치지 않는다. 중단 시 이번 호출의 컨테이너 ID만 종료한다.
- API는 기존 SQLite WAL 트랜잭션으로 수집 중에도 조회한다. 일부 출처 실패가 이미 수집한 다른 출처를 삭제하지 않는다.
- 새 실행은 현재 develop 배포 이미지와 같은 버전의 운영 진입점을 사용한다. 오래 실행 중인 작업은 시작 시점 버전을 유지한다.

```bash
sudo systemctl list-timers --all 'jobis-dev-collector*'
sudo systemctl start jobis-dev-collector.service
sudo journalctl -u jobis-dev-collector.service -n 100 --no-pager
sudo -u jobis-builder bash /var/lib/jobis/dev/current/collector/run-collector.sh status
```

최초 연결 시험은 예약을 켜기 전에 아래처럼 출처·원문 수를 제한할 수 있다.
설정 파일과 `enable` 준비가 필요하며, 이 시험을 전체 출처 성공으로 표시하지 않는다.

```bash
sudo -u jobis-builder bash /var/lib/jobis/dev/current/collector/run-collector.sh run --sources rallit --detail-source rallit --detail-limit 10
```

상태는 볼륨의 `collector_operations/status.json`, 실행별 근거는 `runs/<run_id>.json`에 보관한다.
`last_success_at`은 요청한 출처·해당 원문 처리의 정상 완료 시각이다. `last_data_at`은
공고의 관찰 시각이 갱신된 실행 시각이며, 부분 실패에서도 바뀔 수 있다. 둘을 혼동하지 않는다.
원문·이미지·예외 전문은 상태 JSON에 넣지 않는다. 정상 종료만으로 전체 자료의 최신성·완전성을 보장하지 않는다.
실패 알림은 systemd 실패 상태와 journal에 남으며, 팀 메시지 전송은 별도로 설정하지 않았다.

## 중지·복구와 경계

```bash
sudo systemctl disable --now jobis-dev-collector.timer jobis-dev-collector-health.timer
sudo systemctl stop jobis-dev-collector.service
```

중지해도 기존 데이터와 소유 기록은 유지한다. 백업 복원은 수집과 API 쓰기를 중지하고 최신 DB도
추가 백업한 뒤 별도 승인 범위에서 수행한다. 소유 파일만 지워 자동으로 공유 DB pull을 재개하지 않는다.
이 운영 코드가 없는 예전 배포로 되돌릴 때는 먼저 위 타이머를 중지한다.
SQLite 스키마를 호환되지 않게 변경하는 배포는 수집 작업을 먼저 종료해야 한다.

공유 DB에서 파생된 개발 DB의 새 행 ID는 PC/GPU DB의 새 ID와 다를 수 있다.
129번 모델 연결은 `(source, source_id)`와 실제 입력 snapshot을 대조해야 하며 행 번호만으로 합치지 않는다.
공유 MySQL 게시와 운영 사이트 공급으로 확대하는 일은 별도 인계·쓰기 권한·DB 정책 확인 후 진행한다.

## 161번 오류 분류와 제한 재검증

`inspect`는 마지막 출처별 관찰을 읽기 전용으로 분류한다. `last_run`을 함께 보며 과거 기록을 현재 성공으로 해석하지 않는다.
`zero_results`는 실제 0건 관찰, `unconfigured`는 careerlink/applyin 감시 대상 0개다.
`policy_blocked`는 재시도나 우회 대상이 아니다. `dependency_missing`, `transport_error`, `collector_error`는 각각 실행 환경·통신·생산자 로직 확인 대상으로 구분한다.

```bash
sudo -u jobis-builder bash /var/lib/jobis/dev/current/collector/run-collector.sh inspect
sudo -u jobis-builder bash /var/lib/jobis/dev/current/collector/run-collector.sh retry-details --posting-ids 15494,15678,15679
```

행 번호는 실행하는 개발 DB에서 확인한 번호다. PC/GPU/중앙 DB 번호를 그대로 쓰지 않는다.
재검증은 기존 error/empty만 1~10건, 작업자 1개, 5분 제한이며 ok/blocked/없는 행이 섞이면 전체 요청을 거부한다.
운영 잠금이 사용 중이면 기다리지 않고 실패 종료한다. 예약 실행 중에는 시작하지 않는다.
사전 사본과 결과는 비공개 볼륨 `collector_operations/retries/<attempt>/before.json`, `receipt.json`에 남는다.
사본에는 당시 HTML·예외가 들어가므로 Git·공개 로그로 옮기지 않는다. receipt에는 상태·시각·사본 해시만 남는다.
재검증 성공은 원문 회복일 뿐 전체 수집 성공 시각을 갱신하지 않는다.

AI API와 정기 작업자의 새 naive 저장 시각은 Asia/Seoul로 맞췄다. 기존 UTC/KST 혼재 값은 자동 변환하지 않는다.
정기 원문 작업자도 1개로 낮추고 15분 처리 예산/600건 한도는 유지한다. 전체 배치 처리량은 다음 예약 실행에서 확인한다.
상세 결정·잔여 인계는 [ADR-0050](../../docs/adr/0050-collector-error-recovery.md), [TS-0007](../../docs/records/troubleshooting/0007-collector-runtime-errors.md)에 있다.

## 수집 후 공고 분석 (GPU 작업자, 332번)

관련: S15P31B103-332, [ADR-0148](../../docs/adr/0148-daily-posting-analysis-gpu-queue.md).

위 수집이 넣은 새 공고는 GPU 작업자가 개발 AI의 분석 대기열에서 가져가 분석한다. 결과는 같은 개발 수집 DB의 `posting_analysis`에 들어가고, 공고 상세·표 보기·맞춤 추천이 중앙 분석보다 먼저 읽는다. 공유 MySQL·운영에는 올리지 않는다.

- **주기:** 작업자가 30분마다 대기 수를 확인한다. 대기 공고가 있을 때만 Device0에 모델을 띄우고, 분석이 끝나면 내린다.
- **대상:** 진행 중 공고 중 같은 주소의 성공 분석이 로컬·중앙 어디에도 없는 직무다. 최근 공고부터 처리한다.
  - 모델이 실패한 직무는 3일 뒤, 원문이 없어 입력을 못 만든 직무는 6시간 뒤에 다시 받는다.
- **확인:**
  - GPU: `bash gpu_workers.sh status`
  - 서버: 작업자 토큰으로 `GET /api/v1/analysis-worker/pending?limit=1`을 호출하면 대기 수와 로컬 성공·실패 수를 볼 수 있다.

### 처음 켜기 (운영자, 한 번)

1. **GPU (`~/jobis-gpu`):** 토큰을 만든다.
   ```bash
   python worker_token.py analysis
   ```
   - 토큰 원문은 `~/.jobis-workers/analysis.token`(0600)에만 저장된다.
   - 화면에는 `POSTING_ANALYSIS_WORKER_TOKEN_SHA256=<해시>` 한 줄만 나온다. 이 해시는 비밀이 아니지만 Git에 넣지는 않는다.
2. **배포 설정:** 그 한 줄을 `infra/deploy/compose.dev.yml`의 AI `environment`에 넣고 develop에 병합해 배포한다.
   - 해시는 토큰 원문이 아니어서 배포 설정에 둘 수 있다(2026-11-09 적용).
   - 서버 비밀 설정(`/etc/jobis/dev-ai.env`)에 넣어도 되지만, 둘 다 있으면 compose 값이 우선한다.
   - 다음 develop 배포 때 반영돼도 된다.
   - 값이 없으면 작업자 경로는 404이고, 화면은 기존 중앙 분석만 읽는다.
3. **GPU:** ADR-0143 터널(GPU 127.0.0.1:30443 → 개발 서버 127.0.0.1:28443)을 켠다.
   - 터널 키와 계정은 ADR-0143 운영 범위이고, 이 작업에서 새로 만들거나 바꾸지 않는다.
   - `~/.jobis-workers/env`에 `ANALYSIS_WORKER_CONNECT_PORT=30443`을 적는다.
4. **GPU:** 연결을 확인한 뒤 작업자를 시작한다.
   ```bash
   python daily_analysis_worker.py --check
   bash gpu_workers.sh start analysis
   ```

JupyterHub 서버가 내려가면 작업자도 함께 끝난다(우리 계정은 crontab 권한이 없다). 서버를 다시 켠 뒤 4번의 `start`만 다시 실행한다. 이미 실행 중이면 건너뛴다. 중지는 `bash gpu_workers.sh stop analysis`로 하며, 지금 분석 중인 모델 프로세스까지 함께 끝낸다.

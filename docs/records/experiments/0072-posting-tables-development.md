# EXP-0072: 중앙 팀 분석 공고 표의 개발 배포 검증

- **상태:** 완료
- **날짜:** 2026-10-30
- **영역:** ai, web, infra
- **관련:** ADR-0077

## 1. 목적·질문

로컬에서 검증한 팀 모델 결과 기반 공고 표를 실제 develop에 배포하고 중앙 SQL 조회·화면·배포 revision을 확인한다. 사용자 요청에 따라 개발 배포를 수행하며 운영 배포와 추가 모델 추론은 범위 밖이다.

## 2. 가설

기존 중앙 MySQL 분석 소비 계약을 재사용하고 개발 Compose에서만 기능을 활성화하면, 수집 원문·모델 저장 구조를 바꾸지 않고 개발 화면에 표를 표시할 수 있다. Nginx의 새 API 경로도 함께 연결해야 한다.

## 3. 방법

배포 전 개발·운영 release revision, 컨테이너 ID/이미지, 분석 완료·대기 공고의 API 상태를 기준값으로 보관한다. 최신 develop 별도 worktree에 서비스 코드만 포팅하며 로컬 모드·8B 스튜디오·사본 DB·인증 우회를 포함하지 않는다. 관련 Python/웹/배포 검사 후 영역별 커밋, MR, develop 병합, Jenkins 완료와 같은 revision의 공개 HTTPS를 확인한다. 같은 원문 표본에서 표 2개·본문 숨김·이미지 전용 표시·대기 상태를 비교하고 운영 revision/컨테이너 불변을 확인한다.

## 4. 환경

기준 develop 830f057, 별도 feature/posting-team-tables-develop 작업 브랜치. 로컬 Windows 및 제공 개발 서버, 기존 중앙 MySQL 분석 소비자. 실제 비밀값·원문·모델 출력은 Git 제외 .codex-build/develop-posting-tables에만 보관한다. 이전 로컬 시험과 진행 중인 MR139의 실험 번호를 피하여 EXP-0072/ADR-0077을 사용한다. 모델 추론을 실행하지 않으므로 새 시드/GPU 조건은 해당 없음.

## 5. 실행 절차

1. 변경 전 `baseline.py`로 공개 release·health와 컨테이너 ID/이미지, 기존 중앙 분석 조회 상태를 저장했다. 기준 파일은 덮어쓰지 않았다.
2. `services/ai`에서 `python -X utf8 -m pytest -q`, 변경 파일 Ruff, `apps/web`에서 ESLint·Prettier와 개발 HTTPS origin의 정적 빌드를 실행했다. Linux 임시 경로에서는 `infra/deploy/test-deploy.sh`를 모의 명령으로 검증했다.
3. 영역별 커밋을 MR !140으로 develop에 병합했다. 병합 revision `06a428ad239c71a442e0dfec642ca3df960eff03`, Jenkins develop #104의 종료와 동일 revision을 확인했다.
4. `python -X utf8 .codex-build/develop-posting-tables/verify-deployed.py 06a428ad239c71a442e0dfec642ca3df960eff03`으로 실제 HTTPS API와 Edge 화면을 확인했다. 요청 가로채기나 API 모의 응답은 사용하지 않았다.
5. 원본 증거는 Git 제외 `deployed-06a428ad.json`, `jenkins-104.log`, `develop-html-1440.png`, `develop-html-390.png`, `develop-structured.png`, `develop-image.png`에 보관했다. 실행 스크립트와 초기 기준 파일도 같은 로컬 증거 폴더에 있다.

## 6. 사전 검증 결과

- 개발 baseline revision: 830f0576a0a151393e6c4632ccf88080389b6a1f, 운영 baseline revision: f710b8c775fd753dc00eec7b698b0a9017b3e276. 각 웹/API/AI health 200. 기존 개발 분석 API는 central_mysql·8B G1-500, 25 ok/6 pending. 새 표 API는 연결 전 401이었다.
- 관련 AI 168개 통과 후 전체 검사에서 Windows cp949로 기존 encoding 미지정 파일 읽기 시험 1개 실패. 제품 코드를 바꾸지 않고 `python -X utf8 -m pytest -q`로 최종 **881 passed, 10 skipped**. 새로운 표 관련 파일 Ruff 통과, main.py의 기존 BLE001 2건 유지.
- 웹 전체 ESLint·변경 파일 Prettier·개발 HTTPS origin의 **46페이지 빌드** 통과. 로컬 인증 우회·배너·루프백 URL 없음. 1440/390px 합성계약 UI에서 두 표·직무별 분리·부분 미확인/충돌 표시·GET만·pageerror/overflow 없음.
- 실제 Compose config에서 dev만 POSTING_FORMAT_ENABLED=1, prod 미설정. 기존 AI network·API 개발 DB network 유지. Nginx 라우팅 7경로 확인.
- Git Bash에서 모의 배포 검사는 flock 부재로 실패. 같은 최종 스크립트의 임시 Linux 모의 검사에서는 exit 0. 실제 Docker/DB/배포를 실행하는 검사가 아니며 별도 임시 경로와 모의 명령을 사용했다.
- 자체 리뷰로 이미지 호스트의 loopback·비정상 URL·브라우저 정규화 우회를 거절하고 회귀를 추가했다. 원본 내용과 중앙 분석 결과의 의미 정확성을 완전 검증했다고 표시하지 않는다.

## 7. 실제 개발 배포 결과와 해석

- MR !140 병합과 Jenkins develop #104 **SUCCESS** 확인. 소요 시간 623,933ms, 서버 AI 검사 **882 passed, 9 skipped**. 로컬과 서버의 실행 플랫폼에 따른 skip 차이를 구분했다. 검사·이미지 빌드·데스크톱 preview 빌드·개발 백업/배포·preview 게시가 완료됐다.
- 공개 개발 release와 웹/API/AI 이미지 revision이 모두 위 병합 revision과 일치했다. 웹/API/AI health는 모두 200, 세 컨테이너 모두 healthy. 개발 AI의 `POSTING_FORMAT_ENABLED=1`, 로컬 snapshot 모드는 미설정이었다.
- 실제 중앙 분석이 완료된 HTML 표본 1건은 기존 8B G1-500 저장 결과에서 12개 표 값을 제공했다. `analysisSource=central_mysql`, 추가 모델 호출 0, `inputSnapshotVerified=false`, `publicationAllowed=false`를 확인했다.
- 실제 1440/390px 화면 모두 **표 2개·본문 0·가로 넘침 없음**. 분석 완료 구조화 표본도 표 2개·본문 0. 이미지 전용 표본은 표 0개와 실제 로드된 원본 이미지 1개(920×3557)를 표시했다.
- 구조화 미분석 표본은 `pending`을 유지하며 확인된 원문 필드만 `structured_source`로 제공했다. HTML 미분석 표본도 대기이며 표를 만들어 성공으로 표시하지 않았다. 브라우저 pageerror 0, 잘못된 쓰기/루프백 요청 0. 표 API의 POST는 405로 거절되어 읽기 전용임을 확인했다.
- 운영 공개 release와 웹/API/AI 컨테이너 ID·이미지 ID는 최초 기준값과 동일했다. master 병합·운영 배포·중앙 DB 쓰기·추가 모델 추론을 실행하지 않았다.

중앙 분석 소비 계약을 유지하면서 실제 개발 화면의 표 표시를 검증했다. 스키마 변경·추론 작업자는 없다. MR139와 공유하는 PostingContent/types/main의 변경은 최소 추가로 제한하고 로고·원문 갱신 구현을 가져오거나 덮지 않았다. 기능/API/프록시/개발 플래그를 하나의 MR로 반영했다. 문서의 목적·가설·방법과 사전 검사는 배포 전 작성했으며 이 절은 성공 증거를 확인한 후 보완했다. 사용자 이전 Jira 등록 제외 요청은 유지하며 관련 진행 이슈만 조회했다.

## 8. 한계

미분석 공고는 대기로 유지되고 모델 스키마에 없는 조건은 확인 필요다. GPU 재추론·자동화·새 저장 원장을 구현한 것이 아니다. 현재 인용 일치는 최신 전체 snapshot·게시 승인·독립 사람 검수가 아니다. 실제 화면 검증은 HTML·구조화·이미지·대기 유형의 소수 표본이며 전체 공고의 의미 정확도나 처리량을 측정한 결과가 아니다. 이 문서와 작업 일지의 완료 기록은 별도 후속 MR로 반영하므로 그 문서 revision과 최초 기능 배포 revision을 구분한다.

## 9. 결론

실제 develop 배포와 중앙 MySQL 저장 결과의 HTTPS 표 표시 검증을 완료했다. 추가 추론 없이 기존 팀 모델 결과를 소비하며 이미지 전용·대기·부분 불확실 상태를 보존한다. 운영은 변경되지 않았다.

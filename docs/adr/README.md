# ADR (Architecture Decision Record)

되돌리기 어려운 기술 결정을 **왜** 그렇게 했는지 기록합니다. 나중에 합류한 사람(그리고 AI 도구)이 맥락을 잃지 않게 하는 것이 목적입니다.

## 작성 기준

- 프레임워크·DB·인프라 선택, 모듈 경계, API 공통 규칙처럼 바꾸는 비용이 큰 결정
- 파일명: `NNNN-kebab-case-title.md` (번호는 순서대로 증가)
- [템플릿](0000-template.md)을 복사해서 작성
- 결정을 바꿀 때는 기존 ADR을 수정하지 않고 새 ADR을 쓴 뒤, 기존 ADR 상태를 `대체됨 (ADR-NNNN)`으로 바꿉니다.

## 목록

| 번호 | 제목 | 상태 |
| --- | --- | --- |
| [0001](0001-monorepo-structure.md) | 모노레포 디렉터리 구조 | 제안 (`services/runner` 추가는 ADR-0011) |
| [0002](0002-web-frontend-stack.md) | 웹 프론트엔드 기술 스택 | 승인 |
| [0003](0003-initial-implementation-baseline.md) | 초기 데스크톱과 서버 구현 기준 | 승인 (인프라 ADR-0004, DB ADR-0006, 개인 저장 경계 ADR-0007, 데스크톱 우선 구현 ADR-0010, 인증 ADR-0014, CI/CD ADR-0015로 일부 대체) |
| [0004](0004-ssafy-provided-infrastructure.md) | SSAFY 제공 서버 사용과 추가 지출 제한 | 승인 |
| [0005](0005-system-communication-boundaries.md) | 시스템 모듈과 통신 경계 | 승인 (개인 저장·실행 경계 ADR-0007, PC 실행기 배치 ADR-0010으로 일부 대체) |
| [0006](0006-mysql-database.md) | 데이터베이스로 MySQL 선택 | 승인 (개인 원본 제외 범위 ADR-0007로 대체) |
| [0007](0007-central-storage-and-pc-execution.md) | 중앙 개인 자료 저장과 PC 실행 경계 | 승인 (PC 실행 경계 ADR-0010으로 일부 대체) |
| [0008](0008-job-posting-collector.md) | 공고 수집기와 AI 서버 초기 구성 | 제안 |
| [0009](0009-collector-shared-mysql.md) | 수집 결과를 공유 MySQL 수집기 전용 표로 공유 | 제안 |
| [0010](0010-web-first-server-auto-apply.md) | 웹 우선 구현과 서버 자동 지원 실행 | 승인 |
| [0011](0011-runner-service.md) | 자동 지원 실행기 서비스 분리 | 승인 |
| [0012](0012-site-session-storage.md) | 채용 사이트 세션 저장 매체 | 승인 |
| [0013](0013-posting-hybrid-semantic-search.md) | 공고 검색에 오픈소스 임베딩 하이브리드 검색 도입 | 제안 |
| [0014](0014-local-email-password-authentication.md) | 자체 이메일 비밀번호 우선 구현과 Google 로그인 후속 추가 | 승인 |
| [0015](0015-jenkins-dev-prod-cicd.md) | Jenkins 기반 개발·운영 자동 배포 | 승인 (개발 DB 배치는 ADR-0016으로 일부 대체) |
| [0016](0016-ec2-development-mysql.md) | EC2 개발 전용 MySQL과 운영 DB 분리 | 대체됨 (ADR-0018) |
| [0017](0017-mattermost-deployment-notifications.md) | Mattermost 배포 결과 알림 | 승인 |
| [0018](0018-database-snapshot-promotion.md) | 개발 DB 스냅샷의 운영 자동 반영 | 승인 |
| [0047](0047-google-oidc-login.md) | Google OIDC 로그인과 명시적 계정 연결 | 승인 |

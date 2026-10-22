# ADR-0017: Mattermost 배포 결과 알림

- **상태:** 승인
- **날짜:** 2026-10-22
- **결정자:** 사용자 (2026-10-22 Incoming Webhook 제공 및 나머지 연동 설정 요청)

## 배경

개발·운영 배포 결과를 Jenkins 화면에 접속하지 않고 팀 Mattermost 채널에서 확인해야 한다. 기존 파이프라인은 검사·빌드 이후 백업·배포·상태 확인을 수행하지만 결과를 Jenkins 로그에만 기록한다. 사용자가 기존 Mattermost의 Incoming Webhook을 제공하고 앞서 안내한 플러그인·인증정보·파이프라인 연동을 요청했다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| Mattermost Notification 플러그인 | Jenkins Pipeline 단계로 전송하며 색상·메시지·오류 처리를 제공 | Jenkins 플러그인 유지 관리 필요 |
| HTTP 요청 스크립트 | 추가 Jenkins 플러그인 없이 구현 가능 | JSON 인코딩·전송 제한 시간·응답 처리를 직접 관리 |

## 결정

- Mattermost Notification 플러그인과 제공된 Incoming Webhook을 사용한다. 별도 Mattermost 서버나 유료 서비스를 추가하지 않는다.
- 실제 웹훅 URL은 Jenkins Secret text credential `mattermost-webhook`에 저장한다. 저장소에는 credential ID와 운영 방법만 기록한다.
- `Jenkinsfile`의 종료 처리에서 개발·운영, 대상 커밋, 결과와 로그 링크를 보낸다. 배포 스크립트의 상태 확인이 성공한 경우에만 배포 성공으로 알린다.
- 소스 준비·검사·빌드 단계 실패는 배포 미실행으로 구분하고, 배포 단계 실패 시 복원이 성공했다고 추정하지 않는다.
- 알림 전송 오류는 로그에 남기되 원래 CI/CD 결과를 바꾸지 않는다. 실제 사용자 중단은 그대로 전파한다.

## 결과

개발·운영은 같은 웹훅 기본 채널을 사용하고 제목에 환경을 표시한다. 알림은 Jenkins 종료 처리에 의존하므로 컨트롤러·agent 자체 장애를 감시하는 외부 모니터링을 대체하지 않는다. Mattermost 수신 실패 시 자동 재시도나 별도 알림 채널은 이번 범위에 포함하지 않는다. 플러그인 버전·연결 시험·실제 배포 알림 확인은 `docs/cicd/notifications.md`와 MR/Jenkins 실행 기록으로 관리한다.

# Mattermost 배포 결과 알림

`develop`과 `master`의 Jenkins 실행이 끝나면 사용자가 지정한 Mattermost Incoming Webhook의 기본 채널에 결과를 보낸다. 제목은 `[JOBIS / 개발]` 또는 `[JOBIS / 운영]`이며 커밋, 실행 번호, Jenkins 로그·서비스 링크를 함께 표시한다.

## 설정

1. Mattermost에서 알림 채널을 지정해 Incoming Webhook을 생성한다. 웹훅 주소는 메시지를 보낼 수 있는 인증정보이므로 저장소에 기록하지 않는다.
2. Jenkins 관리 → Plugins에서 **Mattermost Notification**을 설치한다. 이번 서버에는 `mattermost` **3.1.3**을 재시작 없이 동적으로 설치하고 active 상태를 확인했다. 새 서버의 기본 설치 목록에도 포함했다.
3. Jenkins 관리 → Credentials → System → Global credentials에서 **Secret text**로 전체 웹훅 URL을 저장한다. ID는 `mattermost-webhook`이다.
4. Jenkins 관리 → System의 Mattermost 채널 설정은 비워 웹훅에 지정된 기본 채널을 사용한다. 전송 URL은 전역 Endpoint 대신 Pipeline의 `withCredentials`에서 전달한다.
5. 알림 코드가 포함된 `Jenkinsfile`을 `develop`에 반영해 개발 배포와 알림을 확인하고, `develop` → `master`로 운영에 반영한다. 직접 push 금지와 MR 규칙을 따른다.

`MATTERMOST_WEBHOOK` 환경 변수는 알림 전송 블록 안에서만 생성한다. 앱 `.env`나 서버 `/etc/jobis/*.env`에 추가하지 않는다. 웹훅 교체는 같은 credential ID의 Secret 값만 변경한다. 코드에 주소를 넣거나 채널을 강제로 덮어쓰지 않는다.

## 결과의 의미

| 상황 | 알림 |
| --- | --- |
| 배포 스크립트의 상태 확인 통과 | 배포 성공 · 상태 확인 통과 |
| checkout 실패 | 소스 준비 실패 · 배포 미실행 |
| 검사·빌드 실패 | 검사·빌드 실패 · 배포 미실행 |
| 백업·배포 단계 실패 | 백업·배포 실패 · 복원 결과는 로그 확인 |
| 배포 단계에서 중단 | 백업·배포 중단 · 서버 상태 확인 필요 |
| 배포 전 중단 | 파이프라인 중단 · 배포 미실행 |
| 성공 플래그 없이 실행 종료 | 배포 완료 미확인 |

백업 실패는 컨테이너 교체 전에도 발생할 수 있다. 실패 알림만 보고 서비스 중단이나 롤백 성공으로 판단하지 않는다. 기존 배포 스크립트의 복원 결과와 현재 실행 버전을 로그에서 확인한다. 알림은 종료 시 한 번 보내며 시작 알림·전체 멘션은 넣지 않는다.

전송 단계는 `failOnError: true`로 실패를 감지한 뒤 예외를 별도로 기록해 원래 CI/CD 결과를 유지한다. 사용자가 실행을 중단하는 예외는 그대로 전파한다. 알림 실패를 이유로 이미 성공한 배포를 되돌리지 않는다.

## 검증

- Jenkins Declarative linter: `Jenkinsfile successfully validated.`
- `infra/jenkins/test-notifications.groovy`: 개발·운영 성공 2개, 실패·중단·미확인 상태 7개, 전송 실패 시 기존 SUCCESS/FAILURE 유지 2개를 검증했다. 이 시험은 메시지를 실제 발송하지 않는다.
- [연결 시험 #1](https://k15b103.p.ssafy.io:38443/job/jobis-mattermost-validation/1/): 실제 Jenkins agent에서 저장된 credential과 `mattermostSend`를 사용해 `[연결 시험]` 메시지를 보내고 SUCCESS를 확인했다. 실제 서비스 배포·DB 변경은 수행하지 않았다. 플러그인은 Mattermost의 HTTP 200 응답을 성공으로 판단한다.
- 연결 시험은 실제 개발·운영 배포 알림 검증과 구분한다. 병합 후 실행 번호·결과는 해당 MR과 Jenkins 실행 기록에서 확인한다.

테스트 스크립트는 Jenkins 플러그인 classpath가 있는 Groovy에서 실행한다. Jenkinsfile 원문을 `jenkinsfileSource` binding으로 전달하거나 첫 번째 인자로 파일 경로를 전달한다. Pipeline 본문은 실행하지 않고 문구 생성과 전송 오류 처리만 검증한다.

## 알림이 보이지 않을 때

1. Jenkins 콘솔에서 `Mattermost 알림 전송 실패`가 있는지 확인한다. 원래 빌드가 성공이어도 알림은 실패할 수 있다.
2. `mattermost` 플러그인이 active인지, `mattermost-webhook` credential이 존재하는지 확인한다.
3. Mattermost 웹훅의 채널·활성 상태와 Jenkins 서버의 HTTPS 연결을 확인한다. 웹훅 URL을 로그에 출력하지 않는다.
4. 서버 재설치 후에는 credential을 별도로 복원한다. Jenkinsfile만 복원하면 비밀 값이 자동으로 생성되지 않는다.

관련 결정: [ADR-0017](../adr/0017-mattermost-deployment-notifications.md). 공식 문서: [Incoming Webhook](https://docs.mattermost.com/developers/integrate/webhooks/incoming), [Pipeline 알림 단계](https://www.jenkins.io/doc/pipeline/steps/mattermost/).

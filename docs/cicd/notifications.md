# Mattermost 배포 결과 알림

`develop`과 `master`의 Jenkins 실행이 끝나면 사용자가 지정한 Mattermost Incoming Webhook의 기본 채널에 결과를 보낸다. 제목은 `[JOBIS / 개발]` 또는 `[JOBIS / 운영]`이며 커밋 해시·메시지, 실행 번호, Jenkins 로그·서비스 링크를 함께 표시한다.

커밋 메시지는 checkout 직후 배포 대상 `REVISION`에서 `git log -1 --format=%B`로 읽은 제목과 본문이다. 여러 커밋의 목록이 아니라 해당 커밋 하나의 메시지이며, merge commit이면 그 merge commit의 메시지를 표시한다. Markdown·멘션으로 해석되지 않도록 코드 블록으로 표시한다. 긴 메시지는 Mattermost에서 접힐 수 있어 커밋 제목을 알림 본문 앞부분에 둔다. checkout 또는 메시지 조회에 실패하거나 메시지가 비어 있으면 `확인 불가`를 표시한다. 메시지 조회 실패는 기존 CI/CD를 중단하지 않으며 사용자 중단은 그대로 전파한다.

알림 제목 아래에는 다음 정보를 함께 표시한다. 커밋 메시지의 제목·본문은 기존대로 유지한다.

- **변경 작성자**: 배포 SHA와 정확히 일치하는 병합 MR을 찾고, 해당 MR의 원본 커밋 `author_name`을 중복 제거해 표시한다. squash나 자동 병합 커밋의 봇 이름으로 원본 작성자를 대신하지 않는다. Git에 설정된 이름이므로 실명 인증 정보는 아니다.
- **병합 계정**: 해당 배포 MR을 실제로 병합한 GitLab 계정 이름이다. 자동화 토큰으로 병합하면 `jobis-jenkins-status`와 같은 봇 계정이 표시된다.
- **배포 MR·MR별 작성자**: 배포 MR 링크와 원본 작업 MR별 제목·작성자를 표시한다. 운영 MR에 여러 개발 MR이 포함되면 각 원본 MR까지 재귀적으로 조회한다. 상위 브랜치를 동기화한 merge commit 자체는 작성자에 포함하지 않는다.

목록은 MR 최대 10개, 각 작성자 목록 최대 12명이며 초과분은 개수와 배포 MR 링크로 안내한다. 이름·제목의 Markdown과 멘션을 무효화한다. API 요청은 요청당 최대 5초, 조회 예산 30초와 요청·페이지·재귀 수 제한을 적용한다. API 오류나 불명확한 MR 연결은 `확인 불가`로 표시하고 기존 배포와 알림을 계속한다. 사용자 중단은 그대로 전파한다.

2026-10-23 사용자가 커밋 메시지 표시를 요청했다. 이번 변경 범위는 `Jenkinsfile`, `infra/jenkins/test-notifications.groovy`, 이 문서의 알림 표시·관련 검증이며 공용 CI 알림 코드 변경 예외로 기록한다.

같은 날 사용자가 원본 작성자·병합 계정 추가를 요청했다. `Jenkinsfile`, `infra/jenkins/notification_authors.py`와 관련 Python·Groovy 검증, `infra/deploy/ci.sh`의 검증 연결, 이 문서까지 공용 CI 알림 변경 범위를 확장한다.

## 설정

1. Mattermost에서 알림 채널을 지정해 Incoming Webhook을 생성한다. 웹훅 주소는 메시지를 보낼 수 있는 인증정보이므로 저장소에 기록하지 않는다.
2. Jenkins 관리 → Plugins에서 **Mattermost Notification**을 설치한다. 이번 서버에는 `mattermost` **3.1.3**을 재시작 없이 동적으로 설치하고 active 상태를 확인했다. 새 서버의 기본 설치 목록에도 포함했다.
3. Jenkins 관리 → Credentials → System → Global credentials에서 **Secret text**로 전체 웹훅 URL을 저장한다. ID는 `mattermost-webhook`이다.
4. Jenkins 관리 → System의 Mattermost 채널 설정은 비워 웹훅에 지정된 기본 채널을 사용한다. 전송 URL은 전역 Endpoint 대신 Pipeline의 `withCredentials`에서 전달한다.
5. 알림 코드가 포함된 `Jenkinsfile`을 `develop`에 반영해 개발 배포와 알림을 확인하고, `develop` → `master`로 운영에 반영한다. 직접 push 금지와 MR 규칙을 따른다.

`MATTERMOST_WEBHOOK` 환경 변수는 알림 전송 블록 안에서만 생성한다. 앱 `.env`나 서버 `/etc/jobis/*.env`에 추가하지 않는다. 웹훅 교체는 같은 credential ID의 Secret 값만 변경한다. 코드에 주소를 넣거나 채널을 강제로 덮어쓰지 않는다.

작성자 조회는 기존 Jenkins Secret text `gitlab-api`를 조회 블록 안에서만 `GITLAB_API_TOKEN`으로 바인딩한다. 새로운 앱 환경 변수나 credential은 추가하지 않는다. 토큰은 명령 인자가 아닌 환경 변수로 전달하고, 고정 GitLab API 외부로의 리다이렉트를 거부한다. API 응답 본문·오류의 상세 문자열·이메일은 알림과 로그에 출력하지 않는다.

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

2026-10-23 커밋 메시지 표시 변경의 사전 검증은 Jenkins Declarative linter와 기존 Jenkins 플러그인 classpath의 Groovy 검증을 통과했다. 제목·여러 줄 본문·한글·특수문자·빈 메시지, 조회 실패 시 계속 실행·사용자 중단 전파, 알림 함수에 전달된 메시지와 기존 성공·실패 처리를 확인했다. 사전 검증에서는 알림 전송을 시험 함수로 대체했다. 이후 사용자가 커밋·push·병합·실제 알림 반영과 작업 브랜치 삭제를 명시 요청했으며, 실제 병합 SHA·Jenkins 실행·Mattermost 전송 확인은 해당 MR의 검증 기록으로 구분한다.

테스트 스크립트는 Jenkins 플러그인 classpath가 있는 Groovy에서 실행한다. Jenkinsfile 원문을 `jenkinsfileSource` binding으로 전달하거나 첫 번째 인자로 파일 경로를 전달한다. Pipeline 본문은 실행하지 않고 문구 생성과 전송 오류 처리만 검증한다.

원본 작성자 추적은 `python3 -m unittest discover -s infra/jenkins -p 'test_notification_*.py'`로 검증하며 실제 CI 검사에 포함한다. 개발 MR, 운영 MR의 중첩·squash, 중복 이름, 불명확한 연결, 실패 시 비밀 정보 비노출과 기존 알림 유지, 표시량 제한을 검증한다. Groovy 검증은 조회 credential·UTF-8 전달·조회 실패·사용자 중단·최종 알림 전달을 함께 확인한다. 실제 GitLab MR !42·!43과 현재 개발 배포 기록으로 원본 작성자 추적도 대조한다. 실제 신규 배포와 전송 결과는 병합 후 해당 MR에 기록한다.

## 알림이 보이지 않을 때

1. Jenkins 콘솔에서 `Mattermost 알림 전송 실패`가 있는지 확인한다. 원래 빌드가 성공이어도 알림은 실패할 수 있다.
2. `mattermost` 플러그인이 active인지, `mattermost-webhook` credential이 존재하는지 확인한다.
3. Mattermost 웹훅의 채널·활성 상태와 Jenkins 서버의 HTTPS 연결을 확인한다. 웹훅 URL을 로그에 출력하지 않는다.
4. 서버 재설치 후에는 credential을 별도로 복원한다. Jenkinsfile만 복원하면 비밀 값이 자동으로 생성되지 않는다.

관련 결정: [ADR-0017](../adr/0017-mattermost-deployment-notifications.md). 공식 문서: [Incoming Webhook](https://docs.mattermost.com/developers/integrate/webhooks/incoming), [Pipeline 알림 단계](https://www.jenkins.io/doc/pipeline/steps/mattermost/).

## 분리된 후속 검증의 알림 (ADR-0178)

공통 알림·작성자 조회·새 커밋 감시는 `infra/jenkins/pipeline_steps.groovy`를 두 job에서 불러온다. main은 배포 직후 검사·앱 확인 진행 중 알림을 보내고, 별도 후속 job은 실패 때만 다시 알린다. 성공한 EXE 재사용도 앱 확인 완료로 취급한다. 문서 생략과 최신 커밋 인계는 배포 성공으로 꾸며 알리지 않는다. GitLab `jobis/post-deploy`는 pending/running/success/failed/canceled를 따로 표시한다. 상태 API는 기존 gitlab-api 토큰을 고정 API에만 보내고 리디렉션을 거부한다. 보고 실패가 실제 시험 결과를 바꾸지는 않으며 Jenkins 후속 job을 직접 확인한다.

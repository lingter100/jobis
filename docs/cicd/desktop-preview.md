# 데스크톱 시험 앱 자동 빌드·게시

관련: S15P31B103-223 · [ADR-0070](../adr/0070-desktop-preview-ci.md) · [EXP-0050](../records/experiments/0050-desktop-ci.md).

## 실행 흐름

개발 변경은 웹 이미지·백업·배포 뒤 별도 `jobis-post-deploy`에서 서비스 시험과 앱 입력 대조를 수행한다([ADR-0178](../adr/0178-cicd-post-deploy-and-desktop-inputs.md)). Git 입력·공개 origin·OAuth 설정과 현재 공개 EXE 해시가 같으면 기존 앱을 유지한다. 앱 입력이 달라졌거나 비공개 입력 기록이 없으면 `prepare.sh`로 새 EXE를 만들고 같은 SHA의 실제 웹 배포를 확인한 뒤 `publish.sh`로 게시한다. 새 커밋이 올라오면 준비 중인 작업은 양보하며 게시 중에는 중단하지 않는다. master는 앱을 만들지 않는다. 이번416 요청에서는 코드와 MR만 공유하고 실제 job 등록·게시를 하지 않았다.

프리뷰 builder는 CPU 2·메모리 4GiB 제한을 유지하고 NSIS 7-Zip 압축 수준을 5로 고정한다. 회사 이미지처럼 이미 압축된 정적 파일이 늘어도 최고 압축의 메모리 급증이 개발 배포를 막지 않게 하며, 공용 캐시 삭제나 다른 서비스의 빌드 설정 변경으로 우회하지 않는다. 실제 전후 결과는 [EXP-0075](../records/experiments/0075-desktop-preview-compression-memory.md)를 따른다.

개발 PC가 켜져 있을 필요는 없다. 기존 Linux agent가 digest로 고정한 Wine 빌드 이미지를 사용하며, 앱 안의 웹 화면은 같은 SHA의 dev 웹 이미지에서 추출한다. 빌드 컨테이너에는 소스 일부·공개 정적 화면·도구 캐시만 전달한다. DB/서버 인증 정보는 전달하지 않는다. 추가 프레임워크나 별도 CI 서비스는 사용하지 않는다.

## 버전과 재실행

- 첫 자동 버전은 현재 공개 221 다음인 `0.1.0-preview.222`부터 시작한다. 이후 실제로 새 앱을 생성하는 SHA에만 번호를 배정한다.
- 앱 표식·package.json·파일명·latest JSON에 같은 버전을 넣고 Windows 파일 속성에는 `0.1.0.222`처럼 연결한다. Git의 버전 파일은 자동 커밋하지 않는다.
- 같은 SHA의 Jenkins 재실행은 예약 번호와 검증된 exe를 재사용한다. `builtAt`과 파일 SHA256도 유지한다. 실패한 예약 번호는 다른 SHA에 돌려주지 않으므로 번호가 건너뛸 수 있다.
- 문서만 변경된 개발 빌드는 생략한다. API만 바뀌어 앱 입력이 같으면 웹 SHA가 달라도 원본 앱 버전·SHA를 유지한다. 비공개 published-inputs 기록과 실제 공개 파일 해시를 대조하므로 입력 동등성을 확인하지 못하면 새로 만든다. 입력 해시·OAuth 설정은 공개 manifest에 넣지 않는다.
- `settings.mjs`의 기본값은 로컬 시험용이다. CI는 `JOBIS_DESKTOP_VERSION`으로 예약 값, 개발 환경 파일의 `GOOGLE_OAUTH_DESKTOP_CLIENT_ID`와 `GOOGLE_OAUTH_DESKTOP_CLIENT_SECRET`으로 PC 로그인 코드 교환 값을 받아 컴파일 시 문자열로 고정하며 실행 PC 환경 변수로 바뀌지 않는다. 후자는 공개 클라이언트 패키지에서 추출 가능하므로 서버 인증 비밀로 사용하지 않는다.

## 최초 서버 준비

기존 Jenkins 빌드 사용자가 존재하는 서버에서 관리자가 한 번 실행한다.

```bash
sudo bash infra/desktop/setup-host.sh
```

`/var/lib/jobis-desktop-preview`는 버전 예약과 준비된 파일·캐시를 보존하는 비공개 작업 공간이다. `versions.json`은 workspace 정리나 Jenkins 빌드 이력 삭제와 별개로 보존·백업해야 한다. `/var/www/jobis-downloads/web-preview`와 그 `releases` 디렉터리만 기존 빌드 사용자에게 쓰기를 허용한다. 이전 파일 내용과 Nginx 설정은 이 초기화 스크립트로 바꾸지 않는다. 새 sudoers 권한이나 GitLab 토큰은 필요 없다.

Jenkins가 사용하는 명령은 다음과 같다. 수동 실행에서도 준비와 게시 순서를 바꾸지 않는다.

```bash
bash infra/deploy/ci.sh dev
bash infra/desktop/prepare.sh "$REVISION"
# 기존 백업·웹 배포가 성공한 다음
bash infra/desktop/publish.sh "$REVISION"
```

준비 결과는 `apps/desktop/release/web-preview/`에 복사되어 Jenkins artifact로 보관한다. 별도 검증 환경은 `JOBIS_DESKTOP_STATE_DIR`로 예약 상태를 분리한다. 이 변수와 빌드 전용 입력은 루트 `.env.example`에 설명한다. 데스크톱 OAuth client ID는 API audience 검증에도 필요하므로 `/etc/jobis/dev.env`와 `/etc/jobis/prod.env`에 두며, [PC 앱 Google 로그인 설정](desktop-google-oauth.md)을 따른다.

## 실패와 복구

검사·exe 준비는 웹 배포 뒤이므로 실패해도 웹은 이미 반영됐다. 이 경우 전체 검증 기준은 갱신하지 않는다. 웹 배포 자체가 실패하면 후속 job을 예약하지 않고 exe를 게시하지 않는다. 게시 직전에는 공개 웹 SHA와 준비 파일의 전체 해시·크기·버전을 검사하며, 현재 앱보다 낮은 버전의 늦은 작업은 거부한다. 게시 후 HTTPS JSON과 실제 exe 전체 SHA256 검사에 실패하면 직전 공개 링크로 되돌린다. 웹 배포 성공과 데스크톱 게시 실패는 Jenkins 알림에서 구분한다.

같은 SHA의 준비 파일이 변조되거나 예약 파일이 손상되면 임의 초기화·재빌드를 하지 않고 실패한다. 기존 공개 파일, Jenkins artifact, 백업을 대조해 복구한다. 공개 버전의 파일을 다른 내용으로 덮어쓰지 않는다. 수동 파일 롤백은 기존 `publish-web-preview.sh`에 보존된 exe·해시·JSON을 전달하며 웹 배포 롤백과 구분한다.

이전 공개 파일과 SHA별 준비 결과는 자동 삭제하지 않는다. 서버 용량과 백업을 점검하며 보존 정책을 별도로 합의한다. 공개 파일을 지우면 해당 버전 고정 URL이 더는 동작하지 않는다.

## 검증과 한계

`python3 -m unittest discover -s infra/desktop -p 'test_*.py'`는 버전 재사용·동시 예약·상태 손상·파일 변조·배포 SHA·역전 게시·HTTP 실패 후 복구를 검사한다. Node 버전 주입/정적 경로와 Google OAuth PKCE·loopback·IPC 검사는 빌드 컨테이너에서도 실행한다. Windows에서는 `version-smoke.mjs`, `smoke.mjs` 및 실제 portable 실행을 별도로 확인한다.

이 자동화는 새 파일 생성·게시까지다. 사용자 PC에서 설치나 실행 중인 파일 교체를 자동으로 하지 않는다. 기존 앱은 `/auto-apply/`에서 최신 정보를 읽어 다운로드 버튼을 표시한다. 코드 서명과 실제 지원서 입력/제출 성공은 포함하지 않는다.

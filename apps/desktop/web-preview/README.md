# 전체 웹 Windows 시험 빌드

S15P31B103-219. 현재 `apps/web` 정적 화면을 실행 파일 안에 포함하는 방식 1의 비교용 빌드다.
기존 PC 연결 앱의 진입점·세션·브라우저·배포 설정은 바꾸지 않는다. ADR-0054를 대체하는 출시 결정이 아니다.

## 빌드

Windows x64, Node.js 24 기준. 저장소 루트에서 실행한다.

```powershell
npm --prefix apps/web ci
npm --prefix apps/desktop ci
node apps/desktop/node_modules/electron/install.js
node --test apps/desktop/web-preview/static-files.test.mjs
node apps/desktop/web-preview/build.mjs
node apps/desktop/web-preview/smoke.mjs
```

결과는 `apps/desktop/release/web-preview/Jobis-Web-Preview-<버전>-<소스 SHA>-x64.exe`다.
`build-info.json`과 `.sha256` 파일에 소스·버전·해시를 기록한다. 사용자 PC에는 Node나 별도 서버 설치가 필요 없다.

## 실행과 범위

- 웹의 HTML·JS·CSS·이미지는 `app.asar`에 포함한다. 개발 API는 인터넷 연결이 필요하다.
- Windows Next.js export의 중첩 RSC 파일에는 패키징 복사본에서만 평탄한 요청 경로 별칭을 추가한다. 실제 웹 `out`은 수정하지 않는다.
- Electron 전용 세션 안에서 개발 웹 출처의 정적 요청만 패키지로 처리하고, `/api/`와 외부 요청은 정상 TLS로 전송한다. 파일 경로 이탈·렌더러 Node 접근·임의 프로토콜을 차단한다.
- 기존 브라우저/PC 연결 앱의 로그인은 복사하지 않는다. 로컬 앱 데이터는 별도 사용자 폴더에 보관한다.
- 외부 링크는 기본 브라우저에서 열린다. Google OAuth는 별도 데스크톱 인증 설계와 실제 검증이 필요하다. 일반 로그인 화면과 인증 API 연동 여부는 별도로 기록한다.
- 자동 입력·최종 제출·PC 연결 실행기 통합·Jenkins 자동 패키징·코드 서명·자동 업데이트는 포함하지 않는다.
- 220부터 격리된 preload가 `window.jobisDesktop = { isDesktop: true, version }`를 읽기 전용으로 제공한다. `/auto-apply/`는 앱에서 `현재 데스크톱 앱입니다`, 일반 브라우저에서 다운로드 버튼을 표시한다. 이 값은 인증·인가·자동화 준비 여부의 근거가 아니다.
- portable 시험 앱이므로 설치 없이 실행하며, 서명되지 않은 파일에 Windows 경고가 나타날 수 있다.
- `Alt`로 메뉴를 표시하고 `Ctrl+R`로 새로고침한다. 창을 닫으면 앱을 종료한다.

검증 근거: [EXP-0047](../../../docs/records/experiments/0047-web-desktop-package.md).

`smoke.mjs`는 `win-unpacked`의 앱 본체를 새 비인증 세션으로 열어 검사한 뒤 닫는다. 기존 로그인·개인 데이터는 사용하지 않는다. NSIS portable 래퍼는 Playwright 연결 시간 초과가 발생하므로, 단일 배포 exe는 별도로 실행해 실제 Windows 창을 확인한다.

## 개발 서버 다운로드 (S15P31B103-220)

웹 버튼은 개발 서버의 `/downloads/Jobis-Web-Preview-x64.exe`를 가리킨다. 정적 웹·앱 빌드에 exe를 다시 포함하지 않고 호스트 Nginx가 한 파일만 제공한다. 개발 API에 연결되는 시험 버전이므로 운영용 앱 배포를 뜻하지 않는다.

1. 변경한 앱을 빌드하고 `smoke.mjs`로 검사한다. 일반 웹 분기는 `node apps/desktop/web-preview/browser-smoke.mjs apps/desktop/.web-preview/<빌드번호>/web`으로 확인한다.
2. 버전이 포함된 exe와 `infra/deploy/publish-web-preview.sh`를 서버의 임시 업로드 폴더로 복사한다. `build-info.json`에 기록한 SHA256과 함께 `sudo bash publish-web-preview.sh <exe> <sha256>`를 실행한다. 기존 버전은 보존하며 `current.exe` 링크만 원자적으로 바뀐다.
3. `infra/jenkins/nginx-https.conf`의 개발 서비스 전용 다운로드 location을 기존 서버 설정과 비교해 반영한다. 변경 전 설정을 보존하고 `sudo nginx -t` 성공 후 reload한다. 운영 서비스 설정은 바꾸지 않는다.
4. 웹 변경을 develop MR로 반영하고 개발 배포를 확인한다. `node apps/desktop/web-preview/browser-smoke.mjs --live`는 실제 웹 버튼을 눌러 받은 파일의 크기·SHA256을 로컬 빌드 기록과 비교한다.
5. 파일만 복구할 때는 보존된 이전 exe를 같은 게시 스크립트에 해당 해시와 함께 전달한다. 웹 롤백과 파일 버전 복구는 별개다.

다운로드 응답은 `application/octet-stream`, `Content-Disposition: attachment`, `Cache-Control: no-store`다. 공개 디렉터리 목록·비밀 파일은 제공하지 않는다. 기존 219 앱은 표식이 없으므로 종료하고 220 이상 파일을 실행해야 새 표시를 볼 수 있다. 후속 검증: [EXP-0048](../../../docs/records/experiments/0048-desktop-download.md).

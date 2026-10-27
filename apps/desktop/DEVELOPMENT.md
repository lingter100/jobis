# Windows PC 문항 연결 앱

173 개발용. 웹이 주 화면이며 이 앱은 문항 읽기·사이트 로그인 유지·작업 상태만 처리한다.
현재 사이트는 LG Careers다. 입력·첨부·임시 저장·최종 제출은 아직 앱 기능이 아니다.

## 개발·검증

Node.js 24와 Windows x64 기준이다. 저장소 루트 공용 lockfile은 사용하지 않는다.

```powershell
cd apps/desktop
npm ci
$env:PLAYWRIGHT_BROWSERS_PATH="$PWD/browser"
npm run browser
npm test
npm run test:native
npm start
```

`test:native`는 실제 Electron/Windows 보호 API와 합성 브라우저 세션을 재시작해 검증한다.
일반 채용 계정 로그인이나 실제 공고 수집은 별도 실검증이다.
`npm run package:win`은 브라우저를 포함한 개발용 portable exe를 `release/`에 생성한다.
패키지를 사용하면 Node.js·Playwright를 별도 설치할 필요가 없다.
코드 서명·자동 업데이트·운영 출처 지원은 포함하지 않는다. 실행 파일과 브라우저는 Git에 넣지 않는다.

## 사용자 연결

1. 앱의 **이 PC 연결하기**를 누른다.
2. **웹에서 연결 코드 승인**을 눌러 개발 웹에 로그인하고 표시된 코드를 승인한다.
3. 웹 공고의 문항 화면에서 연결된 PC를 선택하고 문항 확인을 누른다.
4. 필요할 때만 열리는 전용 LG 창에서 처음 한 번 로그인한다. 완료하면 창이 닫히고 백그라운드 수집을 재개한다.
5. 이후 앱을 다시 실행하면 보호 저장한 로그인 상태를 사용한다. 이미 연결된 앱은 트레이에서 시작한다. LG 자체 만료·추가 인증 때는 다시 로그인한다.

고정 연결 대상은 개발 웹 `https://k15b103.p.ssafy.io:28443`다. 임의 서버 주소·실행 코드를 받지 않는다.
기존 Chrome의 로그인은 복사하지 않는다. 기기 자격·사이트 상태는 Windows 사용자 영역의 앱 폴더에
OS 암호문으로 저장한다. 개인정보·쿠키·암호문을 지원 요청이나 Git에 첨부하지 않는다.
연결 해제는 서버 폐기 확인 뒤 이 앱의 보호 파일을 지운다. 웹에서 폐기한 경우 앱이 온라인 복귀하면 지운다.
상태 창의 닫기는 트레이 숨김이다. ‘앱 종료’ 버튼/트레이 메뉴를 선택하면 수집도 중단된다.
일반 문항 수집에는 화면 없는 별도 브라우저를 사용하고, 작업 완료 뒤 브라우저를 닫는다.
사용 중인 Chrome 창·마우스·키보드를 조작하지 않는다. 요청 만료·로그인 대기·취소 상태는 웹에서 확인한다.

세부 계약: [PC 실행 계약](../../docs/contracts/pc-question-agent.md),
결정: [ADR-0062](../../docs/adr/0062-pc-question-device-execution.md), [ADR-0064](../../docs/adr/0064-background-question-auth-window.md).

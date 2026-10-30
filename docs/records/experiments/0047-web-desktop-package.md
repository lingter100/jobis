# EXP-0047: 현재 웹 Windows 앱 패키징 검증

- **상태:** 완료 (Windows 개발 PC)
- **날짜:** 2026-10-28
- **영역:** desktop
- **관련:** [S15P31B103-219](https://ssafy.atlassian.net/browse/S15P31B103-219), [코드 7b653c7](https://lab.ssafy.com/s15-final/S15P31B103/-/commit/7b653c790ce79baaf4c6c1ac7d2b23ace55a3cd3), [TS-0015](../troubleshooting/0015-windows-static-rsc.md). ADR-0054의 대체 결정이 아닌 별도 시험 빌드

## 1. 목적·질문

현재 웹 정적 파일을 Windows 실행 파일에 포함해 화면·탐색·개발 API 연결을 유지할 수 있는지 확인한다.

## 2. 가설

Next.js 정적 export와 Electron의 격리된 세션 프로토콜 처리로 웹 소스 수정 없이 같은 화면을 제공할 수 있다. 웹 자산은 패키지에서 읽고 API는 기존 개발 서버에 요청한다. 인증되지 않은 API의 권한 거부는 정상으로 구분한다.

## 3. 방법

- 기준선: 변경 전 웹 정적 빌드 성공 여부, 기존 desktop 단위 테스트.
- 바꾼 변수: 실행 호스트를 Windows Electron 패키지로 추가한다. 기존 PC 연결 앱은 변경하지 않는다.
- 고정한 조건: origin/develop d3fa8ef, Windows x64, 동일 웹 소스·개발 API.
- 지표: 빌드 성공, 홈페이지·공고·달력·자동 입력·로그인 화면의 로드/이동/새로고침, 정적 요청 실패·JS 오류, 실제 비인증 API 응답, 실행 파일 크기·SHA256.
- 보안 회귀: 렌더러 Node 비활성화, 경로 이탈 차단, 외부 프로토콜 차단, API를 정적 페이지로 대체하지 않는지 확인한다.
- 표본 수: 웹 빌드 1회, 각 화면 1회 이상. 성능 개선이나 실제 지원서 제출 성공을 평가하지 않는다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | Windows x64 개발 PC |
| 소프트웨어 | Node.js 24.19.0, Next.js 16.4.2, Electron 45.0.0, electron-builder 26.18.0 |
| 모델·체크포인트 | 해당 없음 |
| 데이터 버전·해시 | origin/develop d3fa8ef, 개발 API의 비인증 자료 |
| 시드 | 해당 없음 |

## 5. 실행 절차

저장소 루트, 코드 커밋 7b653c7. Windows 단일 실행 파일을 생성한다. 의존성은 각 디렉터리의 기존 lockfile을 사용한다.

```powershell
npm --prefix apps/web ci
npm --prefix apps/desktop ci
node apps/desktop/node_modules/electron/install.js
npm --prefix apps/desktop test
node --test apps/desktop/web-preview/static-files.test.mjs
node apps/desktop/web-preview/build.mjs
node apps/desktop/web-preview/smoke.mjs
```

portable exe는 별도로 실행해 실제 Windows 창을 확인한다. Playwright `_electron.launch`는 NSIS 래퍼에 연결하지 못해 60초 시간 초과가 발생했으며, 이는 앱 실행 실패와 구분했다. Windows UI에서 임시 경로에 압축 해제된 앱의 홈페이지·공고 표시를 직접 확인했다.

## 6. 결과

| 조건 | 측정 | 결과 |
| --- | --- | --- |
| 기준선 웹 빌드 | Next 정적 생성 | 29/29 성공 |
| 기존 PC 연결 앱 | 단위 시험 | 4/4 통과 |
| 보정 전 앱 | 동일 5개 화면·이동 중 정적 404 | 106회, 고유 경로 17개 |
| 보정 후 앱 | 같은 시험의 정적 실패 / JS 예외 | 0 / 0 |
| 패키징 회귀 | 경로 경계·RSC 별칭·외부 URL 시험 | 3/3 통과 |
| 화면 | 홈·공고·달력·자동 입력·로그인 | 5/5 HTTP 200, 패키지 출처 확인 |
| 탐색 | 클라이언트 상태 유지 / 새로고침 | 둘 다 통과 |
| 실제 개발 API | 공고 조회 | HTTP 200, 최초 7,056건 / 최종 7,123건 |
| 비인증 API | 회원 확인 / CSRF 발급 | HTTP 401 / 200 |
| 렌더러 보호 | Node 비활성화·격리·sandbox·webSecurity | 모두 확인 |
| 패키지 내용 | Windows RSC 별칭 | 27개, 기존 out 불변 |
| 단일 exe 실행 | portable 압축 해제·Windows 창 | 홈페이지와 공고 목록 확인 |

원본 결과 위치: Git 제외 `apps/desktop/release/web-preview/`의 `build-info.json`, `smoke-result.json`, `smoke-before-rsc-fix.json`, `home.png`, `jobs.png`, `calendar.png`, `auto-apply.png`, `auth.png` 및 exe 옆 `.sha256`. 최종 파일명은 소스 커밋 7b653c79를 포함한다.

최종 파일: `Jobis-Web-Preview-0.1.0-preview.219-7b653c79-x64.exe`, 114,111,415 bytes.
SHA256: `07c612cf9a46155170db962dcf3a667fddc47fef38b6e6179b241e8eb7f9809b`.
빌드 스크립트 실측 소요: 154,708ms(1회, 캐시·압축 시간 포함. 성능 비교값 아님).

## 7. 해석

웹 소스·API·DB·기존 PC 연결 앱을 바꾸지 않고 현재 웹 자산을 Windows 앱에 포함할 수 있었다. 원본 RSC 경로 차이는 패키징 복사본에 별칭을 추가해 해결했다. 첫 화면 로드만으로 충분하지 않아 실제 클라이언트 탐색과 정적 실패 응답을 함께 확인했다.

## 8. 한계·위협 요인

단일 개발 PC 시험이다. Google OAuth·실계정 로그인·개인 자료 변경·자동 입력/제출·다른 PC·코드 서명·자동 업데이트·Jenkins 자동 빌드는 이번 검증 범위가 아니다. 개인 계정·채용 세션은 사용하지 않는다.

실시간 개발 자료는 고정 평가 세트가 아니어서 공고 건수가 실행 중 변했다. 최종 자동 시험의 첫 연결은 Chromium DevTools `listen()` 오류 0x271E로 실패했다. 앱·시스템 설정을 바꾸지 않고 빌드 종료 뒤 같은 시험을 재실행하자 통과했다. 해당 일시적 포트 오류의 근본 원인은 미확정이다.

## 9. 결론과 다음 행동

사용자가 실행해 볼 Windows portable 시험 파일을 제공한다. 전체 웹 앱 채택·PC 자동화 통합·Google OAuth·설치형 배포·서명·자동 업데이트·머지 자동 빌드 여부는 이번 결과로 확정하지 않는다. 작업 브랜치만 push하고 develop/master 병합이나 서버 배포는 하지 않는다.

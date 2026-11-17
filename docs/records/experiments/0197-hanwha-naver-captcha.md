# EXP-0197: 한화인 네이버 수동 보안 확인 통신 검증

- **상태:** 기준선 확인 (수정·후속 검증 미실행)
- **날짜:** 2026-11-17
- **영역:** desktop
- **관련:** S15P31B103-425, MR !349, TS-0124, EXP-0196

## 1. 목적·질문

사용자가 수동으로 네이버 보안 확인 정답을 입력해도 문제가 반복되는 현상에서, 앱이 공식 확인 통신을 차단하는지를 점검한다. 사용자가 조작 중인 인증 창·작업은 보존한다.

## 2. 가설

한화인 수동 OAuth 정책에 인증 제공자 호스트만 있고 공식 보안 확인 호스트가 없어 `ncpt.naver.com/v2/tokens` 통신을 차단할 수 있다. 확인된 정상 통신만 로그인 흐름에 묶어 허용하면 앱의 차단 요인을 제거할 수 있다. 실제 CAPTCHA 정답 판정·인증 성공은 별개이며 자동 해결·토큰 대체·탐지 은폐는 하지 않는다.

## 3. 방법

- 비교 대상(기준선 포함): preview.431의 수동 로그인 정책과 수정본.
- 바꾼 변수: 활성 네이버 로그인 화면에서 공식 CAPTCHA 서비스로 보내는 확인 통신 허용.
- 고정한 조건: 실제 인증 제공자·한화인 callback/state·자동 입력/재조회 경계·공인 주소·HTTPS·회원/기기·취소. 기존 네이버 세션은 보관하지 않는다.
- 지표 정의: 공식 확인 POST 차단/허용, 다른 출처/쓰기·탐색 차단, 본문 접근 횟수, 관련 회귀 통과/실패, 실제 공개 화면 네트워크 차단 여부.
- 표본 수: 실제 SDK 관찰 요청과 고정 합성 정책 표본. 실제 사람 정답·비밀번호는 수집하지 않는다.

## 4. 환경

| 항목 | 값 |
| --- | --- |
| 하드웨어 | 동일 로컬 Windows x64 PC |
| 소프트웨어 | Node24.19.0, Playwright1.64.1, Chromium1248, preview.431(56d61a06) |
| 모델·체크포인트 | 사용 없음 |
| 데이터 버전·해시 | 공식 로그인 JS 20260918, ncaptcha SDK1.12.1, 합성 정책 요청 |
| 시드 | 무작위 평가 없음 |

## 5. 실행 절차

2026-11-17 실행 전 계획: 공식 네이버 로그인 HTML·공식 SDK와 빈 새 브라우저의 인증 전 네트워크를 확인한다. 요청 본문·쿠키·인증 값은 출력하지 않고 메서드·호스트·경로·성공 여부만 남긴다. 동일 요청을 정책에 넣어 변경 전/후 비교하고 기존 인증·보안 확인 회귀를 실행한다. 서버 변경·병합·배포는 하지 않는다.

아래 기준선은 네트워크 전송 없이 현재 실제 정책에 합성 요청을 넣는다. 변경 전 코드 `56d61a06`에서 실행했다.

```js
import {createHanwhaLoginFlow} from './apps/desktop/src/hanwha-login-flow.mjs';
import {inputLoginRequestAllowed} from './apps/desktop/src/input-page-policy.mjs';
const origin='https://www.hanwhain.com';let source=origin+'/portal/login/login';
const top={url:()=>source,page:()=>page,parentFrame:()=>null},page={mainFrame:()=>top};
const flow=createHanwhaLoginFlow(origin);flow.bind(page);
const req=(url,method='GET',frame=top,nav=true)=>({url:()=>url,method:()=>method,frame:()=>frame,isNavigationRequest:()=>nav,resourceType:()=>nav?'document':'fetch'});
const auth='https://nid.naver.com/oauth2.0/authorize?'+new URLSearchParams({response_type:'code',client_id:'synthetic',state:'SYNTHETIC',redirect_uri:origin+'/login/oauthCallback?type=NAVER'});
console.log(inputLoginRequestAllowed(req(auth),origin,flow));source=auth;
const child={url:()=> 'https://wtm.pstatic.net/84feadc/iframe.html',page:()=>page,parentFrame:()=>top};
console.log(inputLoginRequestAllowed(req('https://wtm.pstatic.net/84feadc/iframe.html','GET',child),origin,flow));
console.log(inputLoginRequestAllowed(req('https://ncpt.naver.com/v2/tokens','POST',top,false),origin,flow));
```

실제 공개 검사는 별도 빈 `openInputLogin`에서 공식 네이버 버튼을 눌러 인증 전 요청 실패의 메서드·호스트·경로만 관찰했다. 사용자 인증 창·계정·정답·요청 본문은 읽거나 변경하지 않았다.

## 6. 결과

| 조건 | 정책 결과 | 실제 관찰 |
| --- | --- | --- |
| 공식 NAVER authorize | true | 제공자 로그인 화면 열림 |
| 공식 보안 확인 widget iframe GET | false | `net::ERR_FAILED`, 공식 공개 iframe 자체는 HTTP200 |
| 공식 SDK v2/tokens POST 합성 요청 | false | SDK에서 해당 목적지 사용 확인, 실제 POST는 미관찰 |
| 변경 후 | 미실행 | 구현 전 사용자 요청이 현재까지 커밋·push·merge로 변경됨 |

공식 로그인 HTML은 ncpt SDK를 로드했고, SDK는 위 iframe과 token 목적지를 참조했다. 공개 브라우저에서는 보안 확인 iframe 외 광고 iframe·일반 계측 POST 실패도 관찰했으나 이들을 모두 로그인 필수 요청으로 추정하지 않았다.

원본 결과: 로컬 `.codex-build/naver-captcha-baseline.mjs`와 메모리의 공개 검사 결과. 비밀 정보를 제외한 [실행 요약](../worklog/seong-donghyeon/logs/2026-11-17-naver-captcha-baseline.log).

## 7. 해석

사용자 보고와 별개로 앱이 공식 보안 확인 iframe을 차단하는 것은 재현했다. 이는 반복의 원인 후보지만, 현재 사람의 정답 검증 응답을 읽지 못했으므로 유일한 원인으로 확정하지 않는다. token 요청 허용이 실제 인증 성공을 뜻하지도 않는다.

## 8. 한계·위협 요인

Windows 창 연결 도구가 해당 Chrome for Testing 창에 `window id … no longer belongs to Chrome; current owner is Chrome` 오류를 반환해 목록을 갱신한 한 번의 복구 후 현재 화면 제어를 중단했다. 다른 브라우저의 한화인 탭이나 일반 사용자 세션을 대신 조작하지 않았다. CAPTCHA 풀이·토큰 생성/대체·탐지 은폐는 하지 않았다. 수정본·로그인 성공·제출 성공은 아직 없다.

## 9. 결론과 다음 행동

현재까지는 기준선 조사 기록만 MR !349에 포함한다. 공식 보안 확인 통신을 활성 네이버 수동 인증 흐름의 확인된 하위 프레임/경로로 제한해 지원하는 구현과 전후 회귀가 후속이다. 자동 입력/저장 재조회 경계를 넓히지 않으며, 사람의 실제 인증 완료 여부를 별도로 확인해야 한다.

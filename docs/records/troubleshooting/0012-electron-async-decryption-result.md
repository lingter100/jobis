# TS-0012: Electron 비동기 복호화 반환형과 세션 재시작 실패

- **상태:** 해결
- **날짜:** 2026-10-27
- **영역:** desktop
- **관련:** S15P31B103-173, ADR-0062, EXP-0031, `apps/desktop/src/os-crypto.ts`

## 증상

합성 암호화 저장 시험 4건은 통과했으나 실제 Windows/Electron 재시작 시험에서
`SyntaxError: "[object Object]" is not valid JSON`이 `ProtectedStore.read`에서 발생했다.
최초 실행기 다운로드 중 Playwright 30초 제한도 별도로 발생했으며 다운로드 완료 뒤 재시도했다.

## 환경

Windows 11, Node.js 24.18.0, Electron 45.0.0, Playwright 1.64.1.
`apps/desktop`에서 `npm run test:native`. 합성 cookie/localStorage만 사용했다.

## 원인 추적

| 순서 | 가설 | 확인 방법 | 결과 |
| --- | --- | --- | --- |
| 1 | OS 암호화 키가 재시작 후 달라짐 | Electron 실제 복호화 반환 값의 형식과 설치된 타입 선언 확인 | 틀림: 복호화는 성공하고 결과 객체를 반환 |
| 2 | 비동기 API도 문자열을 직접 반환 | `electron.d.ts`의 `DecryptStringAsyncReturnValue` 확인 | 틀림: `{result, shouldReEncrypt}` 객체 |

## 근본 원인

동기 API의 문자열 반환 규칙을 새 비동기 API에도 적용했다. 시험용 crypto가 문자열을 반환해
합성 시험은 실제 공급자의 반환 형식 차이를 검출하지 못했다.

## 해결

`osCrypto`에서 실제 `result` 문자열을 확인해 저장 계층에 전달한다. 기기·사이트 상태는
다음 정기 저장 때 현재 키로 다시 암호화한다. 같은 wrapper를 네이티브 시험에서도 사용한다.
수정 후 `nativeCrypto/encryptedOnDisk/appRestart/cookieAndLocalStorageRestored/rendererNodeDisabled`
모두 true. 실제 채용 로그인은 이 합성 시험에 포함하지 않았다.

## 재발 방지

Electron 타입 검사를 `npm run check`로 추가했다. `test:native`는 실제 Windows 보호 API,
별도 브라우저 컨텍스트 종료, Electron 종료/재시작, cookie/localStorage 복구를 검사한다.
OS 임시 폴더 rename이 제한 환경에서 EPERM으로 실패한 경우 일반 사용자 환경에서 같은 시험을
다시 수행했다. 실패 출력을 버리고 처음부터 통과한 것으로 기록하지 않는다.

## 배운 점

공급자 대역으로 저장 계층만 시험한 결과와 실제 OS/브라우저에서 로그인 상태가 복구된 증거를 분리한다.

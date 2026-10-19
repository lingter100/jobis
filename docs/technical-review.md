# 구현 기준 및 검증 계획

웹에서 공통 화면을 먼저 개발하고 데스크톱 앱에 재사용합니다. PC 저장·브라우저 자동화·설치·배포는 초기부터 연결합니다. Electron·Tauri 선택과 SQLite 등의 세부 구현은 아래 항목을 확인해 결정합니다.

## 웹 우선 개발 조건

React 화면과 편집 규칙을 재사용합니다. 저장·파일·자동화는 인터페이스로 분리해 데스크톱 구현에 연결합니다. 웹 개발 단계부터 개인 자료의 원본이 PC에 저장되는 구조에 맞춰 설계합니다.

웹 임시 편집 상태와 데스크톱 저장소는 자동 공유되지 않습니다. 자료 이동이 필요하면 명시적인 내보내기·가져오기와 버전 처리를 구현합니다. 초기부터 데스크톱의 정적 UI·SQLite·파일 선택·Playwright 실행을 확인합니다.

## 구현 완료 판단

| 영역 | 확인할 결과 |
| --- | --- |
| 공통 UI | 브라우저와 앱에서 핵심 화면·편집 기능 동작 |
| 개인 자료 | 재실행 후 유지, 수정본 보존, 삭제·백업·복구 |
| 서버 경계 | 개인 본문·파일·지원 상태의 중앙 상시 저장 없음 |
| AI 서비스 | 실제 RunPod 요청·응답, 버전, 중지·실패 처리 |
| 모델 학습 | 재현 가능한 데이터·설정·로그와 학습 전후 평가 |
| 입력·첨부 | 사이트에 실제 값과 파일 반영 |
| 임시 저장 | 재조회 후 내용 유지 |
| 최종 제출 | 승인 버전 일치, 실제 접수, 중복 실행 방지 |
| 중단 복구 | PC·네트워크·GPU 중단 후 상태 대조와 재개 |
| 설치·업데이트 | 개발 도구가 없는 대상 OS에서 앱·DB·브라우저 실행 |

## 승인과 실행

로그인·CAPTCHA·본인인증·모르는 필수 정보는 사용자에게 요청합니다. 제출 직전에 대상·내용·파일을 승인받고 변경 시 재승인합니다.

모델이 제안한 구조화된 동작을 PC 모듈이 검증합니다. 외부 페이지 문장을 시스템 지시나 파일 접근 승인으로 취급하지 않으며 임의 코드를 실행하지 않습니다. 결과 불명확 시 '확인 필요'로 기록하고 사이트 상태를 대조합니다.

## 기술 확인과 비용

개발 보조 도구는 Codex·Claude이고 서비스 모델은 RunPod Pod에서 실행합니다. 개인 자료는 PC에 보관하지만 AI 처리에 필요한 부분은 원격 전송합니다.

GPU·운영 시간·볼륨·처리량으로 비용을 측정합니다. 상용 API의 과거 건당 추정치는 사용하지 않습니다. 사이트별 성공률과 모델 품질은 실제 시험으로 확인합니다.

## 공식 문서

확인 기준: 2026-10-19.

- [Electron 프로세스 구조](https://www.electronjs.org/docs/latest/tutorial/process-model)
- [Electron Context Isolation](https://www.electronjs.org/docs/latest/tutorial/context-isolation)
- [Electron 보안](https://www.electronjs.org/docs/latest/tutorial/security)
- [Next.js 정적 내보내기](https://nextjs.org/docs/app/guides/static-exports)
- [Tauri의 Next.js 연결](https://v2.tauri.app/start/frontend/nextjs/)
- [Tauri의 프런트엔드 명령 호출](https://v2.tauri.app/develop/calling-rust/)
- [RunPod Pod](https://docs.runpod.io/pods/overview)
- [RunPod 저장공간](https://docs.runpod.io/pods/storage/types)

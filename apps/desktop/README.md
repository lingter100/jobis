# 데스크톱 앱

Windows 11 x64, Electron + TypeScript로 Next.js 정적 화면을 재사용한다. 핵심 웹 입력·중앙 API 연결 후 착수하며 전체 클론 화면 완성을 기다리지 않는다. 현재는 구현 준비 단계다.

PC는 채용 사이트 로그인 세션, Playwright 전용 브라우저, 파일 선택·출력, 제출 직전 승인 검증과 실행 복구를 담당한다. SQLite는 의도·해시·미전송 이벤트 등 최소 journal이며 개인 자료의 원본 DB가 아니다.

개인 이력·자소서·첨부·지원 상태는 중앙 API로 저장·조회한다. 세션은 OS 보호 저장소, 임시 첨부·접수 증거는 제한된 수명으로 관리한다. 렌더러는 제한된 IPC만 사용하며 임의 SQL·경로·명령을 실행하지 않는다.

[역할 경계](../../docs/team-work-allocation.md)와 [실행 프로토콜](../../docs/database/execution-protocol.md)을 따른다. 승인 소비·중앙 의도 기록·PC journal 기록 중 하나라도 실패하면 제출하지 않는다.

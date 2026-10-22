# ADR-0003: 초기 데스크톱과 서버 구현 기준

- **상태:** 승인 (사용자 위임에 따른 구현 기준). 인프라 배치·제공 DB 환경 확인은 [ADR-0004](0004-ssafy-provided-infrastructure.md)로 대체됨. 공통 DB 엔진(PostgreSQL)은 [ADR-0006](0006-mysql-database.md)(MySQL)로 대체됨. 개인 자료 저장·통신·백업·실행 원장 경계는 [ADR-0007](0007-central-storage-and-pc-execution.md), 데스크톱 우선 구현은 [ADR-0010](0010-web-first-server-auto-apply.md), 결정 6의 Google OIDC 단독 인증은 [ADR-0014](0014-local-email-password-authentication.md)의 자체 인증 우선·Google 로그인 후속 추가 결정으로 대체됨. 결정 8의 GitLab CI 선택은 [ADR-0015](0015-jenkins-dev-prod-cicd.md)의 Jenkins CI/CD로 대체됨. 나머지 구현 기준은 유지
- **날짜:** 2026-10-20
- **결정자:** Codex — 2026-10-20 사용자의 구현 선택 위임에 따라 결정. 팀 운영 권한·지출·실제 지원 의사를 대신 결정하지 않음

## 배경

요구사항 v0.3과 추천안은 구현 방식·측정이 필요한 설정·팀 운영 결정을 WD-01~17에 함께 두었다. 사용자는 개발자가 정할 수 있는 내용을 직접 결정하고 팀만 정할 수 있는 항목만 남기도록 요청했다.

기존 Next.js 정적 화면, 사용자 PC의 개인 자료·지원 상태, PC 브라우저 실행, RunPod Pod의 오픈소스 모델, 비공개 SSAFY GitLab과 GPU 전·후 작업 단계를 유지한다. 이번 결정은 구현 기준이며 실제 설치·보안·성능 검증 완료가 아니다.

## 검토한 선택지

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| Electron + TypeScript + PC Playwright | 기존 TypeScript 화면과 Node 기반 실행기를 같은 개발 환경에서 연결 | 설치 크기·메모리 비용, IPC와 브라우저 프로세스의 분리 필요 |
| Tauri + 외부 실행기 | 비교적 작은 셸 구성 가능 | Rust 셸과 Node/Python 실행기의 패키징·통신 경계가 추가됨 |
| SQLite + PC 파일 사본 | 별도 로컬 서버 없이 앱별 자료·버전 관리, 원본 경로 변경 영향 감소 | 암호화·키 보호·백업·계정 분리는 별도 구현 필요 |
| 개인 자료 중앙 저장 | 여러 기기에서 같은 자료 접근 용이 | 이미 결정한 사용자 PC 원본·서버 최소 전송 기준과 맞지 않음 |
| Spring Boot + FastAPI + PostgreSQL | 기존 Java/Python 역할과 저장소 서비스 경계를 유지 | API와 AI 서비스의 배포·오류 규격 일치 필요 |
| 여러 큐·검색·벡터 도구 선도입 | 장기 확장 선택지 확보 | 실제 수요가 확인되기 전에 운영·디버깅 대상이 늘어남 |

## 결정

1. 첫 지원 환경은 **Windows 11 x64**, 앱 셸은 **Electron + TypeScript**로 정한다. 웹은 ADR-0002의 Next.js 정적 export를 재사용한다. 신규 공고는 고정 `/jobs/detail?jobId=...` 경로에서 조회한다.
2. PC 자동화는 Node.js/TypeScript **Playwright** 실행기로 분리한다. 앱 전용 Chromium·계정별 프로필을 사용하고 동시 지원 작업은 PC당 1개로 제한한다. 외부 사이트를 로컬 권한이 있는 앱 화면으로 로드하지 않는다.
3. 개인 원본은 계정별 **SQLite + 앱 관리 파일 사본**으로 저장한다. 개인 본문·첨부 암호화, OS 보호 키 저장, 제한된 IPC, 로그아웃·계정 전환·오프라인 접근 통제를 함께 구현한다. SQLite 바인딩·암호화 패키지의 정확한 제품·버전은 설치·복구 시험으로 고정한다.
4. 개인 자료의 이동 가능한 백업은 사용자 백업 암호로 보호한다. DB의 라이브 파일만 복사하지 않고 일관된 스냅샷·첨부·목록·스키마 버전을 묶는다. 복구는 원본을 보존하고 새 보관함에 가져오는 방식으로 시작한다.
5. 비즈니스 API는 **Java 21 + Spring Boot**, 수집·AI 연동은 **Python + FastAPI**, 공통 저장은 **PostgreSQL**로 정한다. 공개 공고·최소 계정·문의만 공통 DB에서 관리하고 개인 문서·지원 상태의 원본은 저장하지 않는다.
6. 계정은 **Google OIDC 로그인 1종**으로 시작한다. 시스템 브라우저·PKCE·state/nonce 검증, 제공자와 대상 클라이언트 검증 후 Jobis 세션 발급을 적용한다. 데스크톱에 서버 비밀을 넣지 않으며 OAuth 앱 등록·콜백·토큰 흐름은 팀 소유 설정으로 시험한다. 앱 자체 비밀번호·전화 인증·광고 수신은 초기 필수에 넣지 않는다.
7. 텍스트 PDF 추출은 **pypdf**를 사용한다. 이미지·스캔 해석은 GPU 단계에서 Vision/OCR을 연결한다. 파서가 읽지 못한 자료를 정상 해석으로 처리하지 않는다.
8. CPU 서비스는 배정 **EC2**, 추론·학습은 기존 결정대로 **RunPod Pod**, 개발 연결은 **Docker Compose**, CI는 **GitLab CI**로 정한다. GitLab Runner·서버 접근이 준비되지 않아도 로컬 검사는 진행한다. 추가 유료 자원 실행을 이 ADR로 승인하지 않는다.
9. 첫 검색은 PostgreSQL 조건·필터·인덱스를 사용한다. Redis/Celery·pgvector·OpenSearch·LangGraph는 필요성 측정 전 필수 의존성으로 넣지 않는다. 로컬 Compose의 기존 이미지는 변경하지 않으며 존재 자체를 채택 근거로 삼지 않는다. AI 워크플로·경험 매칭·학습 기능은 유지한다.
10. AI 요청의 원문은 PC에 보존한다. 원격 개인 본문을 DB·로그·지속 큐에 넣지 않고 실행 중 메모리와 필요한 임시 파일로 제한한다. 승인·제출 상태는 PC 실행기가 소유한다. 모델이 임의 도구 호출·권한 확대·중복 제출을 결정하지 않는다.

세부 저장·승인·입력·운영 기본값과 범위는 [구현 기준 문서](../requirements.md#8-결정-사항과-구현-기준)를 따른다. TD-01~03은 실제 시험 대상·비용 한도·운영 책임에 관한 팀 결정이다. V-01~04는 개발자가 확인할 사이트·모델·성능·패키징 검증이며 팀의 기술 투표로 넘기지 않는다.

## 결과

- Electron 설치 크기·메모리를 감수하고 Windows 한 환경에서 설치·저장·브라우저 연결을 먼저 완성한다. 다른 OS 지원을 완료한 것으로 표시하지 않는다.
- 계정별 앱 접근 통제는 OS 관리자나 같은 OS 세션을 장악한 공격자로부터의 완전한 격리를 뜻하지 않는다. 암호화·키 복구·파일 복구를 포함한 V-04를 통과해야 배포한다.
- 웹은 공통 화면의 개발·미리보기와 공개 공고 탐색에 사용한다. 브라우저 미리보기의 임시 데이터 저장을 최종 PC 저장·자동 지원 완료로 대체하지 않는다.
- 모노레포의 기존 디렉터리를 그대로 사용한다. ADR-0001의 전체 제안이나 과거 기술 검토를 일괄 승인·대체하는 결정은 아니다. 현재 데이터·실행 경계는 이 ADR과 통합 요구사항이 우선한다.
- 정확한 Spring Boot/Electron/Python 패키지 버전·모델·GPU 설정은 실제 호환성·지원 상태·이용 조건 확인 후 고정한다. 프레임워크 선택을 다시 팀 안건으로 만들지는 않는다.
- 앱·서버 코드 및 인프라 배포는 이번 문서 수정에 포함되지 않는다. 명세 확정과 제품 동작·성능의 통과 기록은 별개다.

## 근거

- [Electron 프로세스 모델](https://www.electronjs.org/docs/latest/tutorial/process-model), [보안 지침](https://www.electronjs.org/docs/latest/tutorial/security): 로컬 권한과 렌더러 경계를 설계하는 근거.
- [Playwright 브라우저](https://playwright.dev/docs/browsers): 실행기와 브라우저 버전을 함께 관리하고 새 PC에서 검증.
- [SQLite 사용 사례](https://www.sqlite.org/whentouse.html): 앱의 로컬 저장에 활용. 암호화·계정 보호를 자동 제공한다는 주장은 하지 않음.
- [Google 데스크톱 OAuth](https://developers.google.com/identity/protocols/oauth2/native-app), [Spring Security OAuth2](https://docs.spring.io/spring-security/reference/servlet/oauth2/login/index.html): 시스템 브라우저 인증·서버 검증 구현의 근거.
- [pypdf 텍스트 추출](https://pypdf.readthedocs.io/en/stable/user/extract-text.html), [Next.js 정적 export](https://nextjs.org/docs/app/guides/static-exports), [RunPod 저장소](https://docs.runpod.io/pods/storage/types), [GitLab CI](https://docs.gitlab.com/ci/).

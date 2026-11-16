# 기술 스택

- 기준일: 2026-11-16 (자소서 GMS Responses API 전환, 자원 확인 표는 기존 확인 시점 유지)
- 결정 근거: [ADR-0002](adr/0002-web-frontend-stack.md), [ADR-0003](adr/0003-initial-implementation-baseline.md), [서버 변경 ADR-0004](adr/0004-ssafy-provided-infrastructure.md), [웹 우선·서버 실행 ADR-0010](adr/0010-web-first-server-auto-apply.md), [실행기 분리 ADR-0011](adr/0011-runner-service.md), [자체 인증 ADR-0014](adr/0014-local-email-password-authentication.md), [Google OIDC ADR-0047](adr/0047-google-oidc-login.md), [계정 보안 ADR-0071](adr/0071-account-security-and-withdrawal.md), [자소서 GMS Responses ADR-0176](adr/0176-cover-letter-gpt-6-1-sol-responses.md)
- 상태: 사용자가 위임한 구현 선택을 반영한 개발 기준. CI/CD 선택은 [ADR-0015](adr/0015-jenkins-dev-prod-cicd.md), 실제 설치·배포 검증은 [검증 기록](cicd/verification.md)을 따름

## 확정한 구현 기준

개인 자동화의 실행 위치·웹/앱 역할은 [ADR-0054](adr/0054-web-linked-local-application-runner.md)가
ADR-0010~0012의 해당 범위를 대체한다. 아래 PC 구성은 목표이며 아직 설치 앱·기기 연결이
구현된 상태가 아니다. 현재 서버 runner와 단계별 전환은 [전환 계획](local-app-transition.md)을 따른다.

| 분야 | 선택 | 용도·경계 |
| --- | --- | --- |
| 화면 | Next.js + TypeScript, 정적 export | 웹을 제품 주 화면으로 유지. SSR·Server Actions·요청 기반 Route Handlers 제외 |
| UI | Tailwind CSS + shadcn/ui | 현재 와이어프레임·컴포넌트 유지 |
| 데스크톱 | Electron + TypeScript, Windows 11 x64 | 웹 연동 PC 연결 앱. 연결 상태·중단·인증 화면, 제한된 IPC·파일 관리. 전체 웹의 데스크톱 이전이 아님 |
| 자동 지원 실행기 | Node.js/TypeScript Playwright + Chromium, 사용자 PC | 문항 조회·입력·첨부·임시 저장. 중앙에서 본인 작업만 수신하고 결과 보고. 기존 `services/runner` 사이트 코드를 분리·재사용하며 서버 실행은 전환 검증 전 보존 |
| 사이트 세션 보관 | PC 전용 브라우저 + OS 보호 저장소 | 비밀번호 미저장, 세션의 API·AI 전송 금지. 연결 해제 시 중앙 실행권은 즉시 폐기, 오프라인 PC 자료의 실제 삭제는 다음 실행 때 확인. 보존·만료 계약과 복구는 구현 시 검증 |
| 비즈니스 API | Java 21 + Spring Boot 4.1.1 | 공개·개인 자료·파일·revision·실행 lease·승인 원장·문의·접근 권한 |
| AI·수집 서비스 | Python + FastAPI | 수집·정규화·AI 입출력 검증·공용 GPU 서버 연결. 원격 개인 본문은 실행 중 최소 처리 |
| 서비스 모델 | SSAFY 공용 GPU 서버의 오픈소스 모델 | Device0 H200 NVL 배정 확인. 첫 한국 공고 수집은 준비된 Qwen3-VL-8B/32B 무학습 비교·조건부 BF16 LoRA(ADR-0031). 외부 교사는 조건부 검토만(ADR-0032). 실제 평가 후 고정 |
| 자소서 생성·첨삭 | SSAFY GMS Responses API `gpt-6.1-sol` | AI 서비스의 팀 키만 사용, `store=false`, 구조화 출력과 코드 길이·근거 검증. 사용자별 키·구독 연결과 자동 대체 없음(ADR-0176) |
| 수집 | Python Playwright + BeautifulSoup + AI 탐색·구조화 | 관찰 링크/영역 선택·공고 요건/문항 추출은 AI, 공개 읽기 실행·검증·중복·게시는 수집기. ADR-0028의 연결 제안이며 실제 AI 수집 검증 전. 개인 인증 양식은 runner 책임 |
| 텍스트 PDF | pypdf | 텍스트 추출·오류 분리. 이미지·스캔 PDF는 별도 Vision/OCR 연결 |
| 이력 첨부 검증·보관 | Apache PDFBox 3.0.8, JDK ImageIO·AES-256-GCM | PDF/JPEG/PNG 검증, 비공개 영속 파일 암호화, MySQL 경로·관리 정보·불변 버전. [ADR-0060](adr/0060-career-materials-private-storage.md), [계약](contracts/career-materials.md) |
| 공통 DB | 운영: 제공 Azure MySQL 8.0.46, 개발: EC2 내부 MySQL 8.4 ([ADR-0006](adr/0006-mysql-database.md), [ADR-0016](adr/0016-ec2-development-mysql.md)) | Azure TLS 연결·팀 스키마 권한 확인. 개발 DB는 별도 Compose·네트워크·계정·자체 CA, 외부 포트 없음. 실제 초기화·백업·마이그레이션·복구는 검증 기록 참조 |
| 공고 검색 | MySQL 검색어 조건·필터·인덱스 | 초기 한국어 검색·필터 시험 후 인덱스와 조회를 개선. 별도 검색엔진 선도입 없음 |
| 로그인·계정 보안 | 자체 이메일·비밀번호 + Spring Security, Google Identity Services OIDC, 표준 SMTP | BCrypt(cost 12), 256비트 불투명 세션 쿠키와 CSRF, 7일 만료, 5회 실패 시 15분 잠금. Google ID 토큰은 서버 검증 후 `sub`로 식별하고 이메일 자동 병합 금지. 이메일 인증·비밀번호 재설정은 DB에 SHA-256 일회 토큰만 저장하고 재설정 요청은 계정 존재 여부를 숨긴다. 비밀번호 변경·재설정은 전 세션 폐기. 탈퇴는 중앙 개인 자료 삭제·회원 비식별화와 파일 삭제 재시도 대기열 적용 |
| 결제(멤버십) | 토스페이먼츠 결제위젯(브라우저) + 결제 승인·조회·취소 API(중앙 API), **테스트 키만** | PLUS 이용권 단건 결제·환불. 금액은 서버가 정하고 승인 전 대조. 시크릿 키는 API 서버 환경 변수에만, 웹은 클라이언트 키만. 실제 청구·운영 키·정기결제 없음([ADR-0149](adr/0149-membership-test-payment.md)) |
| 개발·배포 | Jenkins Multibranch Pipeline + Docker Compose, GitLab 웹훅 | `develop` 개발 환경·`master` 운영 환경 자동 검사·빌드·배포. 세부 설정·실제 검증 상태는 [CI/CD 문서](cicd/README.md) |
| CPU/GPU/DB 인프라 | 제공 EC2 / SSAFY 공용 GPU / 별도 제공 DB 서버 | API·수집·비공개 파일 / 모델 추론·학습 / 공개·개인 데이터로 역할 분리. 승인·제공 자원만 사용하고 추가 지출 0원 |
| 배포·업데이트 | 웹·API 서버 배포 + PC 연결 앱 설치본. 마이그레이션 전 백업 | 앱/API 호환·개발 도구 없는 PC 설치·복구 확인. 설치·서명·업데이트 도구의 정확한 버전/경로는 구현 시 검증 |
| 운영 확인 | 상태 확인 API + 작업 ID·결과·오류 코드 로그 | 본문·첨부·인증정보 제외. 실패·재시도·지연·자원 사용 측정 |

로컬 Compose는 MySQL 8.0으로 맞추고 Redis는 선택 profile로 둔다. 기존 PostgreSQL 볼륨은 보존하며 새 MySQL 볼륨으로 개발한다. 실제 DDL 실행·마이그레이션은 별도 검증한다.

개발·운영 MySQL의 데이터 반영은 [ADR-0018](adr/0018-database-snapshot-promotion.md)을 따른다. 최초 운영 자료를 개발로 복사하고, 이후 master 배포마다 개발 전체 스냅샷으로 운영을 교체한다. 버전별 실제 복원 시험과 전체 SQL 해시 검증을 통과해야 진행하며 운영에만 있는 자료는 다음 배포에서 제거된다.

## 제공 자원과 확인 상태

2026-10-22 GPU Jupyter·장치·사용자 환경 확인과 develop의 EC2 SSH·DB 확인 기록을 통합했다. 인프라 접속 확인과 서비스 배포·기능 검증은 별도로 기록한다.

| 자원 | 현재 상태 | 배정·접속 후 개발자가 확인할 내용 |
| --- | --- | --- |
| SSAFY 공용 GPU 서버 | Device0 H200 NVL 한 장 배정, 장치 약 140.4GiB. Python/PyTorch·지정 GPU 계산 확인 | 공유 팀 수·전용 사용량·운영 시간·보존·EC2 호출 경로·포트 권한은 미확인. Device1과 서버 전체 자원은 배정 범위로 계산하지 않음 |
| EC2 | `k15b103.p.ssafy.io` 배정·Ubuntu 계정 SSH 접속 확인. Ubuntu 24.04.4, 4 vCPU, 메모리 약 15 GiB, 루트 디스크 약 309 GiB | Jenkins·TLS·방화벽·개발/운영 서비스 상태는 [검증 기록](cicd/verification.md). 프로젝트 종료 후 7일 이내 삭제 예정이므로 종료 전 외부 보관 필요 |
| 별도 DB 서버 | MySQL 8.0.46-azure, TLS_AES_256_GCM_SHA384, `s15p31b103` 스키마 1개·기존 collector_* 테이블 17개 확인. 제공 계정은 전역 USAGE와 해당 스키마 ALL PRIVILEGES | 초기 읽기 확인 때 DB 쓰기 없음. 백업 후 초기 Flyway baseline 0·V1 적용과 복구 확인 필요 |
| EC2 개발 DB | 사용자 승인된 MySQL 8.4·jobis-dev-db 별도 Compose, jobis-dev-database 내부 네트워크, 내부 포트 24483·외부 publish 없음 | 자체 CA·VERIFY_IDENTITY, 계정·볼륨·백업 분리. 실제 실행·TLS·마이그레이션은 검증 기록 참조 |

EC2는 API·수집·인증·비공개 파일·모델 요청 제어, MySQL은 공개/개인 원본·지원 원장, GPU는 모델 실행을 맡는다. 제공 MySQL의 버전·TLS·현재 권한은 확인했으며 제약·마이그레이션·백업 복구와 파일 저장소는 계속 검증한다. 현재 계정으로 추가 스키마·계정을 만들 수 없어 사용자가 EC2 내부 개발 전용 MySQL 배치를 승인했다(ADR-0016). 개발 MySQL 8.4와 운영 Azure MySQL 8.0.46은 버전이 달라 운영 호환성을 별도로 검증한다. 별도 유료 DB를 구매하거나 EC2에 운영 DB를 중복 배치하지 않는다. PC 로컬 개발용 DB는 유지한다.

제공 자원의 외부 서비스 허용 범위와 이용 종료일을 확인한 뒤 단계적으로 공개한다. 인프라는 추가 지출 0원 범위로 운영하고, 자소서 AI는 ADR-0176의 SSAFY GMS 팀 크레딧을 사용한다. RunPod·다른 유료 API·추가 저장소를 대체 자원으로 자동 사용하지 않는다.

## 추가 측정이 필요한 도구

| 항목 | 현재 처리 | 채택 근거 |
| --- | --- | --- |
| 정확한 모델·추론 엔진·양자화·임베딩 | 개발자 검증 V-02, ADR-0036·0020~0022 제안. 공고 추출은 ADR-0074 승인(Qwen3-VL-8B, 검수 정답 500건 섞어 학습·v3.2 입력·v3.5 후처리·bf16·vLLM 묶음 분석, ADR-0049 대체) | [GPU 배정 후 AI 계획](ai-gpu-development-plan.md)의 후보를 실제 한국어 품질·지연·메모리로 비교. 공고 추출 외 기능은 다운로드·추론·학습 미실행. 공고 추출은 사람 검수 교차 확인 전 후보 |
| Redis·Celery | 초기 필수 도입 안 함 | 공개 작업의 실행량·재시도·장애 복구를 측정해 별도 큐 필요 시 ADR |
| pgvector | 초기 필수 도입 안 함 | 소유자별 후보 검색 품질·지연을 측정. 추가 PostgreSQL 도입은 별도 ADR 필요 |
| LangGraph | 초기 필수 도입 안 함 | 명시적인 작업 상태·검증·사용자 개입 흐름부터 구현. 복잡도가 증가하면 도입 판단 |
| OpenSearch | 초기 필수 도입 안 함 | MySQL 검색 품질·지연이 합격선에 못 미칠 때 비교 |
| Prometheus·Grafana 등 추가 모니터링 | 초기 필수 도입 안 함 | 최소 로그·상태·측정부터 연결하고 운영 규모에 따라 추가 |
| 로컬 journal 필요성·암호화·설치 도구의 정확한 패키지 버전 | PC 연결 구현에서 검증. SQLite 선도입 없음 | Electron 호환·세션/미전송 이벤트 보호·새 PC 설치·이용 조건 시험 |

검증은 개발자가 수행한다. 팀이 모델명·양자화 방식·라이브러리 버전을 투표로 고를 필요는 없다. 프레임워크·DB 등 큰 선택이 바뀌면 새 ADR을 남긴다.

## 데이터·실행 경계

- **중앙 API/MySQL:** 공개 데이터와 소유자가 있는 개인 이력·경험·문서·지원·승인 원장. 모든 개인 요청에 서버 소유권 검사·revision을 적용한다.
- **비공개 파일:** 제공 EC2 영속 볼륨을 인증 API 뒤에 둔다. 용량·암호화·독립 백업을 확인한 뒤 개인 자료를 받는다. 공개 정적 파일 경로와 분리한다.
- **PC 자동 지원 실행기:** 채용 사이트 세션·브라우저·승인 검증·임시 첨부. 결과는 API를 통해 중앙 원장에 보고하며 DB·GPU에 직접 연결하지 않는다.
- **GPU/FastAPI:** 선택 자료만 처리한다. 중간 본문은 로그·지속 큐·학습에 남기지 않는다. 사용자 요청 결과의 중앙 개인 보관은 API가 담당한다.
- **웹:** 제품 기준 화면. 자동 지원은 PC 실행기의 실제 결과를 중앙에서 조회해 표시한다. PC 오프라인·추가 인증·저장 결과 불명을 구분하고 가상 자료·시험 응답을 실제 결과로 표시하지 않는다.

자료 보안·백업·삭제와 제출 복구는 [DB 설계](database/README.md), 변경 근거는 [ADR-0007](adr/0007-central-storage-and-pc-execution.md)을 따른다. 신규 공고 상세는 `/jobs/view/?id=...`를 사용한다.

## 이번 구성에 넣지 않는 항목

- 사용자별 ChatGPT·Claude 구독·개인 API 키 연결, 자소서 이외 OpenAI/Claude/GMS 서비스 추론, 상용 API 자동 대체.
- 사람의 컨설팅·예약, 실제 청구가 일어나는 PG 운영 키 결제와 정기결제(빌링). 멤버십 이용권은 토스페이먼츠 테스트 결제만 제공한다(ADR-0149).
- 추가 유료 S3/RDS 구매, PC 개인 원본 DB를 유지하는 전체 동기화·완전한 오프라인 편집.
- RunPod Pod·Serverless, ECS/Fargate·별도 유료 RDS·추가 유료 저장소 구매. 승인·제공 자원만 사용하며 TD-02의 추가 지출 한도는 0원.
- GitHub Actions를 현재 SSAFY GitLab 저장소의 기본 CI로 사용.

## 팀 결정과 검증

[요구사항 명세서 8장](requirements.md#8-결정-사항과-구현-기준)의 TD-01~03은 실제 지원 팀원의 공고 1개, 추가 지출 0원과 제공 서버 사용, 단계적 공개로 방향을 확정했다. 지원자·공고 URL과 외부 공개 전 운영 담당·기간·안내는 필요한 시점에 채운다. 실제 사이트·서버·패키지·성능은 V-01~04에서 확인하고 정확한 버전·설정을 고정한다. 발표자료·이전 기술 문서의 후보를 현재 확정 기술로 읽지 않는다.

기존 구현 기술의 공식 근거와 선택 이유는 [ADR-0003](adr/0003-initial-implementation-baseline.md), 이번 인프라 변경과 제공 상태는 [ADR-0004](adr/0004-ssafy-provided-infrastructure.md)에 기록했다.

기업 기본정보는 금융위원회 기업기본정보 API를 사용하며 서버 전용 인증키로 조회한다. 현재 임시 중계 및 이관 경계는 [ADR-0019](adr/0019-fsc-company-information.md)을 따른다.

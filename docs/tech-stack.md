# 기술 스택

초기 메모에 제시된 분야별 추천 기술과 용도에 이후 정정 사항을 반영한 문서입니다. 웹사이트를 먼저 개발하고 화면 코드를 재사용해 데스크톱 앱으로 패키징하는 순서로 변경했습니다. 프론트엔드와 UI는 [ADR-0002](adr/0002-web-frontend-stack.md)에서 확정했고, 나머지 개별 기술의 최종 선택과 조합은 아직 미정입니다.

## 추천 기술

| 분야 | 추천 기술 | 용도 |
| --- | --- | --- |
| 프론트엔드 | Next.js + TypeScript (확정, [ADR-0002](adr/0002-web-frontend-stack.md)) | 웹·데스크톱 공통 화면: 채용공고 검색, 대시보드, 자소서 편집 |
| UI | Tailwind CSS + shadcn/ui (확정, [ADR-0002](adr/0002-web-frontend-stack.md)) | 반응형 UI |
| 백엔드 | Java 21 + Spring Boot | 웹·데스크톱 공통 API: 회원, 공고, 자소서, 결제 등 핵심 비즈니스 |
| AI 서버 | Python + FastAPI | 웹·데스크톱 공통 AI 처리: 공고 분석, 자소서 생성 및 평가 |
| AI 모델 | OpenAI API / Claude API | 공고 구조화, 자기소개서 분석 및 작성 |
| AI 워크플로 | LangGraph | 여러 AI 작업의 순서·상태 관리 |
| 수집·브라우저 자동화 | Playwright + BeautifulSoup | 공고 수집·파싱, Playwright를 활용한 지원 사이트 자동 입력·첨부·제출 |
| 문서 분석 | PyMuPDF + Vision LLM | PDF·이미지 채용공고 분석 |
| DB | PostgreSQL | 회원, 공고, 자소서, 지원 현황 |
| DB (AI 제외) | MySQL (확정, [ADR-0003](adr/0003-mysql-database.md)) | AI를 제외한 서비스 데이터. AI 데이터 저장소는 (논의 필요) |
| 벡터 검색 | pgvector | 사용자 경험과 공고의 의미 기반 매칭 |
| 캐시·작업 큐 | Redis + Celery | 공고 수집, AI 분석 비동기 처리 |
| 검색 | PostgreSQL FTS / OpenSearch | 공고 검색 및 필터링 |
| 인증 | Spring Security + OAuth2 | 로그인과 계정 관리 |
| 결제 | Toss Payments | 컨설팅 및 AI 서비스 결제 |
| 파일 저장소 | AWS S3 | 이력서, 자소서 첨부 파일 |
| 인프라 | AWS ECS/Fargate + RDS | 서비스 배포 및 운영 |
| CI/CD | GitHub Actions + Docker | 자동 테스트 및 배포 |
| 모니터링 | Prometheus + Grafana | 시스템 상태 및 성능 모니터링 |
| 데스크톱 앱 | Tauri 또는 Electron | 웹 화면 재사용·패키징, PC 파일·브라우저 조작 모듈 연결 |

지원서 제출까지 포함하는 전체 기능 범위는 [프로젝트 개요](project-overview.md)에 정의합니다.

## 웹·데스크톱 공통 개발 기준

- 웹사이트의 화면과 서버 기능을 분리하고, 웹·데스크톱에서 동일한 서버 API를 사용합니다.
- Next.js 화면을 Tauri에 정적 파일로 포함하는 공식 구성은 `output: 'export'`를 사용합니다. 이 방식에서는 요청 시 실행되는 SSR, Server Actions, 요청에 의존하는 Route Handlers 등 서버 런타임이 필요한 기능을 포함할 수 없으므로, 필요한 처리는 별도 서버 API에 둡니다.
- Electron도 웹 화면을 앱 창에서 실행할 수 있습니다. 최종 프레임워크를 선택할 때 화면 패키징 방식과 PC 자동화 모듈의 실행·배포 구성을 함께 검증합니다.
- PC의 파일·브라우저 조작과 지원서 자동 입력·첨부·제출은 데스크톱 기능으로 별도 구현합니다. 설치 파일·자동 업데이트도 별도 구성합니다.

관련 공식 문서와 검토 범위는 [기술 검토](technical-review.md#웹사이트의-데스크톱-앱-전환)에 정리합니다.

## 선택이 필요한 항목

- 데스크톱 프레임워크: Tauri 또는 Electron
- 데스크톱 화면 패키징 방식 (Next.js는 서버 기능 없이 정적 export로 빌드하기로 확정, [ADR-0002](adr/0002-web-frontend-stack.md))
- PC 자동화 모듈의 실행·배포 방식
- AI 모델 제공자 및 모델 구성: OpenAI API / Claude API 추천안과 계정 활용 방식 검토
- 검색 기술: PostgreSQL FTS / OpenSearch

현재 저장소는 GitLab에 있으며, 초기 메모의 CI/CD 추천안은 GitHub Actions + Docker입니다. 실제 저장소와 연계할 CI/CD 구성은 아직 확정하지 않았습니다.

## 관련 문서

- [프로젝트 개요](project-overview.md)
- [기술 검토](technical-review.md)
- [프로젝트 README](../README.md)

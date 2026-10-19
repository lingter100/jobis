# 기술 스택

초기 메모에 제시된 분야별 추천 기술과 용도입니다. 데스크톱 앱 우선 개발은 확정했으며, 아래 개별 기술의 최종 선택과 조합은 아직 미정입니다.

## 추천 기술

| 분야 | 추천 기술 | 용도 |
| --- | --- | --- |
| 프론트엔드 | Next.js + TypeScript | 채용공고 검색, 대시보드, 자소서 편집 |
| UI | Tailwind CSS + shadcn/ui | 반응형 UI |
| 백엔드 | Java 21 + Spring Boot | 회원, 공고, 자소서, 결제 등 핵심 비즈니스 |
| AI 서버 | Python + FastAPI | 공고 분석, 자소서 생성 및 평가 |
| AI 모델 | OpenAI API / Claude API | 공고 구조화, 자기소개서 분석 및 작성 |
| AI 워크플로 | LangGraph | 여러 AI 작업의 순서·상태 관리 |
| 크롤링 | Playwright + BeautifulSoup | 동적 페이지 탐색 및 공고 수집 |
| 문서 분석 | PyMuPDF + Vision LLM | PDF·이미지 채용공고 분석 |
| DB | PostgreSQL | 회원, 공고, 자소서, 지원 현황 |
| 벡터 검색 | pgvector | 사용자 경험과 공고의 의미 기반 매칭 |
| 캐시·작업 큐 | Redis + Celery | 공고 수집, AI 분석 비동기 처리 |
| 검색 | PostgreSQL FTS / OpenSearch | 공고 검색 및 필터링 |
| 인증 | Spring Security + OAuth2 | 로그인과 계정 관리 |
| 결제 | Toss Payments | 컨설팅 및 AI 서비스 결제 |
| 파일 저장소 | AWS S3 | 이력서, 자소서 첨부 파일 |
| 인프라 | AWS ECS/Fargate + RDS | 서비스 배포 및 운영 |
| CI/CD | GitHub Actions + Docker | 자동 테스트 및 배포 |
| 모니터링 | Prometheus + Grafana | 시스템 상태 및 성능 모니터링 |
| 데스크톱 앱 | Tauri 또는 Electron | 사용자 PC에서 지원서 자동 입력 |

지원서 제출까지 포함하는 전체 기능 범위는 [프로젝트 개요](project-overview.md)에 정의합니다.

## 선택이 필요한 항목

- 데스크톱 프레임워크: Tauri 또는 Electron
- AI 모델 제공자 및 모델 구성: OpenAI API / Claude API 추천안과 계정 활용 방식 검토
- 검색 기술: PostgreSQL FTS / OpenSearch

현재 저장소는 GitLab에 있으며, 초기 메모의 CI/CD 추천안은 GitHub Actions + Docker입니다. 실제 저장소와 연계할 CI/CD 구성은 아직 확정하지 않았습니다.

## 관련 문서

- [프로젝트 개요](project-overview.md)
- [기술 검토](technical-review.md)
- [프로젝트 README](../README.md)

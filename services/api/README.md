# services/api

웹·데스크톱 공통 비즈니스 API (회원, 공고, 자소서, 지원 현황, 결제).

- **추천 스택:** Java 21 + Spring Boot, Spring Security + OAuth2, PostgreSQL
- **DB:** MySQL (AI 제외, [ADR-0003](../../docs/adr/0003-mysql-database.md))
- **상태:** 미초기화 — 스택 확정 후 Gradle 프로젝트를 생성합니다.
- **권장 패키지 구조:** 도메인 단위 (`member`, `job`, `essay`, `application`, `payment`, `global`)

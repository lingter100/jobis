# 코드 스타일

공통 규칙은 루트 `.editorconfig`(UTF-8, LF, 들여쓰기)로 강제합니다. 언어별 포맷터·린터는 각 프로젝트 초기화 시 설정하고 이 문서에 확정 내용을 기록합니다.

## 언어별 기준 (권장안)

| 영역 | 포맷터·린터 | 네이밍 |
| --- | --- | --- |
| `apps/web` (TypeScript) | ESLint + Prettier | 컴포넌트 `PascalCase.tsx`, 그 외 파일 `kebab-case.ts`, 변수·함수 `camelCase` |
| `services/api` (Java) | Spotless + Google Java Format 또는 Naver 컨벤션 (결정 필요) | 클래스 `PascalCase`, 메서드·변수 `camelCase`, 상수 `UPPER_SNAKE_CASE` |
| `services/ai` (Python) | Ruff (lint + format), mypy | 모듈·함수·변수 `snake_case`, 클래스 `PascalCase` |

## 공통 원칙

- 포맷터 결과를 그대로 커밋합니다. 포맷 변경만 있는 커밋은 `style` type으로 분리합니다.
- 주석은 **왜** 그렇게 했는지를 씁니다. 코드를 그대로 풀어 쓰는 주석은 쓰지 않습니다.
- 비밀 정보는 코드에 하드코딩하지 않고 환경 변수로 주입합니다. 새 변수를 추가하면 `.env.example`에도 추가합니다.

## API 공통 규칙 (권장안)

- REST 경로: 복수형 명사 kebab-case. 예) `/api/v1/job-postings/{id}`
- JSON 필드: `camelCase`
- 날짜·시간: ISO 8601, UTC 저장 (`2026-10-19T09:00:00Z`)
- 에러 응답 형식은 `services/api`와 `services/ai`가 동일하게 맞춥니다. (형식은 API 설계 시 ADR로 확정)

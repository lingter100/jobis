# apps/web

웹·데스크톱 공통 화면 (공고 검색, 대시보드, 자소서 편집).

- **추천 스택:** Next.js + TypeScript, Tailwind CSS + shadcn/ui
- **상태:** 미초기화 — 스택 확정 후 이 디렉터리에서 프로젝트를 생성합니다.

## 제약 사항

데스크톱 패키징(특히 Tauri)을 고려해 **서버 런타임 기능에 의존하지 않습니다.**
SSR, Server Actions, 요청 기반 Route Handlers 대신 `services/api`·`services/ai`의 API를 호출합니다.
자세한 배경은 [기술 스택](../../docs/tech-stack.md#웹데스크톱-공통-개발-기준) 참고.

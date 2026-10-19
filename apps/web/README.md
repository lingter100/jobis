# apps/web

웹·데스크톱 공통 화면 (공고 검색, 대시보드, 자소서 편집).

- **스택:** Next.js 16 (App Router) + TypeScript, Tailwind CSS 4 + shadcn/ui — 결정 배경은 [ADR-0002](../../docs/adr/0002-web-frontend-stack.md)
- **빌드:** 정적 export (`output: "export"`) → `out/`

## 실행

```bash
cd apps/web
npm install
npm run dev          # http://localhost:3000
npm run build        # 정적 파일을 out/ 에 생성
npm run lint         # ESLint
npm run format       # Prettier (format:check 로 검사만)
```

## 디렉터리

```text
src/
├─ app/            라우트 정의 (page·layout만 두고 화면 구성은 features로 위임)
├─ components/
│  ├─ layout/      헤더·푸터 등 공통 레이아웃
│  └─ ui/          shadcn/ui 컴포넌트 (생성된 그대로 두고 직접 수정하지 않음)
├─ features/       기능 단위 화면 (components · mocks · types)
├─ constants/      경로, 메뉴 구성
├─ lib/            공통 유틸
└─ styles/         전역 스타일, 디자인 토큰
```

- 컴포넌트 파일은 `PascalCase.tsx`, 그 외 파일은 `kebab-case.ts` ([코드 스타일](../../docs/conventions/code-style.md))
- `features/*/mocks`의 더미 데이터는 API 연동 시 제거합니다.

## 제약 사항

데스크톱 패키징(특히 Tauri)을 고려해 **서버 런타임 기능에 의존하지 않습니다.**
SSR, Server Actions, 요청 기반 Route Handlers 대신 `services/api`·`services/ai`의 API를 호출합니다.
동적 경로(`[id]`)는 `generateStaticParams`로 빌드 시점에 경로를 만듭니다.
자세한 배경은 [기술 스택](../../docs/tech-stack.md#웹데스크톱-공통-개발-기준) 참고.

## shadcn/ui 컴포넌트 추가

`components.json`이 설정되어 있으므로 `npx shadcn@latest add <컴포넌트>`로 추가합니다.

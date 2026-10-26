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

## 회원가입·로그인

`/auth`는 `services/api`의 자체 이메일·비밀번호 인증과 Google 로그인을 사용합니다. API를 먼저 실행하고 `apps/web/.env.local`에 공개 API 주소와 Google 웹 OAuth client ID를 설정합니다.

```dotenv
NEXT_PUBLIC_API_BASE_URL=http://localhost:8080
NEXT_PUBLIC_GOOGLE_CLIENT_ID=google-web-client-id.apps.googleusercontent.com
```

Google Cloud Console에서 애플리케이션 유형이 **웹 애플리케이션**인 OAuth client를 만들고, 로컬 시험용 승인된 JavaScript 원본에 `http://localhost`와 `http://localhost:3000`을 등록합니다. 현재 구현은 브라우저 콜백으로 ID 토큰을 받으므로 승인된 리디렉션 URI는 사용하지 않습니다. 발급된 client ID를 위 파일과 API의 `GOOGLE_OAUTH_CLIENT_ID`에 똑같이 설정한 뒤 웹과 API를 다시 시작합니다. client secret은 만들거나 저장하지 않습니다.

웹은 정적 export이므로 두 공개 값은 `next build` 시 브라우저 번들에 고정됩니다. client ID가 없으면 인증 화면에 Google 로그인이 설정되지 않았다는 안내가 표시됩니다. 로그인 세션은 브라우저 저장소가 아니라 API가 설정한 HttpOnly 쿠키로 관리합니다. 구현·운영 보완 사항은 [인증 문서](../../docs/authentication.md)를 참고합니다.

## 채용공고 데이터

채용달력(`/calendar`)과 수집 공고 상세(`/jobs/view/?id=`)는 `services/ai`의 공고 API에서 실제 수집 공고를 받습니다.

```bash
# 터미널 1: 공고 수집(처음 1회 이상) 후 API 서버
cd services/ai && uv sync && uv run python -m collector.run && uv run uvicorn app.main:app --port 8000
# 터미널 2: 웹
cd apps/web && npm run dev
```

- API 주소는 `NEXT_PUBLIC_AI_API_URL`(기본 `http://localhost:8000`)로 바꿀 수 있습니다. `apps/web/.env.local`에 적습니다.
- 서버에 연결하지 못하면 달력 위에 안내 문구가 나오고 달력은 비어 있습니다. 더미 데이터로 대신 채우지 않습니다.
- 홈·채용공고 목록 등 다른 화면은 아직 `mocks` 더미 데이터를 씁니다.

## 화면 범위

2026-10-21 사용자 요청으로 취업교육 메뉴(취업 퍼스트클래스·현직자 과외·합격코치), 인턴 전용 페이지, 직무 교육공고 페이지와 채팅 기능을 제거했습니다. `/interns`, `/trainings`, `/tutor`, `/pass-coaches`는 더 이상 제공하지 않습니다. PC·모바일 메뉴, 홈 바로가기·소개, 커뮤니티의 채팅 연결과 전용 코드·가상 데이터도 함께 정리했습니다.

이번 사용자 지정 공통 정리 범위에 한해 공용 내비게이션·헤더와 해당 기능 경로를 함께 수정합니다. 일반 채용공고의 채용형태(인턴 포함)와 공고 원본 데이터는 유지합니다.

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

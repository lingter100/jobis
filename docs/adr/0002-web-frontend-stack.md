# ADR-0002: 웹 프론트엔드 기술 스택

- **상태:** 승인
- **날짜:** 2026-10-19
- **결정자:** (확인 필요)

## 배경

와이어프레임 작업(S15P31B103-52)을 시작하면서 `apps/web` 프로젝트를 생성해야 했습니다. [기술 스택](../tech-stack.md)에는 Next.js + TypeScript, Tailwind CSS + shadcn/ui가 추천안으로만 적혀 있었고, 프로젝트를 생성하면 이 추천안이 사실상 확정됩니다.

제약 조건은 다음과 같습니다.

- 웹 화면을 그대로 데스크톱 앱(Tauri 또는 Electron)에 포함합니다. Tauri는 정적 파일만 포함할 수 있습니다.
- 서버 처리는 `services/api`·`services/ai`에 둡니다. ([ADR-0001](0001-monorepo-structure.md))
- 반응형 UI가 필요합니다.

## 검토한 선택지

렌더링 방식

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| Next.js 정적 export (`output: "export"`) | 빌드 결과(`out/`)를 데스크톱 앱에 그대로 포함할 수 있음. 웹은 정적 호스팅으로 배포 가능 | SSR, Server Actions, 요청 기반 Route Handlers, 기본 이미지 최적화를 쓸 수 없음. 동적 경로는 `generateStaticParams`로 미리 만들어야 함 |
| Next.js 서버 런타임 (SSR) | Next.js 서버 기능을 모두 사용 | Node 서버가 필요해 Tauri에 정적 포함이 불가능하고, 서버 로직이 `services/*`와 이중화됨 |

UI

| 선택지 | 장점 | 단점 |
| --- | --- | --- |
| Tailwind CSS + shadcn/ui (추천안) | 컴포넌트 소스를 저장소에 복사해 직접 소유하므로 디자인 토큰으로 자유롭게 조정 가능. 반응형 유틸리티 제공 | 컴포넌트 업데이트를 자동으로 받지 못함 |

## 결정

- **Next.js 16 (App Router) + TypeScript**, `output: "export"`로 정적 빌드합니다.
- **Tailwind CSS 4 + shadcn/ui** (new-york 스타일, Radix UI 기반, 아이콘 lucide-react)를 사용합니다.
- 코드 품질 도구는 **ESLint**(`eslint-config-next`) + **Prettier**(`prettier-plugin-tailwindcss`)입니다.
- 글꼴은 **Pretendard**를 npm 패키지로 포함합니다. 데스크톱 앱에서 외부 CDN 없이 동작하게 하기 위해서입니다.
- 디자인 토큰(색상 팔레트, 레이아웃 폭)은 `src/styles/globals.css`의 CSS 변수로 관리하고, shadcn/ui 변수(`--primary` 등)에 연결합니다.

## 결과

- `apps/web`에서는 SSR, Server Actions, 요청 기반 Route Handlers, `cookies()`, rewrites/redirects, Proxy를 쓰지 않습니다. 데이터는 클라이언트에서 `services/*` API를 호출해 가져옵니다.
- 동적 경로(`/jobs/[jobId]` 등)는 빌드 시점에 경로를 만들어야 합니다. API 연동 후 공고가 계속 늘어나는 경우의 경로 처리 방식(쿼리 파라미터 전환 등)은 별도로 결정해야 합니다. (후속 작업)
- `next/image`는 `images.unoptimized: true`로 사용합니다.
- shadcn/ui 컴포넌트는 `src/components/ui`에 생성된 그대로 두고, 화면별 변경은 그 컴포넌트를 감싼 컴포넌트에서 합니다.

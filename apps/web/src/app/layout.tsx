import type { Metadata } from "next";

import { AuthProvider } from "@/features/auth/components/AuthProvider";
import { FavoritesProvider } from "@/features/favorites/FavoritesProvider";
import "@/styles/globals.css";

export const metadata: Metadata = {
  title: {
    default: "잡이스 | AI 자소서 올인원",
    template: "%s | 잡이스",
  },
  description: "채용공고 수집부터 자소서 작성·관리, 지원서 자동 입력까지 한 번에",
};

const FIX_DOUBLE_SLASH =
  "(function(){var p=location.pathname;if(p.indexOf('//')>=0){location.replace(p.replace(/\\/{2,}/g,'/')+location.search+location.hash);}})();";

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko">
      <head>
        {/* 주소 경로에 "//"가 섞이면 화면 이동 코드가 다른 사이트 주소로 읽어 화면이 멈춘다. 그리기 전에 바로잡는다. */}
        <script dangerouslySetInnerHTML={{ __html: FIX_DOUBLE_SLASH }} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <AuthProvider>
          <FavoritesProvider>{children}</FavoritesProvider>
        </AuthProvider>
      </body>
    </html>
  );
}

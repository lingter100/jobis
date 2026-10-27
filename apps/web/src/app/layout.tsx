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

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ko">
      <body className="flex min-h-dvh flex-col">
        <AuthProvider>
          <FavoritesProvider>{children}</FavoritesProvider>
        </AuthProvider>
      </body>
    </html>
  );
}

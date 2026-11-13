import { AppFrame } from "@/components/layout/AppFrame";

/** 왼쪽 메뉴 + 본문을 갖는 일반 화면 (시안 1번의 앱 틀) */
export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return <AppFrame>{children}</AppFrame>;
}

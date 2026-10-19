import { SiteHeader } from "@/components/layout/SiteHeader";

/**
 * 화면 전체를 쓰는 화면 (자소서 편집기, 채용달력).
 * 참고 사이트와 같이 푸터를 두지 않는다.
 */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <SiteHeader />
      <main className="flex flex-1 flex-col">{children}</main>
    </>
  );
}

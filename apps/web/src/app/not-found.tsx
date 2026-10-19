import { SearchX } from "lucide-react";

import { EmptyState } from "@/components/common/EmptyState";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { ROUTES } from "@/constants/routes";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="flex-1">
        <EmptyState
          icon={SearchX}
          title="페이지를 찾을 수 없어요"
          description="주소가 바뀌었거나 삭제된 페이지예요."
          action={{ label: "홈으로", href: ROUTES.home }}
        />
      </main>
      <SiteFooter />
    </>
  );
}

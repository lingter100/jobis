import { SearchX } from "lucide-react";

import { EmptyState } from "@/components/common/EmptyState";
import { AppFrame } from "@/components/layout/AppFrame";
import { ROUTES } from "@/constants/routes";

/** 없는 주소. 다른 화면과 같은 왼쪽 메뉴 틀 안에서 안내한다. */
export default function NotFound() {
  return (
    <AppFrame>
      <div className="flex-1">
        <EmptyState
          icon={SearchX}
          title="페이지를 찾을 수 없어요"
          description="주소가 바뀌었거나 삭제된 페이지예요."
          action={{ label: "홈으로", href: ROUTES.home }}
        />
      </div>
    </AppFrame>
  );
}

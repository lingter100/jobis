"use client";

import { useSyncExternalStore } from "react";
import { SearchX } from "lucide-react";

import { EmptyState } from "@/components/common/EmptyState";
import { AppFrame } from "@/components/layout/AppFrame";
import { ROUTES } from "@/constants/routes";
import { AdminShell } from "@/features/admin/components/AdminShell";

const noop = () => () => {};
/** 정적 export라 없는 주소는 모두 같은 404 문서로 온다. 관리자 주소인지는 브라우저에서만 알 수 있다. */
const isAdminPath = () => /^\/admin(\/|$)/.test(window.location.pathname);

/** 없는 주소. 사용자 화면은 왼쪽 메뉴 틀, 관리자 주소는 관리자 틀 안에서 안내한다. */
export default function NotFound() {
  const admin = useSyncExternalStore(noop, isAdminPath, () => false);
  const body = (
    <div className="flex-1">
      <EmptyState
        icon={SearchX}
        title="페이지를 찾을 수 없어요"
        description="주소가 바뀌었거나 삭제된 페이지예요."
        action={
          admin
            ? { label: "관리자 홈으로", href: ROUTES.admin }
            : { label: "홈으로", href: ROUTES.home }
        }
      />
    </div>
  );
  return admin ? <AdminShell>{body}</AdminShell> : <AppFrame>{body}</AppFrame>;
}

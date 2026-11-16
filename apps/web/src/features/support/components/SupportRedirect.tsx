"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

import { ROUTES } from "@/constants/routes";

/** 예전 공지·FAQ 주소로 들어오면 고객센터의 같은 탭으로 넘긴다. 정적 빌드라 서버에서 넘길 수 없어 화면에서 처리한다. */
export function SupportRedirect({ tab }: { tab: "notice" | "faq" }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(ROUTES.support(tab));
  }, [router, tab]);
  return (
    <p role="status" className="px-5 py-10 text-[13px] text-[#8a8c95]">
      고객센터로 이동하고 있습니다…
    </p>
  );
}

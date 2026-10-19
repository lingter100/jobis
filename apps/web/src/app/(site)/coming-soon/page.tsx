import type { Metadata } from "next";
import { Hourglass } from "lucide-react";

import { EmptyState } from "@/components/common/EmptyState";
import { ROUTES } from "@/constants/routes";

export const metadata: Metadata = {
  title: "준비 중",
};

export default function ComingSoonPage() {
  return (
    <EmptyState
      icon={Hourglass}
      title="준비 중인 서비스예요"
      description="더 나은 모습으로 곧 찾아올게요."
      action={{ label: "홈으로", href: ROUTES.home }}
    />
  );
}

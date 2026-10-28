import type { Metadata } from "next";

import { AccountActionNotice } from "@/features/account/components/AccountActionNotice";

export const metadata: Metadata = {
  title: "비밀번호 변경",
};

export default function AccountPasswordPage() {
  return (
    <AccountActionNotice
      title="비밀번호 변경"
      description="현재 비밀번호 확인과 새 비밀번호 저장 기능을 연결할 화면입니다."
      nextStep="실제 비밀번호 변경과 기존 세션 폐기는 다음 구현 단계에서 함께 제공합니다."
    />
  );
}

import type { Metadata } from "next";

import { AccountActionNotice } from "@/features/account/components/AccountActionNotice";

export const metadata: Metadata = {
  title: "회원 탈퇴",
};

export default function AccountWithdrawalPage() {
  return (
    <AccountActionNotice
      title="회원 탈퇴"
      description="탈퇴 전 중앙 개인 자료·첨부 파일·지원 기록·사이트 세션의 처리 범위를 확인해야 합니다."
      nextStep="실제 탈퇴 요청과 세션 폐기·자료 삭제는 영향 안내와 재인증을 구현한 뒤 제공합니다."
    />
  );
}

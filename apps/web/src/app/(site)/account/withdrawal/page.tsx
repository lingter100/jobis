import type { Metadata } from "next";

import { WithdrawalForm } from "@/features/account/components/WithdrawalForm";

export const metadata: Metadata = {
  title: "회원 탈퇴",
};

export default function AccountWithdrawalPage() {
  return <WithdrawalForm />;
}

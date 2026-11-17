import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { AccountGate } from "@/features/account/components/AccountGate";

export const metadata: Metadata = {
  title: "내 계정",
};

export default function AccountPage() {
  return (
    <>
      <PageHead title="내 계정" />
      <AccountGate />
    </>
  );
}

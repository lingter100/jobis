import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { AccountSettings } from "@/features/account/components/AccountSettings";

export const metadata: Metadata = {
  title: "내 계정",
};

export default function AccountPage() {
  return (
    <>
      <PageHead title="내 계정" />
      <AccountSettings />
    </>
  );
}

import type { Metadata } from "next";

import { MembershipPage } from "@/features/membership/components/MembershipPage";

export const metadata: Metadata = {
  title: "멤버십",
};

export default function MembershipRoute() {
  return <MembershipPage />;
}

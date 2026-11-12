import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
import { FaqCenter } from "@/features/support/components/FaqCenter";

export const metadata: Metadata = {
  title: "FAQ",
};

export default function FaqPage() {
  return (
    <div className="flex w-full flex-1 flex-col bg-white">
      <PageHead title="고객센터" />
      <FaqCenter />
    </div>
  );
}

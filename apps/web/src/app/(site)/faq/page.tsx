import type { Metadata } from "next";

import { FaqCenter } from "@/features/support/components/FaqCenter";

export const metadata: Metadata = {
  title: "FAQ",
};

export default function FaqPage() {
  return <FaqCenter />;
}

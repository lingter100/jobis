import type { Metadata } from "next";

import { TodayBoard } from "@/features/application-status/components/ApplicationBoard";

export const metadata: Metadata = { title: "오늘 할 일" };

export default function TodayPage() {
  return <TodayBoard />;
}

import type { Metadata } from "next";

import { RecruitCalendar } from "@/features/recruit-calendar/components/RecruitCalendar";

export const metadata: Metadata = {
  title: "채용달력",
};

export default function CalendarPage() {
  return <RecruitCalendar />;
}

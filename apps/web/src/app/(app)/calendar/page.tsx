import type { Metadata } from "next";

import { JobsCalendar } from "@/features/application-status/components/JobsBoard";

export const metadata: Metadata = { title: "마감 달력" };

export default function CalendarPage() {
  return <JobsCalendar />;
}

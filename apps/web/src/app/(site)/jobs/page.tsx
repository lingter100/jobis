import type { Metadata } from "next";

import { JobsBoard } from "@/features/application-status/components/JobsBoard";

export const metadata: Metadata = { title: "공고 담기" };

export default function JobsPage() {
  return <JobsBoard />;
}

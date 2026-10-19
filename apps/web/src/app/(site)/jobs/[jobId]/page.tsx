import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { JobPostingDetail } from "@/features/job-posting/components/JobPostingDetail";
import {
  ALL_MOCK_JOB_POSTINGS,
  findMockJobPosting,
} from "@/features/job-posting/mocks/job-postings";

// 정적 export: 빌드 시점에 만든 경로만 제공한다.
export const dynamicParams = false;

export function generateStaticParams() {
  return ALL_MOCK_JOB_POSTINGS.map((posting) => ({ jobId: posting.id }));
}

export async function generateMetadata({ params }: PageProps<"/jobs/[jobId]">): Promise<Metadata> {
  const { jobId } = await params;
  const posting = findMockJobPosting(jobId);
  return { title: posting ? `${posting.companyName} 채용공고` : "채용공고" };
}

export default async function JobDetailPage({ params }: PageProps<"/jobs/[jobId]">) {
  const { jobId } = await params;
  const posting = findMockJobPosting(jobId);
  if (!posting) notFound();

  return <JobPostingDetail posting={posting} />;
}

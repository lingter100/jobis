import type { Metadata } from "next";
import { ExperienceWorkspace } from "@/features/experience/components/ExperienceWorkspace";

export const metadata: Metadata = { title: "경험 등록·관리" };

export default function ExperiencePage() {
  return <ExperienceWorkspace />;
}

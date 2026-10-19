import type { Metadata } from "next";

import {
  CompanyNote,
  ExperienceNote,
  MajorJobFinder,
} from "@/features/roadmap/components/RoadmapSections";
import { RoadmapSteps } from "@/features/roadmap/components/RoadmapSteps";

export const metadata: Metadata = {
  title: "취준 성장 로드맵",
};

export default function RoadmapPage() {
  return (
    <div className="relative isolate flex-1 overflow-hidden">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 -z-10 h-[360px] rounded-b-2xl bg-gradient-to-r from-[#fbf3e3] to-[#eef6e6] md:h-[285px]"
      />
      <div className="mx-auto max-w-[912px] px-4 pt-10">
        <section className="mb-6">
          <p className="text-[#555] md:text-lg">취업 준비 시작이 막막하다면? 🤔</p>
          <h1 className="text-2xl font-bold text-[#333] md:text-[32px]">단계별 취준 성장 로드맵</h1>
        </section>
        <RoadmapSteps />
        <MajorJobFinder />
        <ExperienceNote />
        <CompanyNote />
      </div>
    </div>
  );
}

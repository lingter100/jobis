import type { Metadata } from "next";

import { PageHead } from "@/components/layout/PageHead";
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
    <div className="flex flex-1 flex-col bg-white">
      <PageHead title="로드맵" />
      <div className="w-full max-w-[912px] px-5 pt-5 pb-20">
        <section className="mb-5">
          <p className="text-[13px] text-[#5c5e68]">취업 준비 시작이 막막하다면? 🤔</p>
          <h2 className="mt-0.5 text-[15px] font-semibold text-[#1c1d22]">
            단계별 취준 성장 로드맵
          </h2>
        </section>
        <RoadmapSteps />
        <MajorJobFinder />
        <ExperienceNote />
        <CompanyNote />
      </div>
    </div>
  );
}

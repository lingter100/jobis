import type { Metadata } from "next";

import { TutorHero } from "@/features/tutor/components/TutorHero";
import {
  TutorCurriculum,
  TutorMentors,
  TutorVideoReviews,
} from "@/features/tutor/components/TutorInteractiveSections";
import {
  TutorClosing,
  TutorFailReasons,
  TutorJoinSteps,
  TutorPricing,
  TutorProgram,
} from "@/features/tutor/components/TutorSections";

export const metadata: Metadata = {
  title: "1:1 현직자 과외",
};

export default function TutorPage() {
  return (
    <div className="flex-1">
      <TutorHero />
      <TutorFailReasons />
      <TutorVideoReviews />
      <TutorProgram />
      <TutorMentors />
      <TutorCurriculum />
      <TutorJoinSteps />
      <TutorPricing />
      <TutorClosing />
    </div>
  );
}

import type { Metadata } from "next";

import { CoachSuggestPanel } from "@/features/pass-coach/components/CoachSuggestPanel";
import {
  PassCaseMarquee,
  PassCoachClosing,
  PassCoachGroups,
  PassCoachIntro,
  PassCoachReviews,
} from "@/features/pass-coach/components/PassCoachSections";

export const metadata: Metadata = {
  title: "합격코치",
};

export default function PassCoachesPage() {
  return (
    <div className="flex flex-1 flex-col items-center">
      <PassCaseMarquee />
      <PassCoachIntro />
      <PassCoachReviews />
      <PassCoachGroups />
      <PassCoachClosing />
      <CoachSuggestPanel />
    </div>
  );
}

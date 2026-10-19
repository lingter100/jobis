import type { Metadata } from "next";

import { Container } from "@/components/common/Container";
import { TrainingBannerCarousel } from "@/features/training/components/TrainingBannerCarousel";
import { TrainingSearch } from "@/features/training/components/TrainingSearch";

export const metadata: Metadata = {
  title: "직무 교육공고",
};

export default function TrainingsPage() {
  return (
    <div className="flex-1 pb-20">
      <h1 className="sr-only">직무교육관 | 직무 교육공고를 확인해보세요</h1>
      <Container className="px-0 md:px-6">
        <TrainingBannerCarousel />
      </Container>
      <Container>
        <TrainingSearch />
      </Container>
    </div>
  );
}

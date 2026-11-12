import type { Metadata } from "next";

import { CoverLetterBoard } from "@/features/cover-letter/components/CoverLetterBoard";

export const metadata: Metadata = {
  title: "자기소개서 목록",
};

export default function CoverLettersPage() {
  return (
    <div className="flex-1 bg-white px-4 py-7 md:px-8 lg:px-[4%] lg:pt-9">
      <CoverLetterBoard />
    </div>
  );
}

import type { Metadata } from "next";

import { CoverLetterBoard } from "@/features/cover-letter/components/CoverLetterBoard";

export const metadata: Metadata = {
  title: "자기소개서 목록",
};

export default function CoverLettersPage() {
  return (
    <div className="flex-1 bg-[#f5f5f5] px-4 py-6 md:px-6 lg:px-[45px]">
      <CoverLetterBoard />
    </div>
  );
}

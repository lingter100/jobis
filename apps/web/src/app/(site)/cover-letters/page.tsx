import type { Metadata } from "next";

import { MaterialsBoard } from "@/features/application-status/components/MaterialsBoard";

export const metadata: Metadata = { title: "내 자료" };

export default function CoverLettersPage() {
  return <MaterialsBoard />;
}

import type { Metadata } from "next";

import { CareerMaterialLibrary } from "@/features/career-profile/components/CareerMaterialLibrary";

export const metadata: Metadata = {
  title: "내 이력·첨부자료",
};

export default function CareerProfilePage() {
  return <CareerMaterialLibrary />;
}

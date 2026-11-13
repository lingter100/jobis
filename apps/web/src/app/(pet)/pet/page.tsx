import type { Metadata } from "next";

import { PetWidget } from "@/features/pet/PetWidget";

export const metadata: Metadata = { title: "Jobis 비스람쥐" };

/** PC 앱이 바탕화면 구석에 띄우는 작은 투명 창의 화면. 화면 틀(왼쪽 메뉴) 없이 다람쥐만 그린다. */
export default function PetPage() {
  return <PetWidget />;
}

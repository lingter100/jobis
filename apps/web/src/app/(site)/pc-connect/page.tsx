import { Suspense } from "react";
import { PcConnectionPage } from "@/features/application-form/PcConnectionPage";
export default function Page() {
  return (
    <Suspense fallback={<p className="p-6">PC 연결 화면을 준비하고 있어요.</p>}>
      <PcConnectionPage />
    </Suspense>
  );
}

import { Suspense } from "react";
import { FormWorkspace } from "@/features/application-form/FormWorkspace";

export default function Page() {
  return (
    <Suspense fallback={<p className="p-6">문항 확인 화면을 준비하고 있습니다.</p>}>
      <FormWorkspace />
    </Suspense>
  );
}

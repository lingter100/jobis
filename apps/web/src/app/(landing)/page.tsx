import type { Metadata } from "next";
import { DownloadLanding } from "@/features/download/components/DownloadLanding";

export const metadata: Metadata = {
  title: { absolute: "Jobis PC 앱 다운로드" },
  description: "공고 찾기부터 자소서 초안·첨삭, 지원 문항 확인까지 Jobis PC 앱에서 이어서 하세요.",
};

/** 웹 첫 화면은 PC 앱 다운로드 전용이다. 데스크톱 앱 안에서는 앱 홈으로 이동한다. */
export default function DownloadPage() {
  return <DownloadLanding />;
}

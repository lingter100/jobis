import type { Metadata } from "next";

import { Button } from "@/components/ui/button";
import { CareerProfileDocument } from "@/features/career-profile/components/CareerProfileDocument";
import { CareerProfileSteps } from "@/features/career-profile/components/CareerProfileSteps";

export const metadata: Metadata = {
  title: "3분 만에 완성하는 경력기술서",
};

export default function CareerProfilePage() {
  return (
    <div className="relative flex-1">
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 -z-10 h-[264px] rounded-b-2xl bg-gradient-to-r from-accent to-[#eef3fb]"
      />
      <div className="mx-auto max-w-[912px] px-4 pt-10 pb-20 md:px-4">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="mb-1 text-[#555] md:text-lg">경력 정리가 귀찮아서 이직을 미뤄왔다면 🤔</p>
            <h1 className="text-2xl font-bold text-[#333] md:text-[32px]">
              3분 만에 완성하는 경력기술서
            </h1>
          </div>
          {/* 경력 불러오기 기능 연동 시 동작을 붙인다. */}
          <Button className="h-12 text-base font-bold shadow-md md:w-[176px]">시작하기</Button>
        </div>
        <CareerProfileSteps />
        <CareerProfileDocument />
      </div>
    </div>
  );
}

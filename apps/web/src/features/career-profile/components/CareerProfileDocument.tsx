import Link from "next/link";
import { Download, SquarePen } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { CAREER_PROFILE_SECTIONS } from "@/features/career-profile/constants";

/** 경력기술서 미리보기. 입력 전에는 항목별 안내 문구를 보여준다. */
export function CareerProfileDocument() {
  return (
    <>
      <div className="relative rounded-md border border-[#e2e2de] bg-white px-4 pt-8 pb-10 md:px-6 md:pt-10 md:pb-12">
        <div className="mb-6 flex gap-2 md:absolute md:top-9 md:right-8 md:mb-0">
          {/* 편집·PDF 다운로드는 경력기술서 기능 연동 시 붙인다. */}
          <Button variant="outline" className="h-10 w-[73px] gap-1 text-[#5c5e68]">
            <SquarePen aria-hidden className="size-5" />
            편집
          </Button>
          <Button variant="outline" className="h-10 w-[140px] gap-1 text-[#5c5e68]">
            <Download aria-hidden className="size-5" />
            PDF로 다운로드
          </Button>
        </div>
        <h2 className="pl-2 text-[15px] font-semibold text-[#1c1d22] md:pl-4">경력기술서</h2>
        <hr className="mt-9 mb-10 border-[#e2e2de]" />
        <div className="flex flex-col gap-10">
          {CAREER_PROFILE_SECTIONS.map((section) => (
            <div key={section.id} className="flex flex-col gap-10">
              {"divider" in section && <hr className="border-[#e2e2de]" />}
              <div className="flex items-start pl-2 md:items-center md:pl-6">
                <h3 className="w-[104px] shrink-0 text-[15px] font-semibold whitespace-pre-line text-[#1c1d22] md:w-[128px]">
                  {section.title}
                </h3>
                <p className="px-2 text-[#8a8c95] md:px-4 md:text-[15px]">{section.placeholder}</p>
              </div>
            </div>
          ))}
        </div>
      </div>
      <p className="mt-5 ml-2 text-sm text-[#5c5e68]">
        AI가 생성한 내용은 참고용이며, 부정확하거나 부적절한 내용이 포함될 수 있습니다. 반드시
        내용을 검토·수정한 후 사용하시기 바라며, 최종 사용에 대한 책임은 사용자에게 있습니다.
      </p>
      <Link
        href={ROUTES.comingSoon}
        className="mt-8 flex flex-col gap-4 rounded-md bg-[#f6f6f4] px-6 pt-5 pb-6 md:flex-row md:items-center md:justify-between md:pr-9 md:pl-10"
      >
        <p className="text-[15px] text-[#5c5e68]">
          <strong className="mb-0.5 block text-sm text-[#1c1d22]">
            기존 이력서 작성 기능을 찾고 있다면?
          </strong>
          작성한 정보는 이곳에서 볼 수 있어요.
        </p>
        <span className="flex h-10 items-center justify-center rounded border border-[#ececea] bg-white px-3 text-sm text-[#5c5e68]">
          이력서 작성 →
        </span>
      </Link>
    </>
  );
}

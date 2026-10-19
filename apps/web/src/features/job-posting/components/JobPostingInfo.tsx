import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import type { JobPosting } from "@/features/job-posting/types";
import { formatDateTime } from "@/lib/date";

/** 상세 요강 (공고 상세 화면·채용달력 공고 창 공용) */
export function JobDescriptionContent({ posting }: { posting: JobPosting }) {
  return (
    <>
      <h2 className="text-lg font-bold text-[#333]">상세 요강</h2>
      <dl className="mt-4 grid grid-cols-[80px_1fr] gap-y-2 text-sm">
        <dt className="text-[#999]">접수기간</dt>
        <dd className="text-[#333]">
          {formatDateTime(posting.startAt)} ~ {formatDateTime(posting.endAt)}
        </dd>
        <dt className="text-[#999]">모집직무</dt>
        <dd className="text-[#333]">
          {posting.positions.map((position) => position.name).join(", ")}
        </dd>
        <dt className="text-[#999]">채용형태</dt>
        <dd className="text-[#333]">{posting.employmentTypes.join(", ")}</dd>
      </dl>
      {/* 공고 원문(이미지·본문) 자리 */}
      <div
        aria-hidden
        className="mt-6 flex h-[320px] items-center justify-center rounded-md bg-ivory text-sm text-[#999]"
      >
        공고 원문
      </div>
    </>
  );
}

/** 기업 정보 (공고 상세 화면·채용달력 공고 창 공용) */
export function CompanyInfoContent({ posting }: { posting: JobPosting }) {
  return (
    <>
      <h2 className="text-lg font-bold text-[#333]">기업 정보</h2>
      <div className="mt-4 flex items-center gap-3 rounded-md border border-[#eee] p-4">
        <CompanyLogo companyName={posting.companyName} className="size-12 text-xl" />
        <div>
          <p className="font-semibold text-[#333]">{posting.companyName}</p>
          <p className="text-sm text-[#999]">{posting.companyType}</p>
        </div>
      </div>
    </>
  );
}

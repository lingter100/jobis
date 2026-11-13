import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { PostingContent } from "@/features/job-posting/components/PostingContent";
import type { JobPosting } from "@/features/job-posting/types";
import { formatDateTime } from "@/lib/date";

/** 상세 요강 (공고 상세 화면·채용달력 공고 창 공용). loading: 원문을 담은 공고 한 건을 받는 중 */
export function JobDescriptionContent({
  posting,
  loading,
}: {
  posting: JobPosting;
  loading?: boolean;
}) {
  const start = posting.tags?.includes("시작일 미표기")
    ? "원문에 시작일 미표기"
    : formatDateTime(posting.startAt);

  return (
    <>
      <h2 className="text-[15px] font-semibold text-[#1c1d22]">상세 요강</h2>
      <dl className="mt-3 grid grid-cols-[96px_1fr] gap-y-1.5 text-[13px]">
        <dt className="text-[#5c5e68]">접수기간</dt>
        <dd className="text-[#1c1d22]">
          {posting.isRolling
            ? `${start} ~ 채용 시 마감 (수시)`
            : `${start} ~ ${formatDateTime(posting.endAt)}`}
        </dd>
        <dt className="text-[#5c5e68]">모집직무</dt>
        <dd className="text-[#1c1d22]">
          {posting.positions.length > 3
            ? `${posting.positions[0].name} 외 ${posting.positions.length - 1}개 직무`
            : posting.positions.map((position) => position.name).join(", ")}
        </dd>
        <dt className="text-[#5c5e68]">채용형태</dt>
        <dd className="text-[#1c1d22]">
          {posting.employmentTypes.join(", ") || "채용 원문에서 확인"}
        </dd>
      </dl>
      <PostingContent posting={posting} loading={loading} />
    </>
  );
}

/** 기업 정보 (공고 상세 화면·채용달력 공고 창 공용) */
export function CompanyInfoContent({ posting }: { posting: JobPosting }) {
  return (
    <>
      <h2 className="text-[15px] font-semibold text-[#1c1d22]">기업 정보</h2>
      <div className="mt-3 flex items-center gap-3 border-y border-[#f0f0ee] py-3">
        <CompanyLogo
          companyName={posting.companyName}
          logoUrl={posting.logoUrl}
          className="size-10 text-sm"
        />
        <div>
          <p className="text-sm font-semibold text-[#1c1d22]">{posting.companyName}</p>
          <p className="text-xs text-[#8a8c95]">{posting.companyType}</p>
        </div>
      </div>
    </>
  );
}

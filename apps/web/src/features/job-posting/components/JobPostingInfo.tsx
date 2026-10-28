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
      <h2 className="text-lg font-bold text-[#333]">상세 요강</h2>
      <dl className="mt-4 grid grid-cols-[80px_1fr] gap-y-2 text-sm">
        <dt className="text-[#999]">접수기간</dt>
        <dd className="text-[#333]">
          {posting.isRolling
            ? `${start} ~ 채용 시 마감 (수시)`
            : `${start} ~ ${formatDateTime(posting.endAt)}`}
        </dd>
        <dt className="text-[#999]">모집직무</dt>
        <dd className="text-[#333]">
          {posting.positions.length > 3
            ? `${posting.positions[0].name} 외 ${posting.positions.length - 1}개 직무`
            : posting.positions.map((position) => position.name).join(", ")}
        </dd>
        <dt className="text-[#999]">채용형태</dt>
        <dd className="text-[#333]">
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
      <h2 className="text-lg font-bold text-[#333]">기업 정보</h2>
      <div className="mt-4 flex items-center gap-3 rounded-md border border-[#eee] p-4">
        <CompanyLogo
          companyName={posting.companyName}
          logoUrl={posting.logoUrl}
          className="size-12 text-xl"
        />
        <div>
          <p className="font-semibold text-[#333]">{posting.companyName}</p>
          <p className="text-sm text-[#999]">{posting.companyType}</p>
        </div>
      </div>
    </>
  );
}

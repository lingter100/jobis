"use client";

import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ExternalLink, Info } from "lucide-react";

import { ROUTES } from "@/constants/routes";
import { MOCK_COVER_LETTERS } from "@/features/cover-letter/mocks/cover-letters";
import { CompanyLogo } from "@/features/job-posting/components/CompanyLogo";
import { MOCK_JOB_POSTINGS } from "@/features/job-posting/mocks/job-postings";
import { formatDday } from "@/lib/date";
import { useIsDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { DesktopAppStatus } from "./DesktopAppStatus";
import { LocalAutomationPanel } from "./LocalAutomationPanel";

const STEPS = ["공고 선택", "자소서 선택", "입력 내용 확인", "자동 입력·제출"];

/**
 * 지원서 자동 입력: 공고 선택 → 자소서 선택 → 입력 내용 확인 → 자동 입력·제출.
 * 실제 입력·제출은 데스크톱 앱(Playwright)에서 실행하므로, 웹에서는 실행 대신 안내를 보여준다.
 */
export function AutoApplyFlow() {
  const isDesktop = useIsDesktop();
  const searchParams = useSearchParams();
  const initialJobId = MOCK_JOB_POSTINGS.some((p) => p.id === searchParams.get("jobId"))
    ? searchParams.get("jobId")
    : null;

  const [jobId, setJobId] = useState<string | null>(initialJobId);
  const [coverLetterId, setCoverLetterId] = useState<string | null>(null);
  const [manualSubmit, setManualSubmit] = useState(true);
  const [showDesktopNotice, setShowDesktopNotice] = useState(false);

  const posting = MOCK_JOB_POSTINGS.find((p) => p.id === jobId);
  const coverLetters = MOCK_COVER_LETTERS.filter((letter) => letter.jobPostingId === jobId);
  const coverLetter = coverLetters.find((letter) => letter.id === coverLetterId);
  const currentStep = !posting ? 0 : !coverLetter ? 1 : showDesktopNotice ? 3 : 2;

  const selectJob = (id: string) => {
    setJobId(id);
    setCoverLetterId(null);
    setShowDesktopNotice(false);
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold text-[#333]">지원서 자동 입력</h1>
        <p className="mt-1 text-sm text-[#555]">
          작성한 자소서로 지원 사이트의 입력칸을 자동으로 채워요
        </p>
      </div>

      <DesktopAppStatus isDesktop={isDesktop} />
      <LocalAutomationPanel />

      <StepIndicator current={currentStep} />

      <StepSection index={0} title="공고 선택">
        <ul className="flex flex-col gap-2">
          {MOCK_JOB_POSTINGS.map((item) => (
            <li key={item.id}>
              <label
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-lg border border-[#ddd] px-4 py-3",
                  item.id === jobId && "border-primary bg-accent/50",
                )}
              >
                <input
                  type="radio"
                  name="job"
                  checked={item.id === jobId}
                  onChange={() => selectJob(item.id)}
                  className="accent-primary"
                />
                <CompanyLogo companyName={item.companyName} className="size-9 text-sm" />
                <span className="min-w-0 flex-1">
                  <span className="block text-[15px] font-semibold text-[#333]">
                    {item.companyName}
                  </span>
                  <span className="block truncate text-sm text-[#555]">{item.title}</span>
                </span>
                <span className="shrink-0 rounded-full bg-mint/25 px-2.5 py-0.5 text-xs font-semibold text-navy">
                  {formatDday(item.endAt)}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </StepSection>

      <StepSection index={1} title="자소서 선택" disabled={!posting}>
        {coverLetters.length > 0 ? (
          <ul className="flex flex-col gap-2">
            {coverLetters.map((letter) => (
              <li key={letter.id}>
                <label
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-lg border border-[#ddd] px-4 py-3",
                    letter.id === coverLetterId && "border-primary bg-accent/50",
                  )}
                >
                  <input
                    type="radio"
                    name="cover-letter"
                    checked={letter.id === coverLetterId}
                    onChange={() => setCoverLetterId(letter.id)}
                    className="accent-primary"
                  />
                  <span className="flex-1 text-[15px] text-[#333]">{letter.title}</span>
                  <span className="text-xs text-[#999]">문항 {letter.items.length}개</span>
                </label>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-lg bg-ivory px-4 py-6 text-center text-sm text-[#555]">
            이 공고로 작성한 자소서가 없어요.
            {posting && (
              <Link
                href={`${ROUTES.coverLetterNew}?jobId=${posting.id}&positionId=${posting.positions[0]?.id ?? ""}`}
                className="ml-2 font-semibold text-primary underline underline-offset-2"
              >
                자소서 쓰러 가기
              </Link>
            )}
          </div>
        )}
      </StepSection>

      <StepSection index={2} title="입력 내용 확인" disabled={!coverLetter}>
        {posting && coverLetter && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-ivory px-4 py-3 text-sm">
              <span className="text-[#999]">지원 사이트</span>
              <span className="min-w-0 flex-1 truncate text-[#333]">{posting.applyUrl}</span>
              <a
                href={posting.applyUrl}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-1 rounded-md border border-[#ddd] bg-white px-3 py-1.5 text-xs text-[#333]"
              >
                <ExternalLink aria-hidden className="size-3.5" />
                사이트 열기
              </a>
            </div>
            <ol className="flex flex-col gap-2">
              {coverLetter.items.map((item, index) => (
                <li key={item.id} className="rounded-lg border border-[#eee] px-4 py-3">
                  <p className="text-sm font-semibold text-[#333]">
                    {index + 1}. {item.question}
                  </p>
                  <p className="mt-1 line-clamp-2 text-sm text-[#777]">
                    {item.answer || "아직 작성한 답변이 없어요."}
                  </p>
                  <p className="mt-1 text-right text-xs text-[#999]">
                    {item.answer.length.toLocaleString()} / {item.maxLength.toLocaleString()}자
                  </p>
                </li>
              ))}
            </ol>
            <p className="flex items-start gap-1.5 text-xs text-[#777]">
              <Info aria-hidden className="mt-px size-3.5 shrink-0" />
              첨부 파일·개인정보 항목은 데스크톱 앱에서 함께 입력합니다.
            </p>
          </div>
        )}
      </StepSection>

      <StepSection index={3} title="자동 입력·제출" disabled={!coverLetter}>
        <div className="flex flex-col gap-3">
          <label className="flex items-center gap-2 text-sm text-[#333]">
            <input
              type="checkbox"
              checked={manualSubmit}
              onChange={(event) => setManualSubmit(event.target.checked)}
              className="accent-primary"
            />
            입력 결과를 확인한 뒤 직접 제출할게요
          </label>
          <button
            type="button"
            disabled={!coverLetter}
            // 데스크톱 앱 연동 시 이 자리에서 자동 입력 모듈을 실행한다.
            onClick={() => setShowDesktopNotice(true)}
            className="h-12 rounded-md bg-primary text-[15px] font-semibold text-white disabled:opacity-40 md:w-[240px]"
          >
            자동 입력 시작
          </button>
          {showDesktopNotice && (
            <div
              role="status"
              className="flex items-start gap-3 rounded-lg border border-primary/30 bg-accent px-4 py-3"
            >
              <Info aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
              <div className="text-sm">
                <p className="font-semibold text-[#333]">자동 입력 기능은 준비 중입니다</p>
                <p className="mt-0.5 text-[#555]">
                  {isDesktop
                    ? "현재 앱에서는 화면을 확인할 수 있으며, 지원서 입력·제출은 아직 실행되지 않습니다."
                    : "페이지 상단에서 데스크톱 앱을 내려받을 수 있습니다. 지원서 입력·제출은 아직 실행되지 않습니다."}
                </p>
              </div>
            </div>
          )}
        </div>
      </StepSection>
    </div>
  );
}

function StepIndicator({ current }: { current: number }) {
  return (
    <>
      <ol className="hidden items-center md:flex">
        {STEPS.map((step, index) => (
          <li key={step} className="flex flex-1 items-center last:flex-none">
            <span
              className={cn(
                "flex items-center gap-2 text-sm whitespace-nowrap text-[#999]",
                index <= current && "font-semibold text-primary",
              )}
            >
              <span
                className={cn(
                  "flex size-6 items-center justify-center rounded-full bg-[#ddd] text-xs text-white",
                  index <= current && "bg-primary",
                )}
              >
                {index + 1}
              </span>
              {step}
            </span>
            {index < STEPS.length - 1 && (
              <span aria-hidden className="mx-3 h-px flex-1 bg-[#ddd]" />
            )}
          </li>
        ))}
      </ol>
      <p className="text-sm font-semibold text-primary md:hidden">
        {current + 1}/{STEPS.length} {STEPS[current]}
      </p>
    </>
  );
}

function StepSection({
  index,
  title,
  disabled,
  children,
}: {
  index: number;
  title: string;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className={cn("rounded-lg bg-white p-4 md:px-8 md:py-6", disabled && "opacity-50")}
    >
      <h2 className="mb-3 text-lg font-bold text-[#333]">
        <span className="text-primary">{index + 1}</span> {title}
      </h2>
      {disabled ? <p className="text-sm text-[#999]">이전 단계를 먼저 선택해 주세요.</p> : children}
    </section>
  );
}

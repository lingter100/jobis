"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, RotateCcw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageHead } from "@/components/layout/PageHead";
import { ROUTES } from "@/constants/routes";
import {
  AccountApiError,
  accountErrorMessage,
  careerInterestApi,
  type CareerInterest,
  type CareerType,
} from "@/features/account/api";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { JOB_CATEGORIES } from "@/features/job-posting/constants";
import { cn } from "@/lib/utils";

const CAREER_TYPES: { value: CareerType; label: string }[] = [
  { value: "NEW", label: "🐣 신입이에요" },
  { value: "EXPERIENCED", label: "🐓 경력입니다" },
  { value: "BOTH", label: "🐥 경력이지만 신입 지원도 생각해요" },
];

/** 1~19년과 20년 이상(20). 서버도 1~20만 받는다. */
const CAREER_YEARS = Array.from({ length: 20 }, (_, i) => ({
  value: i + 1,
  label: i === 19 ? "20년 이상" : `${i + 1}년`,
}));

const MAX_COMPANIES = 20;
const MAX_COMPANY_NAME_LENGTH = 100;

const SECTIONS = [
  { id: "career-experience", label: "경력 구분" },
  { id: "career-duties", label: "관심 직무" },
  { id: "career-companies", label: "관심 기업" },
];

const FIELD =
  "h-9 w-full rounded-md border border-[#e2e2de] bg-white px-3 text-[13px] text-[#1c1d22] placeholder:text-[#8a8c95] hover:border-[#c9c9c4] focus:border-[#1c1d22] focus:outline-none";

type FormValues = {
  careerType: CareerType | null;
  totalCareerYears: number | null;
  jobCategories: string[];
  companies: string[];
};

const companyKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

function toValues(saved: CareerInterest): FormValues {
  return {
    careerType: saved.careerType,
    totalCareerYears: saved.totalCareerYears,
    jobCategories: saved.jobCategories,
    companies: saved.companies,
  };
}

function sameValues(a: FormValues, b: FormValues) {
  const sortedA = [...a.jobCategories].sort();
  const sortedB = [...b.jobCategories].sort();
  return (
    a.careerType === b.careerType &&
    a.totalCareerYears === b.totalCareerYears &&
    sortedA.length === sortedB.length &&
    sortedA.every((value, index) => value === sortedB[index]) &&
    a.companies.length === b.companies.length &&
    a.companies.every((value, index) => value === b.companies[index])
  );
}

/**
 * 이력 · 관심기업 관리. 경력 구분·총 경력·관심 직무·관심 기업을 계정에 저장한다 (S15P31B103-324).
 * 학력·경력 상세는 지원용 이력(/career-profile)에서 관리한다.
 */
export function CareerManagementForm() {
  const { status, user, refresh } = useAuth();
  const [retrying, setRetrying] = useState(false);

  if (status === "loading") {
    return (
      <Shell>
        <div
          aria-label="로그인 상태 확인 중"
          className="h-80 w-full max-w-[600px] animate-pulse rounded-md bg-[#f6f6f4]"
        />
      </Shell>
    );
  }

  if (status === "unavailable") {
    return (
      <Notice title="로그인 상태를 확인하지 못했어요">
        <p role="alert">서버에 연결하지 못했어요. 잠시 후 다시 시도해 주세요.</p>
        <Button
          type="button"
          disabled={retrying}
          onClick={async () => {
            setRetrying(true);
            await refresh();
            setRetrying(false);
          }}
          className="mt-4 h-9"
        >
          {retrying ? "확인 중..." : "다시 시도"}
        </Button>
      </Notice>
    );
  }

  if (status !== "authenticated" || !user) {
    return (
      <Notice title="로그인이 필요합니다">
        <p>경력 구분과 관심 직무·기업은 로그인 후 저장할 수 있어요.</p>
        <Button asChild className="mt-4 h-9">
          <Link href={ROUTES.auth}>회원가입/로그인</Link>
        </Button>
      </Notice>
    );
  }

  if (user.role === "ADMIN") {
    return (
      <Notice title="관리자 계정은 사용할 수 없어요">
        <p>관리자 계정은 관리자 화면의 내 계정을 이용해 주세요.</p>
      </Notice>
    );
  }

  // 계정이 바뀌면 이전 계정의 입력과 늦은 응답을 버리도록 새로 만든다.
  return <CareerInterestEditor key={user.id} ownerId={String(user.id)} />;
}

function CareerInterestEditor({ ownerId }: { ownerId: string }) {
  const [saved, setSaved] = useState<CareerInterest | null>(null);
  const [values, setValues] = useState<FormValues | null>(null);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [companyInput, setCompanyInput] = useState("");
  const [companyError, setCompanyError] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "saved" | "error" | "conflict";
    message: string;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    careerInterestApi.get(controller.signal).then(
      (loaded) => {
        if (loaded.ownerId !== ownerId) return;
        setSaved(loaded);
        setValues(toValues(loaded));
        setLoadError("");
      },
      (error) => {
        if (!controller.signal.aborted) setLoadError(accountErrorMessage(error));
      },
    );
    return () => controller.abort();
  }, [ownerId, reloadKey]);

  const dirty = saved !== null && values !== null && !sameValues(values, toValues(saved));

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    // 같은 앱의 링크 이동도 입력 손실 전에 확인한다.
    const guard = (event: MouseEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest("a[href]")) return;
      if (!window.confirm("저장하지 않은 내용이 있습니다. 페이지를 이동할까요?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guard, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("click", guard, true);
    };
  }, [dirty]);

  if (!saved || !values) {
    if (!loadError) {
      return (
        <Shell>
          <div
            aria-label="저장한 정보 불러오는 중"
            className="h-80 w-full max-w-[600px] animate-pulse rounded-md bg-[#f6f6f4]"
          />
        </Shell>
      );
    }
    return (
      <Notice title="저장한 정보를 불러오지 못했어요">
        <p role="alert">{loadError}</p>
        <Button
          type="button"
          onClick={() => {
            setLoadError("");
            setReloadKey((key) => key + 1);
          }}
          className="mt-4 h-9"
        >
          다시 시도
        </Button>
      </Notice>
    );
  }

  const update = (next: Partial<FormValues>) => {
    setValues({ ...values, ...next });
    setFeedback((current) => (current?.type === "conflict" ? current : null));
  };

  const addCompany = () => {
    const name = companyInput.trim().replace(/\s+/g, " ");
    if (!name) return;
    if (name.length > MAX_COMPANY_NAME_LENGTH) {
      setCompanyError(`기업명은 ${MAX_COMPANY_NAME_LENGTH}자까지 입력할 수 있어요.`);
      return;
    }
    if (values.companies.some((company) => companyKey(company) === companyKey(name))) {
      setCompanyError("이미 추가한 기업이에요.");
      return;
    }
    if (values.companies.length >= MAX_COMPANIES) {
      setCompanyError(`관심 기업은 ${MAX_COMPANIES}개까지 저장할 수 있어요.`);
      return;
    }
    update({ companies: [...values.companies, name] });
    setCompanyInput("");
    setCompanyError("");
  };

  const save = async () => {
    if (saving || !dirty) return;
    const controller = new AbortController();
    setSaving(true);
    setFeedback(null);
    try {
      const result = await careerInterestApi.save(
        { expectedOwnerId: ownerId, revision: saved.revision, ...values },
        controller.signal,
      );
      setSaved(result);
      setValues(toValues(result));
      setFeedback({ type: "saved", message: "저장했어요." });
    } catch (error) {
      if (error instanceof AccountApiError && error.code === "CAREER_INTEREST_CONFLICT") {
        // 입력한 내용은 그대로 두고, 버릴지는 사용자가 고르게 한다.
        setFeedback({
          type: "conflict",
          message: "다른 창에서 먼저 저장됐어요. 입력한 내용은 그대로 두었어요.",
        });
      } else {
        setFeedback({
          type: "error",
          message: `${accountErrorMessage(error)} 입력한 내용은 그대로 두었어요.`,
        });
      }
    } finally {
      setSaving(false);
    }
  };

  const loadLatest = async () => {
    const controller = new AbortController();
    try {
      const latest = await careerInterestApi.get(controller.signal);
      if (latest.ownerId !== ownerId) return;
      setSaved(latest);
      setValues(toValues(latest));
      setFeedback({ type: "saved", message: "최신 내용을 불러왔어요." });
    } catch (error) {
      setFeedback({ type: "conflict", message: accountErrorMessage(error) });
    }
  };

  const saveLabel = saving ? "저장 중..." : "저장";
  // 아래쪽에서 저장해도 결과를 알 수 있게 버튼 옆에 짧게 다시 보여 준다.
  const saveHint = saving
    ? ""
    : feedback?.type === "saved"
      ? feedback.message
      : feedback
        ? "저장하지 못했어요. 위쪽 안내를 확인해 주세요."
        : dirty
          ? "저장하지 않은 내용이 있어요"
          : "바뀐 내용이 없어요";

  return (
    <Shell>
      <h2 className="sr-only">이력 · 관심기업 관리</h2>
      <div className="flex w-full max-w-[600px] flex-col">
        <section
          aria-label="학력·경력 관리 안내"
          className="rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2.5"
        >
          <p className="text-[13px] text-[#5c5e68]">
            학력·경력은 내 이력·첨부자료의 지원용 이력에서 관리해요.
          </p>
          <Link
            href={ROUTES.careerProfile}
            className="mt-1 inline-flex items-center gap-1 text-[13px] font-semibold text-[#0e7596] hover:underline"
          >
            지원용 이력으로 이동 <ArrowRight aria-hidden className="size-3.5" />
          </Link>
        </section>

        {feedback && (
          <div
            role={feedback.type === "saved" ? "status" : "alert"}
            className={cn(
              "mt-3 rounded-md border border-[#ececea] px-3.5 py-2 text-[13px]",
              feedback.type === "saved"
                ? "bg-[#eaf5f1] text-[#1f7a63]"
                : "bg-[#fbeeea] text-[#b0452f]",
            )}
          >
            <p>{feedback.message}</p>
            {feedback.type === "conflict" && (
              <button
                type="button"
                onClick={() => void loadLatest()}
                className="mt-1 font-semibold underline"
              >
                최신 내용 불러오기 (입력한 내용은 사라져요)
              </button>
            )}
          </div>
        )}

        <Section
          id="career-experience"
          title="경력 구분"
          subtitle="신입·경력 지원 방향을 저장해 두세요."
        >
          <div role="radiogroup" aria-label="경력 여부" className="flex flex-col gap-2">
            {CAREER_TYPES.map((type) => (
              <button
                key={type.value}
                type="button"
                role="radio"
                aria-checked={values.careerType === type.value}
                onClick={() =>
                  update({
                    careerType: type.value,
                    totalCareerYears: type.value === "NEW" ? null : values.totalCareerYears,
                  })
                }
                className={cn(
                  "flex h-9 items-center justify-between rounded-md border px-3 text-left text-[13px] text-[#1c1d22]",
                  values.careerType === type.value
                    ? "border-[#1c1d22] bg-[#f6f6f4] font-semibold"
                    : "border-[#e2e2de] bg-white hover:border-[#c9c9c4] hover:bg-[#f6f6f4]",
                )}
              >
                {type.label}
                {values.careerType === type.value && (
                  <Check aria-hidden className="size-4 text-[#1c1d22]" />
                )}
              </button>
            ))}
          </div>

          {values.careerType && values.careerType !== "NEW" && (
            <div className="mt-5">
              <Label htmlFor="career-years">총 경력</Label>
              <select
                id="career-years"
                value={values.totalCareerYears ?? ""}
                onChange={(event) =>
                  update({
                    totalCareerYears: event.target.value ? Number(event.target.value) : null,
                  })
                }
                className={FIELD}
              >
                <option value="">선택 안 함</option>
                {CAREER_YEARS.map((year) => (
                  <option key={year.value} value={year.value}>
                    {year.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </Section>

        <Section
          id="career-duties"
          title="관심 직무"
          subtitle="관심 있는 직무를 모두 선택해 저장해 두세요."
        >
          <DutyPicker
            label="직무"
            selected={values.jobCategories}
            onChange={(jobCategories) => update({ jobCategories })}
          />
        </Section>

        <Section
          id="career-companies"
          title="관심 기업"
          subtitle={`관심 있는 기업을 모아 저장해 두세요. (최대 ${MAX_COMPANIES}개)`}
        >
          <input
            aria-label="관심 기업 입력"
            aria-describedby={companyError ? "career-company-error" : undefined}
            value={companyInput}
            maxLength={MAX_COMPANY_NAME_LENGTH}
            onChange={(event) => {
              setCompanyInput(event.target.value);
              setCompanyError("");
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                addCompany();
              }
            }}
            placeholder="기업명을 입력하고 Enter를 눌러 주세요"
            className={FIELD}
          />
          {companyError && (
            <p id="career-company-error" role="alert" className="mt-2 text-[13px] text-[#b0452f]">
              {companyError}
            </p>
          )}
          <p className="mt-5 mb-2 text-[13px] font-semibold text-[#5c5e68]">
            관심 기업 <span className="text-[#0e7596]">{values.companies.length}</span>
          </p>
          {values.companies.length === 0 ? (
            <p className="rounded-md border border-dashed border-[#e2e2de] py-5 text-center text-[13px] text-[#8a8c95]">
              관심 기업을 추가해 주세요.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-1.5">
              {values.companies.map((company) => (
                <li
                  key={company}
                  className="flex items-center gap-1 rounded-full border border-[#e2e2de] bg-white py-1 pr-1.5 pl-3 text-[13px] text-[#1c1d22]"
                >
                  {company}
                  <button
                    type="button"
                    aria-label={`${company} 삭제`}
                    onClick={() =>
                      update({ companies: values.companies.filter((item) => item !== company) })
                    }
                    className="rounded-full p-0.5 hover:bg-[#f6f6f4]"
                  >
                    <X aria-hidden className="size-3.5 text-[#8a8c95]" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {/* PC: 오른쪽 고정 메뉴, 모바일: 하단 저장 버튼 */}
      <nav
        aria-label="이력 항목 바로가기"
        className="sticky top-[68px] ml-8 hidden h-fit w-[160px] flex-col gap-0.5 border-l border-[#ececea] pl-4 lg:flex"
      >
        {SECTIONS.map((section) => (
          <a
            key={section.id}
            href={`#${section.id}`}
            className="rounded-[5px] px-2.5 py-1.5 text-[13px] text-[#5c5e68] hover:bg-[#f4f4f2] hover:text-[#1c1d22]"
          >
            {section.label}
          </a>
        ))}
        <Button
          type="button"
          disabled={!dirty || saving}
          onClick={() => void save()}
          className="mt-3 h-9"
        >
          {saveLabel}
        </Button>
        {saveHint && <p className="mt-1 text-xs text-[#8a8c95]">{saveHint}</p>}
      </nav>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#ececea] bg-white px-5 py-3 lg:hidden">
        {saveHint && <p className="mb-2 text-center text-xs text-[#8a8c95]">{saveHint}</p>}
        <Button
          type="button"
          disabled={!dirty || saving}
          onClick={() => void save()}
          className="h-9 w-full"
        >
          {saveLabel}
        </Button>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col bg-white">
      <PageHead title="관심 직무 · 기업" />
      <div className="flex flex-1 px-5 pt-5 pb-28 md:pb-20">{children}</div>
    </div>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col bg-white">
      <PageHead title="관심 직무 · 기업" />
      <div className="flex flex-1 items-center justify-center px-5 pb-24">
        <section className="w-full max-w-[420px] text-center text-[13px] leading-6 text-[#5c5e68]">
          <h2 className="mb-2 text-[15px] font-semibold text-[#1c1d22]">{title}</h2>
          {children}
        </section>
      </div>
    </div>
  );
}

function Section({
  id,
  title,
  subtitle,
  children,
}: {
  id: string;
  title: string;
  subtitle: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-[60px] border-b border-[#ececea] py-6"
    >
      <h2 id={`${id}-heading`} className="text-[15px] font-semibold text-[#1c1d22]">
        {title}
      </h2>
      <p className="mt-1 mb-4 text-[13px] whitespace-pre-line text-[#5c5e68]">{subtitle}</p>
      {children}
    </section>
  );
}

function Label({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-medium text-[#5c5e68]">
      {children}
    </label>
  );
}

function DutyPicker({
  label,
  selected,
  onChange,
}: {
  label: string;
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const toggle = (duty: string) =>
    onChange(
      selected.includes(duty) ? selected.filter((item) => item !== duty) : [...selected, duty],
    );

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[13px] font-semibold text-[#5c5e68]">
          {label} <span className="text-[#0e7596]">{selected.length}</span>
        </p>
        <button
          type="button"
          onClick={() => onChange([])}
          className="flex items-center gap-1 text-xs text-[#8a8c95] hover:text-[#1c1d22]"
        >
          <RotateCcw aria-hidden className="size-3.5" />
          선택 재설정
        </button>
      </div>
      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
        {JOB_CATEGORIES.map((duty) => {
          const checked = selected.includes(duty);
          return (
            <li key={duty}>
              <label
                className={cn(
                  "flex h-9 cursor-pointer items-center gap-2 rounded-md border px-3 text-[13px]",
                  checked
                    ? "border-[#1c1d22] bg-[#f6f6f4] text-[#1c1d22]"
                    : "border-[#e2e2de] text-[#5c5e68] hover:border-[#c9c9c4]",
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(duty)}
                  className="size-3.5 accent-[#1c1d22]"
                />
                {duty}
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

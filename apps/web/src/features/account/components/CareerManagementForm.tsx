"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, Check, RotateCcw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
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
  "h-12 w-full rounded border border-[#ddd] bg-white px-4 text-[#222] placeholder:text-[#999] focus:border-navy focus:outline-none";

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
          className="h-80 w-full max-w-[600px] animate-pulse rounded-lg bg-[#eee]"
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
          className="mt-6 h-11 w-full"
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
        <Button asChild className="mt-6 h-11 w-full">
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
            className="h-80 w-full max-w-[600px] animate-pulse rounded-lg bg-[#eee]"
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
          className="mt-6 h-11 w-full"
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
      <h1 className="sr-only">이력 · 관심기업 관리</h1>
      <div className="flex w-full max-w-[600px] flex-col gap-6">
        <section
          aria-label="학력·경력 관리 안내"
          className="rounded-lg border border-[#ddd] bg-white px-5 py-6 shadow-sm md:px-8"
        >
          <p className="text-sm text-[#555]">
            학력·경력은 내 이력·첨부자료의 지원용 이력에서 관리해요.
          </p>
          <Link
            href={ROUTES.careerProfile}
            className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-primary"
          >
            지원용 이력으로 이동 <ArrowRight aria-hidden className="size-4" />
          </Link>
        </section>

        {feedback && (
          <div
            role={feedback.type === "saved" ? "status" : "alert"}
            className={cn(
              "rounded-lg px-4 py-3 text-sm",
              feedback.type === "saved" ? "bg-accent text-navy" : "bg-red-50 text-red-800",
            )}
          >
            <p>{feedback.message}</p>
            {feedback.type === "conflict" && (
              <button
                type="button"
                onClick={() => void loadLatest()}
                className="mt-2 font-semibold underline"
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
                  "flex h-12 items-center justify-between rounded border px-4 text-left text-[#333]",
                  values.careerType === type.value
                    ? "border-primary bg-accent font-semibold"
                    : "border-[#ddd] bg-white hover:bg-[#fafafa]",
                )}
              >
                {type.label}
                {values.careerType === type.value && (
                  <Check aria-hidden className="size-5 text-primary" />
                )}
              </button>
            ))}
          </div>

          {values.careerType && values.careerType !== "NEW" && (
            <div className="mt-6">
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
            <p id="career-company-error" role="alert" className="mt-2 text-sm text-red-700">
              {companyError}
            </p>
          )}
          <p className="mt-6 mb-3 font-semibold text-[#333]">
            관심 기업 <span className="text-primary">{values.companies.length}</span>
          </p>
          {values.companies.length === 0 ? (
            <p className="rounded border border-dashed border-[#ddd] py-6 text-center text-sm text-[#999]">
              관심 기업을 추가해 주세요.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {values.companies.map((company) => (
                <li
                  key={company}
                  className="flex items-center gap-1 rounded-full border border-[#ddd] bg-white py-1.5 pr-2 pl-3 text-sm text-[#333]"
                >
                  {company}
                  <button
                    type="button"
                    aria-label={`${company} 삭제`}
                    onClick={() =>
                      update({ companies: values.companies.filter((item) => item !== company) })
                    }
                    className="rounded-full p-0.5 hover:bg-[#f5f5f5]"
                  >
                    <X aria-hidden className="size-4 text-[#999]" />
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
        className="sticky top-[76px] ml-6 hidden h-fit w-[160px] flex-col gap-1 rounded-lg border border-[#ddd] bg-white p-3 lg:flex"
      >
        {SECTIONS.map((section) => (
          <a
            key={section.id}
            href={`#${section.id}`}
            className="rounded px-3 py-2 text-sm text-[#555] hover:bg-[#fafafa] hover:text-[#222]"
          >
            {section.label}
          </a>
        ))}
        <Button
          type="button"
          disabled={!dirty || saving}
          onClick={() => void save()}
          className="mt-2 h-10 font-bold"
        >
          {saveLabel}
        </Button>
        {saveHint && <p className="px-1 text-center text-xs text-[#777]">{saveHint}</p>}
      </nav>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#ddd] bg-white p-3 lg:hidden">
        {saveHint && <p className="mb-2 text-center text-xs text-[#777]">{saveHint}</p>}
        <Button
          type="button"
          disabled={!dirty || saving}
          onClick={() => void save()}
          className="h-12 w-full text-base font-bold"
        >
          {saveLabel}
        </Button>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 justify-center bg-[#fafafa] px-4 pt-6 pb-28 md:pb-20">
      {children}
    </div>
  );
}

function Notice({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-1 items-center justify-center bg-[#fafafa] px-4 py-16">
      <section className="w-full max-w-[520px] rounded-lg border border-[#ddd] bg-white p-6 text-center text-sm text-[#555] shadow-sm sm:p-8">
        <h1 className="mb-4 text-xl font-bold text-[#222]">{title}</h1>
        {children}
      </section>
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
      className="scroll-mt-[76px] rounded-lg border border-[#ddd] bg-white px-5 py-8 shadow-sm md:px-8 md:py-10"
    >
      <h2 id={`${id}-heading`} className="text-xl font-bold text-[#222]">
        {title}
      </h2>
      <p className="mt-2 mb-8 text-sm whitespace-pre-line text-[#777]">{subtitle}</p>
      {children}
    </section>
  );
}

function Label({ htmlFor, children }: { htmlFor: string; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="mb-2 block font-semibold text-[#333]">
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
      <div className="mb-3 flex items-center justify-between">
        <p className="font-semibold text-[#333]">
          {label} <span className="text-primary">{selected.length}</span>
        </p>
        <button
          type="button"
          onClick={() => onChange([])}
          className="flex items-center gap-1 text-sm text-[#777] hover:text-[#333]"
        >
          <RotateCcw aria-hidden className="size-3.5" />
          선택 재설정
        </button>
      </div>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {JOB_CATEGORIES.map((duty) => {
          const checked = selected.includes(duty);
          return (
            <li key={duty}>
              <label
                className={cn(
                  "flex h-11 cursor-pointer items-center gap-2 rounded border px-3 text-sm",
                  checked ? "border-primary bg-accent text-[#222]" : "border-[#eee] text-[#555]",
                )}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(duty)}
                  className="size-4 accent-primary"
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

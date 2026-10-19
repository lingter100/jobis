"use client";

import { useState, type ReactNode } from "react";
import { Check, CircleX, RotateCcw, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { JOB_CATEGORIES } from "@/features/job-posting/constants";
import { cn } from "@/lib/utils";

const EDUCATION_LEVELS = ["고등학교", "대학교", "석사과정", "박사과정", "석박사통합과정"];

const CAREER_TYPES = [
  { value: "new", label: "🐣 신입이에요" },
  { value: "experienced", label: "🐓 경력입니다" },
  { value: "both", label: "🐥 경력이지만 신입 지원도 생각해요" },
] as const;
type CareerType = (typeof CAREER_TYPES)[number]["value"];

const CAREER_YEARS = [...Array.from({ length: 19 }, (_, i) => `${i + 1}년`), "20년 이상"];

/** 입학·졸업 연도 선택지: 올해 기준 앞뒤 범위 */
const THIS_YEAR = 2026;
const YEARS = Array.from({ length: 50 }, (_, i) => String(THIS_YEAR + 10 - i));
const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1));

const SECTIONS = [
  { id: "career-education", label: "학력 정보" },
  { id: "career-experience", label: "경력 정보" },
  { id: "career-duties", label: "관심 직무" },
  { id: "career-companies", label: "관심 기업" },
];

const FIELD =
  "h-12 w-full rounded border border-[#ddd] bg-white px-4 text-[#222] placeholder:text-[#999] focus:border-navy focus:outline-none";

/**
 * 이력 · 관심기업 관리. 입력값은 화면 안에서만 유지하고,
 * 저장은 회원 정보 API 연동 시 붙인다.
 */
export function CareerManagementForm() {
  const [educationLevel, setEducationLevel] = useState("대학교");
  const [careerType, setCareerType] = useState<CareerType | null>(null);
  const [careerDuties, setCareerDuties] = useState<string[]>([]);
  const [interestDuties, setInterestDuties] = useState<string[]>([]);
  const [companyInput, setCompanyInput] = useState("");
  const [companies, setCompanies] = useState<string[]>([]);

  const addCompany = () => {
    const name = companyInput.trim();
    if (name && !companies.includes(name)) setCompanies([...companies, name]);
    setCompanyInput("");
  };

  return (
    <div className="flex flex-1 justify-center bg-[#fafafa] px-4 pt-6 pb-28 md:pb-20">
      <h1 className="sr-only">이력 · 관심기업 관리</h1>
      <div className="flex w-full max-w-[600px] flex-col gap-6">
        <Section
          id="career-education"
          title="학력 정보"
          subtitle="정보를 입력하면 알맞는 공고를 추천해 드릴게요. 🔎"
        >
          <Label htmlFor="career-education-level">최종학력</Label>
          <select
            id="career-education-level"
            value={educationLevel}
            onChange={(event) => setEducationLevel(event.target.value)}
            className={FIELD}
          >
            {EDUCATION_LEVELS.map((level) => (
              <option key={level}>{level}</option>
            ))}
          </select>

          <div className="mt-6 flex flex-col gap-6">
            <TextField id="career-school" label="학교명" placeholder="학교명을 입력해 주세요" />
            {educationLevel !== "고등학교" && (
              <TextField id="career-major" label="전공" placeholder="전공을 입력해 주세요" />
            )}
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 sm:gap-3">
              <YearMonthField id="career-admission" label="입학" />
              <YearMonthField id="career-graduation" label="졸업" />
            </div>
          </div>
        </Section>

        <Section
          id="career-experience"
          title="경력 정보"
          subtitle={"비슷한 경력 공고를 추천해 드릴 수 있게\n아래 정보들을 입력해 주세요. 🤠"}
        >
          <div role="radiogroup" aria-label="경력 여부" className="flex flex-col gap-2">
            {CAREER_TYPES.map((type) => (
              <button
                key={type.value}
                type="button"
                role="radio"
                aria-checked={careerType === type.value}
                onClick={() => setCareerType(type.value)}
                className={cn(
                  "flex h-12 items-center justify-between rounded border px-4 text-left text-[#333]",
                  careerType === type.value
                    ? "border-primary bg-accent font-semibold"
                    : "border-[#ddd] bg-white hover:bg-[#fafafa]",
                )}
              >
                {type.label}
                {careerType === type.value && <Check aria-hidden className="size-5 text-primary" />}
              </button>
            ))}
          </div>

          {careerType && careerType !== "new" && (
            <div className="mt-6 flex flex-col gap-6">
              <div>
                <Label htmlFor="career-years">총 경력</Label>
                <select id="career-years" defaultValue="" className={FIELD}>
                  <option value="" disabled>
                    총 연차를 선택해 주세요
                  </option>
                  {CAREER_YEARS.map((year) => (
                    <option key={year}>{year}</option>
                  ))}
                </select>
              </div>
              <TextField
                id="career-company"
                label="최근 직장"
                placeholder="직장명을 입력해 주세요"
              />
              <DutyPicker label="직무" selected={careerDuties} onChange={setCareerDuties} />
            </div>
          )}
        </Section>

        <Section
          id="career-duties"
          title="관심 직무"
          subtitle={
            "관심 있으신 직무를 모두 선택하면\n직무 맞춤공고 및 여러가지 혜택을 받을 수 있어요. 😉"
          }
        >
          <DutyPicker label="직무" selected={interestDuties} onChange={setInterestDuties} />
        </Section>

        <Section
          id="career-companies"
          title="관심 기업"
          subtitle={"관심 기업을 등록하면\n공고 시작을 놓치지 않게 알려드릴게요. 😎"}
        >
          <input
            aria-label="관심 기업 입력"
            value={companyInput}
            onChange={(event) => setCompanyInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                addCompany();
              }
            }}
            placeholder="기업명을 입력해 주세요"
            className={FIELD}
          />
          <p className="mt-6 mb-3 font-semibold text-[#333]">
            관심 기업 <span className="text-primary">{companies.length}</span>
          </p>
          {companies.length === 0 ? (
            <p className="rounded border border-dashed border-[#ddd] py-6 text-center text-sm text-[#999]">
              관심 기업을 선택해 주세요.
            </p>
          ) : (
            <ul className="flex flex-wrap gap-2">
              {companies.map((company) => (
                <li
                  key={company}
                  className="flex items-center gap-1 rounded-full border border-[#ddd] bg-white py-1.5 pr-2 pl-3 text-sm text-[#333]"
                >
                  {company}
                  <button
                    type="button"
                    aria-label={`${company} 삭제`}
                    onClick={() => setCompanies(companies.filter((item) => item !== company))}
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
        <Button className="mt-2 h-10 font-bold">저장</Button>
      </nav>
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#ddd] bg-white p-3 lg:hidden">
        <Button className="h-12 w-full text-base font-bold">저장</Button>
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

function TextField({ id, label, placeholder }: { id: string; label: string; placeholder: string }) {
  const [value, setValue] = useState("");
  return (
    <div>
      <Label htmlFor={id}>{label}</Label>
      <div className="relative">
        <input
          id={id}
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder={placeholder}
          className={cn(FIELD, "pr-10")}
        />
        {value && (
          <button
            type="button"
            aria-label={`${label} 지우기`}
            onClick={() => setValue("")}
            className="absolute top-1/2 right-3 -translate-y-1/2"
          >
            <CircleX aria-hidden className="size-4 fill-[#ccc] text-white" />
          </button>
        )}
      </div>
    </div>
  );
}

function YearMonthField({ id, label }: { id: string; label: string }) {
  return (
    <fieldset>
      <legend className="mb-2 font-semibold text-[#333]">{label}</legend>
      <div className="flex gap-2">
        <select id={`${id}-year`} aria-label={`${label} 연도`} defaultValue="" className={FIELD}>
          <option value="" disabled>
            연도
          </option>
          {YEARS.map((year) => (
            <option key={year}>{year}</option>
          ))}
        </select>
        <select id={`${id}-month`} aria-label={`${label} 월`} defaultValue="" className={FIELD}>
          <option value="" disabled>
            월
          </option>
          {MONTHS.map((month) => (
            <option key={month}>{month}</option>
          ))}
        </select>
      </div>
    </fieldset>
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

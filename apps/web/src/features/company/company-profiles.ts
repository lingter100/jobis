import profiles from "@/features/company/data/company-profiles.json";

export type CompanyProfileData = {
  name: string;
  sector: string;
  summary: string;
  businesses: { name: string; description: string }[];
  roles: { name: string; description: string }[];
  careers: { label: string; url: string }[];
  sources: { label: string; url: string }[];
  checkedAt: string;
  highlights: string[];
  process: { label: string; steps: string[] } | null;
  preparation: {
    audience: string;
    focus: string;
    keywords: string[];
    experience: string;
    question: string;
  };
  values?: { summary: string; keywords: string[]; source: { label: string; url: string } };
  news?: { title: string; date: string; summary: string; url: string; question: string }[];
};

// 비슷한 이름의 다른 법인에 조사 내용을 붙이지 않도록 확인한 법인 식별자만 사용합니다.
const directory: Readonly<Record<string, CompanyProfileData>> = profiles;

export function getCompanyProfile(companyId: string): CompanyProfileData | undefined {
  return Object.hasOwn(directory, companyId) ? directory[companyId] : undefined;
}

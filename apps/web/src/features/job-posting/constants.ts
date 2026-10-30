import type { CompanyType, EmploymentType } from "@/features/job-posting/types";

export const JOB_CATEGORIES = [
  "경영·사무",
  "마케팅·광고·홍보",
  "무역·유통",
  "IT·인터넷",
  "생산·제조",
  "영업·고객상담",
  "건설",
  "금융",
  "연구개발·설계",
  "디자인",
  "미디어",
  "전문·특수직",
] as const;

export const COMPANY_TYPES: CompanyType[] = ["대기업", "공기업", "중견기업", "기타기업"];

export const EMPLOYMENT_TYPES: EmploymentType[] = ["신입", "경력", "정규직", "인턴", "계약직"];

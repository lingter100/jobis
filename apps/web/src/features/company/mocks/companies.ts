import type { CompanyApplyStat, CompanySummary } from "@/features/company/types";

/** 기업정보 화면 확인용 더미 데이터 (가상 기업). API 연동 시 제거한다. */
export const MOCK_COMPANIES: CompanySummary[] = [
  { id: "c1", name: "한빛전자" },
  { id: "c2", name: "누리금융" },
  { id: "c3", name: "잡이스테크" },
  { id: "c4", name: "다온커머스" },
  { id: "c5", name: "새봄에너지" },
  { id: "c6", name: "푸른바이오" },
  { id: "c7", name: "하늘항공" },
  { id: "c8", name: "별빛게임즈" },
];

export const MOCK_COMPANY_APPLY_STATS: CompanyApplyStat[] = [
  {
    companyId: "c1",
    companyName: "한빛전자",
    positionName: "SW개발",
    applicantCount: 680,
    topSchoolMajor: "한빛대학교, 전자공학",
    averageToeic: 814.6,
    averageGpa: 3.8,
  },
  {
    companyId: "c2",
    companyName: "누리금융",
    positionName: "일반행정",
    applicantCount: 263,
    topSchoolMajor: "누리대학교, 경영학",
    averageToeic: 816.5,
    averageGpa: 3.8,
  },
  {
    companyId: "c6",
    companyName: "푸른바이오",
    positionName: "품질관리",
    applicantCount: 205,
    topSchoolMajor: "새솔대학교, 화학공학",
    averageToeic: 821.9,
    averageGpa: 3.8,
  },
  {
    companyId: "c7",
    companyName: "하늘항공",
    positionName: "운항관리",
    applicantCount: 366,
    topSchoolMajor: "하늘대학교, 항공운항학",
    averageToeic: 904.8,
    averageGpa: 3.9,
  },
];

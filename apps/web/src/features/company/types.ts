/** 실시간 많이 지원하는 기업 (지원자 통계) */
export type CompanyApplyStat = {
  companyId: string;
  companyName: string;
  positionName: string;
  applicantCount: number;
  /** 가장 많이 지원한 학교·전공 */
  topSchoolMajor: string;
  averageToeic: number;
  averageGpa: number;
};

export type CompanySummary = {
  id: string;
  name: string;
};

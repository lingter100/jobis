export type TrainingFormat = "온라인" | "오프라인" | "온,오프라인";

export type TrainingCost = "국비지원" | "무료" | "유료";

/** 직무 교육공고 */
export type Training = {
  id: string;
  /** 교육 기관 */
  institution: string;
  /** 강조 문구 (예: 계열사 연계, 해외 연수) */
  highlight?: string;
  title: string;
  /** 교육 과정 요약 */
  summary: string;
  jobCategory: string;
  format: TrainingFormat;
  cost: TrainingCost;
  /** 채용 우대 등 혜택 */
  benefits: string[];
  hasHiringLink: boolean;
  /** 교육 기간 (YYYY-MM-DD) */
  startDate: string;
  endDate: string;
  /** 신청 마감 (ISO 8601) */
  applyEndAt: string;
};

export type TrainingBanner = {
  id: string;
  institution: string;
  title: string;
  description: string;
};

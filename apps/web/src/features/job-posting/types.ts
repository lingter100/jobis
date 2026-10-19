import type { JOB_CATEGORIES } from "@/features/job-posting/constants";

export type CompanyType = "대기업" | "공기업" | "중견기업" | "기타기업";

export type JobCategory = (typeof JOB_CATEGORIES)[number];

export type EmploymentType = "신입" | "경력" | "인턴" | "계약직";

export type CoverLetterQuestion = {
  id: string;
  question: string;
  /** 글자 수 제한 (공백 포함) */
  maxLength: number;
};

export type JobPosition = {
  id: string;
  name: string;
  category: JobCategory;
  employmentType: EmploymentType;
  questions: CoverLetterQuestion[];
};

export type JobPosting = {
  id: string;
  companyName: string;
  companyType: CompanyType;
  title: string;
  employmentTypes: EmploymentType[];
  positions: JobPosition[];
  /** 수시채용 여부 (채용달력에서 시작일에 "수"로 표시) */
  isRolling?: boolean;
  /** ISO 8601 */
  startAt: string;
  /** ISO 8601 */
  endAt: string;
  /** 이 공고로 자소서를 작성한 사용자 수 */
  writerCount: number;
  viewCount: number;
  bookmarkCount: number;
  homepageVisitCount: number;
  /** 지원 사이트 주소 */
  applyUrl: string;
  /** 공고 특징 (예: 채용 연계형, 영어성적 필요 없음) */
  tags?: string[];
};

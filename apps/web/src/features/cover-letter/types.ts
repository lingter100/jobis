export type CoverLetterItem = {
  id: string;
  question: string;
  answer: string;
  /** 글자 수 제한 (공백 포함) */
  maxLength: number;
};

/** 자소서 목록(스케쥴러)에서 자소서가 놓이는 단계 */
export type CoverLetterProgress =
  | "ai-writing"
  | "writing"
  | "submitted"
  | "not-submitted"
  | "document-pass"
  | "document-fail"
  | "first-pass"
  | "first-fail"
  | "second-pass"
  | "second-fail"
  | "final-pass"
  | "final-fail";

export type CoverLetter = {
  id: string;
  title: string;
  /** 공고를 보고 작성한 경우 연결된 공고 */
  jobPostingId?: string;
  /** 연결된 공고의 모집 직무 */
  positionId?: string;
  companyName?: string;
  positionName?: string;
  items: CoverLetterItem[];
  progress: CoverLetterProgress;
  /** ISO 8601 */
  createdAt: string;
  /** 연결된 공고의 마감일 (ISO 8601) */
  deadlineAt?: string;
};

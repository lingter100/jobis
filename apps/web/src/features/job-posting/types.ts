import type { JOB_CATEGORIES } from "@/features/job-posting/constants";

export type CompanyType = "대기업" | "공기업" | "중견기업" | "기타기업";

export type JobCategory = (typeof JOB_CATEGORIES)[number];

export type EmploymentType = "신입" | "경력" | "정규직" | "인턴" | "계약직";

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
  employmentType: EmploymentType | "";
  /** 직무의 모든 고용 형태 (예: 신입·경력 함께 모집). 필터가 직무 단위로 거를 때 쓴다 */
  employmentTypes?: EmploymentType[];
  questions: CoverLetterQuestion[];
  /** 직무별 지원 주소. 여러 직무 공고를 한 공고로 묶었을 때 직무마다 다르다. 없으면 공고의 applyUrl */
  applyUrl?: string;
  /** 기업 접수 페이지에서 마감을 직접 확인한 직무 */
  applicationClosed?: boolean;
  applicationLinkStatus?:
    | "pending"
    | "resolved"
    | "platform"
    | "located"
    | "closed"
    | "offline"
    | "review"
    | "blocked"
    | "error";
  /** 직무별 접수기간 (ISO 8601). 묶인 공고에서는 직무마다 다를 수 있다 */
  startAt?: string;
  endAt?: string;
  isRolling?: boolean;
  /** 원래 채용 사이트의 공고 영역을 보이는 그대로 찍은 이미지 주소 (AI 서버 기준 경로). 공고 한 건 조회에만 들어 있다 */
  imageUrl?: string | null;
  /** 저장된 팀 분석 결과의 표 조회 API. 활성 환경의 상세 응답에만 제공한다. */
  formatUrl?: string;
  /** 공고 원문 HTML (서버에서 허용 태그만 남겨 정화함). 공고 한 건 조회에만 들어 있다 */
  content?: string | null;
  /** ok: 본문 있음, empty: 본문을 찾지 못함, blocked: 수집 금지 사이트, error, pending: 아직 수집 전 */
  contentStatus?: "ok" | "empty" | "blocked" | "error" | "pending";
  /** 저장 원문의 상태이며 실제 채용 사이트의 최신성 확인과 다르다. */
  contentDelivery?: {
    state: "missing" | "stale" | "stored";
    refreshState: "queued" | "running" | "deferred" | "not_needed";
    fetchedAt?: string | null;
  };
};

export type JobPosting = {
  id: string;
  companyName: string;
  /** 수집 서버가 확인한 기업명 검색용 표기 */
  companySearchNames?: string[];
  /** 수집 서버에 저장된 기업 로고. 없으면 기존 정적 로고를 사용한다. */
  logoUrl?: string | null;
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

/** 화면 경로. 링크·메뉴는 문자열 대신 이 상수를 사용한다. */
export const ROUTES = {
  home: "/",
  calendar: "/calendar",
  jobs: "/jobs",
  jobDetail: (jobId: string) => `/jobs/${jobId}`,
  /** 수집 공고 상세. 정적 export라 id를 경로 대신 쿼리로 넘긴다. */
  jobView: (jobId: string) => `/jobs/view/?id=${encodeURIComponent(jobId)}`,
  interns: "/interns",
  trainings: "/trainings",
  coverLetters: "/cover-letters",
  coverLetterNew: "/cover-letters/new",
  autoApply: "/auto-apply",
  careerProfile: "/career-profile",
  roadmap: "/roadmap",
  companies: "/companies",
  recommendCompany: "/recommend-company",
  tutor: "/tutor",
  passCoaches: "/pass-coaches",
  community: "/community",
  account: "/account",
  accountCareer: "/account/career",
  faq: "/faq",
  /** 아직 화면이 없는 메뉴의 공통 연결 대상 */
  comingSoon: "/coming-soon",
} as const;

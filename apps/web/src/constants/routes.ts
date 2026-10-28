/** 화면 경로. 링크·메뉴는 문자열 대신 이 상수를 사용한다. */
export const ROUTES = {
  home: "/",
  calendar: "/calendar",
  jobs: "/jobs",
  favorites: "/favorites",
  /** 수집 공고 상세. 정적 export라 id를 경로 대신 쿼리로 넘긴다. */
  jobView: (jobId: string) => `/jobs/view/?id=${encodeURIComponent(jobId)}`,
  coverLetters: "/cover-letters",
  coverLetterNew: "/cover-letters/write",
  experiences: "/cover-letters/new",
  autoApply: "/auto-apply",
  careerProfile: "/career-profile",
  roadmap: "/roadmap",
  companies: "/companies",
  recommend: "/recommend",
  recommendCompany: "/recommend-company",
  community: "/community",
  /** 글을 쓴 뒤에는 새 글이 맨 위에 보이도록 최신순으로 연다. */
  communityLatest: "/community?sort=LATEST",
  communityWrite: "/community/write",
  /** 글 상세. 정적 export라 id를 경로 대신 쿼리로 넘긴다. */
  communityView: (postId: number) => `/community/view/?id=${postId}`,
  communityBlocks: "/community/blocks",
  /** 사용자별 작성 글. 정적 export라 id를 쿼리로 넘긴다. */
  communityMember: (memberId: number) => `/community/member/?id=${memberId}`,
  auth: "/auth",
  account: "/account",
  accountPassword: "/account/password",
  accountWithdrawal: "/account/withdrawal",
  accountVerifyEmail: "/account/verify-email",
  accountCareer: "/account/career",
  faq: "/faq",
  /** 아직 화면이 없는 메뉴의 공통 연결 대상 */
  comingSoon: "/coming-soon",
} as const;

/** 고객센터 탭 */
export type SupportTab = "notice" | "faq" | "inquiry";

/** 화면 경로. 링크·메뉴는 문자열 대신 이 상수를 사용한다. */
export const ROUTES = {
  /** PC 앱 다운로드 전용 첫 화면. 웹 브라우저로 처음 들어온 사람이 본다. */
  download: "/",
  /** 앱 홈(공고 검색·바로가기). 데스크톱 앱은 첫 화면에서 이곳으로 이동한다. */
  home: "/home",
  /** 로그인 후 첫 화면. 지원을 상태별로 묶어 보여 준다. */
  today: "/today",
  /** 오늘 할 일의 기본 화면. 기업별로 진행 중인 지원을 확인한다. */
  inProgress: "/today/in-progress",
  /** 단추 한 번으로 문항 확인부터 입력까지 잇는 화면 */
  applyRun: "/apply-run",
  /** 담은 공고부터 입력 확인까지 모든 지원의 표 */
  status: "/status",
  calendar: "/calendar",
  jobs: "/jobs",
  favorites: "/favorites",
  /** 수집 공고 상세. 정적 export라 id를 경로 대신 쿼리로 넘긴다. */
  jobView: (jobId: string) => `/jobs/view/?id=${encodeURIComponent(jobId)}`,
  coverLetters: "/cover-letters",
  coverLetterNew: "/cover-letters/write",
  experiences: "/cover-letters/new",
  autoApply: "/auto-apply",
  pcConnect: "/pc-connect",
  careerProfile: "/career-profile",
  companies: "/companies",
  recommend: "/recommend",
  community: "/community",
  /** 글을 쓴 뒤에는 새 글이 맨 위에 보이도록 최신순으로 연다. */
  communityLatest: "/community?sort=LATEST",
  communityWrite: "/community/write",
  /** 글 상세. 정적 export라 id를 경로 대신 쿼리로 넘긴다. */
  communityView: (postId: number) => `/community/view/?id=${postId}`,
  communityBlocks: "/community/blocks",
  /** 내 활동: 내 글·내 댓글·좋아요한 글 (S15P31B103-288) */
  communityActivity: "/community/activity",
  /** 사용자별 작성 글. 정적 export라 id를 쿼리로 넘긴다. */
  communityMember: (memberId: number) => `/community/member/?id=${memberId}`,
  /** 주제별 글. 정적 export라 id를 쿼리로 넘긴다. */
  communityTopic: (topicId: number) => `/community/topic/?id=${topicId}`,
  /** 주제를 미리 채운 글쓰기 */
  communityWriteWithTopic: (topicId: number) => `/community/write/?topic=${topicId}`,
  auth: "/auth",
  forgotPassword: "/auth/forgot-password",
  findEmail: "/auth/find-email",
  resetPassword: "/auth/reset-password",
  account: "/account",
  accountPassword: "/account/password",
  accountWithdrawal: "/account/withdrawal",
  accountVerifyEmail: "/account/verify-email",
  accountCareer: "/account/career",
  /** 내 문의 내역 */
  myInquiries: "/account/inquiries",
  /** 등급 비교·PLUS 이용권 테스트 결제. 결제 결과는 /membership/success/, /membership/fail/ (SC-41) */
  membership: "/membership",
  faq: "/faq",
  notices: "/notices",
  /** 고객센터. 공지사항·FAQ·1:1 문의 탭을 쿼리로 고른다. */
  support: (tab: SupportTab = "notice") => `/support/?tab=${tab}`,
  /** 고객센터 1:1 문의 탭에서 해당 문의를 펼친다 (문의 답변 알림). */
  supportInquiry: (inquiryId: number) => `/support/?tab=inquiry&inquiry=${inquiryId}`,
  /** 공지 상세. 정적 export라 id를 쿼리로 넘긴다. */
  noticeView: (noticeId: number) => `/notices/view/?id=${noticeId}`,
  /** 관리자 영역. 사용자 화면과 분리된 레이아웃·로그인을 쓴다 (ADR-0072) */
  admin: "/admin",
  adminLogin: "/admin/login",
  adminPassword: "/admin/password",
  /** 관리자 내 계정 (SC-38) */
  adminMe: "/admin/me",
  adminNotices: "/admin/notices",
  adminFaqs: "/admin/faqs",
  adminInquiries: "/admin/inquiries",
  adminUsers: "/admin/users",
  /** 회원 상세. 정적 export라 id를 쿼리로 넘긴다. */
  adminUserView: (memberId: number) => `/admin/users/view/?id=${memberId}`,
  adminAccounts: "/admin/admins",
  /** 개인정보 조회 기록 점검 (최고 관리자) */
  adminPrivacyLogs: "/admin/privacy-logs",
  /** AI 이용 현황 (SC-33) */
  adminAiUsage: "/admin/ai-usage",
  adminReports: "/admin/reports",
  /** 아직 화면이 없는 메뉴의 공통 연결 대상 */
} as const;

/** 자동 지원 화면 주소. 직무가 하나뿐이면 그 직무까지 붙이고, 여럿이면 화면에서 고르게 한다. */
export function applyRunHref(postingId: string, positions: readonly { id: string }[] = []) {
  const position =
    positions.length === 1 ? `&positionId=${encodeURIComponent(positions[0].id)}` : "";
  return `${ROUTES.applyRun}/?jobId=${encodeURIComponent(postingId)}${position}`;
}

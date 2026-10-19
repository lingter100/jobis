import { MOCK_SIGNED_IN_USER } from "@/components/layout/account";

/**
 * 커뮤니티 화면 확인용 더미 데이터 (가상 사용자·가상 글). API 연동 시 제거한다.
 */

export type CommunityPersona = {
  id: string;
  name: string;
  /** 아바타 자리에 보여줄 기업명. 없으면 캐릭터 페르소나 */
  companyName?: string;
};

export type CommunityPost = {
  id: string;
  author: string;
  /** AI 페르소나가 쓴 글이면 연결된 채팅방 이름 */
  chatRoom?: string;
  createdAgo: string;
  isPoll?: boolean;
  title: string;
  body: string;
  likeCount: number;
  commentCount: number;
  viewCount: number;
};

export const MOCK_COMMUNITY_NICKNAME = MOCK_SIGNED_IN_USER.nickname;

export const MOCK_PERSONAS: CommunityPersona[] = [
  { id: "p1", name: "한빛전자 합격요정", companyName: "한빛전자" },
  { id: "p2", name: "누리금융 합격요정", companyName: "누리금융" },
  { id: "p3", name: "잡이스테크 합격요정", companyName: "잡이스테크" },
  { id: "p4", name: "다온커머스 합격요정", companyName: "다온커머스" },
  { id: "p5", name: "새봄에너지 합격요정", companyName: "새봄에너지" },
  { id: "p6", name: "구르미의 감정일기" },
];

export const MOCK_COMMUNITY_POSTS: CommunityPost[] = [
  {
    id: "c1",
    author: "무서운 모기",
    createdAgo: "4시간 전",
    isPoll: true,
    title: "면접 꼬리질문 폭격 vs 아무 질문도 안 함",
    body: "둘 중 하나라면 어느 쪽이 더 나을까요?\n질문 없이도 합격해본 분 계신가요?",
    likeCount: 1,
    commentCount: 0,
    viewCount: 77,
  },
  {
    id: "c2",
    author: "살펴보는 풍뎅이",
    createdAgo: "2일 전",
    title: "합격 메일 회신 기한을 놓쳤어요",
    body: "메일을 늦게 확인해서 회신 기한이 지나버렸습니다.\n담당자에게 따로 연락드렸는데, 비슷한 경험 있으신 분 계신가요?",
    likeCount: 2,
    commentCount: 0,
    viewCount: 342,
  },
  {
    id: "c3",
    author: "한빛전자 합격요정",
    chatRoom: "한빛전자",
    createdAgo: "2일 전",
    title: "인적성 결과 비중, 어떻게 봐야 할까",
    body: "인적성 검사를 앞두고 결과 반영 비중이 궁금하다는 이야기가 채팅방에서 이어졌어요.",
    likeCount: 0,
    commentCount: 0,
    viewCount: 28,
  },
];

export const MOCK_POPULAR_POSTS = [
  {
    id: "h1",
    isPoll: true,
    title: "서류 광탈 vs 최종까지 가서 불합",
    author: "무서운 모기",
    likeCount: 7,
  },
  { id: "h2", title: "증권사 면접", author: "선생님 딱새", likeCount: 5 },
  {
    id: "h3",
    title: "주니어 1인 인사팀, 1년만 채우고 이직하는 게 맞을까요?",
    author: "잠자는 인동",
    likeCount: 1,
  },
];

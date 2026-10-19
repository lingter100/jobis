import { JOB_CATEGORIES } from "@/features/job-posting/constants";

/**
 * 채팅 확인용 더미 데이터 (가상 채팅방·가상 사용자). 채팅 API 연동 시 제거한다.
 */
export type ChatRoom = {
  id: string;
  name: string;
  memberCount: number;
  lastMessage?: string;
  /** 직무별 인기 기업 채팅방 분류 */
  jobCategory?: (typeof JOB_CATEGORIES)[number];
  /** 기업 채팅방이면 로고 자리에 기업명 첫 글자를 쓴다 */
  isCompany?: boolean;
};

export type ChatMessage = {
  id: string;
  nickname: string;
  text: string;
  time: string;
  isMine?: boolean;
};

export const MOCK_CHAT_ROOMS: ChatRoom[] = [
  { id: "all", name: "전체", memberCount: 6416, lastMessage: "다들 서류 결과 나왔나요?" },
  {
    id: "hanbit",
    name: "한빛전자",
    memberCount: 1575,
    lastMessage: "인적성 범위 공유해 주실 분 계신가요",
    jobCategory: "IT·인터넷",
    isCompany: true,
  },
  {
    id: "nuri",
    name: "누리금융",
    memberCount: 707,
    lastMessage: "면접 복장 자율인가요?",
    jobCategory: "금융",
    isCompany: true,
  },
  {
    id: "jobis-tech",
    name: "잡이스테크",
    memberCount: 115,
    lastMessage: "코딩테스트 언어 제한 있나요?",
    jobCategory: "IT·인터넷",
    isCompany: true,
  },
  {
    id: "daon",
    name: "다온커머스",
    memberCount: 26,
    lastMessage: "인턴 전환율 아시는 분",
    jobCategory: "경영·사무",
    isCompany: true,
  },
  { id: "rejected", name: "서류 다 떨어진 사람들", memberCount: 693, lastMessage: "힘내요 우리" },
  { id: "over30", name: "30이상 신입지원자", memberCount: 220, lastMessage: "나이 많이 보나요?" },
];

/** 내가 참여 중인 채팅방 */
export const MOCK_MY_CHAT_ROOM_IDS = ["hanbit"];

/** 최근 대화가 활발한 채팅방 */
export const MOCK_LIVELY_ROOM_IDS = ["all", "hanbit", "nuri", "rejected"];

/** 인사담당자에게 물어보세요 (가상 기업 인사담당자 답변) */
export const MOCK_HR_ANSWERS = [
  {
    roomId: "nuri",
    answer: "어학 성적은 공고 마감일 기준 2년 이내 성적만 인정하고 있습니다. 많은 지원 바랍니다.",
    manager: "누리금융 인사담당자",
  },
  {
    roomId: "hanbit",
    answer: "직무 적합도를 가장 중요하게 봅니다. 경험을 구체적으로 적어 주시면 좋습니다.",
    manager: "한빛전자 인사담당자",
  },
];

export const MOCK_CHAT_MESSAGES: ChatMessage[] = [
  {
    id: "m1",
    nickname: "어여쁜 새끼사슴",
    text: "인적성 범위 공유해 주실 분 계신가요",
    time: "오후 2:10",
  },
  {
    id: "m2",
    nickname: "바스락이는 맑음초",
    text: "작년이랑 비슷하다고 들었어요",
    time: "오후 2:12",
  },
  {
    id: "m3",
    nickname: "수줍은 도토리",
    text: "언어·수리·추리 세 파트였던 걸로 기억해요",
    time: "오후 2:15",
  },
];

export function findChatRoom(roomId: string) {
  return MOCK_CHAT_ROOMS.find((room) => room.id === roomId);
}

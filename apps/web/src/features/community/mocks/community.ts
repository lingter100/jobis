/**
 * 커뮤니티 화면 확인용 더미 데이터. 글 목록은 API로 연동했고 페르소나는 기능 구현 전까지 유지한다.
 */

export type CommunityPersona = {
  id: string;
  name: string;
  /** 아바타 자리에 보여줄 기업명. 없으면 캐릭터 페르소나 */
  companyName?: string;
};

export const MOCK_PERSONAS: CommunityPersona[] = [
  { id: "p1", name: "한빛전자 합격요정", companyName: "한빛전자" },
  { id: "p2", name: "누리금융 합격요정", companyName: "누리금융" },
  { id: "p3", name: "잡이스테크 합격요정", companyName: "잡이스테크" },
  { id: "p4", name: "다온커머스 합격요정", companyName: "다온커머스" },
  { id: "p5", name: "새봄에너지 합격요정", companyName: "새봄에너지" },
  { id: "p6", name: "구르미의 감정일기" },
];

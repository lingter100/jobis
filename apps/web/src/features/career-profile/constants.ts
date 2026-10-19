/** 경력기술서 항목. divider: 이 항목 앞에 구분선을 둔다. */
export const CAREER_PROFILE_SECTIONS = [
  { id: "intro", title: "자기소개", placeholder: "자기소개를 입력해 주세요" },
  { id: "personal", title: "인적사항", placeholder: "인적사항을 입력해 주세요" },
  {
    id: "career",
    title: "경력사항",
    placeholder: "전문분야, 기술을 선택해 주세요",
    divider: true,
  },
  { id: "careerItems", title: "", placeholder: "경력을 입력해 주세요" },
  { id: "education", title: "학력", placeholder: "학력을 입력해 주세요", divider: true },
  {
    id: "certificates",
    title: "외국어/자격증\n/기타",
    placeholder: "시험, 자격증을 입력해 주세요",
  },
  { id: "portfolio", title: "포트폴리오\n/자료", placeholder: "자료를 추가해 주세요" },
] as const;

/** 상단 기능 소개 카드 */
export const CAREER_PROFILE_STEPS = [
  { id: "import", title: "전체 경력\n한 번에 불러오기" },
  { id: "ai", title: "AI가 강점을 분석하여\n자기소개와 경력 설명 자동 생성" },
  { id: "offer", title: "기업과 헤드헌터에게\n입사 제안까지" },
] as const;

import type { CoverLetter } from "@/features/cover-letter/types";

/** 자소서 목록 확인용 더미 데이터. API 연동 시 제거한다. */
export const MOCK_COVER_LETTERS: CoverLetter[] = [
  {
    id: "cl-1",
    title: "한빛전자 SW개발",
    jobPostingId: "1001",
    positionId: "1001-1",
    companyName: "한빛전자",
    positionName: "SW개발",
    items: [
      {
        id: "q1",
        question: "한빛전자를 지원한 이유와 입사 후 회사에서 이루고 싶은 꿈을 기술하십시오.",
        answer: "",
        maxLength: 700,
      },
    ],
    progress: "writing",
    createdAt: "2026-10-18T09:30:00Z",
    deadlineAt: "2026-10-26T14:59:00Z",
  },
  {
    id: "cl-2",
    title: "누리금융 일반행정",
    jobPostingId: "1002",
    positionId: "1002-1",
    companyName: "누리금융",
    positionName: "일반행정",
    items: [
      {
        id: "q1",
        question: "누리금융에 지원한 동기와 입사 후 포부를 기술하십시오.",
        answer: "",
        maxLength: 800,
      },
    ],
    progress: "submitted",
    createdAt: "2026-10-16T12:00:00Z",
    deadlineAt: "2026-10-21T08:00:00Z",
  },
  {
    id: "cl-3",
    title: "잡이스테크 백엔드 개발",
    jobPostingId: "1003",
    positionId: "1003-1",
    companyName: "잡이스테크",
    positionName: "백엔드 개발",
    items: [
      {
        id: "q1",
        question: "가장 자신 있는 프로젝트 경험과 본인의 기여를 구체적으로 기술하십시오.",
        answer: "",
        maxLength: 1000,
      },
    ],
    progress: "document-pass",
    createdAt: "2026-10-05T03:00:00Z",
    deadlineAt: "2026-11-02T14:59:00Z",
  },
];

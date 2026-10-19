import type { JobPosting } from "@/features/job-posting/types";

/**
 * 화면 확인용 더미 데이터 (가상 기업). API 연동 시 제거한다.
 */
export const MOCK_JOB_POSTINGS: JobPosting[] = [
  {
    id: "1001",
    companyName: "한빛전자",
    companyType: "대기업",
    title: "2026년 하반기 신입사원 공개채용",
    employmentTypes: ["신입"],
    positions: [
      {
        id: "1001-1",
        name: "SW개발",
        category: "IT·인터넷",
        employmentType: "신입",
        questions: [
          {
            id: "q1",
            question: "한빛전자를 지원한 이유와 입사 후 회사에서 이루고 싶은 꿈을 기술하십시오.",
            maxLength: 700,
          },
          {
            id: "q2",
            question:
              "본인의 성장과정을 간략히 기술하되 현재의 자신에게 가장 큰 영향을 끼친 사건, 인물 등을 포함하여 기술하시기 바랍니다.",
            maxLength: 1500,
          },
          {
            id: "q3",
            question: "지원한 직무 관련 본인이 갖고 있는 전문지식과 경험을 기술하십시오.",
            maxLength: 1000,
          },
        ],
      },
      {
        id: "1001-2",
        name: "회로설계",
        category: "연구개발·설계",
        employmentType: "신입",
        questions: [
          {
            id: "q1",
            question: "한빛전자를 지원한 이유와 입사 후 회사에서 이루고 싶은 꿈을 기술하십시오.",
            maxLength: 700,
          },
        ],
      },
    ],
    startAt: "2026-10-12T00:00:00Z",
    endAt: "2026-10-26T14:59:00Z",
    writerCount: 1024,
    viewCount: 15320,
    bookmarkCount: 2310,
    homepageVisitCount: 412,
    applyUrl: "https://example.com/apply/1001",
  },
  {
    id: "1002",
    companyName: "누리금융",
    companyType: "공기업",
    title: "2026년 제2차 신입직원 채용",
    employmentTypes: ["신입", "인턴"],
    positions: [
      {
        id: "1002-1",
        name: "일반행정",
        category: "경영·사무",
        employmentType: "신입",
        questions: [
          {
            id: "q1",
            question: "누리금융에 지원한 동기와 입사 후 포부를 기술하십시오.",
            maxLength: 800,
          },
          {
            id: "q2",
            question: "공동의 목표를 위해 다른 사람과 협력했던 경험을 기술하십시오.",
            maxLength: 800,
          },
        ],
      },
    ],
    startAt: "2026-10-15T00:00:00Z",
    endAt: "2026-10-21T08:00:00Z",
    writerCount: 545,
    viewCount: 8120,
    bookmarkCount: 932,
    homepageVisitCount: 128,
    applyUrl: "https://example.com/apply/1002",
  },
  {
    id: "1003",
    companyName: "잡이스테크",
    companyType: "중견기업",
    title: "백엔드·프론트엔드 개발자 경력 수시채용",
    employmentTypes: ["경력"],
    isRolling: true,
    positions: [
      {
        id: "1003-1",
        name: "백엔드 개발",
        category: "IT·인터넷",
        employmentType: "경력",
        questions: [
          {
            id: "q1",
            question: "가장 자신 있는 프로젝트 경험과 본인의 기여를 구체적으로 기술하십시오.",
            maxLength: 1000,
          },
        ],
      },
    ],
    startAt: "2026-10-01T00:00:00Z",
    endAt: "2026-11-02T14:59:00Z",
    writerCount: 88,
    viewCount: 2410,
    bookmarkCount: 301,
    homepageVisitCount: 57,
    applyUrl: "https://example.com/apply/1003",
  },
];

export function findMockJobPosting(jobId: string) {
  return MOCK_JOB_POSTINGS.find((posting) => posting.id === jobId);
}

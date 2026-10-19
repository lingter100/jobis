import type { Training, TrainingBanner } from "@/features/training/types";

/** 직무 교육공고 화면 확인용 더미 데이터 (가상 기관). API 연동 시 제거한다. */
export const MOCK_TRAININGS: Training[] = [
  {
    id: "t1",
    institution: "한빛전자",
    highlight: "계열사 연계, 해외 연수",
    title: "한빛 AI 서비스 개발자 아카데미 3기 모집",
    summary: "생성형 AI 서비스 기획·개발 실무 교육",
    jobCategory: "IT·인터넷",
    format: "오프라인",
    cost: "국비지원",
    benefits: ["채용 우대", "취업 지원"],
    hasHiringLink: true,
    startDate: "2026-11-02",
    endDate: "2027-01-20",
    applyEndAt: "2026-10-20T14:59:00Z",
  },
  {
    id: "t2",
    institution: "누리금융",
    title: "디지털 금융 데이터 분석 과정",
    summary: "금융 데이터 분석가 양성",
    jobCategory: "금융",
    format: "온,오프라인",
    cost: "무료",
    benefits: ["수료증 발급"],
    hasHiringLink: false,
    startDate: "2026-11-16",
    endDate: "2027-05-14",
    applyEndAt: "2026-10-25T14:59:00Z",
  },
];

export const MOCK_TRAINING_BANNERS: TrainingBanner[] = [
  {
    id: "b1",
    institution: "한빛전자",
    title: "한빛 AI 서비스 개발자 아카데미\n현직 엔지니어의 실무 교육",
    description: "교육비 0원 · 훈련수당 지급\n비전공자 도전 · 인턴십 및 취업 연계 지원",
  },
  {
    id: "b2",
    institution: "누리금융",
    title: "디지털 금융 데이터 분석 과정\n금융 현업 데이터로 배우는 분석",
    description: "온·오프라인 병행 · 수료 시 수료증 발급",
  },
];

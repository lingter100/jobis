import type { CoverLetterProgress } from "@/features/cover-letter/types";

export type ProgressGroup = {
  progress: CoverLetterProgress;
  label: string;
};

export type ProgressColumn = {
  title: string;
  groups: ProgressGroup[];
};

/**
 * 스케쥴러 보기의 칸 구성 (참고 사이트와 같은 순서).
 * 한 상자에 여러 칸이 들어가며, 왼쪽 상자의 칸은 위아래로 쌓는다.
 */
export const PROGRESS_BOARD: { id: string; stacked?: boolean; columns: ProgressColumn[] }[] = [
  {
    id: "writing",
    stacked: true,
    columns: [
      { title: "AI 자소서", groups: [{ progress: "ai-writing", label: "작성 중" }] },
      {
        title: "자기소개서 작성 지원",
        groups: [
          { progress: "writing", label: "작성 중" },
          { progress: "submitted", label: "제출 완료" },
          { progress: "not-submitted", label: "미제출" },
        ],
      },
    ],
  },
  {
    id: "screening",
    columns: [
      {
        title: "서류전형",
        groups: [
          { progress: "document-pass", label: "합격" },
          { progress: "document-fail", label: "불합격" },
        ],
      },
      {
        title: "1차 전형",
        groups: [
          { progress: "first-pass", label: "합격" },
          { progress: "first-fail", label: "불합격" },
        ],
      },
      {
        title: "2차 전형",
        groups: [
          { progress: "second-pass", label: "합격" },
          { progress: "second-fail", label: "불합격" },
        ],
      },
    ],
  },
  {
    id: "final",
    columns: [
      {
        title: "3차 전형(최종)",
        groups: [
          { progress: "final-pass", label: "합격" },
          { progress: "final-fail", label: "불합격" },
        ],
      },
    ],
  },
];

export const LIST_VIEW_MODES = ["스케쥴러 보기", "그리드 보기", "리스트 보기"] as const;

export const SORT_OPTIONS = ["공고 마감일순", "생성일순", "제목순"] as const;

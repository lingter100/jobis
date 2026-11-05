export type MaterialCategory =
  | "CERTIFICATE"
  | "LANGUAGE_TEST"
  | "PHOTO"
  | "AWARD"
  | "PORTFOLIO"
  | "RESUME"
  | "CAREER_STATEMENT"
  | "EMPLOYMENT_PROOF"
  | "COVER_LETTER"
  | "TRANSCRIPT"
  | "GRADUATION"
  | "MILITARY"
  | "EDUCATION"
  | "OTHER";

export type MaterialInput = {
  id: string;
  category: MaterialCategory;
  title: string;
  issuer: string | null;
  occurredOn: string | null;
  expiresOn: string | null;
  credentialNumber: string | null;
  description: string | null;
  linkUrl: string | null;
  isPrimary: boolean;
  revision: number;
};

export type MaterialFile = {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  version: number;
  createdAt: string;
};

export type CareerMaterial = MaterialInput & {
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  purgeAfter: string | null;
  currentFile: MaterialFile;
  versionCount: number;
};

export const MATERIAL_CATEGORIES: { value: MaterialCategory; label: string; help: string }[] = [
  { value: "CERTIFICATE", label: "자격증", help: "취득한 자격과 증빙을 함께 보관해요" },
  { value: "LANGUAGE_TEST", label: "어학 성적표", help: "어학 시험 성적 증빙을 학교 성적증명서·자격증과 구분해 보관해요" },
  { value: "PHOTO", label: "증명사진", help: "지원서에 사용할 사진을 준비해요" },
  { value: "AWARD", label: "상장·수상", help: "수상 내역과 상장을 기록해요" },
  { value: "PORTFOLIO", label: "포트폴리오", help: "프로젝트를 보여주는 자료를 모아요" },
  { value: "RESUME", label: "이력서", help: "지원서에 첨부할 이력서 원본을 보관해요" },
  { value: "COVER_LETTER", label: "자기소개서 파일", help: "첨부용 자기소개서 원본을 보관해요" },
  {
    value: "CAREER_STATEMENT",
    label: "경력기술서",
    help: "업무 경력을 정리한 문서를 따로 보관해요",
  },
  { value: "TRANSCRIPT", label: "성적증명서", help: "학교 성적 증빙을 보관해요" },
  { value: "EMPLOYMENT_PROOF", label: "경력·재직증명서", help: "근무기관이 발급한 증빙을 경력기술서와 구분해 보관해요" },
  { value: "GRADUATION", label: "졸업·학위증명서", help: "졸업과 학위 증빙을 보관해요" },
  { value: "MILITARY", label: "병역증명서", help: "병역 사항 증빙을 보관해요" },
  { value: "EDUCATION", label: "교육증명서", help: "교육 이수·수료 증빙을 보관해요" },
  { value: "OTHER", label: "기타", help: "그 밖의 지원 증빙을 보관해요" },
];

export function materialDateLabel(category: MaterialCategory) {
  if (category === "CERTIFICATE") return "취득일";
  if (category === "AWARD") return "수상일";
  return "발급일";
}

export function categoryLabel(category: MaterialCategory) {
  return MATERIAL_CATEGORIES.find((item) => item.value === category)?.label ?? category;
}

export function fileSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}

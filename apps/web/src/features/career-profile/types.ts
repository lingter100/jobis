export type MaterialCategory = "CERTIFICATE" | "PHOTO" | "AWARD" | "PORTFOLIO";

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
  { value: "PHOTO", label: "증명사진", help: "지원서에 사용할 사진을 준비해요" },
  { value: "AWARD", label: "상장·수상", help: "수상 내역과 상장을 기록해요" },
  { value: "PORTFOLIO", label: "포트폴리오", help: "프로젝트를 보여주는 자료를 모아요" },
];

export function categoryLabel(category: MaterialCategory) {
  return MATERIAL_CATEGORIES.find((item) => item.value === category)?.label ?? category;
}

export function fileSize(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}

import type { MaterialCategory, MaterialInput } from "./types";

export const MAX_MATERIAL_FILE_BYTES = 10 * 1024 * 1024;

/** 화면의 입력 초안은 유지하고 현재 자료 종류에서 편집할 수 있는 값만 제출한다. */
export function normalizeMaterialInput(input: MaterialInput): MaterialInput {
  const hasIssuer = input.category === "CERTIFICATE" || input.category === "AWARD";
  return {
    ...input,
    title: input.title.trim(),
    issuer: hasIssuer ? input.issuer : null,
    occurredOn: hasIssuer ? input.occurredOn : null,
    expiresOn: input.category === "CERTIFICATE" ? input.expiresOn : null,
    credentialNumber: input.category === "CERTIFICATE" ? input.credentialNumber : null,
    linkUrl: input.category === "PORTFOLIO" ? input.linkUrl : null,
    isPrimary: input.category === "PHOTO" && input.isPrimary,
  };
}

export function materialFileError(
  file: Pick<File, "size" | "name" | "type"> | null,
  category: MaterialCategory,
) {
  if (!file) return "첨부할 파일을 선택해 주세요.";
  if (file.size === 0) return "내용이 없는 파일은 등록할 수 없습니다.";
  if (file.size > MAX_MATERIAL_FILE_BYTES) return "파일은 10 MB 이하로 첨부해 주세요.";
  const extension = file.name.split(".").pop()?.toLowerCase();
  const allowed = category === "PHOTO" ? ["jpg", "jpeg", "png"] : ["pdf", "jpg", "jpeg", "png"];
  if (!extension || !allowed.includes(extension)) {
    return category === "PHOTO"
      ? "증명사진은 JPG 또는 PNG 파일을 선택해 주세요."
      : "PDF, JPG, PNG 파일을 선택해 주세요.";
  }
  return null;
}

export function safeMaterialLink(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export function materialInputError(input: MaterialInput) {
  if (!input.title.trim() || input.title.trim().length > 200)
    return "자료 제목을 1~200자로 입력해 주세요.";
  if ((input.issuer?.length ?? 0) > 200 || (input.credentialNumber?.length ?? 0) > 200)
    return "발급기관과 자격번호는 각각 200자 이하로 입력해 주세요.";
  if ((input.description?.length ?? 0) > 5000) return "설명은 5,000자 이하로 입력해 주세요.";
  if (input.linkUrl && (input.linkUrl.length > 2000 || !safeMaterialLink(input.linkUrl)))
    return "링크는 올바른 http 또는 https 주소로 입력해 주세요.";
  if (input.occurredOn && input.expiresOn && input.expiresOn < input.occurredOn)
    return "만료일은 취득일 이후로 입력해 주세요.";
  return null;
}

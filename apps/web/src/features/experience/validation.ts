import type { ExperienceInput } from "./api";

/** 서버 계약과 같은 제한으로 전송 전에 수정할 항목을 알려준다. */
export function experienceValidationError(input: ExperienceInput): string {
  if (!input.title.trim() || !input.content.trim())
    return "경험 제목과 내용을 입력해 주세요. 공백만으로는 저장할 수 없습니다.";
  if (input.title.length > 300 || input.content.length > 50000)
    return "제목은 300자, 경험 내용은 50,000자까지 입력할 수 있습니다.";
  if (input.startYm && input.endYm && input.endYm < input.startYm)
    return "종료일은 시작일보다 빠를 수 없습니다.";
  if ([input.role, input.action, input.result].some((value) => value.length > 10000))
    return "역할·행동·결과는 각각 10,000자까지 입력할 수 있습니다.";
  if (input.skills.length > 30) return "사용 기술은 최대 30개까지 입력할 수 있습니다.";
  if (input.skills.some((skill) => skill.length > 100))
    return "각 사용 기술은 100자 이내로 입력해 주세요.";
  return "";
}

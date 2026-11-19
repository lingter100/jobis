// 그린하우스(당근) 지원서의 정답 표시.
import { choice, clean, item } from "./common.mjs";

const PERSONAL_ITEMS = { 이름: "fullName", 전화번호: "phone", 이메일: "email" };

export function greenhouseTruth(fields, person) {
  const truth = {};
  const personal = person.of("PERSONAL")[0];
  for (const field of fields) {
    const label = clean(field.label);
    const set = (value) => {
      if (value) truth[field.n] = value;
    };
    if (PERSONAL_ITEMS[label]) set(item(personal, PERSONAL_ITEMS[label]));
    else if (label === "보훈 대상") set(choice(personal, "veteranStatus", field.options));
    else if (label === "장애 사항")
      set(
        choice(
          personal,
          "disabilityStatus",
          field.options,
          (value, option) => value === "비대상" && option === "해당 없음",
        ),
      );
  }
  return truth;
}

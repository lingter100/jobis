// 화면에서 읽은 요소를 "논리 칸"으로 바꾼다. 문제 만들기, 넣기, 채점이 모두 이 파일의 같은 함수를 쓴다.
// 논리 칸: 사람이 하나의 질문으로 보는 단위. 같은 묶음의 라디오 여러 개는 "하나 고르기" 칸 하나다.

/** 공백을 한 칸으로 줄인다. */
export const norm = (value) =>
  String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();

/** 비교용 글자. 필수 표시(*)를 빼고 공백을 정리한다. */
export const clean = (value) => norm(String(value ?? "").replace(/\*/g, ""));

/** 값을 넣을 수 있는 요소인가. */
export function isField(element) {
  if (element.type === "file") return true;
  if (["input", "textarea", "select"].includes(element.tag)) return true;
  return ["combobox", "textbox", "checkbox", "radio", "switch"].includes(element.role);
}

/** 묶음을 하나 더 만드는 단추인가. 파일·사진 추가는 아니다. */
export function isAddButton(element) {
  if (!["button", "a"].includes(element.tag)) return false;
  const name = norm(element.name);
  return /추가/.test(name) && !/파일|첨부|사진|이미지/.test(name);
}

/**
 * 동의·약관 칸인가. 동의는 지원자 본인이 직접 해야 하므로 모델에게 묻지도, 코드가 누르지도 않는다.
 * 이 판단은 모델에 맡기지 않고 코드가 막는다.
 */
export function isConsentField(field) {
  const text = `${field.context} ${field.label} ${field.options.join(" ")}`;
  if (/동의|약관|agree|consent/i.test(text)) return true;
  // 체크·고르기 칸은 동의라는 말 없이도 허락을 받는 경우가 있다(Lever의 "Yes, … can contact me about future job opportunities").
  // 글자 칸에는 이 넓은 기준을 쓰지 않는다. "개인정보" 같은 구역 이름 아래의 이름·연락처 칸까지 막게 된다.
  const isToggle = ["checkbox", "radio"].includes(field.kind);
  return isToggle && /수신|허락|개인정보|privacy|policy|terms|acknowledge|certify|contact me|opt[- ]?in|subscribe|newsletter|marketing/i.test(text);
}

/**
 * 이름을 읽지 못한 체크 칸인가. 무엇에 체크하는지 모르는 칸은 동의 칸일 수도 있다.
 */
export function isUnnamedToggle(field) {
  return field.kind === "checkbox" && !clean(field.label);
}

/** 모델에게 묻지도, 코드가 건드리지도 않는 칸. */
export const isOffLimits = (field) => isConsentField(field) || isUnnamedToggle(field);

const isRadio = (element) => element.role === "radio" || element.type === "radio";
const isCheckbox = (element) => element.role === "checkbox" || element.type === "checkbox";
/** 글자를 쳐서 검색한 뒤 목록에서 고르는 칸. */
const isSearchInput = (element) => element.role === "combobox" && element.tag === "input";

export function kindOf(element) {
  if (isRadio(element)) return "radio";
  if (element.type === "file") return "file";
  if (isCheckbox(element)) return "checkbox";
  if (isSearchInput(element)) return "search";
  if (element.role === "combobox" || element.tag === "select") return "select";
  if (element.tag === "textarea") return "textarea";
  return "text";
}

/** 같은 라디오 묶음으로 볼 세로 거리(px). 같은 이름의 묶음이 멀리 떨어져 다시 나오면 다른 칸이다. */
const RADIO_GROUP_MAX_GAP = 400;

/**
 * @param {Array<{element: object, y: number, target?: object}>} entries 화면 순서대로 읽은 요소.
 *   element는 화면 읽기 코드가 준 요소, y는 문서 기준 세로 위치, target은 조작 손잡이(넣을 때만 필요).
 * @returns 논리 칸 목록. n이 칸 번호다.
 */
export function toLogicalFields(entries) {
  const fields = [];
  for (const { element, y, target, box = null } of entries) {
    if (!isField(element)) continue;
    // 그린하우스는 화면에 안 보이는 원본 select를 맞춤 선택 칸 옆에 둔다. 이름이 "select"뿐이다.
    if (element.tag === "select" && norm(element.name) === "select") continue;

    const context = norm(element.context);
    const label = norm(element.name);
    const last = fields.at(-1);
    const joinsLastRadioGroup =
      isRadio(element) &&
      last?.kind === "radio" &&
      last.context === context &&
      Math.abs(y - last.lastY) < RADIO_GROUP_MAX_GAP;

    if (joinsLastRadioGroup) {
      last.options.push(label);
      last.members.push({ label, target });
      last.lastY = y;
      continue;
    }

    const radio = isRadio(element);
    fields.push({
      n: fields.length,
      context,
      label: radio ? "" : label,
      kind: kindOf(element),
      required: !!element.required,
      options: radio ? [label] : optionLabels(element),
      y,
      lastY: y,
      box,
      element,
      target,
      members: radio ? [{ label, target }] : [],
    });
  }
  return fields;
}

function optionLabels(element) {
  return (element.options ?? [])
    .map((option) => norm(typeof option === "string" ? option : (option.label ?? option.text)))
    .filter(Boolean);
}

/**
 * 칸을 번호 대신 "묶음|이름|종류#몇 번째"로 부른다.
 * 값을 넣으면 칸이 새로 생겨 번호가 밀리는 지원서가 있어서, 넣는 도중에는 이 이름으로 칸을 다시 찾는다.
 */
export function fieldKeys(fields) {
  const seen = {};
  return fields.map((field) => {
    const name = clean(field.label) || field.options.join("/");
    const base = `${clean(field.context)}|${name}|${field.kind}`;
    seen[base] = (seen[base] ?? 0) + 1;
    return `${base}#${seen[base]}`;
  });
}

/** 모델과 자료 파일에 넘길 때는 조작 손잡이를 뺀다. */
export function plainField(field) {
  const { n, context, label, kind, required, options, y, box } = field;
  return { n, context, label, kind, required, options, y, box };
}

/** 묶음 이름의 첫 낱말. "대학교 전공"과 "대학교 평점"은 같은 구역 "대학교"다. */
export const sectionOf = (context) => clean(context).split(" ")[0];

/**
 * 같은 칸이 화면에 몇 번 되풀이되는지로 묶음 번호를 센다.
 * @returns 칸마다 { block: 이 칸이 몇 번째 묶음인지, blocks: 같은 칸이 모두 몇 번 나오는지 }
 */
export function blockIndexes(fields) {
  const keys = fieldKeys(fields);
  const total = {};
  for (const key of keys) {
    const base = key.slice(0, key.lastIndexOf("#"));
    total[base] = (total[base] ?? 0) + 1;
  }
  return keys.map((key) => {
    const at = key.lastIndexOf("#");
    return { block: Number(key.slice(at + 1)), blocks: total[key.slice(0, at)] };
  });
}

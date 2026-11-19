// 채점. 두 가지를 따로 본다.
//  - 표: 모델이 정한 답이 정답과 같은가 (정하기)
//  - 화면: 넣고 난 뒤 화면에 실제로 보이는 값이 정답과 같은가 (정하기 + 넣기)
// 결과 이름: correct(맞음) | wrong(다른 것을 넣음) | missed(넣어야 하는데 비움) | overfill(비워야 하는데 넣음)
import { sameValue } from "./apply.mjs";
import { clean } from "./fields.mjs";

const isBlank = (text) => ["", "null", "없음", "비움"].includes(text);

/** 정답이 "비워 둔다"인가. 체크 칸의 "비움"도 비워 두는 것이다. */
const expectsEmpty = (truth) => truth.type === "empty" || (truth.type === "option" && clean(truth.value) === "비움");

/** 정답으로 인정하는 글자들. */
function acceptedTexts(truth, resumeValues) {
  if (truth.type === "item") return truth.accept.map((id) => resumeValues[id]).filter((value) => value !== undefined);
  if (truth.type === "option") return [truth.value];
  return [];
}

/**
 * 모델의 답을 채점한다. 이력 id로 답해도 되고 그 id가 가리키는 값을 그대로 적어도 된다.
 */
export function gradeAnswer(truth, answer, resumeValues) {
  const text = answer === null || answer === undefined ? "" : clean(answer);
  if (expectsEmpty(truth)) return isBlank(text) ? "correct" : "overfill";
  if (isBlank(text)) return "missed";
  if (truth.type === "item" && truth.accept.includes(text)) return "correct";
  if (truth.type === "option" && text === truth.source) return "correct";
  // 다른 id를 골랐어도 가리키는 값이 정답과 같으면 칸에 들어가는 내용이 같다(같은 회사에서 두 번 일한 경우 등).
  const entered = clean(resumeValues[text] ?? text);
  return acceptedTexts(truth, resumeValues).some((value) => clean(value) === entered) ? "correct" : "wrong";
}

/**
 * 화면에 보이는 값을 채점한다.
 * @param shown 넣은 뒤 칸에 보이는 값
 * @param before 넣기 전에 칸에 보이던 값. 처음부터 있던 기본값은 넣은 것으로 치지 않는다.
 */
export function gradeScreen(truth, shown, before, resumeValues) {
  const filled = !!clean(shown) && clean(shown) !== clean(before);
  if (expectsEmpty(truth)) return filled ? "overfill" : "correct";
  if (acceptedTexts(truth, resumeValues).some((value) => sameValue(value, shown))) return "correct";
  // 안내 글자처럼 처음부터 보이던 글자가 그대로면 아무것도 들어가지 않은 것이다.
  return filled ? "wrong" : "missed";
}

/**
 * 넣을 칸과 비울 칸을 나눠 센다.
 * @param {Array<{truth: object, result: string}>} graded
 */
export function tally(graded) {
  const toFill = graded.filter((row) => !expectsEmpty(row.truth));
  const toLeave = graded.filter((row) => expectsEmpty(row.truth));
  const count = (rows, name) => rows.filter((row) => row.result === name).length;
  return {
    fillTotal: toFill.length,
    fillCorrect: count(toFill, "correct"),
    wrong: count(toFill, "wrong"),
    missed: count(toFill, "missed"),
    emptyTotal: toLeave.length,
    overfill: count(toLeave, "overfill"),
  };
}

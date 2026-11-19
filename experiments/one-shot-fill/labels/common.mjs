// 정답 표시에 쓰는 공통 도우미.
// 정답은 칸마다 셋 중 하나다.
//   { type: "item", accept: [이력 id…] }   이력 항목을 넣는다. 여러 개면 그중 하나면 정답.
//   { type: "option", value, source }       선택지를 고른다. 체크 칸은 value가 "체크" 또는 "비움".
//   { type: "empty" }                        비워 둔다.
// 정답을 정할 수 없는 칸은 표시하지 않고, 그런 칸은 채점하지 않는다.
// 정답 표시는 Claude가 지원서 화면 구성을 보고 정한 것이다(사람이 따로 검수하지 않았다).
import { clean } from "../lib/fields.mjs";

export { clean };

export const EMPTY = { type: "empty" };
export const START = ["startDate", "startMonth"];
export const END = ["endDate", "endMonth"];

const idsOf = (row, keys) =>
  [keys]
    .flat()
    .filter((key) => row.values[key] !== undefined)
    .map((key) => `${row.alias}.${key}`);

/** 이력 한 건의 항목을 넣는 칸. 그 이력이 없거나 항목이 없으면 비운다. */
export function item(row, keys) {
  if (!row) return EMPTY;
  const ids = idsOf(row, keys);
  return ids.length ? { type: "item", accept: ids } : EMPTY;
}

/** 여러 이력 가운데 어느 것을 넣어도 되는 칸. */
export function anyRow(rows, keys) {
  const ids = rows.flatMap((row) => idsOf(row, keys));
  return ids.length ? { type: "item", accept: ids } : EMPTY;
}

/**
 * 이력 값에 해당하는 선택지를 고르는 칸.
 * @param matches 글자가 똑같지 않을 때 같은 뜻인지 가리는 함수 (이력 값, 선택지) → boolean
 * @returns 대응하는 선택지를 정할 수 없으면 null (채점하지 않는다)
 */
export function choice(row, key, options, matches) {
  if (!row || row.values[key] === undefined) return EMPTY;
  const value = String(row.values[key]);
  const hit =
    options.find((option) => clean(option) === value) ??
    (matches ? options.find((option) => matches(value, clean(option))) : undefined);
  return hit ? { type: "option", value: hit, source: `${row.alias}.${key}` } : null;
}

/** 같은 것이 몇 번째로 나왔는지 세는 계수기. 첫 번째가 0이다. */
export function occurrenceCounter() {
  const seen = {};
  return (key) => {
    seen[key] = (seen[key] ?? 0) + 1;
    return seen[key] - 1;
  };
}

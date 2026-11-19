// 지원자 자료를 모델과 정답 표시가 함께 쓰는 모양으로 바꾼다.
// 이력 항목마다 id를 붙인다. 예: 두 번째 학력의 학교 이름은 "EDU2.school".

/**
 * @param {{id: string, rows: Array<{kind: string, tag?: string, title: string, values: object}>}} applicant
 */
export function readResume(applicant) {
  const count = {};
  const items = [];
  const rows = [];
  for (const row of applicant.rows) {
    count[row.kind] = (count[row.kind] ?? 0) + 1;
    const alias = row.kind.slice(0, 3) + count[row.kind];
    rows.push({ ...row, alias });
    for (const [key, raw] of Object.entries(row.values)) {
      const value = String(raw);
      items.push({
        id: `${alias}.${key}`,
        value,
        line: `${alias}.${key} | ${row.kind} · ${row.title} · ${key} | ${value.slice(0, 120)}`,
      });
    }
  }
  return {
    items,
    rows,
    values: Object.fromEntries(items.map((item) => [item.id, item.value])),
    /** 종류(와 꼬리표)가 맞는 이력 행을 적힌 순서대로 돌려준다. */
    of: (kind, tags) => rows.filter((row) => row.kind === kind && (!tags || tags.includes(row.tag))),
    /** 모델에 보여 줄 이력 요약: 이력마다 종류, 제목, 들어 있는 항목 이름. */
    outline: () =>
      rows.map(
        (row) =>
          `${row.alias} | ${row.kind}${row.tag ? `(${row.tag})` : ""} | ${row.title} | 항목: ${Object.keys(row.values).join(", ")}`,
      ),
  };
}

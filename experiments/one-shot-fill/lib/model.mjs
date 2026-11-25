// 모델에게 묻는 두 가지: (1) 구역마다 묶음이 몇 개 필요한가, (2) 칸마다 무엇을 넣을까.
// 답의 모양은 JSON 스키마로 묶는다. 고르는 칸은 화면에 있는 선택지 중에서만, 글자 칸은 이력 항목 id 중에서만 답할 수 있다.
// 그래서 모델이 없는 선택지나 없는 값을 지어낼 수 없다.
import { blockIndexes, clean, sectionOf } from "./fields.mjs";

const endpoint = () => {
  const value = process.env.MODEL_ENDPOINT;
  if (!value) throw new Error("MODEL_ENDPOINT 환경 변수가 필요합니다 (예: http://<서버>/v1)");
  return value.replace(/\/$/, "");
};
const modelName = () => process.env.MODEL_NAME ?? "q3vl-8b";

/**
 * 모델에 한 번 묻고 JSON 답을 받는다.
 * @returns {Promise<{answer: object, seconds: number, usage: object}>}
 */
async function askJson({ system, user, schema, maxTokens = 2500 }) {
  const started = Date.now();
  const response = await fetch(`${endpoint()}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify({
      model: modelName(),
      temperature: 0,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      response_format: { type: "json_schema", json_schema: { name: "answer", schema, strict: true } },
    }),
    signal: AbortSignal.timeout(300000),
  });
  if (!response.ok) throw new Error(`MODEL_HTTP_${response.status}: ${(await response.text()).slice(0, 200)}`);
  const payload = await response.json();
  return {
    answer: JSON.parse(payload.choices[0].message.content),
    seconds: (Date.now() - started) / 1000,
    usage: payload.usage ?? {},
  };
}

const LABEL_SYSTEM =
  "너는 채용 지원서 화면 그림에서 입력 칸의 이름을 읽는 도우미다.\n" +
  "그림에 빨간 테두리로 표시된 입력 칸이 하나 있다. 그 칸에 무엇을 적으라는 것인지, 칸 바로 위나 왼쪽에 적힌 이름(질문 문구)을 그림에 보이는 글자 그대로 label에 적는다.\n" +
  "칸 안에 흐리게 적힌 안내 글자는 이름이 아니다. 그 칸이 속한 구역의 제목(예: 경력사항, 어학)이 그림에 보이면 section에 적는다.\n" +
  "보이지 않거나 읽을 수 없으면 null을 적는다. 지어내지 않는다. 답은 JSON 하나만 낸다.";

const LABEL_SCHEMA = {
  type: "object",
  properties: {
    label: { anyOf: [{ type: "string", maxLength: 80 }, { type: "null" }] },
    section: { anyOf: [{ type: "string", maxLength: 40 }, { type: "null" }] },
  },
  required: ["label", "section"],
  additionalProperties: false,
};

/**
 * 그림에서 빨간 테두리 칸의 이름과 구역 제목을 읽는다.
 * @param {string} jpegBase64
 * @returns {Promise<{label: string|null, section: string|null}>}
 */
export async function askFieldLabel(jpegBase64) {
  const user = [
    { type: "image_url", image_url: { url: `data:image/jpeg;base64,${jpegBase64}` } },
    { type: "text", text: '빨간 테두리 칸의 이름을 읽으세요. 형식: {"label": "…" 또는 null, "section": "…" 또는 null}' },
  ];
  const { answer } = await askJson({ system: LABEL_SYSTEM, user, schema: LABEL_SCHEMA, maxTokens: 200 });
  return answer;
}

const HINT_SYSTEM =
  "채용 지원서의 입력 칸 안에 흐리게 적혀 있던 글자들이다. 글자마다 둘 중 하나로 가린다.\n" +
  '- "name": 그 칸에 무엇을 적는지 알려 주는 이름이다 (예: 회사명, 성, 입사일, 담당업무).\n' +
  '- "hint": 이름이 아니라 입력 안내나 예시 값이다 (예: 내용을 입력해 주세요., 날짜 선택, 01012345678, example@domain.com, https://…).\n' +
  "답은 JSON 하나만 낸다.";

/**
 * 칸 안의 안내 글자가 칸 이름 노릇을 하는지, 그냥 안내·예시인지 가린다.
 * @param {string[]} texts
 * @returns {Promise<boolean[]>} 안내·예시이면 true
 */
export async function askWhichAreHints(texts) {
  if (!texts.length) return [];
  const schema = {
    type: "object",
    properties: Object.fromEntries(texts.map((_, at) => [`T${at}`, { enum: ["name", "hint"] }])),
    required: texts.map((_, at) => `T${at}`),
    additionalProperties: false,
  };
  const user = `${texts.map((text, at) => `T${at} | ${text}`).join("\n")}\n\n형식: {"T0": "name" 또는 "hint", ...}`;
  const { answer } = await askJson({ system: HINT_SYSTEM, user, schema, maxTokens: 600 });
  return texts.map((_, at) => answer[`T${at}`] === "hint");
}

const KIND_NAME = {
  text: "글자",
  textarea: "긴 글",
  search: "검색해서 고르기",
  select: "고르기",
  radio: "하나 고르기",
  checkbox: "체크",
  file: "파일",
};

// ---------------------------------------------------------------- 묶음 수

const COUNT_SYSTEM =
  "너는 채용 지원서를 채우기 전에, '추가' 단추로 늘릴 수 있는 구역마다 지원자의 어느 이력들을 적게 될지 고르는 도우미다.\n" +
  "'추가' 단추는 가까이에 있는 칸들의 한 벌(묶음)을 하나 더 만든다. 경력·학력·자격·어학처럼 여러 건을 적을 수 있는 칸들이 그 대상이다. " +
  "구역 이름이 있으면 그 구역의 칸들이고, 없으면 단추 위쪽이나 아래쪽 칸 가운데 여러 건을 적는 종류의 칸들이다. " +
  "그 칸들에 적을 종류의 이력을 지원자 이력 목록에서 모두 고른다. " +
  "한 묶음에 이력 한 건이 들어간다. 맞는 이력이 없으면 빈 목록 []을 낸다.\n" +
  "예: 칸이 회사명·직무·재직 기간이면 EMPLOYMENT 이력을 모두 고른다. 구역이 대학교이면 대학교 학력만 고르고 고등학교·대학원 학력은 고르지 않는다. " +
  "구역이 '대학교 전공'이면 전공이 하나인 대학교 학력 한 건만 고른다. 이름·연락처 같은 인적 사항은 묶음을 늘리는 대상이 아니다.\n" +
  "답은 JSON 하나만 낸다.";

const MAX_BLOCKS = 6;

/**
 * '추가' 단추가 있는 구역마다, 그 구역에 적을 이력을 고르게 한다. 고른 이력 수가 필요한 묶음 수다.
 * 숫자로 "몇 개"를 물었을 때는 구역 이름이 없는 지원서에서 자주 틀렸다(경력 1건에 3, 경력 3건에 1).
 * 어느 이력인지 짚게 하면 세는 일이 고르는 일로 바뀐다.
 * @param resume readResume()의 결과
 * @param {Array<{name: string, context: string, labelsAbove: string[], labelsBelow: string[]}>} sections
 * @returns {Promise<{counts: number[], rows: string[][], seconds: number}>} sections와 같은 순서
 */
export async function askBlockCounts(resume, sections) {
  const aliases = resume.rows.map((row) => row.alias);
  const lines = sections.map(
    (section, at) =>
      `S${at} | 구역: ${section.context || "(이름 없음)"} | 단추: ${section.name}` +
      ` | 단추 위쪽 칸: ${section.labelsAbove.join(", ") || "-"} | 단추 아래쪽 칸: ${section.labelsBelow.join(", ") || "-"}`,
  );
  const schema = {
    type: "object",
    properties: Object.fromEntries(
      sections.map((_, at) => [`S${at}`, { type: "array", items: { enum: aliases }, maxItems: MAX_BLOCKS }]),
    ),
    required: sections.map((_, at) => `S${at}`),
    additionalProperties: false,
  };
  const user =
    `[지원자 이력 목록]\n${resume.outline().join("\n")}\n\n[지원서 구역]\n${lines.join("\n")}\n\n` +
    '형식: {"S0": ["이력 id", ...], ...}. 위 구역을 모두 포함하세요.';
  const { answer, seconds } = await askJson({ system: COUNT_SYSTEM, user, schema, maxTokens: 600 });
  const rows = sections.map((_, at) => [...new Set(answer[`S${at}`] ?? [])]);
  // '추가' 단추 하나는 한 종류의 묶음만 늘린다. 모델이 여러 종류를 섞어 고르면(인적 사항 + 경력 3건)
  // 가장 많이 고른 종류의 건수가 필요한 묶음 수다.
  const kindOf = Object.fromEntries(resume.rows.map((row) => [row.alias, row.kind]));
  const counts = rows.map((picked) => {
    const perKind = {};
    for (const alias of picked) perKind[kindOf[alias]] = (perKind[kindOf[alias]] ?? 0) + 1;
    return Math.max(0, ...Object.values(perKind));
  });
  return { counts, rows, seconds };
}

// ---------------------------------------------------------------- 칸 채우기 표

const FILL_SYSTEM =
  "너는 채용 지원서의 칸에 지원자의 이력을 짝짓는 도우미다. 칸마다 넣을 것을 하나 정한다.\n" +
  '- 글자를 적는 칸: 넣을 이력 항목의 id를 적는다(예: "EDU1.school").\n' +
  "- 선택지가 있는 칸: 이력에 맞는 선택지 하나를 글자 그대로 적는다.\n" +
  '- 체크 칸: "체크" 또는 "비움"을 적는다.\n' +
  "- 이력에 맞는 것이 없으면 null을 적는다.\n" +
  "칸은 묶음별로 나뉘어 있고, 묶음 머리줄에 그 묶음에 쓸 이력이 적혀 있다. 그 이력의 항목만 넣는다. 답은 JSON 하나만 낸다.";

// ---------------------------------------------------------------- 묶음마다 쓸 이력

const ROWS_SYSTEM =
  "너는 채용 지원서의 묶음(같은 주제의 칸들)마다 지원자의 어느 이력을 적을지 정하는 도우미다.\n" +
  "묶음의 구역 이름과 칸 이름을 보고, 거기에 적을 이력의 id를 고른다. 맞는 이력이 없으면 빈 목록 []을 낸다.\n" +
  "같은 구역에 묶음이 여러 개면 이력에 적힌 순서대로 하나씩 나눠 준다: 1번째 묶음에 그 종류의 첫 번째 이력, 2번째 묶음에 두 번째 이력. " +
  "같은 이력을 두 묶음에 주지 않는다. 구역 이름에 맞는 종류의 이력만 준다(직장경력 → EMPLOYMENT, 공인외국어시험 → LANGUAGE, 교육이수 → TRAINING, 자격증 → CERTIFICATION 등). " +
  "이름·연락처·주소·병역·장애·보훈 같은 인적 사항은 PERSONAL 이력이다. " +
  "되풀이되지 않는 묶음에 여러 종류의 칸이 섞여 있으면(예: 이름, 회사명, 링크) 필요한 이력을 모두 고른다. " +
  "'신입/경력'처럼 이력을 보고 골라야 하는 칸이 있으면 그 판단에 필요한 이력(경력이면 EMPLOYMENT)도 고른다. 답은 JSON 하나만 낸다.";

/** 되풀이되지 않는 묶음이 한꺼번에 쓸 수 있는 이력 수. 구역 이름이 없는 지원서는 한 묶음에 인적 사항·경력·링크가 섞여 있다. */
const MAX_ROWS_PER_BLOCK = 4;

const blockIdOf = (field, info) => `${sectionOf(field.context)}#${info.block}`;

/**
 * 칸을 묶음으로 나눈다. 묶음 = 구역 이름의 첫 낱말 + 그 구역에서 몇 번째로 되풀이된 것인지.
 * @returns {Map<string, {section: string, block: number, blocks: number, single: boolean, labels: string[]}>}
 */
function groupBlocks(fields, blocks) {
  const groups = new Map();
  for (const field of fields) {
    const info = blocks[field.n];
    const id = blockIdOf(field, info);
    const group = groups.get(id) ?? { section: sectionOf(field.context), block: info.block, blocks: 1, single: true, labels: [] };
    group.blocks = Math.max(group.blocks, info.blocks);
    // 되풀이되는 칸만으로 된 묶음은 이력 한 건만 받는다. 한 번만 나오는 칸이 섞여 있으면(구역 이름이 없는 지원서의 첫 묶음) 여러 건을 받을 수 있다.
    if (info.blocks === 1) group.single = false;
    const label = clean(field.label) || field.options.slice(0, 3).join("/");
    if (label && !group.labels.includes(label)) group.labels.push(label);
    groups.set(id, group);
  }
  return groups;
}

/**
 * 묶음마다 어느 이력을 적을지 묻는다.
 * @returns {Promise<{rowsByBlock: Map<string, string[]>, seconds: number}>} 묶음 id → 이력 id 목록
 */
async function askBlockRows(resume, groups) {
  const ids = [...groups.keys()];
  const aliases = resume.rows.map((row) => row.alias);
  const lines = ids.map((id, at) => {
    const group = groups.get(id);
    const order = group.blocks > 1 ? ` | ${group.block}번째 묶음 (모두 ${group.blocks}개)` : "";
    return `B${at} | 구역: ${group.section || "(이름 없음)"}${order} | 칸: ${group.labels.slice(0, 10).join(", ")}`;
  });
  const schema = {
    type: "object",
    properties: Object.fromEntries(
      ids.map((id, at) => [
        `B${at}`,
        { type: "array", items: { enum: aliases }, maxItems: groups.get(id).single ? 1 : MAX_ROWS_PER_BLOCK },
      ]),
    ),
    required: ids.map((_, at) => `B${at}`),
    additionalProperties: false,
  };
  const user =
    `[지원자 이력 목록]\n${resume.outline().join("\n")}\n\n[지원서 묶음]\n${lines.join("\n")}\n\n` +
    '형식: {"B0": ["이력 id", ...], ...}. 위 묶음을 모두 포함하세요.';
  const { answer, seconds } = await askJson({ system: ROWS_SYSTEM, user, schema, maxTokens: 1500 });
  const rowsByBlock = new Map(ids.map((id, at) => [id, [...new Set(answer[`B${at}`] ?? [])]]));
  // 한 이력은 같은 구역의 한 묶음에만 쓴다. 안내문에 적어도 모델이 같은 이력을 뒤 묶음에 또 주는 일이 있었다
  // (경력이 1건인데 묶음 3개에 모두 같은 경력). 되풀이 묶음에 이미 쓴 이력이 오면 그 묶음은 비워 둔다.
  // 되풀이 묶음끼리는 먼저 가져간 묶음이 임자다. 여러 종류가 섞인 첫 묶음(구역 이름이 없는 지원서)이
  // 뒤 묶음의 이력까지 함께 받았으면, 그 이력은 뒤 묶음의 것으로 보고 첫 묶음에서 뺀다.
  const ownerBySection = new Map();
  for (const id of ids.filter((blockId) => groups.get(blockId).single)) {
    const section = groups.get(id).section;
    const owned = ownerBySection.get(section) ?? new Set();
    ownerBySection.set(section, owned);
    const rows = rowsByBlock.get(id);
    if (rows.some((alias) => owned.has(alias))) rowsByBlock.set(id, []);
    else rows.forEach((alias) => owned.add(alias));
  }
  for (const id of ids.filter((blockId) => !groups.get(blockId).single)) {
    const owned = ownerBySection.get(groups.get(id).section);
    if (owned) rowsByBlock.set(id, rowsByBlock.get(id).filter((alias) => !owned.has(alias)));
  }
  return { rowsByBlock, seconds };
}

/** 한 번에 물을 칸 수. 같은 구역은 한 요청에 함께 보낸다. 구역 중간에서 자르면 몇 번째 묶음인지 알 수 없다. */
const CHUNK_SIZE = 20;

export function chunkBySection(fields, size = CHUNK_SIZE) {
  const groups = [];
  let lastSection = null;
  for (const field of fields) {
    const section = sectionOf(field.context);
    if (section !== lastSection || !groups.length) groups.push([]);
    lastSection = section;
    groups.at(-1).push(field);
  }
  const chunks = [];
  let batch = [];
  for (const group of groups) {
    if (batch.length && batch.length + group.length > size) {
      chunks.push(batch);
      batch = [];
    }
    batch = batch.concat(group);
    // 한 구역이 아주 길면 어쩔 수 없이 자른다.
    while (batch.length > size * 3) {
      chunks.push(batch.slice(0, size * 3));
      batch = batch.slice(size * 3);
    }
  }
  if (batch.length) chunks.push(batch);
  return chunks;
}

function fieldLine(field) {
  const parts = [`#${field.n}`, field.context || "-", field.label || "(이름 없음)", KIND_NAME[field.kind] ?? field.kind];
  if (field.required) parts.push("필수");
  if (field.kind === "checkbox") parts.push("선택지: 체크, 비움");
  else if (field.options.length) parts.push(`선택지: ${field.options.slice(0, 40).join(" / ")}`);
  return parts.join(" | ");
}

/** 칸 목록을 글로 적는다. 묶음이 바뀌는 자리에 머리줄을 넣고, 그 묶음에 쓸 이력을 적는다. */
function fieldLines(chunk, blocks, rowsByBlock) {
  const lines = [];
  let lastId = null;
  for (const field of chunk) {
    const info = blocks[field.n];
    const id = blockIdOf(field, info);
    if (id !== lastId) {
      const order = info.blocks > 1 ? ` ${info.block}번째 묶음` : "";
      lines.push(`--- ${sectionOf(field.context) || "기본"}${order} · 쓸 이력: ${rowsByBlock.get(id).join(", ")} ---`);
    }
    lastId = id;
    lines.push(fieldLine(field));
  }
  return lines;
}

/** 칸 하나가 받을 수 있는 답의 범위. 글자 칸은 그 묶음에 쓸 이력의 항목 중에서만 고를 수 있다. */
function answerSchema(field, rows) {
  if (field.kind === "checkbox") return { enum: ["체크", "비움"] };
  const items = rows.map((alias) => ({ $ref: `#/$defs/${alias}` }));
  // 눌러서 읽은 선택지는 전부가 아닐 수 있다(학교명 칸의 추천 목록). 그런 칸만 선택지와 이력 항목을 모두 답으로 받는다.
  // 화면이 처음부터 알려 준 선택지가 있는 칸까지 이력 항목을 받게 했을 때는, 모델이 선택지 대신 이력 항목을 골라
  // 전에 맞게 고르던 칸(그리팅의 병역사항)이 틀어졌다.
  if (field.options.length && field.optionsMayBePartial) return { anyOf: [{ enum: field.options }, ...items, { type: "null" }] };
  if (field.options.length) return { anyOf: [{ enum: field.options.slice(0, 40) }, { type: "null" }] };
  return { anyOf: [...items, { type: "null" }] };
}

/**
 * 칸마다 넣을 것을 묻는다. 먼저 묶음마다 쓸 이력을 정하고, 그다음 칸을 채운다.
 * 쓸 이력이 없다고 정한 묶음의 칸은 묻지 않는다(답 없음 = 비워 둔다).
 * @param resume readResume()의 결과
 * @param {Array<object>} fields 물을 칸 (파일 칸은 미리 뺀다)
 * @param {Array<object>} allFields 화면 전체 칸. 묶음 번호를 세는 데 쓴다.
 * @param {{verify?: boolean}} options verify가 참이면 넣기 전에 검토 단계를 한 번 더 거친다
 * @returns {Promise<{answers: Map<number, string|null>, rejected: Map<number, string>, calls: Array<object>, blockRows: object}>}
 */
export async function askFillPlan(resume, fields, allFields, { verify = true } = {}) {
  const blocks = blockIndexes(allFields);
  const answers = new Map();
  /** 검토에서 뺀 칸 번호 → 원래 넣으려던 답 */
  const rejected = new Map();
  const calls = [];
  let rowsByBlock;
  try {
    const asked = await askBlockRows(resume, groupBlocks(fields, blocks));
    rowsByBlock = asked.rowsByBlock;
    calls.push({ step: "rows", blocks: rowsByBlock.size, seconds: Number(asked.seconds.toFixed(2)) });
  } catch (error) {
    calls.push({ step: "rows", error: String(error?.message ?? error).slice(0, 200) });
    return { answers, rejected, calls, blockRows: {} };
  }
  const rowsOf = (field) => rowsByBlock.get(blockIdOf(field, blocks[field.n])) ?? [];
  const itemsOf = (alias) => resume.items.filter((item) => item.id.startsWith(`${alias}.`));

  for (const chunk of chunkBySection(fields.filter((field) => rowsOf(field).length))) {
    const keys = chunk.map((field) => `#${field.n}`);
    const used = [...new Set(chunk.flatMap(rowsOf))];
    const schema = {
      type: "object",
      $defs: Object.fromEntries(used.map((alias) => [alias, { enum: itemsOf(alias).map((item) => item.id) }])),
      properties: Object.fromEntries(chunk.map((field) => [`#${field.n}`, answerSchema(field, rowsOf(field))])),
      required: keys,
      additionalProperties: false,
    };
    const resumeText = `[이력]\n${used.flatMap((alias) => itemsOf(alias).map((item) => item.line)).join("\n")}`;
    const user =
      `${resumeText}\n\n[지원서 칸]\n${fieldLines(chunk, blocks, rowsByBlock).join("\n")}\n\n` +
      '형식: {"#번호": "이력 id 또는 선택지" 또는 null}. 위 칸 번호를 모두 포함하세요.';
    let chunkAnswers;
    try {
      const { answer, seconds, usage } = await askJson({ system: FILL_SYSTEM, user, schema });
      chunkAnswers = new Map(chunk.map((field) => [field.n, answer[`#${field.n}`] ?? null]));
      calls.push({ fields: chunk.length, seconds: Number(seconds.toFixed(2)), promptTokens: usage.prompt_tokens ?? null });
    } catch (error) {
      // 한 묶음이 실패해도 나머지는 묻는다. 실패한 칸은 답이 없는 것으로 남는다.
      calls.push({ fields: chunk.length, error: String(error?.message ?? error).slice(0, 200) });
      continue;
    }
    if (verify) {
      try {
        const { refused, seconds } = await askReview(resume, resumeText, chunk, chunkAnswers);
        for (const n of refused) {
          rejected.set(n, chunkAnswers.get(n));
          chunkAnswers.set(n, null);
        }
        calls.push({ step: "review", refused: refused.length, seconds: Number(seconds.toFixed(2)) });
      } catch (error) {
        calls.push({ step: "review", error: String(error?.message ?? error).slice(0, 200) });
      }
      try {
        const { unsupported, seconds } = await askEvidence(resumeText, chunk, chunkAnswers, (field) =>
          rowsOf(field).flatMap((alias) => itemsOf(alias).map((item) => item.id)),
        );
        for (const n of unsupported) {
          rejected.set(n, chunkAnswers.get(n));
          chunkAnswers.set(n, null);
        }
        calls.push({ step: "evidence", unsupported: unsupported.length, seconds: Number(seconds.toFixed(2)) });
      } catch (error) {
        // 근거를 확인하지 못한 선택은 넣지 않는다. 고르는 칸은 틀리면 지원자의 뜻과 다른 표시가 된다.
        for (const field of chunk) {
          const answer = chunkAnswers.get(field.n);
          if (!isOptionAnswer(field, answer) || answerToText(answer, {}) === null) continue;
          rejected.set(field.n, chunkAnswers.get(field.n));
          chunkAnswers.set(field.n, null);
        }
        calls.push({ step: "evidence", error: String(error?.message ?? error).slice(0, 200) });
      }
    }
    for (const [n, value] of chunkAnswers) answers.set(n, value);
  }
  return { answers, rejected, calls, blockRows: Object.fromEntries(rowsByBlock) };
}

// ---------------------------------------------------------------- 선택의 근거

/** 이 답이 선택지를 고른 것인가(이력 항목을 적은 것이 아니라). */
const isOptionAnswer = (field, answer) => field.kind === "checkbox" || field.options.includes(answer);

const EVIDENCE_SYSTEM =
  "채용 지원서의 고르는 칸·체크 칸에 무엇을 고를지 정해 둔 것을 확인한다. 선택마다, 지원자 이력의 어느 항목이 그 선택의 근거인지 그 항목의 id를 적는다.\n" +
  "이력에 그 선택을 뒷받침하는 항목이 없으면 null을 적는다. " +
  "지원자의 희망·선호(희망 근무지, 입사 가능 시기 등), 허락·수신·확인 표시, 인종처럼 이력에 적혀 있지 않은 것은 근거가 없으므로 null이다.\n" +
  "답은 JSON 하나만 낸다.";

/**
 * 고르는 칸·체크 칸의 선택마다 근거가 되는 이력 항목을 대게 한다. 대지 못한 선택은 뺀다.
 * 처음 보는 지원서(Lever)에서 모델이 근거 없이 희망 매장 20곳과 연락 수신 허락에 체크하고 인종을 골랐다.
 * @param itemIdsOf 칸 → 그 칸의 묶음에 쓸 수 있는 이력 항목 id 목록
 * @returns {Promise<{unsupported: number[], seconds: number}>} 근거를 대지 못한 칸 번호
 */
async function askEvidence(resumeText, chunk, chunkAnswers, itemIdsOf) {
  const chosen = chunk.filter((field) => {
    const answer = chunkAnswers.get(field.n);
    return isOptionAnswer(field, answer) && answerToText(answer, {}) !== null;
  });
  if (!chosen.length) return { unsupported: [], seconds: 0 };
  const lines = chosen.map((field) => {
    const name = [field.context, field.label].filter(Boolean).join(" · ") || "(이름 없음)";
    const others = field.kind === "checkbox" ? "체크 / 비움" : field.options.slice(0, 12).join(" / ");
    return `#${field.n} | 칸: ${name} | 보기: ${others} | 고른 것: ${chunkAnswers.get(field.n)}`;
  });
  const schema = {
    type: "object",
    properties: Object.fromEntries(
      chosen.map((field) => {
        const ids = itemIdsOf(field);
        return [`#${field.n}`, ids.length ? { anyOf: [{ enum: ids }, { type: "null" }] } : { type: "null" }];
      }),
    ),
    required: chosen.map((field) => `#${field.n}`),
    additionalProperties: false,
  };
  const user = `${resumeText}\n\n[고른 것]\n${lines.join("\n")}\n\n형식: {"#번호": "근거가 되는 이력 항목 id" 또는 null}`;
  const { answer, seconds } = await askJson({ system: EVIDENCE_SYSTEM, user, schema, maxTokens: 800 });
  return { unsupported: chosen.filter((field) => !answer[`#${field.n}`]).map((field) => field.n), seconds };
}

// ---------------------------------------------------------------- 넣기 전 검토

const REVIEW_SYSTEM =
  "너는 채용 지원서에 값을 넣기 전에 마지막으로 검토하는 사람이다. 칸마다 넣으려는 값이 그 칸이 묻는 것에 대한 답인지 본다.\n" +
  '- "넣음": 칸 이름이 묻는 것과 값의 뜻이 같다 (예: 회사명 ← 회사 이름, 취득일 ← 그 자격의 취득 날짜).\n' +
  '- "뺌": 칸이 묻는 것과 값이 다른 것이다 (예: 주최기관 ← 등록번호, 지원동기를 쓰라는 칸 ← 영문 이름, 프로그램명 ← 웹 주소). ' +
  "글로 써야 하는 질문(지원동기, 자기소개, 역량, 사유를 기술하라는 문항)에 이름·번호·경로 같은 짧은 정보를 넣는 것도 뺀다.\n" +
  "지원서에 틀린 값이 들어가는 것이 빈칸보다 나쁘다. 답은 JSON 하나만 낸다.";

/**
 * 채우기 표를 한 번 더 본다. 칸이 묻는 것과 다른 값은 뺀다.
 * 고르는 일과 맞는지 따지는 일을 나눈 것이다. 8B는 맞는 것이 없어도 무언가를 고르는 일이 있다.
 * @returns {Promise<{refused: number[], seconds: number}>} 빼기로 한 칸 번호
 */
async function askReview(resume, resumeText, chunk, chunkAnswers) {
  // 글자를 적는 칸만 검토한다. 고르는 칸과 체크 칸까지 검토하게 했을 때는 맞는 선택(토스의 "경력")을 8번 빼서,
  // 그 선택에 딸려 나오는 칸들까지 비게 됐다. 고르는 칸은 이미 화면의 선택지 안에서만 답한다.
  const proposed = chunk.filter((field) => {
    const answer = chunkAnswers.get(field.n);
    return !isOptionAnswer(field, answer) && answerToText(answer, {}) !== null;
  });
  if (!proposed.length) return { refused: [], seconds: 0 };
  const lines = proposed.map((field) => {
    const answer = chunkAnswers.get(field.n);
    const item = resume.items.find((candidate) => candidate.id === answer);
    const value = item ? `"${item.value.slice(0, 80)}" (이력 항목 ${item.id})` : `"${answer}"`;
    const name = [field.context, field.label].filter(Boolean).join(" · ");
    return `#${field.n} | 칸: ${name} | ${KIND_NAME[field.kind] ?? field.kind} | 넣으려는 값: ${value}`;
  });
  const schema = {
    type: "object",
    properties: Object.fromEntries(proposed.map((field) => [`#${field.n}`, { enum: ["넣음", "뺌"] }])),
    required: proposed.map((field) => `#${field.n}`),
    additionalProperties: false,
  };
  const user = `${resumeText}\n\n[넣으려는 값]\n${lines.join("\n")}\n\n형식: {"#번호": "넣음" 또는 "뺌"}`;
  const { answer, seconds } = await askJson({ system: REVIEW_SYSTEM, user, schema, maxTokens: 800 });
  return { refused: proposed.filter((field) => answer[`#${field.n}`] === "뺌").map((field) => field.n), seconds };
}

/** 모델의 답을 칸에 실제로 넣을 글자로 바꾼다. 넣지 않을 칸이면 null. */
export function answerToText(answer, resumeValues) {
  if (answer === null || answer === undefined) return null;
  const text = clean(answer);
  if (!text || text === "비움") return null;
  return resumeValues[text] ?? text;
}

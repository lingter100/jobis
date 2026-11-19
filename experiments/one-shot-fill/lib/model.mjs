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
  "너는 채용 지원서를 채우기 전에, 구역마다 묶음(같은 칸들의 한 벌)이 몇 개 필요한지 세는 도우미다.\n" +
  "구역 이름에 맞는 종류의 이력이 지원자에게 몇 건 있는지 센다. 맞는 이력이 없으면 0이다.\n" +
  "예: 지원자에게 대학교 학력이 1건이면 '대학교' 구역은 1, 대학원 학력이 없으면 '대학원' 구역은 0. " +
  "대학교 한 곳의 전공이 하나면 '대학교 전공' 구역은 1.\n" +
  "답은 JSON 하나만 낸다.";

const MAX_BLOCKS = 6;

/**
 * '추가' 단추가 있는 구역마다, 지원자의 이력을 적는 데 묶음이 몇 개 필요한지 묻는다.
 * @param {string[]} outline 이력 요약 줄
 * @param {Array<{name: string, context: string, sampleLabels: string[]}>} sections
 * @returns {Promise<{counts: number[], seconds: number}>} sections와 같은 순서의 필요한 묶음 수
 */
export async function askBlockCounts(outline, sections) {
  const lines = sections.map(
    (section, at) =>
      `S${at} | 구역: ${section.context || "(이름 없음)"} | 단추: ${section.name} | 칸: ${section.sampleLabels.join(", ") || "-"}`,
  );
  const schema = {
    type: "object",
    properties: Object.fromEntries(sections.map((_, at) => [`S${at}`, { type: "integer", minimum: 0, maximum: MAX_BLOCKS }])),
    required: sections.map((_, at) => `S${at}`),
    additionalProperties: false,
  };
  const user =
    `[지원자 이력 목록]\n${outline.join("\n")}\n\n[지원서 구역]\n${lines.join("\n")}\n\n` +
    '형식: {"S0": 필요한 묶음 수, ...}. 위 구역을 모두 포함하세요.';
  const { answer, seconds } = await askJson({ system: COUNT_SYSTEM, user, schema, maxTokens: 400 });
  return { counts: sections.map((_, at) => Number(answer[`S${at}`] ?? 0)), seconds };
}

// ---------------------------------------------------------------- 칸 채우기 표

const FILL_SYSTEM =
  "너는 채용 지원서의 칸에 지원자의 이력을 짝짓는 도우미다. 칸마다 넣을 것을 하나 정한다.\n" +
  '- 글자를 적는 칸: 넣을 이력 항목의 id를 적는다(예: "EDU1.school").\n' +
  "- 선택지가 있는 칸: 이력에 맞는 선택지 하나를 글자 그대로 적는다.\n" +
  '- 체크 칸: "체크" 또는 "비움"을 적는다.\n' +
  "- 이력에 맞는 것이 없으면 null을 적는다.\n" +
  "같은 구역에 묶음이 여러 개면 이력에 적힌 순서대로, 1번째 묶음에 첫 번째 이력, 2번째 묶음에 두 번째 이력을 넣는다. " +
  "한 묶음의 칸은 모두 같은 이력 한 건에서 가져온다(예: 2번째 묶음의 칸은 모두 EMP2.…). 같은 이력을 두 묶음에 넣지 않는다. 넣을 이력이 더 없으면 그 묶음의 칸은 모두 null이다. " +
  "구역 이름(고등학교, 대학교, 대학원, 직장경력 등)에 맞는 종류의 이력만 넣는다. 답은 JSON 하나만 낸다.";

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

/**
 * 칸 목록을 글로 적는다. 같은 칸이 되풀이되는 구역은 묶음이 바뀌는 자리에 머리줄을 넣는다.
 * 줄마다 "2번째 묶음"이라고 붙였을 때는 모델이 둘째 묶음의 앞쪽 칸에 첫째 이력을 다시 넣었다.
 */
function fieldLines(chunk, blocks) {
  const lines = [];
  let lastHeader = null;
  for (const field of chunk) {
    const info = blocks[field.n];
    const header =
      info.blocks > 1
        ? `--- ${sectionOf(field.context) || "되풀이 구역"} ${info.block}번째 묶음 (모두 ${info.blocks}개) ---`
        : null;
    if (header && header !== lastHeader) lines.push(header);
    lastHeader = header;
    lines.push(fieldLine(field));
  }
  return lines;
}

/** 칸 하나가 받을 수 있는 답의 범위. */
function answerSchema(field) {
  if (field.kind === "checkbox") return { enum: ["체크", "비움"] };
  if (field.options.length) return { anyOf: [{ enum: field.options.slice(0, 40) }, { type: "null" }] };
  return { anyOf: [{ $ref: "#/$defs/item" }, { type: "null" }] };
}

/**
 * 칸마다 넣을 것을 묻는다.
 * @param {{items: Array<{id: string, line: string}>}} resume
 * @param {Array<object>} fields 물을 칸 (파일 칸은 미리 뺀다)
 * @param {Array<object>} allFields 화면 전체 칸. 묶음 번호를 세는 데 쓴다.
 * @returns {Promise<{answers: Map<number, string|null>, calls: Array<object>}>} 칸 번호 → 답
 */
export async function askFillPlan(resume, fields, allFields) {
  const blocks = blockIndexes(allFields);
  const resumeText = `[이력]\n${resume.items.map((item) => item.line).join("\n")}`;
  const answers = new Map();
  const calls = [];
  for (const chunk of chunkBySection(fields)) {
    const keys = chunk.map((field) => `#${field.n}`);
    const schema = {
      type: "object",
      $defs: { item: { enum: resume.items.map((item) => item.id) } },
      properties: Object.fromEntries(chunk.map((field) => [`#${field.n}`, answerSchema(field)])),
      required: keys,
      additionalProperties: false,
    };
    const user =
      `${resumeText}\n\n[지원서 칸]\n${fieldLines(chunk, blocks).join("\n")}\n\n` +
      '형식: {"#번호": "이력 id 또는 선택지" 또는 null}. 위 칸 번호를 모두 포함하세요.';
    try {
      const { answer, seconds, usage } = await askJson({ system: FILL_SYSTEM, user, schema });
      for (const field of chunk) answers.set(field.n, answer[`#${field.n}`] ?? null);
      calls.push({ fields: chunk.length, seconds: Number(seconds.toFixed(2)), promptTokens: usage.prompt_tokens ?? null });
    } catch (error) {
      // 한 묶음이 실패해도 나머지는 묻는다. 실패한 칸은 답이 없는 것으로 남는다.
      calls.push({ fields: chunk.length, error: String(error?.message ?? error).slice(0, 200) });
    }
  }
  return { answers, calls };
}

/** 모델의 답을 칸에 실제로 넣을 글자로 바꾼다. 넣지 않을 칸이면 null. */
export function answerToText(answer, resumeValues) {
  if (answer === null || answer === undefined) return null;
  const text = clean(answer);
  if (!text || text === "비움") return null;
  return resumeValues[text] ?? text;
}

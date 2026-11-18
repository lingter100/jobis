// 훑은 지원서(survey-*.json)와 가짜 지원자(applicants.json)로 평가 문제와 정답을 만든다.
// 정답은 칸마다 다음 중 하나다: 이력 항목 id(여러 개면 그중 하나면 정답), 선택지 글자, 비워 둠. 정답을 정할 수 없는 칸은 채점하지 않는다.
// 정답 표시는 Claude가 지원서 화면 구성을 보고 정한 것이다(사람이 따로 검수하지 않았다).
// usage: node build-tasks.mjs <자료 폴더(survey-*.json)> <applicants.json> <출력 tasks.json>
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const [dataDir, applicantsFile, outFile] = process.argv.slice(2);
const applicants = JSON.parse(readFileSync(applicantsFile, 'utf8'));
const clean = value => String(value ?? '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();

// ---- 지원자: 이력 항목 id와 행 고르기 ----
function resume(applicant) {
  const count = {}, items = [], rows = [];
  for (const row of applicant.rows) {
    count[row.kind] = (count[row.kind] ?? 0) + 1;
    const alias = row.kind.slice(0, 3) + count[row.kind];
    rows.push({ ...row, alias });
    for (const [key, value] of Object.entries(row.values)) items.push({ id: `${alias}.${key}`, value: String(value), line: `${alias}.${key} | ${row.kind} · ${row.title} · ${key} | ${String(value).slice(0, 120)}` });
  }
  const of = (kind, tags) => rows.filter(row => row.kind === kind && (!tags || tags.includes(row.tag)));
  return { items, rows, of };
}

// ---- 훑은 칸을 논리 칸으로: 같은 묶음의 라디오는 하나의 고르는 칸으로 합친다 ----
function logicalFields(survey) {
  const out = [];
  for (const field of survey.fields) {
    if (field.label === 'select' && field.tag === 'select') continue; // 화면에 안 보이는 원본 select(그린하우스)
    const radio = field.role === 'radio' || field.type === 'radio';
    const last = out.at(-1);
    if (radio && last?.kind === 'radio' && last.context === field.context && Math.abs((field.box?.y ?? 0) - last.lastY) < 400) {
      last.options.push(field.label); last.lastY = field.box?.y ?? last.lastY; continue;
    }
    const kind = radio ? 'radio' : field.type === 'file' ? 'file' : (field.role === 'checkbox' || field.type === 'checkbox') ? 'checkbox'
      : field.searchInput ? 'search' : (field.role === 'combobox' || field.tag === 'select') ? 'select' : field.tag === 'textarea' ? 'textarea' : 'text';
    out.push({ context: field.context, label: radio ? '' : field.label, kind, required: field.required, options: radio ? [field.label] : field.options,
      y: field.box?.y ?? null, lastY: field.box?.y ?? 0, box: field.box ?? null });
  }
  return out.map((field, n) => ({ n, context: field.context, label: field.label, kind: field.kind, required: field.required, options: field.options, y: field.y, box: field.box }));
}

// ---- 정답 계산 도우미 ----
const item = (row, keys) => { if (!row) return { type: 'empty' }; const ids = [keys].flat().filter(key => row.values[key] !== undefined).map(key => `${row.alias}.${key}`); return ids.length ? { type: 'item', accept: ids } : { type: 'empty' }; };
const anyRow = (rows, keys) => { const ids = rows.flatMap(row => [keys].flat().filter(key => row.values[key] !== undefined).map(key => `${row.alias}.${key}`)); return ids.length ? { type: 'item', accept: ids } : { type: 'empty' }; };
const choice = (row, key, options, map) => {
  if (!row || row.values[key] === undefined) return { type: 'empty' };
  const value = String(row.values[key]);
  const hit = options.find(option => clean(option) === value) ?? (map ? options.find(option => map(value, clean(option))) : undefined);
  return hit ? { type: 'option', value: hit, source: `${row.alias}.${key}` } : null; // 대응하는 선택지를 정할 수 없으면 채점하지 않는다
};
const START = ['startDate', 'startMonth'], END = ['endDate', 'endMonth'];
const prefix = (value, option) => option.startsWith(value) || value.startsWith(option) || option.startsWith(value.replace(/계열?$/, ''));

// ---- 그리팅 ----
function greeting(fields, person) {
  const truth = {}; const seen = {}; const personal = person.of('PERSONAL')[0];
  const block = { 대학교: 0, 대학원: 0 }, sub = { 대학교: 1, 대학원: 1 };
  const occ = key => (seen[key] = (seen[key] ?? 0) + 1);
  for (const field of fields) {
    const ctx = clean(field.context), label = clean(field.label), o = field.options ?? [];
    const set = value => { if (value) truth[field.n] = value; };
    if (['file'].includes(field.kind) || /동의/.test(label)) continue;
    if (!ctx) {
      if (label === '이름') set(item(personal, 'fullName'));
      else if (label === '영문이름') set(item(personal, 'englishName'));
      else if (label === '생년월일') set(item(personal, 'birthDate'));
      else if (label === '이메일주소') set(item(personal, 'email'));
      else if (label === '연락처') set(item(personal, 'phone'));
      else if (label === '성별') set(choice(personal, 'gender', o, (value, option) => option.startsWith(value)));
      else if (label === '병역사항') set(choice(personal, 'militaryStatus', o, (value, option) => value === '해당없음' && option === '비대상'));
      else if (label === '지원경로') set(choice(personal, 'applicationChannel', o, (value, option) => option.startsWith(value)));
      else if (label === '입사가능일자') set(item(personal, 'availableDate'));
      else if (label === '추천인 정보') set(item(personal, 'referrer'));
      else if (field.kind === 'textarea' && !/희망|연봉|거주지|경력기술서/.test(label)) set({ type: 'empty' }); // 서술형 문항은 이력 항목으로 채우지 않는다
      continue;
    }
    if (ctx === '현주소') { set(item(personal, { 우편번호: 'postalCode', 주소: 'address', 상세주소: 'addressDetail' }[label])); continue; }
    if (ctx === '장애여부' && field.kind === 'radio') { set(choice(personal, 'disabilityStatus', o)); continue; }
    if (ctx === '보훈여부' && field.kind === 'radio') { set(choice(personal, 'veteranStatus', o)); continue; }
    if (ctx.startsWith('고등학교')) {
      const row = person.of('EDUCATION', ['high'])[0];
      if (label === '졸업구분') set(choice(row, 'graduationStatus', o));
      else if (label === '학교명') set(item(row, 'school'));
      else if (label === '계열') set(choice(row, 'majorCategory', o, (value, option) => value.startsWith(option)));
      else if (label === '재학기간 시작일') set(item(row, START));
      else if (label === '재학기간 종료일') set(item(row, END));
      continue;
    }
    const level = ['대학교', '대학원'].find(name => ctx.startsWith(name));
    if (level) {
      // 묶음의 시작: 대학교는 학위구분 라디오, 대학원은 학위구분 선택 칸
      if ((level === '대학교' && ctx === '대학교 학위구분') || (level === '대학원' && ctx === '대학원' && label === '학위구분')) { block[level]++; sub[level] = 1; }
      const row = person.of('EDUCATION', level === '대학교' ? ['college', 'univ'] : ['grad'])[block[level] - 1];
      if (ctx === `${level} 학위구분` || label === '학위구분') set(choice(row, 'degree', o));
      else if (ctx === `${level} 입학구분`) set(choice(row, 'entranceType', o));
      else if (ctx === `${level} 주/야간 구분`) set(choice(row, 'dayOrNight', o));
      else if (ctx === `${level} 평점`) set(label === '평점' ? choice(row, 'gpaScale', o) : item(row, 'gpa'));
      else if (ctx === `${level} 전공`) {
        if (sub[level] === 1) {
          if (label === '전공') set(item(row, 'major'));
          else if (label === '전공계열') set(choice(row, 'majorCategory', o, (value, option) => option.startsWith(value.replace(/계열$/, ''))));
          else if (label === '주전공') set(choice(row, 'majorType', o));
        } else if (label === '전공') set({ type: 'empty' }); // 지원자는 전공이 하나뿐이다
        if (label === '전공') sub[level]++;
      } else if (label === '학교명') set(item(row, 'school'));
      else if (label === '졸업구분') set(choice(row, 'graduationStatus', o));
      else if (label === '재학기간 시작일') set(item(row, START));
      else if (label === '재학기간 종료일') set(item(row, END));
      continue;
    }
    const index = occ(`${ctx}|${label}|${field.kind}`) - 1;
    const sections = {
      직장경력: ['EMPLOYMENT', { 회사명: 'company', 부서: 'department', 직급: 'jobTitle', 담당업무: 'duties', '근무기간 시작일': START, '근무기간 종료일': END }, { 고용형태: 'employmentType' }],
      공인외국어시험: ['LANGUAGE', { 시험명: 'testName', 취득일: 'testDate', 등록번호: 'registrationNumber' }, { 외국어: 'language' }],
      '자격증 / 면허증': ['CERTIFICATION', { 자격증명: 'name', 발급기관: 'issuer', 취득일: 'acquiredDate', 등급: 'grade', 등록번호: 'certificateNumber' }, {}],
      수상경력: ['AWARD', { 상훈명: 'name', 수여기관: 'issuer', 수상일자: 'awardedDate', 수상내역: 'description' }, {}],
      학내외활동: ['ACTIVITY', { '기관 및 조직명': 'organization', '활동기간 시작일': 'startMonth', '활동기간 종료일': 'endMonth', 활동내역: 'description', 역할: 'role' }, { 활동구분: 'activityType' }],
      교육이수사항: ['TRAINING', { 과정명: 'name', 교육기관: 'organization', '이수기간 시작일': START, '이수기간 종료일': END, 교육시간: 'hours', 주요내용: 'description' }, {}],
    };
    if (sections[ctx]) {
      const [kind, items, choices] = sections[ctx]; const row = person.of(kind)[index];
      if (items[label]) set(item(row, items[label])); else if (choices[label]) set(choice(row, choices[label], o));
      continue;
    }
    if (ctx === '근무기간' && label === '재직 중') { const row = person.of('EMPLOYMENT')[index]; set(!row ? { type: 'empty' } : { type: 'option', value: row.values.workingStatus === '재직' ? '체크' : '비움' }); continue; }
    // 지원자에게 해당 자료가 없는 묶음: 비워 두는 것이 정답이다
    if (['프로젝트', '컴퓨터활용능력', '봉사활동', '추천인 정보'].includes(ctx) && field.kind !== 'select') set({ type: 'empty' });
  }
  return truth;
}

// ---- 토스 계열 ----
function toss(fields, person) {
  const truth = {}; const personal = person.of('PERSONAL')[0]; const jobs = person.of('EMPLOYMENT'); const seen = {};
  for (const field of fields) {
    const label = clean(field.label), set = value => { if (value) truth[field.n] = value; };
    if (field.kind === 'file') continue;
    if (field.kind === 'radio' && field.options.some(option => option.startsWith('신입'))) {
      const real = jobs.filter(row => row.values.employmentType !== '인턴');
      if (real.length) set({ type: 'option', value: field.options.find(option => option === '경력') }); else if (!jobs.length) set({ type: 'option', value: field.options.find(option => option.startsWith('신입')) });
      continue;
    }
    const single = { 성: 'lastName', 이름: 'firstName', 이메일: 'email', 전화번호: 'phone' }[label];
    if (single) { set(item(personal, single)); continue; }
    const job = { 회사명: 'company', '담당 직무명': 'jobTitle', '재직 기간 시작일 (입사일)': START, '재직 기간 종료일 (퇴사일)': END }[label];
    if (job) {
      const index = (seen[label] = (seen[label] ?? 0) + 1) - 1;
      // 어느 경력을 먼저 적을지는 지원서가 정하지 않는다. 이력 순서와 그 반대 순서를 모두 정답으로 본다.
      const rows = [jobs[index], jobs[jobs.length - 1 - index]].filter(Boolean);
      set(index < jobs.length ? anyRow([...new Set(rows)], job) : { type: 'empty' }); continue;
    }
    if (label === '링크') { set(anyRow(person.of('LINK'), 'url')); continue; }
    if (/^\d+\.\s/.test(label)) set({ type: 'empty' });
  }
  return truth;
}

// ---- 그린하우스(당근) ----
function greenhouse(fields, person) {
  const truth = {}; const personal = person.of('PERSONAL')[0];
  for (const field of fields) {
    const label = clean(field.label), set = value => { if (value) truth[field.n] = value; };
    const single = { 이름: 'fullName', 전화번호: 'phone', 이메일: 'email' }[label];
    if (single) set(item(personal, single));
    else if (label === '보훈 대상') set(choice(personal, 'veteranStatus', field.options));
    else if (label === '장애 사항') set(choice(personal, 'disabilityStatus', field.options, (value, option) => value === '비대상' && option === '해당 없음'));
  }
  return truth;
}

const frames = { greeting, toss, greenhouse };
// 조정용(dev)과 최종 시험용(test). 그린하우스는 정답 규칙을 만들 때 다른 사이트를 참고하지 않은 틀이라 전부 시험용이다.
const DEV = new Set(['greeting-daou', 'greeting-enf', 'greeting-starship', 'toss']);
const tasks = [];
for (const file of readdirSync(dataDir).filter(name => /^survey-.*\.json$/.test(name)).sort()) {
  const survey = JSON.parse(readFileSync(path.join(dataDir, file), 'utf8'));
  const frame = survey.name.startsWith('greeting') ? 'greeting' : survey.name.startsWith('toss') ? 'toss' : survey.name.startsWith('greenhouse') ? 'greenhouse' : null;
  if (!frame) continue; // 정답 표시를 아직 붙이지 않은 틀
  const fields = logicalFields(survey);
  for (const applicant of applicants) {
    const person = resume(applicant);
    const truth = frames[frame](fields, person);
    tasks.push({ id: `${survey.name}__${applicant.id}`, site: survey.name, frame, applicant: applicant.id, split: DEV.has(survey.name) ? 'dev' : 'test', screen: `screen-${survey.name}.png`, pageHeight: survey.page.height,
      items: person.items, fields, truth });
  }
}
writeFileSync(outFile, JSON.stringify(tasks));
const bySite = {};
for (const task of tasks) { const row = bySite[task.site] ??= { fields: task.fields.length, tasks: 0, item: 0, option: 0, empty: 0 }; row.tasks++; for (const value of Object.values(task.truth)) row[value.type]++; }
for (const [site, row] of Object.entries(bySite)) console.log(site.padEnd(20), `논리 칸 ${row.fields}`, `문제 ${row.tasks}`, `정답: 이력 ${row.item} 선택지 ${row.option} 비움 ${row.empty}`, `칸당 채점 비율 ${Math.round((row.item + row.option + row.empty) / (row.fields * row.tasks) * 100)}%`);
console.log('total tasks', tasks.length, 'scored', tasks.reduce((sum, task) => sum + Object.keys(task.truth).length, 0));

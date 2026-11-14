import { mrsTarget, readMrsStep, mrsHash } from './mrs-transfer.mjs';

const require = (ok, code = 'PC_INPUT_MRS_SCHEMA_CHANGED') => { if (!ok) throw Error(code); };
const cache = new WeakMap();
const groups = [
  {id:1000005,title:'자격증',scope:'자격',path:'licenseGroupAnswer.licenseAnswers',inline:true,fields:[
    [1136,'자격증','licenseInfo','catalog'],[1137,'자격증','organization','text'],
    [1138,'자격증','registNumber','text'],[1139,'자격증','acquireDate','single_date'],
    [1000010,'자격증','licenseScore.score','number'],[1000011,'자격증','licenseScore.perfectScore','number'],
  ]},
  {id:165,title:'공인외국어시험',scope:'어학',path:'languageGroupAnswer.languageExamAnswers',inline:true,fields:[
    [1163,'공인외국어시험','languageExamInfo','catalog'],[1164,'공인외국어시험','registNumber','text'],
    [1165,'공인외국어시험','examDate','single_date'],[1000008,'공인외국어시험','examScore.score','number'],
    [1000009,'공인외국어시험','examScore.perfectScore','number'],
  ]},
  {id:169,title:'컴퓨터활용능력',scope:'역량',path:'softwareSkillGroupAnswer.softWareSkillAnswers',inline:true,fields:[
    [1175,'컴퓨터활용능력','softwareCategoryCodeSn','dropdown'],[1176,'컴퓨터활용능력','softwareName','text'],
    [1177,'컴퓨터활용능력','softwareLevelCodeSn','tab'],[1178,'컴퓨터활용능력','usedPeriod','dropdown'],
  ]},
  {id:140,title:'고등학교',scope:'학력',path:'highSchoolGroupAnswers',fields:[
    [1033,'졸업구분','graduationTypeCode','tab'],
    [1031,'학교정보','highSchoolAcademy.academyCodeName','school'],
    [1034,'학교정보','highSchoolAcademy.locationCode','dropdown'],
    [1035,'학교정보','highSchoolAcademy.highschoolCategoryCode','dropdown'],
    [1036,'학교정보','highSchoolAcademy.dayOrNight','tab'],
    [1032,'재학기간','enrollmentPeriod.startDate','month',0],
    [1032,'재학기간','enrollmentPeriod.endDate','month',1],
  ]},
  { id: 141, title: '대학교', scope: '학력', path: 'collegeGroupAnswers', fields: [
    [1038, '학위구분', 'degreeTypeCode', 'tab'],
    [1042, '학교정보', 'academy.academyCodeName', 'school'],
    [1043, '학교정보', 'academy.locationCode', 'dropdown'],
    [1044, '학교정보', 'academy.headOrBranch', 'tab'],
    [1039, '재학기간', 'enrollmentPeriod.startDate', 'month', 0],
    [1039, '재학기간', 'enrollmentPeriod.endDate', 'month', 1],
    [1041, '졸업구분', 'graduationTypeCode', 'tab'],
    [1040, '입학구분', 'entranceTypeCode', 'tab'],
    [110103,'학업성적','collegeGrade.score','number'],
    [110104,'학업성적','collegeGrade.perfectScore','dropdown'],
  ],majorPath:'collegeMajorList',majorFields:[
    [1047,'전공','majorCodeName','major'],[110106,'전공','majorTypeCode','tab'],
    [110107,'전공','majorCategoryCode','dropdown'],[110108,'전공','dayOrNight','tab'],
    [120000,'전공','majorGrade.score','number'],[120001,'전공','majorGrade.perfectScore','dropdown'],
    [120014,'전공','rankingAndHeadCount.ranking','number'],[120015,'전공','rankingAndHeadCount.headcount','number'],
  ]},
  {id:142,title:'대학원',scope:'학력',path:'graduateSchoolGroupAnswers',fields:[
    [1052,'학위구분','degreeTypeCode','tab'],[1056,'학교정보','academy.academyCodeName','school'],
    [1057,'학교정보','academy.locationCode','dropdown'],[1058,'학교정보','academy.headOrBranch','tab'],
    [1053,'재학기간','enrollmentPeriod.startDate','month',0],[1053,'재학기간','enrollmentPeriod.endDate','month',1],
    [1055,'졸업구분','graduationTypeCode','tab'],[1054,'입학구분','entranceTypeCode','tab'],
    [110205,'학업성적','graduateSchoolGrade.score','number'],[110206,'학업성적','graduateSchoolGrade.perfectScore','dropdown'],
  ],majorPath:'graduateSchoolMajorList',majorFields:[
    [1061,'전공','majorCodeName','major'],[110210,'전공','majorTypeCode','tab'],
    [110211,'전공','majorCategoryCode','dropdown'],[110212,'전공','dayOrNight','tab'],
    [120006,'전공','majorGrade.score','number'],[120007,'전공','majorGrade.perfectScore','dropdown'],
    [120008,'전공','rankingAndHeadCount.ranking','number'],[120009,'전공','rankingAndHeadCount.headcount','number'],
  ]},
  { id: 153, title: '직장경력', scope: '경력', path: 'careerGroupAnswers', fields: [
    [1116, '고용형태', 'careerCriteriaCodeSn', 'dropdown'],
    [110804, '근무기간', 'workingPeriodAnswer.workingStatusCode', 'tab'],
    [110805, '근무기간', 'workingPeriodAnswer.workingPeriod.startDate', 'day', 0],
    [110805, '근무기간', 'workingPeriodAnswer.workingPeriod.endDate', 'day', 1],
    [1117, '회사명', 'company', 'company'],
    [1119, '부서', 'department', 'text'],
    [1120, '직급', 'position', 'text'],
    [1121, '담당업무', 'assignedTask', 'text'],
    [1122, '퇴직사유', 'retirementReason', 'text'],
    [1126, '업무요약 및 성과', 'comment', 'text'],
  ] },
  {id:170,title:'수상경력',scope:'수상',path:'awardAnswers',fields:[
    [1179,'상훈명','awardName','text'],[1180,'수여기관','organization','text'],
    [1181,'발급일','awardDate','single_date'],[1182,'상세 내용','comment','text'],
  ]},
  {id:171,title:'교육이수사항',scope:'교육',path:'educationAnswers',fields:[
    [1183,'교육명','educationName','text'],[1185,'교육기관명','organization','text'],
    [1184,'이수기간','educationPeriod.startDate','month',0],[1184,'이수기간','educationPeriod.endDate','month',1],
    [1186,'교육시간','time','number'],[1187,'교육과정','comment','text'],
  ]},
  {id:172,title:'학내외활동',scope:'활동',path:'activityAnswers',fields:[
    [1141,'활동구분','activityCategorySn','dropdown'],[1142,'기관 및 조직명','organization','text'],
    [1145,'활동기간','activityPeriod.startDate','month',0],[1145,'활동기간','activityPeriod.endDate','month',1],
    [1143,'역할','role','text'],[1144,'상세 내용','contents','text'],
  ]},
  {id:167,title:'해외경험',scope:'해외경험',path:'overseasExperienceAnswers',fields:[
    [1171,'해외경험 목적','overseaPurposeCodeSn','dropdown'],[1172,'국가선택','overseaCountryCode','dropdown'],
    [1173,'해외경험 기간','period.startDate','day',0],[1173,'해외경험 기간','period.endDate','day',1],
    [1174,'상세 내용','comment','text'],
  ]},
];
const flatten = item => [item, ...(item.childrenItemList || []).flatMap(flatten)];

/** 번호는 MRS의 항목 종류다. 공고별 ID·선택 코드·정답은 현재 양식 설정에서 읽는다. */
export function mrsComplexCatalog(config) {
  const all = flatten(config.item);
  return groups.flatMap(group => {
    const matches = all.filter(i => i.itemSn === group.id && i.activeStatus === 'ACTIVE');
    if (!matches.length) return [];
    require(matches.length === 1 && matches[0].title === group.title && Number.isSafeInteger(matches[0].sn));
    const items = flatten(matches[0]);
    const parse=definitions=>definitions.flatMap(([id, wrapper, path, mode, part]) => {
      const found = items.filter(i => i.itemSn === id && i.activeStatus === 'ACTIVE');
      if (!found.length) return [];
      require(found.length === 1);
      const i = found[0], q = i.singleSelectQuestion;
      const options = q?.contentList.filter(c => c.activeStatus === 'ACTIVE').map(c => ({label:c.label, value:c.value})) || [];
      if (['tab','dropdown'].includes(mode)) require(i.questionType === 'SINGLE_SELECT' &&
        q.questionSelectType === (mode === 'tab' ? 'TAB' : 'DROP_DOWN') && options.length > 0 &&
        options.every(o => typeof o.label === 'string' && o.label && typeof o.value === 'string') &&
        new Set(options.map(o => o.label)).size === options.length && new Set(options.map(o => o.value)).size === options.length);
      const singleDate=mode==='single_date';
      if (['month','day','single_date'].includes(mode)) {
        require(i.questionType === 'DATE' && i.dateQuestion.questionDateType === (singleDate?'SINGLE':'PERIOD') &&
          ['YEAR_MONTH','YEAR_MONTH_DAY'].includes(i.dateQuestion.questionDateFormat));
        const parts=[...i.dateQuestion.contentList].sort((a,b)=>a.sortOrder-b.sortOrder);
        require(parts.length===(singleDate?1:2)&&parts.every((c,index)=>c.sortOrder===index&&typeof c.placeholder==='string'&&c.placeholder.length>0));
        if(singleDate)part=0;
        mode=i.dateQuestion.questionDateFormat==='YEAR_MONTH'?'month':'day';
      }
      if (['school','company','major','catalog'].includes(mode)) require(i.questionType === 'SEARCH');
      if (mode === 'text') require(i.questionType === 'TEXT'||i.questionType==='DESCRIPTIVE'&&
        i.descriptiveQuestion?.questionDescriptiveType==='SINGLE_INPUT_MULTI_LINE'&&i.descriptiveQuestion.contentList.length===1);
      if (mode === 'number') require(i.questionType === 'NUMBER');
      const multiline=i.questionType==='DESCRIPTIVE'?i.descriptiveQuestion.contentList[0]:null;
      const placeholder = ['month','day'].includes(mode) ? i.dateQuestion.contentList.find(c => c.sortOrder === part)?.placeholder
        : i.searchQuestion?.placeholder ?? q?.placeholder ?? i.textQuestion?.placeholder ?? multiline?.placeholder ?? i.numberQuestion?.placeholder ?? null;
      const sameDatePlaceholder=!singleDate&&['month','day'].includes(mode)&&i.dateQuestion.contentList.length===2&&
        i.dateQuestion.contentList.every(c=>c.placeholder===placeholder);
      return [{id, wrapper, path, mode, options, placeholder, part:part ?? null,...(group.inline?{inline:true}:{}),
        ...(sameDatePlaceholder?{sameDatePlaceholder:true}:{}),...(singleDate?{singleDate:true}:{}),
        title: ['month','day'].includes(mode) ? placeholder+(sameDatePlaceholder?(part===0?' 시작':' 종료'):'') : i.title,
        maxLength: mode === 'text' && (multiline||i.textQuestion.maxLengthActiveStatus === 'ACTIVE') ? (multiline?.maxLength??i.textQuestion.maxLength) : null,
        // 공식 어학시험 컴포넌트는 설정에 directInputStatus가 있어도 임의 시험 등록을 허용하지 않는다.
        // 전공도 사이트가 직접 등록을 허용하면 목록에 없는 이름을 승인 원문 그대로 등록한다(2026-11-14 윈스: 학부 이름이 목록에 없어 중단).
        direct: ['company','catalog','major'].includes(mode) && group.id!==165 && i.searchQuestion.directInputStatus === 'ACTIVE'}];
    });
    // 화면이 묶음을 상위 항목 번호의 영역에 그리는 경우(공인외국어시험)를 위해 상위 번호도 알려 준다. 화면 대조는 규약이 한다.
    const parents=all.filter(i=>(i.childrenItemList||[]).includes(matches[0]));
    return [{...group,sn:matches[0].sn,...(parents.length===1&&Number.isSafeInteger(parents[0].sn)?{parentSn:parents[0].sn}:{}),
      fields:parse(group.fields),majorFields:parse(group.majorFields||[])}];
  });
}

/** 페이지 안에서 실행되는 작은 DOM 어댑터. CSS 해시나 화면 좌표는 사용하지 않는다. */
export function mrsFieldBox(row, spec) {
  if(spec.inline)return row;
  const candidates = [...row.querySelectorAll('span[aria-hidden="true"]')].filter(s => s.textContent.trim() === spec.wrapper &&
    s.nextElementSibling?.querySelector(':scope > p')?.textContent.trim() === spec.wrapper).map(s => s.parentElement);
  if(candidates.length!==1)return null;
  if(spec.majorIndex===undefined)return candidates[0];
  const content=candidates[0].children[2];
  const rows=content?[...content.querySelectorAll('div')].filter(c=>c.querySelector(':scope > button > svg')&&
    c.querySelector(':scope > button')?.textContent.trim()==='').map(c=>c.querySelector(':scope > div')):[];
  return rows.every(Boolean)?rows[spec.majorIndex]||null:null;
}
export function mrsMajorFields(group,index){
  require(Number.isSafeInteger(index)&&index>=0&&index<20);
  return group.majorFields.map(spec=>({...spec,majorIndex:index,path:`${group.majorPath}.${index}.${spec.path}`}));
}
export function mrsMajorBox(row){
  const found=[...row.querySelectorAll('span[aria-hidden="true"]')].filter(s=>s.textContent.trim()==='전공'&&s.nextElementSibling?.querySelector(':scope > p')?.textContent.trim()==='전공');
  return found.length===1?found[0].parentElement:null;
}
export function mrsMajorRows(box){
  const content=box?.children[2];
  if(!content)return [];
  const rows=[...content.querySelectorAll('div')].filter(c=>c.querySelector(':scope > button > svg')&&
    c.querySelector(':scope > button')?.textContent.trim()==='').map(c=>c.querySelector(':scope > div'));
  return rows.every(Boolean)?rows:[];
}
export function mrsDomValue(box, spec) {
  if (!box?.isConnected || !box.checkVisibility({visibilityProperty:true})) return null;
  if (['month','day','text','number'].includes(spec.mode)) {
    const inputs = [...box.querySelectorAll('input,textarea')].filter(e => spec.mode==='number'
      ? e.name.endsWith('.'+spec.path) : e.placeholder === spec.placeholder);
    const index=spec.sameDatePlaceholder?spec.part:0;
    if (inputs.length !== (spec.sameDatePlaceholder?2:1) || !inputs[index] || inputs[index].disabled || inputs[index].readOnly) return null;
    // 숫자 칸은 넣은 값을 '1,600'처럼 세 자리마다 쉼표로 바꿔 보여 준다(2026-11-14 윈스 교육시간). 자리 구분이 정확한 표기만 같은 수로 읽는다.
    if (spec.mode==='number' && /^[1-9][0-9]{0,2}(?:,[0-9]{3})+(?:\.[0-9]+)?$/.test(inputs[index].value)) return inputs[index].value.replaceAll(',', '');
    return ['text','number'].includes(spec.mode) ? inputs[index].value : inputs[index].value.replaceAll('.', '-');
  }
  if (spec.mode === 'tab') {
    const buttons = [...box.querySelectorAll('li > button')].filter(e => spec.options.some(o => o.label === e.textContent.trim()));
    if (buttons.length !== spec.options.length || buttons.some(e => e.disabled)) return null;
    const chosen = buttons.filter(e => e.classList.contains('ats-b1-bold'));
    return chosen.length === 1 ? chosen[0].textContent.trim() : null;
  }
  if (spec.mode === 'dropdown') {
    const buttons = [...box.querySelectorAll('button')].filter(e => !e.closest('li,[id="dropdown-body"]') &&
      (e.textContent.trim() === spec.placeholder || spec.options.some(o => o.label === e.textContent.trim())));
    if (buttons.length !== 1 || buttons[0].disabled) return null;
    const label = buttons[0].textContent.trim();
    return label === spec.placeholder ? '' : label;
  }
  // 검색어는 선택값이 아니다. 선택 뒤 나타나는 이름 칩만 완료 값으로 인정한다.
  const searching = [...box.querySelectorAll('input')].some(e => e.placeholder === spec.placeholder);
  if (searching) return '';
  const chips = [...box.querySelectorAll('div > p')].filter(p => p.nextElementSibling?.tagName.toLowerCase() === 'svg' &&
    p.parentElement.children.length === 2 && !p.closest('button'));
  return chips.length === 1 ? chips[0].textContent.trim() : null;
}
export function mrsCanonicalDate(value, mode, part = 0) {
  require(typeof value === 'string' && (mode === 'month' ? /^\d{4}-(0[1-9]|1[0-2])$/ : /^\d{4}-(0[1-9]|1[0-2])-([0-2][0-9]|3[01])$/).test(value), 'PC_INPUT_DATE_PRECISION_REQUIRED');
  // MRS 기간의 연월 시작은 1일, 종료는 해당 월 말일로 직렬화한다.
  const day = mode === 'month' && part === 1
    ? String(new Date(Date.UTC(Number(value.slice(0,4)),Number(value.slice(5,7)),0)).getUTCDate()) : '01';
  const full = mode === 'month' ? value + '-' + day : value;
  require(new Date(full + 'T00:00:00Z').toISOString().slice(0,10) === full, 'PC_INPUT_DATE_INVALID');
  return full + 'T09:00';
}

/** 연월 칸에만 날짜 정밀도를 투영한다. 원문과 원문 해시는 별도로 보존한다. */
export function mrsComplexProjection(text,spec){
  if(spec.mode!=='month')return text;
  if(/^\d{4}-\d{2}-\d{2}$/.test(text))mrsCanonicalDate(text,'day');
  const value=/^\d{4}-\d{2}-\d{2}$/.test(text)?text.slice(0,7):text;
  mrsCanonicalDate(value,'month',spec.part);return value;
}

export async function readMrsComplex(target) {
  const value = await target.handle.evaluate(mrsDomValue, target.mrsComplex);
  require(value !== null, 'PC_INPUT_MRS_FIELD_CHANGED');
  return {value, empty:value === '', hash:mrsHash(JSON.stringify(value))};
}
export async function verifyMrsComplex(target) {
  const current=await target.row.evaluateHandle(mrsFieldBox,target.mrsComplex);
  try{require(await current.evaluate((box,expected)=>box?.isConnected&&box===expected,target.handle),'PC_INPUT_MRS_FIELD_CHANGED');}
  finally{await current.dispose();}
  if(target.mrsRowIdentity){
    const {sn,title,index}=target.mrsRowIdentity;
    const container=await target.row.ownerFrame().then(f=>f.locator(`[id="${sn}"]`).elementHandle());
    require(container,'PC_INPUT_MRS_FIELD_CHANGED');
    const rows=await container.evaluateHandle(mrsRowElements,title);
    try{require(await rows.evaluate((list,{row,index})=>list[index]===row,{row:target.row,index}),'PC_INPUT_MRS_FIELD_CHANGED');}
    finally{await rows.dispose();await container.dispose();}
  }
}

// 두 행 이상이면 MRS는 기존 제목에도 1, 2 번호를 붙인다. 번호와 실제 행 인덱스를 함께 확인한다.
export function mrsRowElements(container,title) {
  const base='- '+title;
  const rows=[...container.children].filter(c=>{const t=c.querySelector(':scope > div > p[mandatorytype]')?.textContent.trim();
    return t===base || t?.startsWith(base+' ')&&/^[1-9][0-9]*$/.test(t.slice(base.length+1));});
  if(rows.length)return rows.every((r,i)=>{const t=r.querySelector(':scope > div > p[mandatorytype]').textContent.trim();return t===base&&rows.length===1||t===base+' '+(i+1);})?rows:[];
  // 한 줄 반복 양식: 공개 제목 미러 안에서 삭제 버튼과 입력 묶음이 형제인 행만 사용한다.
  const mirrors=[...container.querySelectorAll('span[aria-hidden="true"]')].filter(e=>e.textContent.trim()===title&&
    e.nextElementSibling?.querySelector(':scope > p')?.textContent.trim()===title);
  if(mirrors.length!==1)return [];
  const content=mirrors[0].parentElement.children[2];if(!content)return [];
  const inline=[...content.querySelectorAll('div')].filter(e=>e.querySelector(':scope > button > svg')&&
    e.querySelector(':scope > button')?.textContent.trim()===''&&e.querySelector(':scope > div input'));
  return inline.map(e=>e.querySelector(':scope > div'));
}

/** 현재 설정·이름이 있는 행·제목이 모두 일치하는 칸만 공개한다. */
export async function captureMrsComplex(page) {
  let target;
  try { target = mrsTarget(page.url()); } catch { return null; }
  if (!['2','3'].includes(target.step)) return null;
  let cached = cache.get(page);
  if (!cached || cached.url !== page.url()) {
    cached = {url:page.url(), config:await readMrsStep(page,target,'config'), before:await readMrsStep(page,target)};
    cache.set(page,cached);
  }
  const fields=[], targets=new Map(), descriptors=[], rows=[], controls=[], controlTargets=new Map();
  try {
    for (const group of mrsComplexCatalog(cached.config)) {
      const container = await page.locator(`[id="${group.sn}"]`).elementHandle();
      if (!container) continue;
      const rowList=await container.evaluateHandle(mrsRowElements,group.title);
      const rowCount=await rowList.evaluate(rows=>rows.length);
      require(rowCount<=20,'PC_FORM_TOO_LARGE');
      for (let index=0;index<rowCount;index++) {
        const row = (await rowList.evaluateHandle((rows,index)=>rows[index],index)).asElement();
        rows.push(row);
        require(row);
        const majorCount=await row.evaluate((r)=>{
          const mirrors=[...r.querySelectorAll('span[aria-hidden="true"]')].filter(s=>s.textContent.trim()==='전공'&&s.nextElementSibling?.querySelector(':scope > p')?.textContent.trim()==='전공');
          if(mirrors.length!==1)return 0;
          return [...(mirrors[0].parentElement.children[2]?.querySelectorAll('div')||[])].filter(c=>c.querySelector(':scope > button > svg')&&c.querySelector(':scope > button')?.textContent.trim()==='').length;
        });
        require(majorCount<=20,'PC_FORM_TOO_LARGE');
        const specs=[...group.fields,...Array.from({length:majorCount},(_,i)=>mrsMajorFields(group,i)).flat()];
        for(const spec of specs) {
          const handle=(await row.evaluateHandle(mrsFieldBox,spec)).asElement();
          if(!handle) continue;
          const value=await handle.evaluate(mrsDomValue,spec);
          if(value===null){await handle.dispose();continue;}
          const name=`${group.path}.${index}.${spec.path}`, ref='mc_'+mrsHash(name).slice(0,24);
          const label=`${group.scope} ${index+1} ${group.title} ${spec.majorIndex===undefined?'':`전공 ${spec.majorIndex+1} `}${spec.title}`;
          const meta={platformBinding:{platform:'mrs2',name,minLength:null},complex:spec};
          const field={ref,kind:'TEXT',label,required:false,maxLength:spec.maxLength,lengthUnit:spec.maxLength===null?null:'UTF16',filePurpose:null,accept:[],maxBytes:null,options:[],controlType:'INPUT'};
          const t={handle,row,meta,field,frame:page.mainFrame(),url:page.url(),mrsComplex:spec,mrsRowPath:group.path+'.'+index+'.',
            mrsRowIdentity:{sn:group.sn,title:group.title,index},
            defaultChoice:(!cached.before.stepResumeItemAnswerDto[group.path]?.[index] || spec.majorIndex!==undefined&&
              !cached.before.stepResumeItemAnswerDto[group.path]?.[index]?.[group.majorPath]?.[spec.majorIndex]) && ['tab','dropdown'].includes(spec.mode),
            state:{value,empty:value==='',hash:mrsHash(JSON.stringify(value))}};
          fields.push(field);targets.set(ref,t);descriptors.push({mrsComplex:name,meta});
        }
        if(group.majorFields.length){
          const majorBox=(await row.evaluateHandle(mrsMajorBox)).asElement();
          // 전공 내용 안의 선택 버튼을 추가 버튼으로 착각하지 않도록 정확한 텍스트로 한정한다.
          const handle=majorBox&&(await majorBox.evaluateHandle(box=>{const bs=[...box.querySelectorAll('button')].filter(b=>b.type==='button'&&b.textContent.trim()==='추가하기');return bs.length===1?bs[0]:null;})).asElement();
          if(handle&&await handle.isVisible()){
            const ref=`mrs_major_${group.id}_${index}`,meta={type:'button',disabled:false,formAction:null,formMethod:null,label:'학력 추가',mrsGroup:group.id,majorFor:index};
            controls.push({ref,action:'ADD_ROW',label:`학력 추가`});
            controlTargets.set(ref,{handle,meta,frame:page.mainFrame(),url:page.url(),mrsRepeat:{group,count:majorCount,container:majorBox,nested:true}});
            descriptors.push({button:ref,meta,count:majorCount});
          }else{await handle?.dispose();await majorBox?.dispose();}
        }
      }
      await rowList.dispose();
      // 빈 행 추가는 중앙 ADD_ROW 승인으로 한 번만 실행한다.
      const add=(await container.evaluateHandle((e,title)=>{
        const empty=[...e.querySelectorAll(':scope > button')].filter(b=>b.textContent.trim()===title);
        const footer=[...e.children].filter(d=>d.tagName==='DIV' && !d.querySelector('p[mandatorytype]') &&
          d.querySelector(':scope > div > svg') && d.querySelector(':scope > div > p')?.textContent.trim()===title);
        return empty.length+footer.length===1 ? (empty[0]||footer[0]) : null;
      },group.title)).asElement();
      if(add && await add.isVisible()) {
        const ref='mrs_add_'+group.id, meta={type:'button',disabled:false,formAction:null,formMethod:null,label:group.scope+' 추가',mrsGroup:group.id};
        controls.push({ref,action:'ADD_ROW',label:group.scope+' 추가'});
        controlTargets.set(ref,{handle:add,meta,frame:page.mainFrame(),url:page.url(),mrsRepeat:{group,count:rowCount,container}});
        descriptors.push({button:ref,meta,count:rowCount});
      } else {await add?.dispose();await container.dispose();}
    }
    return {fields,targets,descriptors,rows,controls,controlTargets};
  } catch(error) {await Promise.all([...targets.values()].map(t=>t.handle.dispose()));await Promise.all(rows.map(r=>r.dispose()));throw error;}
}

export async function applyMrsComplex(page,target,text,check) {
  const spec=target.mrsComplex;
  await verifyMrsComplex(target);
  require(typeof text==='string'&&text.length>0,'PC_INPUT_MRS_VALUE_REQUIRED');
  if(['tab','dropdown'].includes(spec.mode)) require(spec.options.filter(o=>o.label===text).length===1,'PC_INPUT_OPTION_REQUIRES_REVIEW');
  if(['month','day'].includes(spec.mode)) mrsCanonicalDate(text,spec.mode,spec.part);
  if((await readMrsComplex(target)).value===text) return;
  await check();
  if(['text','month','day','number'].includes(spec.mode)) {
    if(spec.mode==='number')require(/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(text)&&Number.isFinite(Number(text)),'PC_INPUT_NUMBER_INVALID');
    const inputs=await target.handle.$$(spec.mode==='number'?`input[name$=${JSON.stringify('.'+spec.path)}]`:`input[placeholder=${JSON.stringify(spec.placeholder)}],textarea[placeholder=${JSON.stringify(spec.placeholder)}]`);
    try {require(inputs.length===(spec.sameDatePlaceholder?2:1),'PC_INPUT_MRS_FIELD_CHANGED');
      const input=inputs[spec.sameDatePlaceholder?spec.part:0];require(input,'PC_INPUT_MRS_FIELD_CHANGED');
      await input.fill(['text','number'].includes(spec.mode)?text:text.replaceAll('-','.'),{timeout:5000});await input.press('Tab');
    } finally {await Promise.all(inputs.map(input=>input.dispose()));}
  } else if(spec.mode==='tab') {
    const handles=await target.handle.$$('li > button');
    try {const matched=[];for(const h of handles)if((await h.textContent()).trim()===text)matched.push(h);require(matched.length===1);await centerMrsControl(matched[0]);await matched[0].click({timeout:5000});} finally {await Promise.all(handles.map(h=>h.dispose()));}
  } else if(spec.mode==='dropdown') {
    const handles=await target.handle.$$('button');
    try {const matched=[];for(const h of handles)if(await h.evaluate((e,s)=>!e.closest('li,[id="dropdown-body"]')&&(e.textContent.trim()===s.placeholder||s.options.some(o=>o.label===e.textContent.trim())),spec))matched.push(h);require(matched.length===1);await centerMrsControl(matched[0]);await matched[0].click({timeout:5000});} finally {await Promise.all(handles.map(h=>h.dispose()));}
    await chooseMrsOption(target.handle,text,false,check);
  } else {
    const input=await target.handle.$(`input[placeholder=${JSON.stringify(spec.placeholder)}]`);require(input);
    try {
      // 실패한 검색어만 남은 제어는 같은 문자열 fill로 재검색되지 않을 수 있다.
      // 선택 칩이 없는 이 경로에서만 검색어를 비운 뒤 같은 승인 원문을 다시 조회한다.
      if(await input.inputValue()===text){
        await input.fill('',{timeout:5000});
        // 공식 검색 UI는300ms 뒤 검색어를 반영한다. 빈 검색 상태 반영 전에 원문을 넣으면 같은 실패 캐시만 남는다.
        await new Promise(resolve=>setTimeout(resolve,400));await check();
      }
      await input.fill(text,{timeout:5000});
    } finally {await input.dispose();}
    await chooseMrsOption(target.handle,text,spec.direct,check);
  }
  // 검색 결과 클릭 뒤 입력칸이 선택 칩으로 바뀌는 렌더는 비동기다.
  // 같은 행/셀의 값만 잠깐 다시 읽으며 검색·클릭을 반복하지 않는다.
  const until=Date.now()+(['school','company','major','catalog'].includes(spec.mode)?2500:0);
  let actual;
  do{
    await verifyMrsComplex(target);actual=(await readMrsComplex(target)).value;
    if(actual===text)break;
    if(Date.now()>=until)break;
    await check();await new Promise(r=>setTimeout(r,50));
  }while(true);
  require(actual===text,'PC_EXACT_FILL_MISMATCH');
}
/** 하단 고정 저장 막대가 제어를 가리면 클릭이 막힌다. 누를 제어만 화면 가운데로 즉시 옮긴다. */
async function centerMrsControl(handle){
  await handle.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
}
async function chooseMrsOption(box,text,direct,check) {
  const until=Date.now()+15000;let seen=[];
  do {
    const options=await box.$$('[id="dropdown-body"] button');
    try {
      const matches=[],create=[];seen=[];
      for(const o of options) if(await o.isVisible()) {
        const value=(await o.textContent()).trim();seen.push(value);
        if(value===text)matches.push(o);
        if(value===`'${text}'등록하기`)create.push(o);
      }
      require(matches.length<=1,'PC_INPUT_SEARCH_AMBIGUOUS');
      const selected=matches.length===1?matches[0]:direct&&create.length===1?create[0]:null;
      if(selected){await check();await selected.click({timeout:5000});return;}
    } finally {await Promise.all(options.map(o=>o.dispose()));}
    await new Promise(r=>setTimeout(r,100));
  }while(Date.now()<until);
  // 일치하는 항목이 없을 때 사이트가 보여 준 공개 목록 이름만 남겨, 승인 자료의 이름을 맞출 수 있게 한다.
  throw Object.assign(Error('PC_INPUT_SEARCH_REQUIRES_REVIEW'),{searchOptions:seen.slice(0,12).map(v=>v.slice(0,60))});
}

export async function verifyMrsRepeat(target) {
  const {group,count,container,nested}=target.mrsRepeat;
  if(nested){
    require(await container.evaluate((box,{add,count})=>box.isConnected&&box.contains(add)&&add.textContent.trim()==='추가하기'&&
      [...(box.children[2]?.querySelectorAll('div')||[])].filter(c=>c.querySelector(':scope > button > svg')&&c.querySelector(':scope > button')?.textContent.trim()==='').length===count,{add:target.handle,count}),'PC_INPUT_CONTROL_CHANGED');
    return;
  }
  const rows=await container.evaluateHandle(mrsRowElements,group.title);
  try{require(await rows.evaluate(r=>r.length)===count && await container.evaluate((e,add)=>e.isConnected&&add.isConnected&&e.contains(add),target.handle),'PC_INPUT_CONTROL_CHANGED');}
  finally{await rows.dispose();}
}

/** 승인된 표시값과 사이트 코드/날짜가 일치할 때만 저장에 포함한다. */
export function mrsComplexStored(value,spec) {
  if(value==null) return '';
  if(['tab','dropdown'].includes(spec.mode)) {
    const matches=spec.options.filter(o=>o.value===String(value));require(matches.length===1,'PC_DRAFT_INPUT_NOT_READY');return matches[0].label;
  }
  if(['month','day'].includes(spec.mode)) {
    require(typeof value==='string','PC_DRAFT_INPUT_NOT_READY');
    const display=value.slice(0,spec.mode==='month'?7:10),canonical=mrsCanonicalDate(display,spec.mode,spec.part);
    // 저장 요청은 T09:00, 조회 응답은 동일한 날짜만 반환한다. 다른 일자/시각은 허용하지 않는다.
    require(value===canonical || value===canonical.slice(0,10),'PC_DRAFT_INPUT_NOT_READY');return display;
  }
  if(['school','company','major','catalog'].includes(spec.mode)) {
    if(value.code==null&&value.name==null)return '';
    // 직접 등록한 전공은 목록 번호가 없을 수 있다. 직접 등록을 허용한 칸에서만 번호 없는 값을 받는다.
    const directMajor=spec.mode==='major'&&spec.direct===true;
    require((typeof value.code==='string'||directMajor&&value.code==null)&&typeof value.name==='string'&&value.name.length>0&&
      (!['school','major'].includes(spec.mode)||directMajor||/^[1-9][0-9]*$/.test(value.code)), 'PC_DRAFT_SEARCH_SELECTION_INVALID');
    require(value.collegeCode==null||value.collegeCode===value.code,'PC_DRAFT_SEARCH_SELECTION_INVALID');
    require(value.collegeName==null||value.collegeName===value.name,'PC_DRAFT_SEARCH_SELECTION_INVALID');
    return value.name;
  }
  if(spec.mode==='number'){
    require((typeof value==='number'||typeof value==='string')&&/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(String(value))&&Number.isFinite(Number(value)),'PC_DRAFT_INPUT_NOT_READY');
    // 사이트는 저장한 정수 점수를 '450.0'처럼 소수 0을 붙여 돌려준다(2026-11-12 실제 저장 상태). 값이 같은 표기만 정수로 본다.
    return String(value).replace(/^((?:0|[1-9][0-9]*))\.0+$/,'$1');
  }
  require(typeof value==='string','PC_DRAFT_INPUT_NOT_READY');return value;
}

export function confirmedMrsComplex(config,name) {
  const found=mrsComplexCatalog(config).filter(g=>typeof name==='string'&&name.startsWith(g.path+'.'));
  require(found.length===1,'PC_DRAFT_MRS_UNSUPPORTED');const group=found[0];
  const match=/^(0|[1-9][0-9]?)\.(.+)$/.exec(name.slice(group.path.length+1));require(match,'PC_DRAFT_MRS_UNSUPPORTED');
  const nested=group.majorPath&&new RegExp('^'+group.majorPath+'\\.(0|[1-9][0-9]?)\\.').exec(match[2]);
  const spec=[...group.fields,...(nested?mrsMajorFields(group,Number(nested[1])):[])].find(f=>f.path===match[2]);
  require(spec,'PC_DRAFT_MRS_UNSUPPORTED');return spec;
}

/** MRS 반복 항목의 칸이 중앙 승인 이력의 어느 공식 구분·필드인지 알려 준다. 값이나 이력은 정하지 않는다. */
const profileFields={
  careerGroupAnswers:['경력',{careerCriteriaCodeSn:'employmentType','workingPeriodAnswer.workingStatusCode':'workingStatus',
    'workingPeriodAnswer.workingPeriod.startDate':'startDate','workingPeriodAnswer.workingPeriod.endDate':'endDate',
    company:'company',department:'department',position:'jobTitle',assignedTask:'duties',retirementReason:'retirementReason'}],
  'licenseGroupAnswer.licenseAnswers':['자격',{licenseInfo:'name',organization:'issuer',registNumber:'certificateNumber',acquireDate:'acquiredDate'}],
  'languageGroupAnswer.languageExamAnswers':['어학',{languageExamInfo:'testName',registNumber:'registrationNumber',examDate:'testDate','examScore.score':'score'}],
  awardAnswers:['수상',{awardName:'name',organization:'issuer',awardDate:'awardedDate',comment:'description'}],
  educationAnswers:['교육',{educationName:'name',organization:'organization','educationPeriod.startDate':'startMonth',
    'educationPeriod.endDate':'endMonth',time:'hours',comment:'description'}],
  activityAnswers:['활동',{organization:'organization','activityPeriod.startDate':'startMonth','activityPeriod.endDate':'endMonth',
    role:'role',contents:'description'}],
};
export const MRS_PROFILE_SECTIONS=Object.values(profileFields).map(([section])=>section);
/** 승인 이력의 공식 필드와 연결된 반복 묶음인지. 같은 구분의 다른 묶음(어학능력 등)에는 넣을 승인 값이 없다. */
export const mrsProfileGroupMapped=path=>Object.hasOwn(profileFields,path);
/** 학력 묶음에서 이름만으로는 가르기 어려운 칸(전체 평점·전공 평점, 전공 정보)의 공식 필드. 날짜·학교명은 기존 판단에 맡긴다. */
const educationGrade={collegeGroupAnswers:'collegeGrade',graduateSchoolGroupAnswers:'graduateSchoolGrade'};
const educationMajorFields={majorCodeName:'major',majorTypeCode:'majorType',majorCategoryCode:'majorCategory',
  'majorGrade.score':'majorGpa','majorGrade.perfectScore':'majorGpaScale','rankingAndHeadCount.ranking':'majorRank','rankingAndHeadCount.headcount':'majorClassSize'};
function mrsEducationFieldHint(name){
  for(const [path,grade] of Object.entries(educationGrade)){
    if(!name.startsWith(path+'.'))continue;
    const [row,...rest]=name.slice(path.length+1).split('.');
    if(!/^\d+$/.test(row))return null;
    const key=rest.join('.');
    if(key===grade+'.score')return {section:'학력',fieldKey:'gpa'};
    if(key===grade+'.perfectScore')return {section:'학력',fieldKey:'gpaScale'};
    if(key==='highSchoolAcademy.highschoolCategoryCode')return {section:'학력',fieldKey:'majorCategory'};
    const major=/^(?:collegeMajorList|graduateSchoolMajorList)\.\d+\.(.+)$/.exec(key);
    return major&&Object.hasOwn(educationMajorFields,major[1])?{section:'학력',fieldKey:educationMajorFields[major[1]]}:null;
  }
  return null;
}
export function mrsProfileFieldHint(name){
  if(typeof name!=='string')return null;
  const education=mrsEducationFieldHint(name);if(education)return education;
  for(const [path,[section,fields]] of Object.entries(profileFields)){
    if(!name.startsWith(path+'.'))continue;
    const [row,...rest]=name.slice(path.length+1).split('.');
    const fieldKey=/^\d+$/.test(row)&&Object.hasOwn(fields,rest.join('.'))?fields[rest.join('.')]:null;
    return fieldKey?{section,fieldKey}:null;
  }
  return null;
}

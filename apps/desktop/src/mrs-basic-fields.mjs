import {mrsCanonicalDate} from './mrs-complex-fields.mjs';

const require=(ok,code='PC_INPUT_MRS_SCHEMA_CHANGED')=>{if(!ok)throw Error(code);};
const definitions=[
 [103,'생년월일','basicInfoGroupAnswers.birthday','date'],
 [102,'성별','basicInfoGroupAnswers.gender','radio'],
 [105,'영문이름','basicInfoGroupAnswers.englishName','text'],
 [104,'지원분야','applySectorGroupAnswers.applySectorList','sector'],
 [10001,'긴급연락처','basicInfoGroupAnswers.emergencyContact.emergencyPhoneNumber','text'],
 [10009,'관계','basicInfoGroupAnswers.emergencyContact.emergencyPhoneNumberRelationshipCodeName','code_name'],
 [114,'지원경로','applySectorGroupAnswers.applyChannelCodeSn','number_code'],
 [107,'희망연봉','employmentInformationGroupAnswers.hopeSalaryAnswer.hopeSalary','number'],
 [108,'직전연봉','employmentInformationGroupAnswers.latestSalary','number'],
 [110,'입사가능일자','employmentInformationGroupAnswers.joinPossibleDate','date'],
 [1025,'병역구분','militaryGroupAnswers.militaryItemAnswer.militaryTypeCode','tab'],
 [1026,'복무기간','militaryGroupAnswers.militaryItemAnswer.militaryPeriod.startDate','date',0],
 [1026,'복무기간','militaryGroupAnswers.militaryItemAnswer.militaryPeriod.endDate','date',1],
 [1028,'계급','militaryGroupAnswers.militaryItemAnswer.militaryPositionCode','dropdown'],
 [1027,'제대구분','militaryGroupAnswers.militaryItemAnswer.militaryDischargeCodeName','code_name'],
 [1029,'군별','militaryGroupAnswers.militaryItemAnswer.militaryBranchCode','dropdown'],
 [1030,'병과','militaryGroupAnswers.militaryItemAnswer.militaryRole','text'],
 [133,'장애구분','preferentialEmploymentGroupResumeItemAnswers.handicapAnswer.handicapYn','boolean'],
 [10013,'보훈대상','preferentialEmploymentGroupResumeItemAnswers.patriotAnswer.patriotYn','boolean'],
 [10056,'우편번호','addressGroupResumeItemAnswers.currentAddress.zipCode','text'],
 [10030,'주소','addressGroupResumeItemAnswers.currentAddress.address','address'],
 [10031,'상세주소','addressGroupResumeItemAnswers.currentAddress.detailAddress','text'],
 [118,'국적','etcGroupResumeItemAnswers.nationality','dropdown'],
];
const flatten=(item,parents=[])=>[{item,parents},...(item.childrenItemList??[]).flatMap(child=>flatten(child,[...parents,item]))];

/** MRS의 항목 종류와 현재 공개 설정을 대조한다. 공고 번호·사용자 정답·선택 코드는 고정하지 않는다. */
export function mrsBasicCatalog(config){
 require(config?.item&&typeof config.item==='object');const all=flatten(config.item);
 return definitions.flatMap(([itemSn,title,name,mode,part])=>{
  const found=all.filter(({item})=>item.itemSn===itemSn&&item.activeStatus==='ACTIVE');
  if(!found.length)return [];
  require(found.length===1&&found[0].item.title===title&&Number.isSafeInteger(found[0].item.sn));
  const item=found[0].item,spec={name,path:name.split('.'),itemSn,sn:item.sn,label:title,mode,
   scopes:[...found[0].parents,item].filter(p=>Number.isSafeInteger(p.sn)&&typeof p.title==='string')
    .map(p=>({sn:p.sn,title:p.title}))};
  if(mode==='sector'){
   const data=config.jobisRecruitSectors;
   require(data&&data.applyPermitNumber===1&&data.mandatoryApplyNumber===1&&data.recruitSectorHeaderList?.length===1&&
    typeof data.recruitSectorHeaderList[0]==='string'&&data.recruitSectorHeaderList[0].length>0&&
    Array.isArray(data.recruitSectorList)&&data.recruitSectorList.length>0,'PC_MRS_SECTOR_STRUCTURE_UNSUPPORTED');
   require(data.recruitSectorList.every(row=>row.depth===0&&Array.isArray(row.children)&&row.children.length===0&&
    Number.isSafeInteger(row.companyRecruitCode)&&row.companyRecruitCode>0&&typeof row.recruitCodeName==='string'&&row.recruitCodeName.length>0),
    'PC_MRS_SECTOR_STRUCTURE_UNSUPPORTED');
   spec.options=data.recruitSectorList.map(row=>({label:row.recruitCodeName,value:String(row.companyRecruitCode)}));
   require(new Set(spec.options.map(o=>o.label)).size===spec.options.length&&new Set(spec.options.map(o=>o.value)).size===spec.options.length);
   spec.placeholder=data.recruitSectorHeaderList[0];spec.label=title+' · '+spec.placeholder;
  }else if(['radio','tab','dropdown','code_name','number_code','boolean'].includes(mode)){
   const q=item.singleSelectQuestion,kind=mode==='radio'?'RADIO':['tab','boolean'].includes(mode)?'TAB':'DROP_DOWN';
   require(item.questionType==='SINGLE_SELECT'&&q?.questionSelectType===kind);
   spec.options=q.contentList.filter(o=>o.activeStatus==='ACTIVE').map(o=>({label:o.label,value:o.value}));
   require(spec.options.length>0&&spec.options.every(o=>typeof o.label==='string'&&o.label&&typeof o.value==='string')&&
    new Set(spec.options.map(o=>o.label)).size===spec.options.length&&new Set(spec.options.map(o=>o.value)).size===spec.options.length);
   if(mode==='boolean')require(spec.options.length===2&&spec.options.every(o=>['true','false'].includes(o.value)));
   if(mode==='number_code')require(spec.options.every(o=>/^[1-9][0-9]*$/.test(o.value)&&Number.isSafeInteger(Number(o.value))));
   spec.placeholder=q.placeholder??title;
  }else if(mode==='date'){
   const q=item.dateQuestion;require(item.questionType==='DATE'&&q&&['YEAR_MONTH_DAY','YEAR_MONTH'].includes(q.questionDateFormat));
   require(q.questionDateType===(part===undefined?'SINGLE':'PERIOD'));
   const entries=q.contentList.filter(c=>c.sortOrder===(part??0));require(entries.length===1&&typeof entries[0].placeholder==='string');
   spec.precision=q.questionDateFormat==='YEAR_MONTH'?'month':'day';spec.part=part??0;spec.placeholder=entries[0].placeholder;
   if(part!==undefined)spec.label=entries[0].placeholder;
  }else if(mode==='number'){
   require(item.questionType==='NUMBER'&&item.numberQuestion?.unitName==='만원');
   spec.label=title+' (만원)';
  }else require(item.questionType==='TEXT'||[10056,10030].includes(itemSn)&&item.questionType==null);
  return [spec];
 });
}
export function confirmedMrsBasic(config,name){
 const matches=mrsBasicCatalog(config).filter(spec=>spec.name===name);
 require(matches.length===1,'PC_DRAFT_MRS_UNSUPPORTED');return matches[0];
}

/** 표시값을 사이트 코드로 재추측하지 않고 현재 양식의 유일한 코드/라벨 쌍으로 되돌려 확인한다. */
export function mrsBasicStored(value,spec){
 if(value===null||value===undefined)return '';
 if(spec.mode==='date'){
  require(typeof value==='string','PC_DRAFT_INPUT_NOT_READY');
  const text=value.slice(0,spec.precision==='month'?7:10),canonical=mrsCanonicalDate(text,spec.precision,spec.part);
  require(value===canonical||value===canonical.slice(0,10),'PC_DRAFT_INPUT_NOT_READY');return text;
 }
 if(spec.mode==='number'){
  require((typeof value==='number'&&Number.isSafeInteger(value)||typeof value==='string')&&/^(?:0|[1-9][0-9]*)$/.test(String(value)),
   'PC_DRAFT_INPUT_NOT_READY');return String(value);
 }
 if(spec.options){
  let code=value;
  if(spec.mode==='sector'){
   require(Array.isArray(value),'PC_DRAFT_INPUT_NOT_READY');if(value.length===0)return '';
   require(value.length===1&&value[0]&&Object.keys(value[0]).join()==='companyRecruitCodeList'&&
    Array.isArray(value[0].companyRecruitCodeList)&&value[0].companyRecruitCodeList.length===1&&
    Number.isSafeInteger(value[0].companyRecruitCodeList[0]),'PC_DRAFT_INPUT_NOT_READY');code=value[0].companyRecruitCodeList[0];
  }else if(spec.mode==='code_name'){
   // 사이트는 방금 고른 선택을 저장할 때 이름 없이 코드만 보내기도 한다(2026-11-13 윈스 긴급연락처 관계: {code}).
   require(value&&typeof value==='object'&&['code','code,name'].includes(Object.keys(value).sort().join()),'PC_DRAFT_INPUT_NOT_READY');
   // 저장 뒤 사이트가 미선택 칸을 null 대신 빈 코드/이름 객체로 반환한다.
   if((value.code===null||value.code==='')&&(value.name===null||value.name===''||value.name===undefined))return '';
   code=value.code;
  }else if(spec.mode==='boolean')require(typeof value==='boolean'||value==='true'||value==='false','PC_DRAFT_INPUT_NOT_READY');
  else if(spec.mode==='number_code')require(Number.isSafeInteger(value)||typeof value==='string'&&/^(?:0|[1-9][0-9]*)$/.test(value)&&Number.isSafeInteger(Number(value)),'PC_DRAFT_INPUT_NOT_READY');
  else require(typeof value==='string','PC_DRAFT_INPUT_NOT_READY');
  const options=spec.options.filter(o=>o.value===String(code));require(options.length===1,'PC_DRAFT_INPUT_NOT_READY');
  if(spec.mode==='code_name')require(value.name===undefined||value.name===null||value.name===''||value.name===options[0].label,'PC_DRAFT_INPUT_NOT_READY');
  return options[0].label;
 }
 require(typeof value==='string','PC_DRAFT_INPUT_NOT_READY');return value;
}

/** 날짜만 표시 정밀도로 투영한다. 승인 원문은 보관하며 자소서·숫자·일반 텍스트는 변형하지 않는다. */
export function mrsBasicProjection(text,spec){
 require(typeof text==='string','PC_INPUT_MRS_VALUE_REQUIRED');
 if(spec.mode!=='date')return text;
 if(spec.precision==='month'&&/^\d{4}-\d{2}-\d{2}$/.test(text)){
  mrsCanonicalDate(text,'day');return text.slice(0,7);
 }
 mrsCanonicalDate(text,spec.precision,spec.part);return text;
}

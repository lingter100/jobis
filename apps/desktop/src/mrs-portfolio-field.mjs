import {genericRequire} from './generic-action-policy.mjs';

/** 공개 양식 설정의 포트폴리오 첨부 항목만 찾는다. 공고 번호나 제출 대상은 저장하지 않는다. */
export function mrsPortfolioCatalog(config){
 const rows=[];
 const walk=(item,parents=[])=>{if(!item||item.activeStatus!=='ACTIVE')return;
  if(item.itemSn===110802&&item.questionType==='ATTACH_FILE'){
   const group=parents.find(p=>p.itemSn===100032),section=parents.find(p=>p.itemSn===156);
   if(group&&section&&Number.isSafeInteger(group.sn)&&Number.isSafeInteger(section.sn))rows.push({groupSn:group.sn,sectionSn:section.sn,systemItem:item.itemSn,title:section.title});
  }
  for(const child of item.childrenItemList??[])walk(child,[...parents,item]);};walk(config.item);
 return rows.length===1?rows[0]:null;
}
export function mrsPortfolioBinding(config,field){
 const spec=mrsPortfolioCatalog(config);
 genericRequire(spec&&field.filePurpose==='PORTFOLIO'&&field.label===spec.title&&Number.isInteger(field.fileIndex)&&field.fileIndex>=0&&field.fileIndex<50,'PC_MRS_FILE_FIELD_UNCONFIRMED');
 return{systemItem:spec.systemItem,path:['portfolioGroupAnswer','portfolioFileAnswers',String(field.fileIndex),'resumePortfolioFile']};
}
/** 파일과 URL이 대안인 행은 공개 설정과 실제 URL input의 이름을 함께 대조한다. */
export function describeMrsPortfolioControl(element,spec){
 if(!spec||!['INPUT','BUTTON'].includes(element.tagName))return null;
 const group=element.ownerDocument.getElementById(String(spec.groupSn));if(!group?.contains(element)||!group.checkVisibility())return null;
 for(let box=element.parentElement;box&&box!==group;box=box.parentElement){
  const files=[...box.querySelectorAll('input[type="file"]')],urls=[...box.querySelectorAll('input[name]')].filter(e=>/^portfolioGroupAnswer\.portfolioFileAnswers\.[0-9]+\.url$/.test(e.name));
  if(files.length!==1||urls.length!==1)continue;
  const buttons=[...box.querySelectorAll('button')].filter(e=>e.checkVisibility()&&e.textContent.trim()==='첨부파일 추가');
  if(buttons.length!==1||!box.checkVisibility())continue;
  if(element!==files[0]&&element!==buttons[0])return null;
  return{fileIndex:Number(urls[0].name.split('.')[2]),pickerAlias:element===buttons[0],conflictingUrl:urls[0].value!=='',url:urls[0].value,label:spec.title};
 }
 return null;
}

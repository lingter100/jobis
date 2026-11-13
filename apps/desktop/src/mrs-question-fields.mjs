const require=ok=>{if(!ok)throw Error('PC_INPUT_MRS_QUESTION_CHANGED');};
const flatten=item=>[item,...(item.childrenItemList??[]).flatMap(flatten)];

/** 현재 공개 설정의 문항/본문 식별자를 사용한다. 공고별 문항·정답은 코드에 보관하지 않는다. */
export function mrsQuestionCatalog(config){
 const groups=flatten(config.item).filter(i=>i.itemSn===176&&i.activeStatus==='ACTIVE');
 require(groups.length<=1);if(!groups.length)return[];
 const group=groups[0];require(Number.isSafeInteger(group.sn)&&group.sn>0);
 const result=flatten(group).filter(i=>i.questionType==='DESCRIPTIVE'&&i.activeStatus==='ACTIVE').map(item=>{
  const q=item.descriptiveQuestion;require(q?.questionDescriptiveType==='SINGLE_INPUT_MULTI_LINE'&&q.contentList?.length===1);
  const c=q.contentList[0];require([q.sn,c.sn].every(n=>Number.isSafeInteger(n)&&n>0)&&typeof item.title==='string'&&item.title.trim());
  require(Number.isInteger(c.minLength)&&c.minLength>=0&&Number.isInteger(c.maxLength)&&c.maxLength>=c.minLength&&c.maxLength<=50000);
  const path=['selfIntroductionGroupAnswer','additionalQuestionAnswers','questionDescriptiveAnswerList','questionSn-'+q.sn,'contentSn-'+c.sn];
  return{groupSn:group.sn,name:path.join('.'),path,label:item.title,minLength:c.minLength,maxLength:c.maxLength};
 });
 require(new Set(result.map(q=>q.name)).size===result.length);return result;
}

export function describeMrsQuestionElement(element,catalog){
 if(element.tagName!=='TEXTAREA'||element.disabled||element.readOnly||!element.isConnected)return null;
 const matches=catalog.filter(q=>q.name===element.name);if(matches.length!==1)return null;
 const q=matches[0],roots=[...element.ownerDocument.querySelectorAll('[id]')].filter(e=>e.id===String(q.groupSn));
 if(roots.length!==1||!roots[0].contains(element)||[...roots[0].querySelectorAll('textarea')].filter(e=>e.name===q.name).length!==1)return null;
 return q;
}

export function confirmedMrsQuestion(config,name){
 const found=mrsQuestionCatalog(config).filter(q=>q.name===name);require(found.length===1);return found[0];
}

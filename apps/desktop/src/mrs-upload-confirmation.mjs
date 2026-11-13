import {genericRequire} from './generic-action-policy.mjs';
import {genericAttachmentRegion} from './generic-file-selection.mjs';
import {mrsFileBinding} from './mrs-transfer.mjs';

const warning='파일이 손상되었을 수 있어요';
/** 원본 바이트를 이미 대조한 첨부 한 건의 안내만 처리한다. 다른 동의/제출 대화상자는 건드리지 않는다. */
export async function confirmMrsSmallUpload(page,row,check){
 if(row.prepared||row.dispatched||row.uploaded||row.confirmationHandled)return false;
 const dialogs=page.locator('[role="dialog"]:visible,[role="alert"]:visible').filter({hasText:warning});
 if(await dialogs.count()===0)return false;
 genericRequire(await dialogs.count()===1,'PC_GENERIC_UPLOAD_CONFIRMATION_AMBIGUOUS');
 const dialog=dialogs.first(),text=(await dialog.innerText()).replace(/\s+/g,'');
 genericRequire(text.includes('파일용량이매우작습니다.')&&text.includes('그대로업로드하시겠어요?')&&
  !/제출|개인정보|동의/.test(text),'PC_GENERIC_UPLOAD_CONFIRMATION_CHANGED');
 const buttons=dialog.getByRole('button');
 genericRequire(await buttons.count()===2&&await dialog.getByRole('button',{name:'취소',exact:true}).count()===1&&
  await dialog.getByRole('button',{name:'업로드',exact:true}).count()===1,'PC_GENERIC_UPLOAD_CONFIRMATION_CHANGED');
 await check();row.confirmationHandled=true;
 await dialog.getByRole('button',{name:'업로드',exact:true}).click({timeout:5000});return true;
}

/** FileList를 비우는 웹 양식에서는 같은 독립 첨부 영역에 표시된 파일명을 확인한다. */
export async function mrsDisplayedAttachment(handle,name){
 const scope=await handle.evaluateHandle(genericAttachmentRegion);
 try{return await scope.evaluate((region,name)=>!!region&&[...region.querySelectorAll('a,span,p,li,div')]
  .some(e=>e.childElementCount===0&&e.checkVisibility({visibilityProperty:true,opacityProperty:true})&&e.textContent.trim()===name),name);}
 finally{await scope.dispose();}
}

/** 파일 선택기가 사라져도 공식 항목 컨테이너는 같은 첨부칸을 가리킨다. 다른 칸의 같은 파일명은 인정하지 않는다. */
export async function mrsStoredAttachmentVisible(page,config,binding,upload){
 if(!['TRANSCRIPT','GRADUATION'].includes(binding.field?.filePurpose))return null;
 const checked=mrsFileBinding(config,binding.field);
 genericRequire(checked.systemItem===binding.systemItem&&JSON.stringify(checked.path)===JSON.stringify(binding.path),'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED');
 const flatten=i=>[i,...(i.childrenItemList??[]).flatMap(flatten)];
 const items=flatten(config.item).filter(i=>i.activeStatus==='ACTIVE'&&i.questionType==='ATTACH_FILE'&&i.title===binding.field.label);
 genericRequire(items.length===1&&Number.isSafeInteger(items[0].sn)&&items[0].sn>0,'PC_GENERIC_PROTOCOL_UPLOAD_UNCONFIRMED');
 return page.evaluate(({sn,label,name})=>{
  const ids=[...document.querySelectorAll('[id]')].filter(e=>e.id===String(sn));if(ids.length>1)return false;
  // 추가 첨부는 부모 그룹만 ID를 갖는다. 같은 공식 제목의 숨김 미러와 화면 제목이 한 쌍인 칸을 사용한다.
  const mirrors=[...document.querySelectorAll('span[aria-hidden="true"]')].filter(e=>e.textContent.trim()===label&&
   e.nextElementSibling?.querySelector(':scope > p')?.textContent.trim()===label).map(e=>e.parentElement)
   .filter(e=>!ids.length||ids[0].contains(e));
  if(mirrors.length>1)return false;const root=mirrors[0]??ids[0];
  return !!root&&root.isConnected&&root.checkVisibility({visibilityProperty:true})&&
   [...root.querySelectorAll('a,span,p,li,div')].some(e=>e.childElementCount===0&&e.checkVisibility({visibilityProperty:true,opacityProperty:true})&&e.textContent.trim()===name);
 },{sn:items[0].sn,label:binding.field.label,name:upload.name});
}

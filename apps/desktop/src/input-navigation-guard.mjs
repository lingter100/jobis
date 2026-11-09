import {genericRequire} from './generic-action-policy.mjs';

const confirmed=new WeakMap();

/** 기본은 모든 대화상자 거절. 저장본 대조를 통과한 동일 출처 읽기 이동만 이탈 확인 1회를 허용한다. */
export async function handleInputDialog(page,dialog){
 const permit=confirmed.get(page);
 if(dialog.type()==='beforeunload'&&permit&&!permit.used&&page.url()===permit.from){permit.used=true;await dialog.accept();}
 else await dialog.dismiss();
}

export async function navigateSavedInputStage(page,{from,to},check){
 genericRequire(!confirmed.has(page)&&page.url()===from&&new URL(from).origin===new URL(to).origin,'PC_GENERIC_MRS_STEP_CHANGED');
 await check();const permit={from,to,used:false};confirmed.set(page,permit);
 try{
  await page.goto(to,{waitUntil:'domcontentloaded',timeout:20000});
  await check();genericRequire(page.url()===to,'PC_GENERIC_MRS_STEP_CHANGED');
 }catch(error){
  if(/^PC_/.test(error?.message??''))throw error;
  const code=error?.name==='TimeoutError'?'TIMEOUT':/ERR_ABORTED/.test(error?.message??'')?'ABORTED':
   error?.name==='AbortError'?'CANCELLED':'UNCONFIRMED';
  throw Error('PC_GENERIC_MRS_STAGE_NAVIGATION_'+code);
 }finally{confirmed.delete(page);}
}

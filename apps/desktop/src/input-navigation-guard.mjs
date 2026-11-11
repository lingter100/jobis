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
  // 실제 MRS 단계 문서는 응답과 첫 스크립트 묶음에 각각 약10초가 걸려 20초를 넘긴 적이 있다(EXP-0173).
  await page.goto(to,{waitUntil:'domcontentloaded',timeout:60000});
  await check();genericRequire(page.url()===to,'PC_GENERIC_MRS_STEP_CHANGED');
 }catch(error){
  if(/^PC_/.test(error?.message??''))throw error;
  const code=error?.name==='TimeoutError'?'TIMEOUT':/ERR_ABORTED/.test(error?.message??'')?'ABORTED':
   error?.name==='AbortError'?'CANCELLED':'UNCONFIRMED';
  throw Error('PC_GENERIC_MRS_STAGE_NAVIGATION_'+code);
 }finally{confirmed.delete(page);}
}

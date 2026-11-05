import { setTimeout as wait } from 'node:timers/promises';
import { captureGenericActionPage,describeGenericElement } from './generic-action-observer.mjs';
import { approvedPageAsset,genericDigest,genericIrreversibleUrl,genericOrigin,genericRequire } from './generic-action-policy.mjs';
import { inputAuthenticationRequired } from './input-authentication.mjs';
import { genericAttachmentRegion } from './generic-file-selection.mjs';
import { verifyGenericConditionalEffect } from './generic-conditional-transition.mjs';

const surface=meta=>({tag:meta.tag,type:meta.type,role:meta.role,name:meta.name,context:meta.context});

/** 이 기록은 보호 journal 전용이다. 자료 원문 대신 상태 hash를 보관한다. */
export async function genericReadbackExpectation(snapshot,receipt,material){
  if(!receipt.verified||!material)return null;
  const target=snapshot.targets.get(receipt.selection?.controlledElementRef??receipt.elementRef);if(!target)return null;
  const meta=await target.handle.evaluate(describeGenericElement);
  return {operationId:receipt.operationId,elementRef:receipt.elementRef,materialRef:material.materialRef,sourceSha256:material.sha256,
    pageUrl:snapshot.pageUrl,surface:surface(target.meta),stateSha256:genericDigest(meta.state),
    ...(receipt.conditionalEffects?.length?{conditionalEffects:structuredClone(receipt.conditionalEffects)}:{}),
    ...(material.kind==='file'?{file:{...material.file,purpose:material.purpose}}:{})};
}

async function stable(page,context,signal){
  let previous=null,since=0;const deadline=Date.now()+5000;
  while(Date.now()<deadline){
    signal?.throwIfAborted();let snapshot;
    try{snapshot=await captureGenericActionPage(page,context);}catch(error){if(error.code!=='PC_GENERIC_OBSERVATION_EMPTY')throw error;}
    if(snapshot){if(previous===snapshot.observation.pageRevision&&Date.now()-since>=150)return snapshot;
      if(previous!==snapshot.observation.pageRevision){previous=snapshot.observation.pageRevision;since=Date.now();}await snapshot.close();}
    await wait(40,undefined,{signal});
  }
  throw Error('PC_GENERIC_READBACK_NOT_READY');
}

async function attached(target,file,page,origin,signal){
  const scope=await target.handle.evaluateHandle(genericAttachmentRegion);let matches;
  try{
    if(!scope.asElement())return {status:'ambiguous',verificationLevel:'none'};
    matches=await scope.evaluate((region,file)=>{
      const named=[...region.querySelectorAll('a[href],span,li,p,div')].filter(item=>
        item.checkVisibility({visibilityProperty:true,opacityProperty:true})&&
        (item.tagName==='A'||item.childElementCount===0)&&item.textContent.trim()===file.name)
        .map(item=>({url:item.tagName==='A'?item.href:null})).slice(0,3);
      if(named.length||file.purpose!=='PHOTO')return named;
      return [...region.querySelectorAll('img')].filter(item=>item.checkVisibility({visibilityProperty:true,opacityProperty:true})&&
        item.complete&&item.naturalWidth>0).map(item=>({url:item.currentSrc||item.src})).slice(0,3);
    },{name:file.name,purpose:file.purpose});
  }finally{await scope.dispose();}
  if(matches.length!==1)return {status:matches.length?'ambiguous':'missing',verificationLevel:'none'};
  let result={status:'display_match',verificationLevel:'display'};
  if(!matches[0].url)return result;
  const url=new URL(matches[0].url);
  const inlinePhoto=file.purpose==='PHOTO'&&/^data:image\/(?:png|jpeg);base64,[a-z0-9+/=]+$/i.test(matches[0].url)&&matches[0].url.length<=14_000_000;
  if(!inlinePhoto&&(url.origin!==origin||url.username||url.password||genericIrreversibleUrl(url)))return result;
  signal?.throwIfAborted();
  try{
    const actual=await page.evaluate(async({url,limit})=>{
      const response=await fetch(url,{method:'GET',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!response.ok||!response.body)return null;
      const parts=[];let size=0;const reader=response.body.getReader();
      try{for(;;){const item=await reader.read();if(item.done)break;size+=item.value.length;if(size>limit)return null;parts.push(item.value);}}
      finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
      const bytes=new Uint8Array(size);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}
      const hash=await crypto.subtle.digest('SHA-256',bytes);bytes.fill(0);for(const part of parts)part.fill(0);
      return {sizeBytes:size,mimeType:response.headers.get('content-type')?.split(';')[0].trim(),
        sha256:[...new Uint8Array(hash)].map(value=>value.toString(16).padStart(2,'0')).join('')};
    },{url:url.href,limit:file.sizeBytes});
    if(actual)result={status:actual.sha256===file.sha256&&actual.sizeBytes===file.sizeBytes&&actual.mimeType===file.mimeType?
      'bytes_match':'mismatch',verificationLevel:'bytes'};
  }catch{/* 다운로드를 읽지 못하면 화면 표시까지만 확인한 것이다. */}
  return result;
}

/** 새 보호 연결에서 이미 방문한 URL만 GET으로 다시 읽는다. 입력·업로드·저장은 실행하지 않는다. */
export async function verifyGenericReadback({sourcePage,expectations,openReadback,context,signal,assertPublicUrl}){
  genericRequire(typeof openReadback==='function'&&expectations.length>0,'PC_GENERIC_READBACK_UNAVAILABLE');
  genericRequire(context.allowLoopbackForTest||typeof assertPublicUrl==='function','PC_GENERIC_EGRESS_GUARD_REQUIRED');
  const fields=[],files=[];let session,blockedWrites=0;
  const check=async()=>{signal?.throwIfAborted();await context.assertCurrent(context);};
  try{
    await check();session=await openReadback({sourcePage,applicationUrl:expectations[0].pageUrl,signal});
    genericRequire((sourcePage?session.page.context()!==sourcePage.context():session.freshContext===true)&&session.audit?.().readOnly===true&&
      session.audit().allowedWriteRequests===0,'PC_GENERIC_FRESH_READBACK_REQUIRED');
    const page=session.page;
    await page.context().route('**/*',async route=>{
      const request=route.request();
      if(!['GET','HEAD','OPTIONS'].includes(request.method())){blockedWrites++;return route.abort();}
      const url=new URL(request.url());
      if(genericIrreversibleUrl(url))return route.abort();
      try{
        genericOrigin(url.href,context.allowLoopbackForTest);
        if(context.allowLoopbackForTest)genericRequire(['127.0.0.1','localhost','[::1]'].includes(url.hostname),'PC_GENERIC_TEST_LOCAL_ONLY');
        else await assertPublicUrl(url.href);
        if(url.origin!==context.allowedOrigin&&!approvedPageAsset(request,context.allowedOrigin))return route.abort();
        await check();return route.continue();
      }catch{return route.abort();}
    });
    for(const url of [...new Set(expectations.map(item=>item.pageUrl))]){
      await check();genericRequire(genericOrigin(url,context.allowLoopbackForTest)===context.allowedOrigin,'PC_GENERIC_READBACK_ORIGIN_CHANGED');
      if(page.url()!==url)await page.goto(url,{waitUntil:'domcontentloaded',timeout:15000});
      genericRequire(!await inputAuthenticationRequired(page,context.allowedOrigin),'PC_LOGIN_EXPIRED');
      let snapshot;
      try{
        snapshot=await stable(page,{...context,includeDisabled:true},signal);
        for(const expected of expectations.filter(item=>item.pageUrl===url)){
          const base={operationId:expected.operationId,materialRef:expected.materialRef,sourceSha256:expected.sourceSha256};
          const matches=[...snapshot.targets.values()].filter(item=>genericDigest(surface(item.meta))===genericDigest(expected.surface));
          if(expected.file){files.push({...base,...(matches.length===1?await attached(matches[0],expected.file,page,context.allowedOrigin,signal):
            {status:matches.length?'ambiguous':'missing',verificationLevel:'none'})});}
          else{let conditions=true;if(matches.length===1)for(const effect of expected.conditionalEffects??[])
            conditions&&=await verifyGenericConditionalEffect(matches[0],effect);
            fields.push({...base,status:matches.length===1?(genericDigest(matches[0].meta.state)===expected.stateSha256&&conditions?'exact_match':'mismatch'):
              matches.length?'ambiguous':'missing',...(matches.length===1?{stateSha256:genericDigest(matches[0].meta.state)}:{})});}
        }
      }finally{await snapshot?.close();}
    }
    await check();genericRequire(session.audit().allowedWriteRequests===0,'PC_GENERIC_READBACK_WRITE_DETECTED');
    const verified=!blockedWrites&&!session.audit().blockedWriteRequests&&fields.every(item=>item.status==='exact_match')&&files.every(item=>item.status==='bytes_match');
    return {schemaVersion:'generic-readback.v1',status:verified?'verified':fields.some(item=>item.status==='exact_match')||files.some(item=>['bytes_match','display_match'].includes(item.status))?'partial':'needs_review',
      freshContext:true,writeRequests:0,fields,files};
  }finally{await session?.close();}
}

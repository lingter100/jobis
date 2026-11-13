import { setTimeout as wait } from 'node:timers/promises';
import { captureGenericActionPage,describeGenericElement,readGenericTarget } from './generic-action-observer.mjs';
import { approvedPageAsset,genericDigest,genericIrreversibleUrl,genericOrigin,genericRequire } from './generic-action-policy.mjs';
import { inputAuthenticationRequired } from './input-authentication.mjs';
import { genericAttachmentRegion } from './generic-file-selection.mjs';
import { verifyGenericConditionalEffect } from './generic-conditional-transition.mjs';
import { genericFieldOwner } from './generic-field-owner.mjs';
import { uniqueGenericGroupMatches } from './generic-group-transition.mjs';
import { FAIRY_API } from './fairy-form.mjs';
import { readGenericFairyExpectations } from './generic-fairy-protocol.mjs';
import { MRS_API } from './mrs-transfer.mjs';
import { readGenericMrsExpectations } from './generic-mrs-readback.mjs';

const surface=meta=>({tag:meta.tag,type:meta.type,role:meta.role,name:meta.name,context:meta.context});

/** 이 기록은 보호 journal 전용이다. 자료 원문 대신 상태 hash를 보관한다. */
export async function genericReadbackExpectation(snapshot,receipt,material){
  if(!receipt.verified||!material)return null;
  const target=snapshot.targets.get(receipt.selection?.controlledElementRef??receipt.elementRef);if(!target)return null;
  const meta=await readGenericTarget(snapshot.context,target);
  return {operationId:receipt.operationId,elementRef:receipt.elementRef,materialRef:material.materialRef,sourceSha256:material.sha256,
    pageUrl:snapshot.pageUrl,frameUrl:target.frameUrl,surface:surface(target.meta),stateSha256:genericDigest(meta.state),
    ...(target.coverageScope?{sourceScopeKey:target.coverageScope.key}:{}),
    ...(material.sourceRecordRef?{sourceRecordRef:material.sourceRecordRef}:{}),
    ...(receipt.conditionalEffects?.length?{conditionalEffects:structuredClone(receipt.conditionalEffects)}:{}),
    ...(target.protocolBinding?{protocol:{...snapshot.context.protocol.expectation(target),selection:receipt.selection?.protocolSelection??null}}:{}),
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

/** 새 연결의 반복 카드는 확인된 구조/원문 hash 집합을 카드 안에서 함께 대조한다. */
async function readbackGroups(snapshot,expectations,page,origin,signal){
  const scopes=new Map(),frames=new Map(),groups=new Map(),structures=new Map(),exact=new Map(),cache=new Map();
  for(const expected of expectations)if(expected.sourceScopeKey){if(!scopes.has(expected.sourceScopeKey))scopes.set(expected.sourceScopeKey,[]);scopes.get(expected.sourceScopeKey).push(expected);}
  const matchSurface=(target,expected)=>(!expected.frameUrl||target.frameUrl===expected.frameUrl)&&genericDigest(surface(target.meta))===genericDigest(expected.surface);
  try{
    for(const target of snapshot.targets.values()){
      if(![...scopes.values()].some(rows=>rows.some(expected=>matchSurface(target,expected))))continue;
      if(!frames.has(target.frame))frames.set(target.frame,await target.frame.evaluateHandle(()=>({owners:new WeakMap(),next:0})));
      const owner=await target.handle.evaluateHandle(genericFieldOwner);
      try{if(!await owner.evaluate(element=>!!element))continue;
        const local=await owner.evaluate((element,state)=>{if(!state.owners.has(element))state.owners.set(element,++state.next);return state.owners.get(element);},frames.get(target.frame));
        const key=[...frames.keys()].indexOf(target.frame)+':'+local;
        if(!groups.has(key))groups.set(key,{key,targets:[]});groups.get(key).targets.push(target);
      }finally{await owner.dispose();}
    }
    for(const [scope,expected] of scopes){const candidates=[];
      for(const group of groups.values()){
        const pairs=expected.map(item=>({expected:item,targets:group.targets.filter(target=>matchSurface(target,item))}));
        if(pairs.every(pair=>pair.targets.length===1))candidates.push({group,pairs});
      }
      structures.set(scope,candidates);const checked=[];
      // 동일한 여러 카드 중 텍스트 한 값만으로 원본 행을 선택하지 않는다.
      const anchors=new Set(expected.map(item=>genericDigest(item.surface))).size;
      if(candidates.length>1&&anchors<2&&!expected.every(item=>item.file)){exact.set(scope,[]);continue;}
      for(const candidate of candidates){let valid=true;
        for(const pair of candidate.pairs){const target=pair.targets[0],item=pair.expected;
          if(item.file){const key=target.element.ref+':'+item.materialRef;
            if(!cache.has(key))cache.set(key,await attached(target,item.file,page,origin,signal));
            valid&&=cache.get(key).status==='bytes_match';
          }else{valid&&=genericDigest(target.meta.state)===item.stateSha256;
            if(valid)for(const effect of item.conditionalEffects??[])valid&&=await verifyGenericConditionalEffect(target,effect);}
        }
        if(valid)checked.push(candidate);
      }exact.set(scope,checked);
    }
    const matched=uniqueGenericGroupMatches(exact),structural=uniqueGenericGroupMatches(structures);
    // 고유한 구조 하나는 기존의 단일 필드 읽기와 동일하다. 파일 표시만 확인됐으면 그 수준을 보존한다.
    for(const [scope,match] of structural)if(!matched.has(scope)&&![...matched.values()].some(item=>item.group===match.group))matched.set(scope,match);
    return {scopes,matched,cache};
  }finally{await Promise.all([...frames.values()].map(frame=>frame.dispose()));}
}

/** 새 보호 연결에서 이미 방문한 URL만 GET으로 다시 읽는다. 입력·업로드·저장은 실행하지 않는다. */
export async function verifyGenericReadback({sourcePage,expectations,openReadback,context,signal,assertPublicUrl}){
  genericRequire(typeof openReadback==='function'&&expectations.length>0,'PC_GENERIC_READBACK_UNAVAILABLE');
  genericRequire(context.allowLoopbackForTest||typeof assertPublicUrl==='function','PC_GENERIC_EGRESS_GUARD_REQUIRED');
  const fields=[],files=[],signedFiles=new Set();let session,blockedWrites=0;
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
        const protocolRead=!request.isNavigationRequest()&&
          (url.origin===FAIRY_API&&expectations.every(item=>item.protocol?.adapter==='fairy-step.v1')||
           url.origin===MRS_API&&expectations.every(item=>item.protocol?.adapter==='mrs-step.v1')||
           request.method()==='GET'&&signedFiles.has(url.href));
        if(url.origin!==context.allowedOrigin&&!protocolRead&&!approvedPageAsset(request,context.allowedOrigin))return route.abort();
        await check();return route.continue();
      }catch{return route.abort();}
    });
    for(const url of [...new Set(expectations.map(item=>item.pageUrl))]){
      await check();genericRequire(genericOrigin(url,context.allowLoopbackForTest)===context.allowedOrigin,'PC_GENERIC_READBACK_ORIGIN_CHANGED');
      if(page.url()!==url)await page.goto(url,{waitUntil:'domcontentloaded',timeout:15000});
      genericRequire(!await inputAuthenticationRequired(page,context.allowedOrigin),'PC_LOGIN_EXPIRED');
      const protocolExpected=expectations.filter(item=>item.pageUrl===url);
      if(protocolExpected.every(item=>item.protocol?.adapter==='mrs-step.v1')){
        const result=await readGenericMrsExpectations(page,protocolExpected,{allowFile:async value=>{
          await check();await assertPublicUrl(value);signedFiles.add(value);
        }});
        context.protocol?.verifyReadbackPreservation(result.current,url);fields.push(...result.fields);files.push(...result.files);continue;
      }
      if(protocolExpected.every(item=>item.protocol?.adapter==='fairy-step.v1')){
        const result=await readGenericFairyExpectations(page,protocolExpected);
        context.protocol?.verifyReadbackPreservation(result.current);fields.push(...result.fields);files.push(...result.files);continue;
      }
      let snapshot;
      try{
        snapshot=await stable(page,{...context,includeDisabled:true},signal);
        const pageExpectations=expectations.filter(item=>item.pageUrl===url),grouped=await readbackGroups(snapshot,pageExpectations,page,context.allowedOrigin,signal);
        for(const expected of pageExpectations){
          const base={operationId:expected.operationId,materialRef:expected.materialRef,sourceSha256:expected.sourceSha256};
          const group=expected.sourceScopeKey?grouped.matched.get(expected.sourceScopeKey):null;
          const candidates=expected.sourceScopeKey?(group?.group.targets??[]):[...snapshot.targets.values()];
          const matches=candidates.filter(item=>(!expected.frameUrl||item.frameUrl===expected.frameUrl)&&genericDigest(surface(item.meta))===genericDigest(expected.surface));
          const unresolved=!!expected.sourceScopeKey&&!group;
          if(expected.file){files.push({...base,...(matches.length===1?(grouped.cache.get(matches[0].element.ref+':'+expected.materialRef)??await attached(matches[0],expected.file,page,context.allowedOrigin,signal)):
            {status:matches.length||unresolved?'ambiguous':'missing',verificationLevel:'none'})});}
          else{let conditions=true;if(matches.length===1)for(const effect of expected.conditionalEffects??[])
            conditions&&=await verifyGenericConditionalEffect(matches[0],effect);
            fields.push({...base,status:matches.length===1?(genericDigest(matches[0].meta.state)===expected.stateSha256&&conditions?'exact_match':'mismatch'):
              matches.length||unresolved?'ambiguous':'missing',...(matches.length===1?{stateSha256:genericDigest(matches[0].meta.state)}:{})});}
        }
      }finally{await snapshot?.close();}
    }
    await check();genericRequire(session.audit().allowedWriteRequests===0,'PC_GENERIC_READBACK_WRITE_DETECTED');
    // MRS는 화면 캐시 대신 새 연결의 서버 DTO/파일 바이트를 읽었다.
    // 그동안 차단한 초기 인증·측정 POST는 저장값 불일치가 아니다. 실제 쓰기0 검사는 유지한다.
    const serverRead=expectations.every(item=>item.protocol?.adapter==='mrs-step.v1');
    const verified=(serverRead||!blockedWrites&&!session.audit().blockedWriteRequests)&&
      fields.every(item=>item.status==='exact_match')&&files.every(item=>item.status==='bytes_match');
    return {schemaVersion:'generic-readback.v1',status:verified?'verified':fields.some(item=>item.status==='exact_match')||files.some(item=>['bytes_match','display_match'].includes(item.status))?'partial':'needs_review',
      freshContext:true,writeRequests:0,fields,files};
  }finally{await session?.close();}
}

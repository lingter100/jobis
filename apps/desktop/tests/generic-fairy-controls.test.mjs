import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericFairyProtocol} from '../src/generic-fairy-protocol.mjs';
import {createGenericActionPolicy,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {executeGenericAction} from '../src/generic-action-executor.mjs';
import {fairyTarget} from '../src/fairy-form.mjs';

test('파일 라벨과 미확정 행 삽입은 제외하고 증명된 그룹 추가와 파일 입력만 남긴다',{timeout:12000},async()=>{
 const browser=await chromium.launch({headless:true});let snapshot,policy;
 try{
  const page=await browser.newPage(),target=fairyTarget('https://kimm.fairy.im/application/application-forms/7?page=3');
  const make=(id,title,type)=>({id,formId:'certificate_'+id,title,code:'certificate',limitAppendCount:10,
   sections:[{id:id+100,title:'이름',code:'certificate_name',formType:type,value:''}]});
  const language=make(8,'공인시험','languageTests'),certificate=make(9,'자격증','textField');
  const rows=['saved-a','saved-b'].map(value=>{const row={...structuredClone(certificate),ctgCode:'skill'};row.sections[0].value=value;return row;});
  const form={isSubmitted:false,pages:[{page_idx:3}],forms:[{code:'skill',subCtgs:[language,certificate]}],values:{certificate_9:rows}};
  let writes=0;await page.route('**/*',r=>{if(r.request().method()!=='GET'){writes++;return r.abort();}
   return r.fulfill({contentType:'text/html',body:`<meta charset="utf-8"><script>window.added=0;window.inserted=0;window.fileClicks=0;</script>
    <section><div>공인시험</div><div><button type="button" onclick="window.added++">추가하기</button></div></section>
    <section><div>자격증</div><div><input name="certificate_9.0.sections.0.value" value="saved-a"><button type="button" onclick="window.inserted++">추가하기</button></div>
     <div><input name="certificate_9.1.sections.0.value" value="saved-b"><button type="button" onclick="window.inserted++">추가하기</button></div></section>
    <div><input id="file" type="file" hidden onclick="window.fileClicks++"><label for="file" role="button">파일 첨부하기<span tabindex="0">파일 선택</span></label></div>`});});
  await page.goto(target.pageUrl);
  const protocol=await createGenericFairyProtocol({page,journal:{protocol:{adapter:'fairy-step.v1',target,before:{form,principalSha256:'a'.repeat(64)},fields:{},uploads:{}}},
   persist:async()=>{},assertCurrent:async()=>{},assertPublicUrl:async()=>{}});
  const scope={allowedOrigin:'https://kimm.fairy.im',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{},protocol};
  snapshot=await captureGenericActionPage(page,scope);const elements=snapshot.observation.elements;
  assert.equal(elements.length,2);assert.equal(elements.filter(e=>e.type==='file').length,1);
  assert.equal(elements.some(e=>e.tag==='label'||e.name==='추가하기'||e.name==='파일 선택'),false);
  const add=[...snapshot.targets.values()].find(t=>t.meta.name==='어학 공인시험 추가');assert.ok(add);assert.equal(add.meta.context,'공인시험 / 현재 0개');
  policy=await createGenericActionPolicy({context:page.context(),page,allowedOrigin:scope.allowedOrigin,assertCurrent:async()=>{},assertPublicUrl:async()=>{},
   authorize:async plan=>({requestSha256:genericPlanDigest(plan),requests:[],expiresAt:new Date(Date.now()+10000).toISOString()})});
  await executeGenericAction({page,snapshot,action:{action:'click',element_ref:add.element.ref},checkAction:p=>policy.checkAction(p),
   journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
  assert.deepEqual(await page.evaluate(()=>({added:window.added,inserted:window.inserted,fileClicks:window.fileClicks})),{added:1,inserted:0,fileClicks:0});
  assert.deepEqual(await page.locator('input[name]').evaluateAll(es=>es.map(e=>e.value)),['saved-a','saved-b']);assert.equal(writes,0);
 }finally{await snapshot?.close();await policy?.close();await browser.close();}
});

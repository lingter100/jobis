/** 합성 DOM만 관찰한다. 입력·업로드·저장·외부 요청·모델 호출은 하지 않는다. */
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {modelElements} from '../src/generic-action-observation.mjs';

const output=process.argv.find(value=>value.startsWith('--out='))?.slice(6);
const executable=process.argv.find(value=>value.startsWith('--browser='))?.slice(10);
if(!output||!executable)throw Error('OUT_AND_BROWSER_REQUIRED');
const hash=data=>createHash('sha256').update(data).digest('hex');
const legalOnly=process.argv.includes('--legal-catalog-only');
const scenarios=legalOnly?[
  {id:'legal-profile100-answer60',fields:160,options:0,legalCatalog:true},
  {id:'legal-profile100-answer60-select256',fields:160,options:256,legalCatalog:true},
  {id:'legal-profile100-answer60-files20',fields:180,options:256,legalCatalog:true},
]:[
  ...[40,80,160,256].map(fields=>({id:`fields-${fields}`,fields,options:0})),
  ...[100,101,160,256].map(options=>({id:`select-${options}`,fields:40,options})),
  ...[80,160].map(fields=>({id:`fields-${fields}-select-256`,fields,options:256})),
  {id:'large-select-labels',fields:40,options:256,longOptions:true},
];
const names=['학교명','전공','입학일','졸업일','회사명','담당 업무','근무 시작일','근무 종료일'];
const descriptor=(index,spec)=>spec.legalCatalog&&index>=160?
  {kind:'file',name:['이력서','포트폴리오','성적증명서','자격증 증빙'][(index-160)%4],
   purpose:['RESUME','PORTFOLIO','TRANSCRIPT','CERTIFICATE'][(index-160)%4]}:
  spec.legalCatalog&&index>=100?{kind:'answer',name:`경험을 설명하는 합성 문항 ${index-99}`}:
  {kind:'profile',name:names[index%names.length]};
const sourceHashes={};
for(const name of ['generic-action-observer.mjs','generic-action-observation.mjs'])
  sourceHashes[name]=hash(await readFile(new URL('../src/'+name,import.meta.url)));
const browser=await chromium.launch({headless:true,executablePath:resolve(executable)});
const results=[];
try{
  for(const spec of scenarios){
    const context=await browser.newContext(),page=await context.newPage();
    const site='http://127.0.0.1:49152';let blocked=0;
    let html='<!doctype html><meta charset="utf-8"><title>합성 관찰 크기 점검</title><main>';
    for(let index=0;index<spec.fields;index++){
      const group=`이력 ${Math.floor(index/8)+1}`,{kind,name}=descriptor(index,spec);
      html+=`<section role="group"><h3>${group}</h3><label>${name}`;
      if(index===0&&spec.options){
        html+='<select required>';
        for(let option=0;option<spec.options;option++)html+=`<option value="${option}" ${option===spec.options-1?'disabled':''}>${spec.longOptions?'지역과 캠퍼스 학부 학과를 구분하는 합성 선택 항목 '.repeat(4):'가상 학교 전공 '} ${option}</option>`;
        html+='</select>';
      }else if(kind==='answer')html+='<textarea required maxlength="500"></textarea>';
      else if(kind==='file')html+='<input required type="file" accept="application/pdf">';
      else html+='<input required maxlength="120">';
      html+='</label></section>';
    }
    html+='<button type="button">임시저장</button><button type="button">최종 제출</button></main>';
    await context.route('**/*',route=>route.request().url()===site+'/form'?route.fulfill({contentType:'text/html; charset=utf-8',body:html}):(blocked++,route.abort()));
    let snapshot;
    try{
      await page.goto(site+'/form');
      snapshot=await captureGenericActionPage(page,{allowedOrigin:site,ownerId:'synthetic',jobId:'capacity',siteSessionId:'local',assertCurrent:async()=>{},allowLoopbackForTest:true});
      const elements=modelElements(snapshot.observation);
      const materials=Array.from({length:spec.fields},(_,index)=>{
        const {kind,name,purpose}=descriptor(index,spec);
        return {material_ref:'r'+index,kind,label:`이력 ${Math.floor(index/8)+1} ${name}`,question:kind==='answer'?name:null,
          characters:kind==='file'?null:20,utf16_units:kind==='file'?null:20,media_type:kind==='file'?'application/pdf':null,
          purpose:purpose??null,company:null,position:null,application_ref:'selected'};
      });
      const observation={schema_version:'web-action.model-observation.v3',goal:'승인된 자료를 그대로 입력하고 임시저장한 뒤 재조회하세요. 누락·충돌은 사용자 확인을 요청하고 최종 제출하지 마세요.',
        history:[],elements,target:{company:'가상 기업',posting:'합성 공고',position:'개발'},materials,execution_state:{save_status:'not_requested',readback_status:'not_checked'}};
      results.push({...spec,pcAccepted:true,elementCount:elements.length,catalogCounts:Object.fromEntries(['profile','answer','file'].map(kind=>[kind,materials.filter(item=>item.kind===kind).length])),
        pcWireBytes:Buffer.byteLength(JSON.stringify(elements)),aiRequestBytes:Buffer.byteLength(JSON.stringify(observation)),htmlSha256:hash(html),observation});
    }catch(error){results.push({...spec,pcAccepted:false,error:String(error.message),htmlSha256:hash(html)});}
    finally{await snapshot?.close();await context.close();}
    if(blocked)throw Error('UNEXPECTED_EXTERNAL_REQUEST');
  }
}finally{await browser.close();}
const report={schema:'generic-observation-capacity.v1',sourceHashes,syntheticOnly:true,modelCalls:0,gpuCalls:0,writeRequests:0,results};
await writeFile(resolve(output),JSON.stringify(report,null,2),{flag:'wx'});
console.log(JSON.stringify({cases:results.length,pcAccepted:results.filter(item=>item.pcAccepted).length,summary:results.map(({observation,...item})=>item)}));

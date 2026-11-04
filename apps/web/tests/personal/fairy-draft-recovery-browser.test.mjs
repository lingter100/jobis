import {test} from 'node:test';import assert from 'node:assert/strict';import {createRequire}from'node:module';import{fileURLToPath}from'node:url';
const req=createRequire(new URL('../../../desktop/package.json',import.meta.url)),{chromium}=req('playwright'),{build}=req('esbuild');
for(const sectorId of ['1','4'])test(`Fairy ${sectorId}단계 승인 화면에서 이력 원문을 고르고 새 저장 승인만 한 번 전달한다`,async()=>{
 const web=fileURLToPath(new URL('../..',import.meta.url)),selection={expectedOwnerId:'1',postingId:'p',positionId:'j',answers:[],files:[],profile:[{rowId:'r',fieldKey:'school',revision:2}]};
 const material={kind:'profile',materialRef:'profile:r:school',label:'대학원 학교',text:'합성 대학원',sha256:'a'.repeat(64)};
 const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{DraftSavePanel}from'./src/features/auto-apply/components/DraftSavePanel';createRoot(document.getElementById('root')).render(<DraftSavePanel selection={${JSON.stringify(selection)}} materials={[${JSON.stringify(material)}]}/>);`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',plugins:[{name:'api',setup(b){b.onResolve({filter:/^@\/features\/personal-api$/},()=>({path:'api',namespace:'test'}));b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:`export async function personalRequest(path,signal,method='GET',body){const r=await fetch(path,{signal,method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});if(!r.ok)throw Error('failed');return r.json();}`}));}}]});
 const browser=await chromium.launch({headless:true});try{const page=await browser.newPage(),posts=[];
 const row={id:'recovery',ownerId:'1',postingId:'p',positionId:'j',state:'awaiting_approval',expiresAt:new Date(Date.now()+600000).toISOString(),applicationUrl:'https://kimm.fairy.im/application/application-forms/1?page='+String(Number(sectorId)-1),preparationHash:'b'.repeat(64),preparation:{adapterId:'fairy-step.v1',sectorId,questions:[{key:'fairy-school',label:'학교명',minLength:null,maxLength:null}],recovery:{fields:[{key:'fairy-school'}]}},recheckHistory:[]};
 await page.route('**/*',route=>{const r=route.request(),path=new URL(r.url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html; charset=utf-8',body:'<div id="root"></div><script src="/bundle.js"></script>'});
  if(path==='/bundle.js')return route.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text});
  if(path==='/automation-drafts')return route.fulfill({json:[row]});
  if(path==='/automation-material-previews')return route.fulfill({json:{status:'ready_for_field_review',previewHash:'c'.repeat(64),materials:[material]}});
  if(path==='/automation-drafts/recovery/approve'){posts.push(r.postDataJSON());row.state='approved';return route.fulfill({json:row});}
  return route.abort();});
 await page.goto('https://jobis.example.test/');const select=page.getByRole('combobox');await select.waitFor();
 assert.equal(await select.getByRole('option',{name:'대학원 학교'}).count(),1);await select.selectOption(material.materialRef);
 await page.getByText('합성 대학원',{exact:true}).waitFor();await page.getByRole('checkbox').check();await page.getByRole('button',{name:'확인한 답변 임시저장 승인',exact:true}).click();
 await page.getByText('PC의 임시저장 실행을 기다립니다.',{exact:true}).waitFor();assert.equal(posts.length,1);assert.deepEqual(posts[0].bindings,[{key:'fairy-school',materialRef:material.materialRef}]);assert.deepEqual(posts[0].selection,selection);
 }finally{await browser.close();}
});

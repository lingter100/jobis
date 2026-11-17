import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');
const web=fileURLToPath(new URL('../..',import.meta.url));
const browserPath=process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url));
const stubs={
  'next/navigation':`export function useSearchParams(){return new URLSearchParams(location.search)};export function useRouter(){return {push:href=>history.pushState({},'',href)}}`,
  'next/link':`export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
  '@/features/auth/components/AuthProvider':`export function useAuth(){return window.auth}`,
  '@/features/job-posting/api':`const data={status:'ready',data:{items:[{id:'p1',companyName:'한빛전자',title:'개발자',positions:[{id:'j1',name:'SW개발'}]},{id:'p2',companyName:'새봄소프트',title:'개발자',positions:[{id:'j2',name:'백엔드'}]}]}};export function useJobPostings(){return window.metadataError?{status:'error'}:data}`,
  '@/features/application-status/components/ApplicationBoard':`export function Ring({kind}){return <i data-ring={kind}/>}`,
};
const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{InProgressPage}from'./src/features/application-status/components/InProgressPage';const root=createRoot(document.getElementById('root'));window.mount=()=>root.render(<InProgressPage/>);window.mount();`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',define:{'process.env.NEXT_PUBLIC_API_BASE_URL':JSON.stringify('https://jobis.example.test')},plugins:[{name:'screen-stubs',setup(b){b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'tsx',resolveDir:web}));}}]});
const coverage=()=>({schemaVersion:'generic-coverage.v1',pagesObserved:1,observedFields:3,confirmedFields:1,unprocessedFields:1,ambiguousFields:0,unavailableFields:0,existingUnverifiedFields:0,overflow:false,wholeFormComplete:false,items:[
  {fieldKey:'q1',label:'지원 동기',kind:'field',status:'confirmed'},
  {fieldKey:'q2',label:'협업 경험',kind:'field',status:'unprocessed'},
  {fieldKey:'q3',label:'포트폴리오',kind:'file',status:'user_filled'},
]});
const job=(id='a',postingId='p1',positionId='j1',ownerId='1')=>({id,postingId,positionId,ownerId,state:'applying',observationId:'observed',result:{completion:{schemaVersion:'generic-completion.v1',coverage:coverage()}}});
async function setup(browser,handler){
  const page=await browser.newPage();await page.clock.install();
  const methods=[];
  await page.route('**/*',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/v1/automation-input/jobs'){methods.push(route.request().method());return handler(route);}
    return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
  });
  await page.goto('https://jobis.example.test/today/in-progress');
  await page.evaluate(()=>window.auth={status:'authenticated',user:{id:1}});
  await page.addScriptTag({content:bundle.outputFiles[0].text});return {page,methods};
}

test('기업 선택·최근 작업·자동 갱신과 입력 확인 범위를 표시하며 쓰기 요청을 만들지 않는다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:browserPath});
  let jobs=[job(),{...job('b','p2','j2'),state:'queued',result:null},job('old'),job('foreign','p4','j4','9'),{...job('cancel','p3','j3'),state:'cancelled'}];
  try{
    const {page,methods}=await setup(browser,r=>r.fulfill({json:jobs}));
    const selection=page.getByRole('navigation',{name:'진행 중인 지원 선택'});await selection.waitFor();
    assert.equal(await selection.getByRole('button').count(),2);
    await page.locator('summary').filter({hasText:'지원서 자동 입력'}).click();
    assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuenow'),'1');
    assert.equal(await page.getByRole('progressbar').getAttribute('aria-valuemax'),'3');
    assert.equal(await page.getByRole('list',{name:'문항별 진행상황'}).getByRole('listitem').count(),3);
    assert.match(await page.getByRole('list',{name:'문항별 진행상황'}).innerText(),/직접 입력/);
    await selection.getByRole('button',{name:/새봄소프트/}).click();assert.equal(await page.getByRole('progressbar').count(),0);
    jobs[1]={...jobs[1],id:'b-new',state:'waiting_auth'};
    await page.clock.runFor(5100);await page.getByText('로그인 필요',{exact:true}).last().waitFor();
    await page.waitForFunction(()=>document.querySelector('nav[aria-label="진행 중인 지원 선택"] button[aria-pressed="true"]')?.textContent.includes('새봄소프트'));
    await selection.getByRole('button',{name:/한빛전자/}).click();
    await page.locator('summary').filter({hasText:'지원서 자동 입력'}).click();
    const complete=coverage();complete.confirmedFields=3;complete.unprocessedFields=0;complete.items.forEach(item=>item.status='confirmed');
    jobs[0]={...job(),state:'input_verified',result:{completion:{schemaVersion:'generic-completion.v1',coverage:complete}}};
    await page.clock.runFor(5100);await page.waitForFunction(()=>document.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')==='3');
    assert.equal(await page.getByText('지원 완료 표시',{exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'지원 완료로 표시',exact:true}).count(),1);
    assert.equal((await page.locator('body').innerText()).includes('제출만 남음'),false);
    jobs[0]={...job(),state:'needs_review',result:{latestResultAccepted:false,completion:{schemaVersion:'generic-completion.v1',coverage:coverage()},receipts:[{fieldRef:'e1',action:'upload',verified:true},{fieldRef:'e1',action:'upload',verified:true},{fieldRef:'e2',action:'click',verified:true}]}};
    await page.clock.runFor(5100);
    await page.getByText('최신 입력 결과를 확인하지 못했습니다. 확인된 입력 기록만 표시합니다.').waitFor();
    assert.equal(await page.getByRole('progressbar').count(),0);
    assert.equal(await page.getByRole('list',{name:'문항별 진행상황'}).getByRole('listitem').count(),1);
    assert.equal(await page.getByText('지원 완료 표시',{exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'지원 그만두기',exact:true}).count(),1);
    assert.equal(await page.getByRole('button',{name:/저장|제출|승인|시작/}).count(),0);
    assert.deepEqual([...new Set(methods)],['GET']);
    await page.evaluate(()=>{window.metadataError=true;window.mount();});
    await page.getByText('기업·직무 정보를 불러오지 못했습니다. 진행 기록은 계속 확인할 수 있습니다.').waitFor();
  }finally{await browser.close();}
});

test('계정 전환은 이전 조회를 폐기하고 오류·빈 목록·로그아웃을 구분한다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:browserPath});
  let calls=0,release;let mode='first';
  try{
    const {page,methods}=await setup(browser,async r=>{
      calls++;
      if(calls===2){await new Promise(resolve=>release=resolve);return r.fulfill({json:[job()]}).catch(()=>{});}
      if(mode==='error')return r.fulfill({status:503,json:{message:'합성 조회 실패'}});
      return r.fulfill({json:mode==='empty'?[]:[job()]});
    });
    await page.getByRole('heading',{name:'한빛전자 SW개발 지원서',exact:true}).waitFor();
    await page.clock.runFor(5100);await page.waitForTimeout(20);assert.equal(calls,2);
    mode='error';await page.evaluate(()=>{window.auth={status:'authenticated',user:{id:2}};window.mount();});
    await page.getByRole('alert').waitFor();assert.equal((await page.locator('body').innerText()).includes('한빛전자'),false);
    release();await page.waitForTimeout(20);assert.equal((await page.locator('body').innerText()).includes('한빛전자'),false);
    assert.equal((await page.locator('body').innerText()).includes('아직 진행 중인 지원이 없습니다.'),false);
    mode='empty';await page.clock.runFor(5100);await page.getByText('아직 진행 중인 지원이 없습니다.').waitFor();
    assert.equal(await page.getByRole('alert').count(),0);
    await page.evaluate(()=>{window.auth={status:'guest',user:null};window.mount();});
    await page.getByText('로그인하면 진행 중인 지원을 볼 수 있습니다.').waitFor();
    const before=calls;await page.clock.runFor(20_000);assert.equal(calls,before);assert.deepEqual([...new Set(methods)],['GET']);
  }finally{await browser.close();}
});

test('7개 큰 단계는 접힌 채로 시작하고 키보드·독립 펼침·조회 갱신·공고 전환을 지원한다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:browserPath});
  let jobs=[job(),{...job('b','p2','j2'),state:'queued',observationId:null,result:null}];
  try{
    const{page,methods}=await setup(browser,r=>r.fulfill({json:jobs}));
    await page.getByRole('heading',{name:'한빛전자 SW개발 지원서',exact:true}).waitFor();
    const steps=page.getByRole('list',{name:'자동 지원 단계'});
    assert.equal(await steps.locator('details').count(),7);
    for(const title of ['PC 연결 확인','지원서 문항 확인','지원서에 넣을 정보','문항 확정','자기소개서 초안','입력 승인','지원서 자동 입력'])
      assert.equal(await steps.locator('summary').filter({hasText:title}).count(),1);
    assert.equal(await steps.locator('details[open]').count(),0);
    const first=steps.locator('details').nth(0),last=steps.locator('details').nth(6);
    await first.locator('summary').focus();await page.keyboard.press('Enter');
    assert.notEqual(await first.getAttribute('open'),null);
    await page.keyboard.press('Space');assert.equal(await first.getAttribute('open'),null);
    await steps.locator('summary').filter({hasText:'지원서 문항 확인'}).click();
    await last.locator('summary').click();assert.equal(await steps.locator('details[open]').count(),2);
    assert.equal(await page.getByRole('list',{name:'문항별 진행상황'}).getByRole('listitem').count(),3);
    assert.equal(await page.getByRole('list',{name:'문항별 진행상황'}).isVisible(),true);
    const before=await steps.locator('details').nth(4).innerText();assert.equal(before.includes('완료'),false);
    jobs[0]={...job(),state:'needs_review'};await page.clock.runFor(5100);
    await last.locator('summary').filter({hasText:'확인 필요'}).waitFor();
    assert.notEqual(await last.getAttribute('open'),null);
    await page.getByRole('navigation',{name:'진행 중인 지원 선택'}).getByRole('button',{name:/새봄소프트/}).click();
    assert.equal(await steps.locator('details[open]').count(),0);
    await last.locator('summary').click();await page.getByText('문항을 확인하면 항목별 진행상황이 표시됩니다.').waitFor();
    await page.evaluate(()=>{window.auth={status:'authenticated',user:{id:2}};window.mount();});
    await page.getByText('아직 진행 중인 지원이 없습니다.').waitFor();
    assert.equal(await page.getByRole('list',{name:'자동 지원 단계'}).count(),0);
    assert.deepEqual([...new Set(methods)],['GET']);
  }finally{await browser.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {staticFile} from '../../../desktop/web-preview/static-files.mjs';
import {WEB_ORIGIN} from '../../../desktop/web-preview/settings.mjs';

// 루프백 API 주소로 npm run build한 정적 결과에서 실제 Next 라우터와 화면을 검사한다.
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright');
const root=fileURLToPath(new URL('../../out/',import.meta.url));
const shots=fileURLToPath(new URL('../../../../.codex-build/start-progress/',import.meta.url));
const origin='http://127.0.0.1:4275';
const pc='00000000-0000-4000-8000-000000000001';
const position=(id,name)=>({id,name,category:'IT/개발',employmentType:'신입',questions:[]});
const posting=(id,companyName,positions)=>({id,companyName,positions,title:'개발자 모집',companyType:'기타기업',employmentTypes:['신입'],startAt:'2026-01-01T00:00:00Z',endAt:'2099-12-31T00:00:00Z',writerCount:0,viewCount:0,bookmarkCount:0,homepageVisitCount:0,applyUrl:'https://careers.example.test/'});
const postings=[posting('p1','시작할 기업',[position('r1','플랫폼 개발')]),posting('p2','기존 기업',[position('r2','기존 직무')])];

test('실제 정적 앱의 목록·상세에서 시작하고 지원중의 선택·재진입을 데스크톱과 모바일에서 확인한다',async()=>{
  const server=createServer(async(req,res)=>{
    try{
      const file=await staticFile(root,new URL(req.url,origin).pathname);
      if(!file){res.writeHead(404);return res.end();}
      res.writeHead(200,{'Content-Type':file.contentType});res.end(await readFile(file.path));
    }catch{res.writeHead(500);res.end();}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(4275,'127.0.0.1',resolve);});
  const browser=await chromium.launch({headless:true});
  await mkdir(shots,{recursive:true});
  try{
    for(const viewport of [{width:1460,height:960},{width:390,height:844}]){
      const context=await browser.newContext({viewport,serviceWorkers:'block'});
      const errors=[],external=[],writes=[];
      let jobs=[{id:'old-job',ownerId:'1',postingId:'p2',positionId:'r2',deviceId:pc,state:'queued'}];
      await context.route('**/*',async route=>{
        const request=route.request(),url=new URL(request.url());
        const packagedApi=url.origin===WEB_ORIGIN&&url.pathname.startsWith('/api/v1/');
        if(url.origin!==origin&&!packagedApi){external.push(request.url());return route.abort();}
        if(!url.pathname.startsWith('/api/'))return route.continue();
        const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Credentials':'true',
          'Access-Control-Allow-Methods':'GET,POST,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type,X-CSRF-TOKEN,X-XSRF-TOKEN'};
        if(request.method()==='OPTIONS')return route.fulfill({status:204,headers});
        const reply=json=>route.fulfill({json,headers});
        if(url.pathname==='/api/v1/auth/me')return reply({id:1,nickname:'로컬검증',email:'local@example.test',role:'USER',passwordChangeRequired:false});
        if(url.pathname==='/api/v1/auth/csrf')return reply({token:'fixture',headerName:'X-CSRF-TOKEN'});
        if(url.pathname==='/api/v1/favorites')return reply({items:[],total:0});
        if(url.pathname.startsWith('/api/v1/notifications'))return reply({items:[],total:0,unreadCount:0});
        if(url.pathname==='/api/v1/job-postings')return reply({items:postings,total:postings.length});
        if(url.pathname==='/api/v1/job-postings/p1')return reply(postings[0]);
        if(url.pathname==='/api/v1/job-posting-metadata')return reply({items:[],pending:false});
        if(url.pathname==='/api/v1/pc-question-devices')return reply([{deviceId:pc,label:'로컬 PC',online:true,expiresAt:'2099-12-31T00:00:00Z'}]);
        if(url.pathname==='/api/v1/automation-input/jobs'){
          if(request.method()==='GET')return reply(jobs);
          const body=request.postDataJSON();writes.push(body);
          const created={...body,ownerId:'1',state:'queued'};jobs.unshift(created);return reply(created);
        }
        errors.push(`예상하지 않은 API: ${request.method()} ${url.pathname}`);return route.abort();
      });
      const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
      // 모바일은 공고 상세의 같은 시작 버튼도 검증한다.
      await page.goto(origin+(viewport.width===390?'/jobs/view/?id=p1':'/jobs/'));
      const start=page.getByRole('button',{name:'자동 지원 시작',exact:true});await start.waitFor();
      await page.screenshot({path:shots+`jobs-${viewport.width}.png`,fullPage:true});
      await start.click();await page.waitForURL('**/today/in-progress/**');
      const nav=page.getByRole('navigation',{name:'진행 중인 지원 선택'});await nav.waitFor();
      assert.equal(writes.length,1);assert.equal(writes[0].postingId,'p1');assert.equal(writes[0].positionId,'r1');
      assert.equal(await nav.getByRole('button').count(),2);assert.match(await nav.locator('[aria-pressed="true"]').innerText(),/시작할 기업/);
      // 최신 틀은 모바일에서 이동 후 메뉴를 접으므로 사용자가 펼친 상태도 확인한다.
      if(viewport.width<768)await page.getByRole('button',{name:'메뉴 펼치기',exact:true}).click();
      assert.equal(await page.getByRole('link',{name:'지원중',exact:true}).getAttribute('aria-current'),'page');
      const steps=page.getByRole('list',{name:'자동 지원 단계'});
      assert.equal(await steps.locator('details').count(),7);
      assert.equal(await steps.locator('details[open]').count(),0);
      await page.screenshot({path:shots+`progress-${viewport.width}.png`,fullPage:true});
      await steps.locator('summary').filter({hasText:'지원서 문항 확인'}).click();
      await steps.locator('summary').filter({hasText:'지원서 자동 입력'}).click();
      assert.equal(await steps.locator('details[open]').count(),2);
      assert.equal(await page.getByText('문항을 확인하면 항목별 진행상황이 표시됩니다.').isVisible(),true);
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:shots+`progress-expanded-${viewport.width}.png`,fullPage:true,animations:'disabled'});
      assert.equal(writes.length,1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      await page.reload();await nav.waitFor();assert.equal(await nav.getByRole('button').count(),2);
      assert.equal(await steps.locator('details[open]').count(),0);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
      assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
      await context.close();
    }
  }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});

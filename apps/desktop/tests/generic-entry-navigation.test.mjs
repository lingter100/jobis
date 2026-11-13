import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createGenericActionPolicy,genericPlanDigest} from '../src/generic-action-policy.mjs';
import {genericEntryNavigationPending} from '../src/generic-entry-navigation.mjs';

test('입력 전 새 창 GET은 전송 전 취소하고 같은 작업 창에서 한 번만 열며 위험한 이동을 차단한다',async t=>{
 const seen=[];const server=createServer((req,res)=>{seen.push({method:req.method,url:req.url});
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end(req.url==='/form'?'<label>이름<input></label>':
   `<button type="button" id="open">지원서 작성 화면</button><input id="kept" value="preserve">`);
 });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 try{
  for(const scenario of [
   {name:'허용한 공고의 양식 GET 한 번',script:"window.open('/form','_blank')",allowed:true,success:true},
   {name:'최종 제출 URL 금지',script:"window.open('/submit','_blank')",allowed:true,success:false},
   {name:'다른 출처로 자료 전달 금지',script:"window.open('https://example.invalid/form','_blank')",allowed:true,success:false},
   {name:'새 창 POST 금지',script:"const f=document.createElement('form');f.method='POST';f.action='/form';f.target='_blank';document.body.append(f);f.submit()",allowed:true,success:false},
   {name:'둘 이상 새 창 금지',script:"window.open('/form?one','_blank');window.open('/form?two','_blank')",allowed:true,success:false},
   {name:'입력한 화면에서는 기존 팝업 차단 유지',script:"window.open('/form','_blank')",allowed:false,success:false},
  ])await t.test(scenario.name,async()=>{
   const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
   context.on('page',opened=>{if(opened!==page&&!genericEntryNavigationPending(context))void opened.close().catch(()=>{});});
   await page.goto(origin+'/');await page.locator('#open').evaluate((el,script)=>el.setAttribute('onclick',script),scenario.script);
   let valid=true;const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,
    allowEntryNavigation:()=>scenario.allowed,assertCurrent:async()=>{if(!valid)throw Error('PC_INPUT_SESSION_EXPIRED');},
    authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+10000).toISOString(),requests:[]})});
   const plan={operation:'click'},lease=await policy.checkAction(plan);const from=seen.length;
   try{await lease.consume();await page.locator('#open').click();
    let result,error;try{result=await lease.verify();}catch(e){error=e;}
    if(scenario.success){assert.equal(error,undefined);assert.equal(page.url(),origin+'/form');assert.equal(result.entryNavigation.initialRequestBlocked,true);
      assert.deepEqual(seen.slice(from).filter(x=>x.url==='/form'),[{method:'GET',url:'/form'}]);assert.equal(result.writeRequests,0);
    }else{assert.equal(page.url(),origin+'/');assert.equal(await page.locator('#kept').inputValue(),'preserve');
      assert.equal(seen.slice(from).filter(x=>/^\/(form|submit)/.test(x.url)).length,0);
      if(scenario.allowed)assert.match(error?.message??'',/PC_GENERIC_ENTRY_/);
    }
    assert.equal(context.pages().length,1);
   }finally{await lease.close();await policy.close();await context.close();}
  });
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { installQuestionReadPolicy } from '../src/generic-question-policy.mjs';
import { runGenericQuestionTask,questionModelObservation,exactQuestionText } from '../src/generic-question-runner.mjs';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { inputAuthenticationRequired } from '../src/input-authentication.mjs';

const browserPath=process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url));
test('범용 문항은 원문·분량·필수값을 DOM에서 가져오며 공개 링크·다음 단계만 읽고 쓰기는 차단한다',async()=>{
  let posts=0,saves=0;
  const prompt='회사를 선택한 이유를 설명하세요.\n경험과 연결해 작성하세요.';
  const server=createServer((req,res)=>{
    if(req.method==='POST'){posts++;req.resume();res.end('{}');return;}
    if(req.url==='/save'||req.url.startsWith('/gateway'))saves++;
    res.setHeader('Content-Type','text/html; charset=utf-8');
    if(req.url==='/posting')res.end('<a href="/questions">지원하기</a>');
    else if(req.url==='/login')res.end('<label>이메일<input name="email"></label><input type="password">');
    else res.end(`<div id="step1"><label>${prompt}<textarea maxlength="500" required>PRIVATE_SAVED_ANSWER</textarea></label>
      <label>이메일<input type="email" value="PRIVATE_ACCOUNT"></label><button type="button" onclick="document.getElementById('step1').hidden=true;document.getElementById('step2').hidden=false;fetch('/draft',{method:'POST',body:'secret'})">다음</button></div>
      <div id="step2" hidden><label>프로젝트 경험<textarea aria-describedby="detail"></textarea></label><p id="detail">프로젝트에서 맡은 역할을 설명하세요. 최대 2000 bytes</p><button type="button" onclick="fetch('/save',{method:'POST'})">임시저장</button></div>
      <script>fetch('/startup-write',{method:'POST',body:'never-leave'}).catch(()=>{});fetch('/gateway?action=save').catch(()=>{});</script>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:browserPath});
  const context=await browser.newContext({serviceWorkers:'block'}),page=await context.newPage();
  const check=async()=>{},guard=await installQuestionReadPolicy({page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:check});
  const device={ownerId:'1'},job={jobId:randomUUID(),ownerId:'1',adapterId:'generic-question.v1',requestId:randomUUID(),applicationUrl:origin+'/posting'};
  const sent=[];
  try{
    await page.goto(job.applicationUrl);
    const result=await runGenericQuestionTask({job,device,session:{page,audit:guard.audit},assertCurrent:check,
      signal:new AbortController().signal,allowLoopbackForTest:true,transport:{suggest:async(_d,_j,body)=>{
        sent.push(body);const elements=body.observation.elements;
        const next=elements.find(e=>e.name==='지원하기'||e.name==='다음');
        return {suggestion:{question_refs:elements.filter(e=>e.tag==='textarea').map(e=>e.ref),
          next_action:next?{action:'click',element_ref:next.ref}:{action:'done',element_ref:null}},modelRef:'synthetic-selector'};
      }}});
    assert.equal(result.coverage,'observed_pages_only');assert.equal(result.pages.length,3);
    const questions=result.pages.flatMap(p=>p.questions);assert.equal(questions.length,2);
    assert.equal(questions[0].text,prompt);assert.equal(questions[0].maxLength,500);assert.equal(questions[0].lengthUnit,'UTF16');assert.equal(questions[0].required,true);
    assert.equal(questions[1].maxLength,2000);assert.equal(questions[1].lengthUnit,'UTF8_BYTE');
    assert.equal(questions[1].text,'프로젝트 경험\n프로젝트에서 맡은 역할을 설명하세요. 최대 2000 bytes');assert.equal(questions[1].required,null);
    assert.equal(JSON.stringify(sent).includes('PRIVATE'),false);assert.equal(JSON.stringify(sent).includes('stateSha256'),false);
    assert.equal(posts,0);assert.equal(saves,0);assert.equal(guard.audit.allowedWriteRequests,0);assert.ok(guard.audit.blockedWriteRequests>=2);
    assert.ok(result.unreadReasons.includes('QUESTION_WRITE_BLOCKED'));
    await page.goto(origin+'/login');assert.equal(await inputAuthenticationRequired(page,origin),true);
  }finally{guard.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test('지원 링크 뒤 로그인으로 이동하면 원래 지원 주소로 돌아와 읽기만 이어간다',async()=>{
  let authenticated=false,authCalls=0;
  const server=createServer((req,res)=>{
    res.setHeader('Content-Type','text/html; charset=utf-8');
    if(req.url==='/apply'&&!authenticated){res.writeHead(302,{Location:'/login'});res.end();return;}
    res.end(req.url==='/posting'?'<a href="/apply">지원하기</a>':req.url==='/login'?'<input type="password">':
      '<label>지원 동기를 작성하세요.<textarea></textarea></label>');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:browserPath}),context=await browser.newContext(),page=await context.newPage();
  const check=async()=>{},guard=await installQuestionReadPolicy({page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:check});
  const session={page,audit:guard.audit};
  try{
    await page.goto(origin+'/posting');
    const result=await runGenericQuestionTask({job:{adapterId:'generic-question.v1',ownerId:'1',jobId:randomUUID(),requestId:randomUUID(),applicationUrl:origin+'/posting'},
      device:{ownerId:'1'},session,assertCurrent:check,signal:new AbortController().signal,allowLoopbackForTest:true,
      authenticate:async target=>{authCalls++;assert.equal(target.loginUrl,origin+'/login');assert.equal(target.applicationUrl,origin+'/apply');
        authenticated=true;await page.goto(target.applicationUrl);return session;},
      transport:{suggest:async(_d,_j,body)=>{const elements=body.observation.elements,link=elements.find(e=>e.tag==='a');
        assert.equal(elements.some(e=>e.type==='password'),false);
        return {suggestion:{question_refs:elements.filter(e=>e.tag==='textarea').map(e=>e.ref),
          next_action:link?{action:'click',element_ref:link.ref}:{action:'done',element_ref:null}},modelRef:'synthetic-selector'};}}});
    assert.equal(authCalls,1);assert.equal(result.pages.flatMap(p=>p.questions).length,1);assert.deepEqual(result.unreadReasons,[]);
    assert.equal(guard.audit.allowedWriteRequests,0);
  }finally{guard.close();await browser.close();await new Promise(r=>server.close(r));}
});

test('변조된 모델의 입력·존재하지 않는 ref를 실행하지 않고 부분 결과로 남긴다',async()=>{
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<label>지원 동기<textarea>preserved</textarea></label>');});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:browserPath}),context=await browser.newContext(),page=await context.newPage();
  const check=async()=>{},guard=await installQuestionReadPolicy({page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:check});
  try{
    await page.goto(origin);const job={adapterId:'generic-question.v1',ownerId:'1',jobId:randomUUID(),requestId:randomUUID(),applicationUrl:origin};
    for(const suggestion of [{question_refs:['e0'],next_action:{action:'fill',element_ref:'e0'}},
      {question_refs:['e99'],next_action:{action:'done',element_ref:null}}]){
      const result=await runGenericQuestionTask({job,device:{ownerId:'1'},session:{page,audit:guard.audit},assertCurrent:check,
        signal:new AbortController().signal,allowLoopbackForTest:true,transport:{suggest:async()=>({suggestion,modelRef:'invalid-selector'})}});
      assert.deepEqual(result.pages,[]);assert.ok(result.unreadReasons.includes('PC_QUESTION_MODEL_RESPONSE_INVALID'));
      assert.equal(await page.locator('textarea').inputValue(),'preserved');
    }
    const snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'1',jobId:job.jobId,siteSessionId:randomUUID(),allowLoopbackForTest:true,assertCurrent:check});
    try{const payload=questionModelObservation(snapshot);assert.equal(JSON.stringify(payload).includes('preserved'),false);}finally{await snapshot.close();}
  }finally{guard.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});

test('모델 대기·원문 투영 중 바뀐 DOM은 이전 ref를 버리고 두 번까지만 다시 관찰한다',async()=>{
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<label>이전 지원 동기<textarea></textarea></label>');});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:browserPath}),context=await browser.newContext(),page=await context.newPage();
  const check=async()=>{},guard=await installQuestionReadPolicy({page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:check});
  const job={adapterId:'generic-question.v1',ownerId:'1',jobId:randomUUID(),requestId:randomUUID(),applicationUrl:origin};
  const base={job,device:{ownerId:'1'},session:{page,audit:guard.audit},assertCurrent:check,signal:new AbortController().signal,allowLoopbackForTest:true};
  try{
    await page.goto(origin);let calls=0;
    const recovered=await runGenericQuestionTask({...base,transport:{suggest:async(_d,_j,body)=>{
      calls++;if(calls===1)await page.evaluate(()=>{document.body.innerHTML='<label>이름<input></label><label>새 지원 동기<textarea></textarea></label>';});
      return {suggestion:{question_refs:body.observation.elements.filter(e=>e.tag==='textarea').map(e=>e.ref),next_action:{action:'done',element_ref:null}},modelRef:'synthetic-selector'};
    }}});
    assert.equal(calls,2);assert.equal(recovered.pages.length,1);assert.equal(recovered.pages[0].questions[0].fieldRef,'e1');
    assert.equal(recovered.pages[0].questions[0].text,'새 지원 동기');assert.deepEqual(recovered.unreadReasons,[]);

    await page.goto(origin);calls=0;
    const unstable=await runGenericQuestionTask({...base,transport:{suggest:async(_d,_j,body)=>{
      calls++;await page.evaluate(n=>{document.querySelector('label').firstChild.textContent='계속 바뀐 문항 '+n;},calls);
      return {suggestion:{question_refs:body.observation.elements.map(e=>e.ref),next_action:{action:'done',element_ref:null}},modelRef:'synthetic-selector'};
    }}});
    assert.equal(calls,3);assert.deepEqual(unstable.pages,[]);assert.ok(unstable.unreadReasons.includes('PC_GENERIC_PAGE_CHANGED'));

    await page.goto(origin);await page.evaluate(()=>{document.body.innerHTML='<label>첫 문항<textarea></textarea></label><label>변경 전 둘째 문항<textarea></textarea></label>';});
    calls=0;let mutated=false;
    const projected=await runGenericQuestionTask({...base,capture:async(p,c)=>{
      const snapshot=await captureGenericActionPage(p,c),first=snapshot.targets.get('e0'),evaluate=first.handle.evaluate.bind(first.handle);
      first.handle.evaluate=async(fn,arg)=>{const result=await evaluate(fn,arg);if(fn===exactQuestionText&&calls===1&&!mutated){mutated=true;
        await p.evaluate(()=>{document.querySelectorAll('label')[1].firstChild.textContent='변경 후 둘째 문항';});}return result;};return snapshot;
    },transport:{suggest:async(_d,_j,body)=>{calls++;return {suggestion:{question_refs:body.observation.elements.map(e=>e.ref),next_action:{action:'done',element_ref:null}},modelRef:'synthetic-selector'};}}});
    assert.equal(calls,2);assert.equal(projected.pages.length,1);assert.deepEqual(projected.pages[0].questions.map(q=>q.text),['첫 문항','변경 후 둘째 문항']);
    assert.equal(guard.audit.allowedWriteRequests,0);
  }finally{guard.close();await browser.close();await new Promise(r=>server.close(r));}
});

test('label 없는 작은 단일 필드 구역만 연결하고 여러 입력칸·기존 답변은 문항으로 섞지 않는다',async()=>{
  const server=createServer((_req,res)=>{res.setHeader('Content-Type','text/html; charset=utf-8');res.end(`
    <section><div><div>협업 중 어려움을 해결한 경험을 설명하세요.</div><div style="display:none">HIDDEN_NOT_QUESTION</div><textarea>PRIVATE_SAVED_TEXT</textarea></div></section>
    <section><div>어느 입력칸의 질문인지 구분할 수 없는 안내</div><textarea>PRIVATE_ONE</textarea><textarea>PRIVATE_TWO</textarea></section>`);});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:browserPath}),context=await browser.newContext(),page=await context.newPage();
  const check=async()=>{},guard=await installQuestionReadPolicy({page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:check});
  try{
    await page.goto(origin);let sent;
    const result=await runGenericQuestionTask({job:{adapterId:'generic-question.v1',ownerId:'1',jobId:randomUUID(),requestId:randomUUID(),applicationUrl:origin},
      device:{ownerId:'1'},session:{page,audit:guard.audit},assertCurrent:check,signal:new AbortController().signal,allowLoopbackForTest:true,
      transport:{suggest:async(_d,_j,body)=>{sent=body;return {suggestion:{question_refs:body.observation.elements.map(e=>e.ref),
        next_action:{action:'done',element_ref:null}},modelRef:'synthetic-selector'};}}});
    assert.equal(sent.observation.elements[0].name,'협업 중 어려움을 해결한 경험을 설명하세요.');
    assert.deepEqual(sent.observation.elements.slice(1).map(e=>e.name),['','']);
    assert.equal(JSON.stringify(sent).includes('PRIVATE'),false);assert.equal(JSON.stringify(sent).includes('HIDDEN_NOT_QUESTION'),false);
    assert.deepEqual(result.pages[0].questions.map(q=>q.text),['협업 중 어려움을 해결한 경험을 설명하세요.']);
    assert.ok(result.unreadReasons.includes('UNLABELED_FIELDS'));assert.ok(result.unreadReasons.includes('QUESTION_TEXT_UNREADABLE'));
    assert.equal(await page.locator('textarea').first().inputValue(),'PRIVATE_SAVED_TEXT');assert.equal(guard.audit.allowedWriteRequests,0);
  }finally{guard.close();await browser.close();await new Promise(r=>server.close(r));}
});

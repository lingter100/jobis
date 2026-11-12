import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { captureGenericActionPage } from '../src/generic-action-observer.mjs';
import { executeGenericAction } from '../src/generic-action-executor.mjs';
import { inspectGenericCompletion } from '../src/generic-action-completion.mjs';
import { inspectGenericComboboxSelection } from '../src/generic-combobox.mjs';
import { createGenericActionPolicy,genericHash,genericPlanDigest } from '../src/generic-action-policy.mjs';

// 통합하지 않은 공통 실행기 CPU 시험이다. 모델·실사이트·설치본 시험으로 세지 않는다.
test('공통 DOM 동작·원본 첨부·단발 요청 권한을 실제 Chromium에서 확인',async()=>{
  let saves=0,finals=0;
  const html=`<label>Name<input id="name" maxlength="20" required></label>
    <label>짧은 문항 (최대 4 bytes)<input id="limited"></label>
    <label>Score<input type="number" min="0" max="4.5" step="0.1"></label>
    <label>Digits<input pattern="[0-9]{3}" minlength="3"></label>
    <label>Employment<select><option value="">Choose</option><option>Full time</option></select></label>
    <label>Choice A<input type="radio" name="choice" checked></label><label>Choice B<input type="radio" name="choice"></label>
    <label>School<input role="combobox" aria-controls="options" readonly onclick="document.getElementById('options').hidden=false"></label>
    <div id="options" role="listbox" hidden><button type="button" role="option" onclick="document.querySelector('[role=combobox]').value=this.innerText">Synthetic University</button></div>
    <label>Major<input role="combobox" aria-controls="majors" oninput="document.getElementById('majors').hidden=false"></label>
    <div id="majors" role="listbox" hidden><button type="button" role="option" onclick="document.querySelector('[aria-controls=majors]').value=this.innerText">Computer science</button></div>
    <label>Already selected school<input role="combobox" aria-controls="selected-school" value="Selected University" aria-valuetext="Selected University" aria-expanded="false" onclick="window.selectedClicks=(window.selectedClicks??0)+1" oninput="window.selectedInputs=(window.selectedInputs??0)+1" onkeydown="window.selectedKeys=(window.selectedKeys??0)+1"></label>
    <div id="selected-school" role="listbox" hidden><button type="button" role="option" aria-selected="true" onclick="window.optionClicks=(window.optionClicks??0)+1">Selected University</button></div>
    <label>Duplicate school<input role="combobox" aria-controls="duplicates" readonly onclick="document.getElementById('duplicates').hidden=false"></label>
    <div id="duplicates" role="listbox" hidden><button type="button" role="option">Ambiguous University</button><button type="button" role="option">Ambiguous University</button></div>
    <button type="button" role="option">Unrelated option</button>
    <div role="checkbox" tabindex="0" aria-label="Remote work" aria-checked="false" onclick="this.setAttribute('aria-checked',this.getAttribute('aria-checked')==='false'?'true':'false')">Remote work</div>
    <label>증명사진<input id="photo" type="file" accept="image/png"></label>
    <button type="button" onclick="fetch('/draft',{method:'POST',body:JSON.stringify({name:document.getElementById('name').value})})">Save draft</button>
    <button type="button" onclick="fetch('/submit',{method:'POST'})">Submit application</button>
    <button type="button" onclick="fetch('/unexpected',{method:'POST'})">Unknown write</button>
    <button type="button" onclick="window.exitClicks=(window.exitClicks??0)+1">저장 후 나가기</button>
    <a href="/form?action=submit">Finish later</a>
    <div id="shadow"></div><script>document.getElementById('shadow').attachShadow({mode:'open'}).innerHTML='<label>Shadow note<input></label>'</script>
    <iframe srcdoc="&lt;label&gt;Frame note&lt;input&gt;&lt;/label&gt;"></iframe>`;
  const server=createServer((request,response)=>{
    if(request.url==='/form?action=submit')finals++;
    if(request.method==='POST'){request.resume();request.on('end',()=>{if(request.url==='/draft')saves++;if(request.url==='/submit')finals++;response.end('{}');});}
    else {response.setHeader('Content-Type','text/html; charset=utf-8');response.end(html);}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const context=await browser.newContext(),page=await context.newPage();
  const captured={allowedOrigin:origin,ownerId:'owner',jobId:'job',siteSessionId:'session',allowLoopbackForTest:true,assertCurrent:async()=>{}};
  const journalRows=new Map();
  const journal={async begin(plan){const previous=journalRows.get(plan.operationId);if(previous)return previous;const entry={status:'reserved',fresh:true};journalRows.set(plan.operationId,{status:'uncertain'});return entry;},
    async complete(receipt){journalRows.set(receipt.operationId,{status:'completed',receipt});}};
  const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:async()=>{},
    authorize:async plan=>({requestSha256:genericPlanDigest(plan),expiresAt:new Date(Date.now()+30_000).toISOString(),
      requests:plan.action.action==='click'&&page.url().endsWith('/form')&&plan.action.element_ref===saveRef?
        [{method:'POST',url:origin+'/draft',bodySha256:genericHash(JSON.stringify({name:'Exact 원문'})),maxBytes:100,count:1}]:[]})});
  let saveRef;
  const profile=text=>({approved:true,ownerId:'owner',jobId:'job',materialRef:'profile',revision:'1',kind:'profile',text,sha256:genericHash(text)});
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2ioAAAAASUVORK5CYII=','base64');
  const file={approved:true,ownerId:'owner',jobId:'job',materialRef:'photo',revision:'1',kind:'file',purpose:'PHOTO',sha256:genericHash(png),
    file:{name:'synthetic.png',mimeType:'image/png',sizeBytes:png.length,sha256:genericHash(png)}};
  async function act(name,action,material){
    const snapshot=await captureGenericActionPage(page,captured);
    const element=snapshot.observation.elements.find(item=>item.name===name);assert.ok(element,name);
    if(name==='Save draft')saveRef=element.ref;
    try{return await executeGenericAction({page,snapshot,action:{action,element_ref:element.ref},checkAction:plan=>policy.checkAction(plan),
      resolveMaterial:async()=>material,resolveFile:async()=>Buffer.from(png),journal});}finally{await snapshot.close();}
  }
  try {
    await page.goto(origin+'/form');
    const snapshot=await captureGenericActionPage(page,captured);
    const names=snapshot.observation.elements.map(element=>element.name);
    assert.ok(names.includes('Shadow note'));assert.ok(names.includes('Frame note'));
    assert.equal(snapshot.observation.elements.find(e=>e.name==='School').readonly,true);
    assert.equal(JSON.stringify(snapshot.observation).includes('Exact 원문'),false);
    const incomplete=await inspectGenericCompletion({snapshot,approvedMaterials:[{kind:'file',purpose:'PHOTO'}]});
    assert.equal(incomplete.blocked,true);assert.equal(incomplete.missingRequired[0].label,'Name');
    assert.equal(incomplete.unresolvedFiles[0].approvedCandidateCount,1);await snapshot.close();
    await page.evaluate(()=>{window.testInputEvents=0;document.getElementById('name').addEventListener('input',()=>window.testInputEvents++);});
    assert.equal((await act('Name','fill',profile('Exact 원문'))).status,'input_verified');
    const inputEvents=await page.evaluate(()=>window.testInputEvents);
    const existing=await act('Name','fill',profile('Exact 원문'));
    assert.equal(existing.alreadyMatched,true);assert.equal(existing.writeAttempted,false);
    await assert.rejects(act('Name','fill',profile('Other')),/EXISTING_VALUE/);
    assert.equal(await page.evaluate(()=>window.testInputEvents),inputEvents);
    await assert.rejects(act('짧은 문항 (최대 4 bytes)','fill',profile('가나')),/LENGTH_EXCEEDED/);
    await assert.rejects(act('Score','fill',profile('5.1')),/NATIVE_CONSTRAINT/);
    await assert.rejects(act('Digits','fill',profile('ab1')),/NATIVE_CONSTRAINT/);
    assert.equal((await act('Score','fill',profile('4.5'))).verified,true);
    assert.equal((await act('Digits','fill',profile('123'))).verified,true);
    await page.locator('input[name="choice"]').evaluateAll(nodes=>{window.testChoiceClicks=0;for(const n of nodes)n.addEventListener('click',()=>window.testChoiceClicks++);});
    const existingChoice=await act('Choice A','check',profile('Choice A'));
    assert.equal(existingChoice.alreadyMatched,true);assert.equal(existingChoice.writeAttempted,false);
    assert.equal(await page.evaluate(()=>window.testChoiceClicks),0);
    await assert.rejects(act('Choice B','check',profile('Choice B')),/EXISTING_VALUE/);
    assert.equal((await act('Employment','select',profile('Full time'))).verified,true);
    assert.equal((await act('School','click')).status,'action_dispatched');
    const selected=await act('Synthetic University','click',profile('Synthetic University'));
    assert.equal(selected.status,'action_dispatched');assert.equal(selected.selection.labelVerified,true);assert.equal(selected.selection.serverCodeVerified,false);
    await assert.rejects(act('Unrelated option','click',profile('Unrelated option')),/OPTION_CONTROL_UNCONFIRMED/);
    assert.equal(await page.locator('[aria-controls=options]').inputValue(),'Synthetic University');
    assert.equal((await act('Major','select',profile('Computer science'))).selection.labelVerified,true);
    const reusedSchool=await act('Already selected school','select',profile('Selected University'));
    assert.equal(reusedSchool.alreadyMatched,true);assert.equal(reusedSchool.writeAttempted,false);
    assert.equal(reusedSchool.selection.evidence,'linked_selected_option');assert.equal(reusedSchool.selection.serverCodeVerified,false);
    assert.deepEqual(await page.evaluate(()=>[window.selectedClicks??0,window.selectedInputs??0,window.selectedKeys??0,window.optionClicks??0]),[0,0,0,0]);
    const selectedSnapshot=await captureGenericActionPage(page,captured);
    try{const target=[...selectedSnapshot.targets.values()].find(row=>row.meta.name==='Already selected school');
      await page.locator('#selected-school [role=option]').evaluate(option=>option.removeAttribute('aria-selected'));
      assert.equal(await inspectGenericComboboxSelection(target,'Selected University'),null,'문자열만 같은 검색어는 선택 완료가 아니다');
      await page.locator('#selected-school [role=option]').evaluate(option=>{option.setAttribute('aria-selected','true');option.after(option.cloneNode(true));});
      assert.equal(await inspectGenericComboboxSelection(target,'Selected University'),null,'동일한 선택 옵션 둘은 모호하다');
      await page.locator('#selected-school [role=option]').last().evaluate(option=>option.remove());
      assert.equal(await inspectGenericComboboxSelection(target,'Other University'),null);
    }finally{await selectedSnapshot.close();}
    await assert.rejects(act('Duplicate school','select',profile('Ambiguous University')),/OPTION_AMBIGUOUS/);
    const remote={...profile('true'),boolean:true};
    assert.equal((await act('Remote work','click',remote)).verified,true);
    assert.equal((await act('Remote work','click',remote)).alreadyMatched,true);
    const uploaded=await act('증명사진','upload',file);
    assert.equal(uploaded.status,'file_input_verified');assert.equal(uploaded.uploadCompleteVerified,false);
    const ready=await captureGenericActionPage(page,captured);
    assert.equal((await inspectGenericCompletion({snapshot:ready,approvedMaterials:[{kind:'file',purpose:'PHOTO'}]})).blocked,false);await ready.close();
    assert.equal((await act('증명사진','upload',file)).alreadyMatched,true);
    const saved=await act('Save draft','click');assert.equal(saved.status,'save_requested_unverified');assert.equal(saves,1);
    await assert.rejects(act('Submit application','click'),/COMMIT_OR_AUTH/);assert.equal(finals,0);
    const beforeExitJournal=journalRows.size;
    await assert.rejects(act('저장 후 나가기','click'),/PC_GENERIC_EXIT_REQUIRES_USER/);
    assert.equal(await page.evaluate(()=>window.exitClicks??0),0);
    assert.equal(journalRows.size,beforeExitJournal);
    await assert.rejects(act('Unknown write','click'),/REQUEST_BLOCKED/);assert.ok(policy.blocked.includes('REQUEST_NOT_GRANTED'));
    await assert.rejects(act('Finish later','click'),/REQUEST_BLOCKED/);assert.equal(finals,0);
  } finally {await policy.close();await context.close();await browser.close();await new Promise(resolve=>server.close(resolve));}
});

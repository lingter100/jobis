import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { fileURLToPath } from 'node:url';
import { describeCalendarTrigger,pickCalendarTriggerDate } from '../src/generic-calendar-trigger.mjs';
import { captureGenericActionPage,assertGenericSnapshot,readGenericTarget } from '../src/generic-action-observer.mjs';

// 그리팅 달력을 본뜬 화면(2026-11-16 확인): 'Open calendar' 단추, role=application 달력, 날짜 칸 이름 'Choose 1990년 1월 8일 월요일',
// 이전·다음 달 단추, 연-월 선택판은 달 단추 이름 '2026년 3월'과 이전·다음 연도 단추.
const page_html=`<form>
  <div role="group"><label>생년월일 *</label><div><button type="button" id="birth" aria-label="Open calendar" aria-haspopup="grid" data-view="day" data-start="1990-01">날짜 선택</button></div></div>
  <div role="group"><label>재학기간</label><div>
    <button type="button" id="from" aria-label="Open calendar" aria-haspopup="grid" data-view="month" data-start="2026">입학일</button>
    <button type="button" id="to" aria-label="Open calendar" aria-haspopup="grid" data-view="month" data-start="2026">졸업일</button></div></div>
  <div role="group"><label>활동기간</label><div><div><button type="button" id="range" aria-label="Open calendar" aria-haspopup="grid" data-view="month" data-start="2026" data-range="1">날짜 선택</button></div></div></div>
  <label>이름<input></label><label>이메일<input></label><label>연락처<input></label>
  <div id="pop"></div>
</form>
<script>
const pop=document.getElementById('pop');let owner=null,year=0,month=0;
const pad=n=>String(n).padStart(2,'0');
const close=()=>{pop.innerHTML='';owner=null;};
function draw(){
  if(!owner)return;
  if(owner.dataset.view==='day'){
    const count=new Date(year,month,0).getDate();
    pop.innerHTML='<div role="application" aria-label="calendar"><div>'+year+'년 '+month+'월</div>'+
      '<button type="button" aria-label="Switch to previous month" data-move="-1"></button><button type="button" aria-label="Switch to next month" data-move="1"></button>'+
      '<table role="grid"><tr>'+Array.from({length:count},(_,i)=>'<td role="gridcell"><div role="button" aria-label="Choose '+year+'년 '+month+'월 '+(i+1)+'일 월요일" data-day="'+(i+1)+'">'+(i+1)+'</div></td>').join('')+'</tr></table></div>';
  }else{
    pop.innerHTML='<div role="application" aria-label="calendar"><div>'+year+'년</div>'+
      '<button type="button" aria-label="Switch to previous year" data-move="-12"></button><button type="button" aria-label="Switch to next year" data-move="12"></button>'+
      '<table role="grid"><tr>'+Array.from({length:12},(_,i)=>'<td role="gridcell"><div role="button" aria-label="'+year+'년 '+(i+1)+'월" data-month="'+(i+1)+'">'+(i+1)+'월</div></td>').join('')+'</tr></table></div>';
  }
}
document.addEventListener('click',event=>{
  const trigger=event.target.closest('[aria-haspopup="grid"]');
  if(trigger){owner=trigger;const [y,m]=trigger.dataset.start.split('-');year=Number(y);month=Number(m||1);draw();return;}
  const move=event.target.closest('[data-move]');
  if(move){const total=year*12+(month-1)+Number(move.dataset.move);year=Math.floor(total/12);month=total%12+1;draw();return;}
  const day=event.target.closest('[data-day]');if(day&&owner){owner.textContent=year+'. '+pad(month)+'. '+pad(day.dataset.day);close();return;}
  const ranged=event.target.closest('[data-month]');
  if(ranged&&owner&&owner.dataset.range){const value=year+'. '+pad(ranged.dataset.month),now=owner.textContent;
    if(/^[0-9]{4}[.] [0-9]{2}$/.test(now)){owner.textContent=now+' - '+value;close();}else{owner.textContent=value;draw();}return;}
  const picked=event.target.closest('[data-month]');if(picked&&owner){owner.textContent=year+'. '+pad(picked.dataset.month);close();}
});
document.addEventListener('keydown',event=>{if(event.key==='Escape')close();});
</script>`;

test('달력 단추를 날짜 칸으로 읽고 달력에서 승인 날짜를 고른다',async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const page=await browser.newPage(),origin='https://example.com';let snapshot;
  try{
    await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:page_html}));await page.goto(origin+'/form');
    snapshot=await captureGenericActionPage(page,{allowedOrigin:origin,ownerId:'7',jobId:'job',siteSessionId:'session',assertCurrent:async()=>{}});
    // 달력 단추가 날짜 칸으로 나오고, 필수 표시와 기간의 처음·끝이 이름에 들어간다.
    assert.deepEqual(snapshot.observation.elements.filter(row=>row.type==='date').map(row=>[row.name,row.role,row.required,row.valuePresent]),
      [['생년월일 *','textbox',true,false],['재학기간 시작일','textbox',false,false],['재학기간 종료일','textbox',false,false],
       ['활동기간 시작일','textbox',false,false],['활동기간 종료일','textbox',false,false]]);
    // 단추 하나로 받는 기간은 시작일(단추)·종료일(단추를 감싼 요소) 두 칸으로 나오고, 둘 다 실행 직전 검사와 다시 읽기를 통과한다.
    for(const name of ['활동기간 시작일','활동기간 종료일']){
      const part=snapshot.targets.get(snapshot.observation.elements.find(item=>item.name===name).ref);
      await assertGenericSnapshot(page,snapshot,part);assert.equal((await readGenericTarget(snapshot.context,part)).name,name);
    }
    // 글 칸(input)으로 내놓아 모델이 넣기로 다루게 하고, 실행 직전 검사(원래 메타와 대조)와 다시 읽기를 통과한다.
    const row=snapshot.observation.elements.find(item=>item.name==='생년월일 *'),target=snapshot.targets.get(row.ref);
    assert.equal(row.tag,'input');
    await assertGenericSnapshot(page,snapshot,target);
    assert.equal((await readGenericTarget(snapshot.context,target)).state,'');
    await snapshot.close();snapshot=null;
    const birth=await page.$('#birth'),from=await page.$('#from'),to=await page.$('#to');
    // 일 단위 달력: 여러 해를 건너가 날짜를 고른다.
    assert.equal(await pickCalendarTriggerDate(page,birth,'1998-03-02'),'1998-03-02');
    assert.equal((await birth.evaluate(describeCalendarTrigger)).value,'1998-03-02');
    // 연-월 선택판: 승인 날짜의 연·월까지만 넣는다. 값을 넣은 뒤에도 이름은 그대로다.
    // 기간의 종료일은 시작일이 비어 있는 동안 넣지 않는 칸으로 표시한다(종료를 먼저 넣으면 사이트가 시작일 달력을 막는다).
    assert.deepEqual([(await from.evaluate(describeCalendarTrigger)).endBlocked,(await to.evaluate(describeCalendarTrigger)).endBlocked],[false,true]);
    assert.equal(await pickCalendarTriggerDate(page,from,'2015-03-02'),'2015-03');
    assert.equal((await to.evaluate(describeCalendarTrigger)).endBlocked,false);
    assert.equal(await pickCalendarTriggerDate(page,to,'2019-02'),'2019-02');
    assert.deepEqual([(await from.evaluate(describeCalendarTrigger)).name,(await to.evaluate(describeCalendarTrigger)).name],['재학기간 시작일','재학기간 종료일']);
    // 단추 하나로 받는 기간: 종료는 시작이 있어야 넣고, 시작→종료 순으로 넣는다. 채운 뒤에도 시작·종료를 따로 바꿀 수 있다.
    const range=await page.$('#range'),wrap=await range.evaluateHandle(element=>element.parentElement);
    assert.equal((await wrap.evaluate(describeCalendarTrigger,'end')).endBlocked,true);
    await assert.rejects(pickCalendarTriggerDate(page,wrap,'2021-12','end'),{code:'PC_GENERIC_EXACT_INPUT_MISMATCH'});
    assert.equal(await pickCalendarTriggerDate(page,range,'2020-03','start'),'2020-03');
    assert.equal(await page.locator('[role="application"]').count(),0);
    assert.equal(await pickCalendarTriggerDate(page,wrap,'2021-12-31','end'),'2021-12');
    assert.equal(await range.evaluate(element=>element.textContent),'2020. 03 - 2021. 12');
    assert.equal(await pickCalendarTriggerDate(page,wrap,'2022-02','end'),'2022-02');
    assert.equal(await range.evaluate(element=>element.textContent),'2020. 03 - 2022. 02');
    assert.equal(await pickCalendarTriggerDate(page,range,'2019-09','start'),'2019-09');
    assert.equal(await pickCalendarTriggerDate(page,range,'2019-03','start'),'2019-03');
    assert.equal(await pickCalendarTriggerDate(page,wrap,'2019-08','end'),'2019-08');
    assert.equal(await range.evaluate(element=>element.textContent),'2019. 03 - 2019. 08');
    // 일 단위 달력에 일이 없는 값, 없는 날짜는 넣지 않고 달력을 닫는다.
    await assert.rejects(pickCalendarTriggerDate(page,birth,'2001-12'),{code:'WEB_ACTION_MATERIAL_UNCERTAIN'});
    await assert.rejects(pickCalendarTriggerDate(page,birth,'2001-02-30'),{code:'PC_GENERIC_EXACT_INPUT_MISMATCH'});
    assert.equal(await page.locator('[role="application"]').count(),0);
    assert.equal((await birth.evaluate(describeCalendarTrigger)).value,'1998-03-02');
  }finally{await snapshot?.close();await browser.close();}
});

test('단추 하나로 받는 기간 칸은 실행기 전체 경로로 시작일과 종료일을 넣는다',{timeout:30000},async()=>{
  const {executeGenericAction}=await import('../src/generic-action-executor.mjs');
  const {createGenericCoverage}=await import('../src/generic-action-coverage.mjs');
  const {createGenericActionPolicy,genericHash,genericPlanDigest}=await import('../src/generic-action-policy.mjs');
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  const context=await browser.newContext(),page=await context.newPage(),origin='https://example.com',coverage=createGenericCoverage();let snapshot;
  const scope={allowedOrigin:origin,ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}};
  try{
    await page.route(origin+'/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:page_html}));await page.goto(origin+'/form');
    const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,assertCurrent:async()=>{},assertPublicUrl:async()=>{},
      authorize:async plan=>({leaseId:plan.operationId,requestSha256:genericPlanDigest(plan),requests:[],expiresAt:new Date(Date.now()+10000).toISOString()})});
    const keys={};
    const fill=async(name,text,sequence)=>{
      snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,sequence);
      const row=snapshot.observation.elements.find(item=>item.name===name);
      // 시작일과 종료일은 관찰을 다시 해도 서로 다른 칸으로, 각자 같은 칸으로 남는다.
      const key=coverage.field(snapshot,row.ref).fieldKey;keys[name]??=key;assert.equal(key,keys[name]);
      const source={approved:true,ownerId:'cpu',jobId:'cpu',revision:'v1',materialRef:'profile:record:'+sequence,kind:'profile',text,sha256:genericHash(text)};
      const receipt=await executeGenericAction({page,snapshot,action:{action:'fill',element_ref:row.ref},resolveMaterial:async()=>source,
        checkAction:plan=>policy.checkAction(plan),journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async()=>{}}});
      await snapshot.close();snapshot=null;return receipt;
    };
    assert.equal((await fill('활동기간 시작일','2020-03',1)).verified,true);
    assert.equal((await fill('활동기간 종료일','2021-12',2)).verified,true);
    assert.equal(await page.locator('#range').textContent(),'2020. 03 - 2021. 12');
    assert.notEqual(keys['활동기간 시작일'],keys['활동기간 종료일']);
    // 달력 단추 둘로 받는 기간과 날짜 하나짜리 칸도 같은 경로로 들어간다.
    assert.equal((await fill('재학기간 시작일','2015-03-02',3)).verified,true);
    assert.equal((await fill('재학기간 종료일','2019-02-20',4)).verified,true);
    assert.equal((await fill('생년월일 *','1998-03-15',5)).verified,true);
    assert.equal(await page.locator('#birth').textContent(),'1998. 03. 15');
  }finally{await snapshot?.close();await browser.close();}
});

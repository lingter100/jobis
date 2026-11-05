// 실패한 모델 시험 때문에 미저장 브라우저를 닫지 않는다. 제품의 보존 기한과 재개 검증을 그대로 사용한다.
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

export async function holdPackageLiveFlow(page,{outDir,flow,report}) {
  const jobId=report.flow?.jobId;
  if(!/^[a-f0-9-]{36}$/.test(jobId??'')||report.flow?.readback?.status==='verified')return;
  const commandPath=join(outDir,'live-command.json'),journalPath=join(outDir,'live-session.json');
  const handled=new Set(),events=[];
  const status=()=>page.evaluate(id=>window.jobisAutomation.genericPause(id),jobId);
  let pause=await status();
  if(!pause.available)return;
  const record=async()=>writeFile(journalPath,JSON.stringify({schema:'package-live-hold.v1',jobId,pause,events,
    automaticResume:false,existingWritesRepeated:false,finalSubmission:false},null,2));
  await record();
  await writeFile(join(outDir,'report.json'),JSON.stringify({...report,liveBrowserHeld:true},null,2));
  process.stdout.write(JSON.stringify({event:'package-live-browser-held',jobId,outDir,expiresAt:pause.expiresAt})+'\n');
  while(pause.available&&!page.isClosed()){
    let command;
    try{command=JSON.parse(await readFile(commandPath,'utf8'));}catch{command=null;}
    if(command&&!handled.has(command.id)){
      if(command.schema!=='package-live-command.v1'||command.jobId!==jobId||
        !/^[a-f0-9-]{36}$/.test(command.id??'')||!['inspect','resume','close'].includes(command.action)){
        await wait(1000);pause=await status();continue;
      }
      handled.add(command.id);const event={id:command.id,action:command.action,status:'dispatched',at:Date.now()};
      events.push(event);await record(); // 불확실한 재개를 다시 전송하지 않도록 호출 전 기록한다.
      if(command.action==='close'){event.status='operator_close';await record();break;}
      if(command.action==='resume'){
        try{const response=await page.evaluate(id=>window.jobisAutomation.resumeGeneric(id),jobId);
          event.status='response_received';event.resultState=response?.state??null;
        }catch{event.status='response_unconfirmed_no_retry';}
        // 재개는 제품이 같은 소유자·ACK·현재 원문을 확인한 뒤 남은 행동에만 허용한다.
      }else event.status='read_only';
      pause=await status();await record();
    }
    await wait(1000);pause=await status();
  }
  await record();
  const read=()=>page.evaluate(async id=>{const r=await fetch('/api/v1/automation-input/jobs/'+id,{credentials:'include',cache:'no-store'});
    if(!r.ok)throw Error('LIVE_RESULT_UNAVAILABLE');return r.json();},jobId);
  let current=await read();
  // 재개 응답이 먼저 끝난 경우에도 진행 중인 브라우저를 시험 종료로 닫지 않는다.
  const active=new Set(['queued','observing','awaiting_approval','input_queued','applying']);
  while(active.has(current.state)&&!page.isClosed()){await wait(1500);current=await read();}
  await writeFile(join(outDir,'live-final-result.json'),JSON.stringify(current,null,2));
  report.liveBrowserHeld=true;report.liveFinalState=current.state;report.liveReadback=current.result?.readback??null;
  report.success=current.result?.readback?.status==='verified';
}

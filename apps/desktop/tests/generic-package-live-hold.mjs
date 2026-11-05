// 실패한 모델 시험 때문에 미저장 브라우저를 닫지 않는다. 제품의 보존 기한과 재개 검증을 그대로 사용한다.
import { readFile,writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

export async function holdPackageLiveFlow(page,{outDir,flow,report,pollMs=1000}) {
  const jobId=report.flow?.jobId;
  if(!/^[a-f0-9-]{36}$/.test(jobId??'')||report.flow?.readback?.status==='verified')return;
  const commandPath=join(outDir,'live-command.json'),journalPath=join(outDir,'live-session.json');
  const handled=new Set(),events=[];
  const status=()=>page.evaluate(id=>window.jobisAutomation.genericPause(id),jobId);
  let pause=null,statusReadConfirmed=false,readError=null,manualResumeAttempted=false;
  const shouldRetain=()=>!statusReadConfirmed||pause?.available===true||pause?.browserPreserved===true;
  const record=async()=>writeFile(journalPath,JSON.stringify({schema:'package-live-hold.v1',jobId,pause,events,
    statusReadConfirmed,readError,automaticResume:false,existingWritesRepeated:false,finalSubmission:false},null,2));
  // 중앙 조회 실패는 보존 세션 종료의 근거가 아니다. 원문·IPC 예외 본문은 기록하지 않는다.
  const readStatus=async()=>{
    try{pause=await status();statusReadConfirmed=true;
      if(readError){events.push({action:'status',status:'read_recovered',at:Date.now()});readError=null;}
    }catch{statusReadConfirmed=false;
      if(readError!=='PAUSE_STATUS_UNAVAILABLE')events.push({action:'status',status:'read_unavailable_browser_retained',at:Date.now()});
      readError='PAUSE_STATUS_UNAVAILABLE';}
    await record();
  };
  await readStatus();
  if(!shouldRetain())return;
  await record();
  await writeFile(join(outDir,'report.json'),JSON.stringify({...report,liveBrowserHeld:true},null,2));
  process.stdout.write(JSON.stringify({event:'package-live-browser-held',jobId,outDir,expiresAt:pause?.expiresAt??null})+'\n');
  while(shouldRetain()&&!page.isClosed()){
    let command;
    try{command=JSON.parse(await readFile(commandPath,'utf8'));}catch{command=null;}
    if(command&&!handled.has(command.id)){
      if(command.schema!=='package-live-command.v1'||command.jobId!==jobId||
        !/^[a-f0-9-]{36}$/.test(command.id??'')||!['inspect','resume','close'].includes(command.action)){
        await wait(pollMs);await readStatus();continue;
      }
      // 조회가 불확실할 때 재개 명령을 소비하거나 쓰기 호출을 하지 않는다.
      if(command.action==='resume'&&!statusReadConfirmed){await wait(pollMs);await readStatus();continue;}
      handled.add(command.id);const event={id:command.id,action:command.action,status:'dispatched',at:Date.now()};
      events.push(event);await record(); // 불확실한 재개를 다시 전송하지 않도록 호출 전 기록한다.
      if(command.action==='close'){event.status='operator_close';await record();break;}
      if(command.action==='resume'){
        if(pause?.available!==true){event.status='resume_not_available';await record();}
        else if(flow?.schema==='generic-package-real-flow.v1'&&(flow.manualResumeAuthorized!==true||manualResumeAttempted)){
          event.status='manual_resume_not_authorized';await record();
        }else try{manualResumeAttempted=true;const response=await page.evaluate(id=>window.jobisAutomation.resumeGeneric(id),jobId);
          event.status='response_received';event.resultState=response?.state??null;
        }catch{event.status='response_unconfirmed_no_retry';}
        // 재개는 제품이 같은 소유자·ACK·현재 원문을 확인한 뒤 남은 행동에만 허용한다.
      }else event.status='read_only';
      await readStatus();
    }
    await wait(pollMs);await readStatus();
  }
  await record();
  const read=()=>page.evaluate(async id=>{const r=await fetch('/api/v1/automation-input/jobs/'+id,{credentials:'include',cache:'no-store'});
    if(!r.ok)throw Error('LIVE_RESULT_UNAVAILABLE');return r.json();},jobId);
  let current=null;
  // 재개 응답이 먼저 끝난 경우에도 진행 중인 브라우저를 시험 종료로 닫지 않는다.
  const active=new Set(['queued','observing','awaiting_approval','input_queued','applying']);
  while(!page.isClosed()){
    try{current=await read();readError=null;if(!active.has(current.state))break;}
    catch{if(readError!=='LIVE_RESULT_UNAVAILABLE')events.push({action:'result',status:'read_unavailable_browser_retained',at:Date.now()});
      readError='LIVE_RESULT_UNAVAILABLE';await record();}
    await wait(pollMs);
  }
  if(!current||active.has(current.state)){report.liveBrowserHeld=true;report.liveFinalState='unconfirmed';report.success=false;await record();return;}
  await record();
  await writeFile(join(outDir,'live-final-result.json'),JSON.stringify(current,null,2));
  report.liveBrowserHeld=true;report.liveFinalState=current.state;report.liveReadback=current.result?.readback??null;
  report.success=current.result?.readback?.status==='verified';
}

"use client";

import {useEffect,useState} from 'react';
import {useIsDesktop} from '@/lib/desktop';
import {personalRequest} from '@/features/personal-api';

/** 살아 있는 PC 화면만 이어간다. 기록만 남은 작업은 새 입력으로 복원하지 않는다. */
export function GenericPauseNotice({jobId,authorizationActive}:{jobId:string;authorizationActive:boolean}){
  const desktop=useIsDesktop(),[available,setAvailable]=useState<boolean|null>(null),[preserved,setPreserved]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{
    if(!desktop||!window.jobisAutomation?.genericPause)return;
    let closed=false,timer:ReturnType<typeof setTimeout>;
    const read=async()=>{
      try{const status=await window.jobisAutomation!.genericPause!(jobId);if(!closed){setAvailable(status.available&&status.browserPreserved);setPreserved(status.browserPreserved);}}
      catch{if(!closed){setAvailable(false);setPreserved(false);}}
      finally{if(!closed)timer=setTimeout(()=>void read(),3000);}
    };
    void read();return()=>{closed=true;clearTimeout(timer);};
  },[desktop,jobId]);
  if(!desktop||!window.jobisAutomation?.resumeGeneric)return null;
  return <div className="mt-2 rounded border p-2">
    <p>{available===null?'이 PC에 미저장 화면이 남아 있는지 확인하고 있습니다.':available?
      '미저장 화면을 이 PC 앱에 잠시 보관하고 있습니다. 앱을 종료하면 저장되지 않은 값은 사라집니다.':
      preserved?'미저장 화면은 이 PC 앱에 남아 있지만 현재 쓰기 권한으로 이어갈 수 없습니다. 앱을 종료하면 저장되지 않은 값은 사라집니다.':
      '이어갈 화면이 없습니다. 이전 입력은 자동 반복하지 않으며 저장 상태 재조회가 필요합니다.'}</p>
    {available&&!authorizationActive&&<p>기존 자료 승인의 유효 상태를 확인하지 못해 이어갈 수 없습니다.</p>}
    {preserved&&!available&&<><p>같은 계정의 자료·공고가 바뀌지 않았는지 다시 확인해 60분 동안 이어갈 수 있습니다. 기존 입력·첨부는 반복하지 않습니다.</p>
      <button type="button" disabled={busy} className="mt-2 rounded border px-3 py-2 disabled:opacity-40" onClick={()=>{
        setBusy(true);setError('');const signal=new AbortController().signal;
        void (async()=>{
          const path=`/automation-input/jobs/${jobId}/action-program`;
          const program=await personalRequest<{id:string;ownerId:string;expiresAt:string;materialScopeHash:string;state:string}>(path,signal);
          if(!['active','needs_review','expired'].includes(program.state))throw Error('APPROVAL_UNAVAILABLE');
          await personalRequest(path+'/renew',signal,'POST',{id:crypto.randomUUID(),programId:program.id,
            expectedOwnerId:program.ownerId,expectedExpiresAt:program.expiresAt,materialScopeHash:program.materialScopeHash});
          await window.jobisAutomation!.resumeGeneric!(jobId);
        })().catch(()=>setError('자료·계정·현재 화면을 다시 확인하지 못해 멈췄습니다. 입력과 저장을 반복하지 않았습니다.'))
          .finally(()=>setBusy(false));
      }}>{busy?'자료와 기존 입력 확인 중':'같은 자료로 승인 갱신 후 이어가기'}</button></>}
    {available&&authorizationActive&&<button type="button" disabled={busy} className="mt-2 rounded border px-3 py-2 disabled:opacity-40" onClick={()=>{
      setBusy(true);setError('');void window.jobisAutomation!.resumeGeneric!(jobId)
        .catch(()=>setError('현재 값·로그인·승인 또는 이전 행동 확인이 달라 이어가지 못했습니다. 새 입력 요청은 만들지 않았습니다.'))
        .finally(()=>setBusy(false));
    }}>{busy?'기존 값 확인 후 이어가는 중':'기존 입력 확인 후 남은 작업 이어가기'}</button>}
    {error&&<p role="alert" className="mt-2 text-red-700">{error}</p>}
  </div>;
}

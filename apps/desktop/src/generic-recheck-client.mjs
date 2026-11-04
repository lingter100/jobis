import { AgentError } from './agent-client.mjs';

/** 입력·업로드·저장 권한이 없는 별도 재조회 계약. */
export class GenericRecheckClient{
  constructor(client){this.client=client;}
  async call(device,id,operation,body={},signal){
    if(!['claim','check','result'].includes(operation)||(operation==='claim'?id!==null:!/^[-a-f0-9]{36}$/.test(id)))
      throw new AgentError('PC_GENERIC_RECHECK_INVALID');
    signal?.throwIfAborted();
    const path=this.client.devicePath(device,'/input/action-rechecks/'+(id?id+'/':'')+operation);
    const response=await this.client.fetcher(this.client.origin+path,{method:'POST',credentials:'omit',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+device.credential,'X-Jobis-Capabilities':'generic-action.v1'},
      body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000)});
    const text=await response.text();if(text.length>1_000_000)throw new AgentError('PC_GENERIC_RECHECK_RESPONSE_INVALID');
    let value;try{value=JSON.parse(text);}catch{throw new AgentError('PC_GENERIC_RECHECK_RESPONSE_INVALID',response.status);}
    if(!response.ok)throw new AgentError(/^[A-Z_]{1,100}$/.test(value.code??'')?value.code:'PC_GENERIC_RECHECK_UNAVAILABLE',response.status);
    signal?.throwIfAborted();return value;
  }
  claim(device,signal){return this.call(device,null,'claim',{},signal);}
  check(device,id,body,signal){return this.call(device,id,'check',body,signal);}
  result(device,id,body,signal){return this.call(device,id,'result',body,signal);}
}

import {AgentError} from './agent-client.mjs';

/** 입력·저장 API에 접근하지 않는 재조회 전용 계약. */
export class DraftRecheckClient {
  constructor(client){this.client=client;}
  call(device,id,operation,body={}){
    if(!['claim','check','result'].includes(operation)||
      (operation==='claim'?id!==null:typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id)))
      throw new AgentError('PC_DRAFT_RECHECK_INVALID');
    return this.client.call(this.client.devicePath(device,'/input/drafts/rechecks/'+
      (id?id+'/':'')+operation),body,device.credential);
  }
  claim(device){return this.call(device,null,'claim');}
  check(device,id,body){return this.call(device,id,'check',body);}
  result(device,id,body){return this.call(device,id,'result',body);}
}

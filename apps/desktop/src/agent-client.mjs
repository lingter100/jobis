export class AgentError extends Error {
  constructor(code, status = 0) { super(code);this.code=code;this.status=status; }
}
export class AgentClient {
  constructor(origin, fetcher = fetch) {
    if (origin !== "https://k15b103.p.ssafy.io:28443") throw new AgentError("PC_ORIGIN_NOT_ALLOWED");
    this.origin=origin;this.fetcher=fetcher;
  }
  async call(path, body, credential, extra = {}) {
    if (!path.startsWith("/api/v1/pc-question-agent/")) throw new AgentError("PC_PATH_NOT_ALLOWED");
    const response=await this.fetcher(this.origin+path, {
      method:body===undefined?"GET":"POST", redirect:"error", credentials:"omit",
      headers:{...(body===undefined?{}:{"Content-Type":"application/json"}),...(credential?{Authorization:"Bearer "+credential}:{}),...extra},
      body:body===undefined?undefined:typeof body==="string"?body:JSON.stringify(body),signal:AbortSignal.timeout(15000),
    }).catch(()=>{throw new AgentError("PC_NETWORK_UNAVAILABLE");});
    const text=await response.text();if(text.length>1_000_000)throw new AgentError("PC_RESPONSE_TOO_LARGE");
    let data;try{data=JSON.parse(text);}catch{throw new AgentError("PC_RESPONSE_INVALID",response.status);}
    if(!response.ok)throw new AgentError(typeof data.code==="string"&&/^[A-Z_]{1,80}$/.test(data.code)?data.code:"PC_REQUEST_FAILED",response.status);
    return data;
  }
  /** 모델 행동 호출만 긴 제한을 쓴다. 기존 연결·heartbeat의 제한은 바꾸지 않는다. */
  async actionCall(device, job, operation, body, signal) {
    if(!/^[a-f0-9-]{36}$/.test(job.id)||!/^[a-f0-9]{64}$/.test(job.leaseToken)||
      !['suggest','program','authorize','request-authorize','protocol-response','recovery-evidence','resolve','allocate-source','receipt','result','resume'].includes(operation))throw new AgentError('PC_INPUT_ACTION_REQUEST_INVALID');
    signal?.throwIfAborted();
    const path=this.devicePath(device,`/input/jobs/${job.id}/actions/${operation}`);
    const response=await this.fetcher(this.origin+path,{method:'POST',redirect:'error',credentials:'omit',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+device.credential,
        'X-Jobis-Capabilities':'generic-action.v1,generic-protocol-recovery.v1'},
      body:JSON.stringify({...body,leaseToken:job.leaseToken,expectedOwnerId:device.ownerId}),
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(45000)]):AbortSignal.timeout(45000),
    }).catch(()=>{if(signal?.aborted)throw new AgentError('PC_INPUT_CANCELLED');throw new AgentError('PC_NETWORK_UNAVAILABLE');});
    const text=await response.text();if(text.length>1_000_000)throw new AgentError('PC_RESPONSE_TOO_LARGE');
    let data;try{data=JSON.parse(text);}catch{throw new AgentError('PC_RESPONSE_INVALID',response.status);}
    if(!response.ok)throw new AgentError(typeof data.code==='string'&&/^[A-Z_]{1,80}$/.test(data.code)?data.code:'PC_REQUEST_FAILED',response.status);
    return data;
  }
  devicePath(device, suffix="") {
    if(!/^[a-f0-9-]{36}$/.test(device.deviceId))throw new AgentError("PC_DEVICE_INVALID");
    return "/api/v1/pc-question-agent/devices/"+device.deviceId+suffix;
  }
  begin(label){return this.call("/api/v1/pc-question-agent/pairings",{label});}
  status(d){return this.call(this.devicePath(d),undefined,d.credential,{"X-Jobis-Capabilities":"generic-action.v1,generic-protocol-recovery.v1"});}
  claim(d){return this.call(this.devicePath(d,"/claim"),{},d.credential,{"X-Jobis-Capabilities":"generic-question.v1,generic-action.v1,generic-protocol-recovery.v1"});}
  async questionSuggestions(device,job,body,signal){
    // 문항 임대는 중앙 secret()의 32-byte base64url(43자)이다. 입력 행동의 hex64와 구분한다.
    if(!/^[a-f0-9-]{36}$/.test(job.jobId)||!Number.isInteger(job.generation)||job.generation<1||job.generation>3||
      !/^[A-Za-z0-9_-]{43}$/.test(job.leaseToken))throw new AgentError('PC_QUESTION_REQUEST_INVALID');
    signal?.throwIfAborted();
    const response=await this.fetcher(this.origin+this.devicePath(device,`/jobs/${job.jobId}/question-suggestions`),{
      method:'POST',redirect:'error',credentials:'omit',headers:{'Content-Type':'application/json',Authorization:'Bearer '+device.credential,
        'X-Jobis-Capabilities':'generic-question.v1'},body:JSON.stringify({...body,generation:job.generation,leaseToken:job.leaseToken}),
      signal:signal?AbortSignal.any([signal,AbortSignal.timeout(45000)]):AbortSignal.timeout(45000),
    }).catch(()=>{if(signal?.aborted)throw new AgentError('PC_JOB_CANCELLED');throw new AgentError('PC_NETWORK_UNAVAILABLE');});
    const text=await response.text();if(text.length>1_000_000)throw new AgentError('PC_RESPONSE_TOO_LARGE');
    let data;try{data=JSON.parse(text);}catch{throw new AgentError('PC_RESPONSE_INVALID',response.status);}
    if(!response.ok)throw new AgentError(typeof data.code==='string'&&/^[A-Z_]{1,80}$/.test(data.code)?data.code:'PC_REQUEST_FAILED',response.status);
    return data;
  }
  revoke(d){return this.call(this.devicePath(d,"/revoke"),{},d.credential);}
  event(d,j,sequence,state,errorCode=null){return this.call(this.devicePath(d,"/jobs/"+j.jobId+"/events"),{generation:j.generation,leaseToken:j.leaseToken,sequence,state,errorCode},d.credential);}
  result(d,j,text){return this.call(this.devicePath(d,"/jobs/"+j.jobId+"/result"),text,d.credential,{"X-Job-Generation":String(j.generation),"X-Job-Lease":j.leaseToken});}
}

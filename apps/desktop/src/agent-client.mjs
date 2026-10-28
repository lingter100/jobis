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
  devicePath(device, suffix="") {
    if(!/^[a-f0-9-]{36}$/.test(device.deviceId))throw new AgentError("PC_DEVICE_INVALID");
    return "/api/v1/pc-question-agent/devices/"+device.deviceId+suffix;
  }
  begin(label){return this.call("/api/v1/pc-question-agent/pairings",{label});}
  status(d){return this.call(this.devicePath(d),undefined,d.credential);}
  claim(d){return this.call(this.devicePath(d,"/claim"),{},d.credential);}
  revoke(d){return this.call(this.devicePath(d,"/revoke"),{},d.credential);}
  event(d,j,sequence,state,errorCode=null){return this.call(this.devicePath(d,"/jobs/"+j.jobId+"/events"),{generation:j.generation,leaseToken:j.leaseToken,sequence,state,errorCode},d.credential);}
  result(d,j,text){return this.call(this.devicePath(d,"/jobs/"+j.jobId+"/result"),text,d.credential,{"X-Job-Generation":String(j.generation),"X-Job-Lease":j.leaseToken});}
}

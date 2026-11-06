// 실제 웹 포함 패키지의 로그인·PcAgent 자동 수신을 별도 중앙 시험 API로 확인한다.
// API 전송만 시험 프로세스에 주입한다. 제품 URL·채용 사이트 egress·패키지는 수정하지 않는다.
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,readFile,writeFile,readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname,join,resolve,basename } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { _electron } from 'playwright';
import { WEB_ORIGIN } from '../web-preview/settings.mjs';
import { verifyPackageFixture } from './generic-package-flow-transport.mjs';
import {validatePackageRecheck,verifySavedPackageFixture,runPackageExistingRecheck,packageRecheckJobHash,packageRecheckStateMatches} from './generic-package-recheck.mjs';
import {validatePackageObserve,runPackageObserve} from './generic-package-observe.mjs';
import {validatePackageRealFlow,runPackageRealFlow} from './generic-package-real-flow.mjs';

const desktop=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const packageDir=resolve(process.argv[2]),configPath=resolve(process.argv[3]),root=dirname(configPath);
const uiArg=process.argv.find(value=>value.startsWith('--ui-helper='));
const uiPath=uiArg?resolve(uiArg.slice('--ui-helper='.length)):null;
if(uiPath&&(dirname(uiPath).toLowerCase()!==root.toLowerCase()||!['package-ui-preview.mjs','package-ui-saved-recovery-result.mjs'].includes(basename(uiPath))))throw Error('DEDICATED_UI_HELPER_REQUIRED');
const resumeArg=process.argv.find(value=>value.startsWith('--resume-report='));
const resumeDir=resumeArg?resolve(resumeArg.slice('--resume-report='.length)):null;
const pollingOnly=process.argv.includes('--polling-only'),preserveSession=process.argv.includes('--preserve-session');
if((pollingOnly||preserveSession)&&(!resumeDir||!uiPath))throw Error('EXISTING_TEST_SESSION_REQUIRED');
const inspectJobArg=process.argv.find(value=>value.startsWith('--inspect-existing-job='));
const inspectJobId=inspectJobArg?.slice('--inspect-existing-job='.length)??null;
if(inspectJobId&&(!/^[a-f0-9-]{36}$/.test(inspectJobId)||!pollingOnly||!preserveSession))throw Error('EXISTING_JOB_READ_ONLY_REQUIRED');
if(uiPath&&basename(uiPath)==='package-ui-saved-recovery-result.mjs'&&!inspectJobId)throw Error('SAVED_RESULT_READ_ONLY_REQUIRED');
const recheckArg=process.argv.find(value=>value.startsWith('--recheck-existing-job='));
const recheckJobId=recheckArg?.slice('--recheck-existing-job='.length)??null;
const recheckConfigArg=process.argv.find(value=>value.startsWith('--recheck-config='));
const inspectRecheckArg=process.argv.find(value=>value.startsWith('--inspect-existing-recheck='));
const inspectRecheckId=inspectRecheckArg?.slice('--inspect-existing-recheck='.length)??null;
if(inspectRecheckId&&!recheckJobId)throw Error('EXISTING_RECHECK_JOB_REQUIRED');
let recheck=null;
if(recheckJobId||recheckConfigArg){
  if(!recheckJobId||!recheckConfigArg||!resumeDir||!preserveSession||pollingOnly||inspectJobId)throw Error('EXISTING_JOB_RECHECK_SCOPE_REQUIRED');
  const path=resolve(recheckConfigArg.slice('--recheck-config='.length));
  assert.equal(dirname(path),root);assert.equal(basename(path),'package-recheck-approved.json');
  recheck=JSON.parse(await readFile(path,'utf8'));validatePackageRecheck(recheck,recheckJobId,root,inspectRecheckId);
  await verifySavedPackageFixture(recheck);
}
const observeArg=process.argv.find(value=>value.startsWith('--observe-config='));
let observe=null;
if(observeArg){
  if(recheck||inspectJobId||pollingOnly||!resumeDir||!preserveSession)throw Error('PACKAGE_OBSERVE_SCOPE_REQUIRED');
  const path=resolve(observeArg.slice('--observe-config='.length));assert.equal(dirname(path),root);assert.equal(basename(path),'package-observe-approved.json');
  observe=JSON.parse(await readFile(path,'utf8'));validatePackageObserve(observe,root);
}
const realFlowArg=process.argv.find(value=>value.startsWith('--real-flow-config='));
let realFlow=null;
if(realFlowArg){
  if(recheck||observe||inspectJobId||pollingOnly||!resumeDir||!preserveSession||!process.argv.includes('--run-approved-real-flow')||
    !process.argv.includes('--preserve-live-flow'))throw Error('PACKAGE_REAL_FLOW_SCOPE_REQUIRED');
  const path=resolve(realFlowArg.slice('--real-flow-config='.length));assert.equal(dirname(path),root);assert.match(basename(path),/^package-real-flow-(?:approved|(?:recovery|language)-v[1-9][0-9]*)\.json$/,'REAL_FLOW_CONFIG_NAME_INVALID');
  realFlow=JSON.parse(await readFile(path,'utf8'));validatePackageRealFlow(realFlow,root);
}
const flowArg=process.argv.find(value=>value.startsWith('--flow-config='));
const flowPath=flowArg?resolve(flowArg.slice('--flow-config='.length)):null;
let flow=null;
if(flowPath){
  if(recheck||observe||realFlow)throw Error('READ_ONLY_MODE_CANNOT_START_INPUT_FLOW');
  if(!process.argv.includes('--run-approved-flow')||!resumeDir||!preserveSession||pollingOnly||
    dirname(flowPath)!==root||basename(flowPath)!=='package-flow-approved.json')throw Error('PACKAGE_FLOW_APPROVAL_REQUIRED');
  flow=JSON.parse(await readFile(flowPath,'utf8'));
  assert.equal(flow.schema,'generic-package-flow.v1');assert.equal(flow.syntheticOnly,true);
  assert.equal(flow.origin,'https://example.com');
  assert.match(flow.caseId,/^wa-[a-f0-9]{16}$/);assert.match(flow.candidateMarkerSha256,/^[a-f0-9]{64}$/);
  assert.equal(dirname(resolve(flow.checkpointPath)),root);
  assert.match(basename(flow.checkpointPath),/^package-flow-once-[a-z0-9-]+\.json$/);
  const ready=JSON.parse(await readFile(join(root,'model-ready.json'),'utf8'));
  assert.equal(ready.ready,true);assert.equal(ready.modelRef,flow.expectedModelRef);
  const health=await fetch('http://127.0.0.1:31537/health',{signal:AbortSignal.timeout(5000)}).then(response=>response.json());
  assert.equal(health.status,'ready');assert.equal(health.syntheticOnly,true);assert.equal(health.modelStatus,'ready');
  const candidate=await readFile(flow.candidateMarkerPath);
  assert.equal(createHash('sha256').update(candidate).digest('hex'),flow.candidateMarkerSha256);
  assert.equal(JSON.parse(candidate).ready,true);
  try{await readFile(flow.checkpointPath);throw Error('PACKAGE_FLOW_ALREADY_STARTED');}
  catch(error){if(error.code!=='ENOENT')throw error;}
  await verifyPackageFixture(flow);
}
const preserveLiveFlow=process.argv.includes('--preserve-live-flow');
if(preserveLiveFlow&&(!(flow||realFlow)||!preserveSession))throw Error('LIVE_FLOW_SCOPE_REQUIRED');
if(resumeDir&&(dirname(resumeDir).toLowerCase()!==root.toLowerCase()||!/^package-auth-[0-9]+$/.test(basename(resumeDir))))throw Error('DEDICATED_TEST_PROFILE_REQUIRED');
if(!/[\\/]test-runs[\\/]214-generic-integration-20261104$/i.test(root)||!/^package-auth(?:-[a-z0-9]+)*\.dpapi$/.test(basename(configPath))||
  dirname(packageDir).toLowerCase()!==root.toLowerCase())throw Error('DEDICATED_PACKAGE_AUTH_CONFIGURATION_REQUIRED');
const {readProtected}=await import(pathToFileURL(join(root,'private-state.mjs')).href);
const config=await readProtected(configPath);
assert.equal(config.apiOrigin,'http://127.0.0.1:18087');
assert.deepEqual(Object.keys(config).sort(),['apiOrigin','memberEmail','memberPassword']);
const out=join(root,'package-auth-'+Date.now());await mkdir(out);
const profile=resumeDir?JSON.parse(await readFile(join(resumeDir,'profile-location.json'),'utf8')).profile:
  await mkdtemp(join(tmpdir(),'jobis-native-174-generic-package-'));
if(!profile.startsWith(join(tmpdir(),'jobis-native-174-generic-package-')))throw Error('DEDICATED_TEST_PROFILE_REQUIRED');
const build=JSON.parse(await readFile(join(packageDir,'build-info.json'),'utf8'));
if(flow||recheck||observe||realFlow)assert.equal(build.sourceRevision,(flow??recheck??observe??realFlow).packageSourceRevision);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const asarPath=join(packageDir,'win-unpacked/resources/app.asar');
const {listPackage,extractFile,statFile}=createRequire(import.meta.url)('@electron/asar');
const webFiles=listPackage(asarPath).map(path=>path.replace(/\\/g,'/')).filter(path=>path.startsWith('/web/')).sort();
const webManifest=[];
for(const path of webFiles){const entry=join(...path.slice(1).split('/')),stat=statFile(asarPath,entry);
  if(!stat.files)webManifest.push({path,sha256:hash(extractFile(asarPath,entry))});}
assert.ok(webManifest.length>40);
await writeFile(join(out,'packaged-web-manifest.json'),JSON.stringify(webManifest,null,2));
const report={schema:'generic-package-auth.v1',scope:'packaged-app-local-central-auth-and-empty-claims',
  installedServiceDeploymentVerified:false,modelCalls:0,employerWrites:0,finalSubmissions:0,
  sourceRevision:build.sourceRevision,build,appAsarSha256:hash(await readFile(asarPath)),
  staticWebManifestSha256:hash(JSON.stringify(webManifest)),staticWebFiles:webManifest.length,
  electronMainSha256:hash(await extractFile(asarPath,'main.cjs')),electronPreloadSha256:hash(await extractFile(asarPath,'preload.cjs')),
  publicUrlPolicyModified:false,apiTransportInjected:true};
if(realFlow){report.scope='packaged-app-approved-real-employer-flow';report.modelCalls=null;report.employerWrites=null;report.responseMocking=false;}
if(observe){report.scope='packaged-app-real-employer-observation-only';report.realEmployerVerified=false;report.applicationWritesAuthorized=false;
  report.employerWrites=null;report.employerRequestAuditAvailable=false;}
if(recheck)report.scope='packaged-app-existing-job-read-only-recheck';
if(flow){report.scope='packaged-app-local-central-real-model-synthetic-flow';report.modelCalls=null;}
await writeFile(join(out,'profile-location.json'),JSON.stringify({profile},null,2));
let electron,page,stage='launch';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function status(expected,timeout=25000){
  const deadline=Date.now()+timeout;let current;
  do {current=await page.evaluate(()=>window.jobisAutomation.status());if(packageRecheckStateMatches(current,expected,recheck??observe??(realFlow?{readOnly:true,expectedOwnerId:realFlow.ownerId}:null)))return current;await sleep(200);}while(Date.now()<deadline);
  throw Error('PACKAGE_STATE_'+current?.state?.toUpperCase());
}
async function api(path,method='GET',body){
  return page.evaluate(async({path,method,body})=>{
    const headers={'Content-Type':'application/json'};
    if(method!=='GET'){const response=await fetch('/api/v1/auth/csrf',{credentials:'include'});const csrf=await response.json();headers[csrf.headerName]=csrf.token;}
    const response=await fetch('/api/v1'+path,{method,headers,credentials:'include',body:body===undefined?undefined:JSON.stringify(body)});
    const value=await response.json().catch(()=>null);
    return {status:response.status,id:value?.id,code:value?.code,capabilities:Array.isArray(value)?value.map(row=>row.capabilities):undefined};
  },{path,method,body});
}
try{
  electron=await _electron.launch({executablePath:join(packageDir,'win-unpacked/Jobis Web Preview.exe'),
    // 재시작 초기에 합성 API 쿠키가 실제 개발 서버로 나가는 것을 막는다. 주입하는 API 연결만 Node 전송을 쓴다.
    args:['--jobis-test-user-data='+profile,'--proxy-server=http://127.0.0.1:9','--proxy-bypass-list=<-loopback>'],timeout:60000});
  page=await electron.firstWindow();
  stage='api-transport';
  await electron.evaluate(async({session,app},{apiOrigin,origin,undiciPath,fixtureListings,flow,recheck,inspectRecheckId,inspectJobId,observe,realFlow,fixtureTransportModule,recheckModule,observeModule,realFlowModule})=>{
    const {createRequire}=process.getBuiltinModule('module'),require=createRequire(undiciPath);
    const {Agent,Dispatcher,setGlobalDispatcher}=require(undiciPath);
    const apiDispatcher=new Agent(),events=[],fs=require('node:fs');
    globalThis.__jobisPackageAuthEvents=events;
    let flowJobId=null,recheckCreationBody,observeCreationBody,realFlowCreationBody;
    const recheckGuard=recheck?require(require('node:url').fileURLToPath(recheckModule)).createPackageRecheckGuard(recheck,inspectRecheckId):null;
    const inspectionGuard=inspectJobId?require(require('node:url').fileURLToPath(recheckModule)).createPackageInspectionGuard(inspectJobId):null;
    const observeGuard=observe?require(require('node:url').fileURLToPath(observeModule)).createPackageObserveGuard(observe):null;
    const realFlowTools=realFlow?require(require('node:url').fileURLToPath(realFlowModule)):null;
    const realFlowGuard=realFlowTools?.createPackageRealFlowGuard(realFlow);
    const checkpoint=(update)=>{
      const prior=fs.existsSync(flow.checkpointPath)?JSON.parse(fs.readFileSync(flow.checkpointPath,'utf8')):{};
      const value={...prior,...update,updatedAt:new Date().toISOString()};
      fs.writeFileSync(flow.checkpointPath+'.tmp',JSON.stringify(value,null,2));fs.renameSync(flow.checkpointPath+'.tmp',flow.checkpointPath);
    };
    if(flow||recheck){
      const {installPackageFixtureTransport}=require(require('node:url').fileURLToPath(fixtureTransportModule));
      const packageRequire=createRequire(app.getAppPath()+'/package.json');
      globalThis.__jobisPackageFixture=await installPackageFixtureTransport({...flow,...recheck,undiciPath,playwrightPath:packageRequire.resolve('playwright')});
    }
    class ApiTransport extends Dispatcher{
      dispatch(options,handler){
        if(String(options.origin)!==origin||!options.path.startsWith('/api/'))throw Error('PACKAGE_TEST_NETWORK_OUT_OF_SCOPE');
        const path=options.path.split('?')[0];
        if(realFlowGuard&&options.method==='POST'&&/\/actions\/(?:request-authorize|recovery-evidence)$/.test(path)&&options.body?.[Symbol.asyncIterator]){
          realFlowTools.collectRealFlowRequestBody(options.body).then(body=>this.dispatch({...options,body},handler)).catch(error=>handler.onError(error));
          return true;
        }
        if(recheckGuard||observeGuard||realFlowGuard||inspectionGuard){
          const creating=!inspectionGuard&&options.method==='POST'&&(recheckGuard?path==='/api/v1/automation-input/jobs/'+recheck.jobId+'/action-rechecks':
            observeGuard?path==='/api/v1/automation-input/jobs':/^\/api\/v1\/automation-input\/jobs\/[a-f0-9-]{36}\/action-program$/.test(path));
          let decision;
          try{decision=(recheckGuard??observeGuard??realFlowGuard??inspectionGuard).decide(path,options.method,creating?(recheckGuard?recheckCreationBody:observeGuard?observeCreationBody:realFlowCreationBody):options.body);}
          catch(error){events.push({path,method:options.method,via:'blocked',at:Date.now(),code:inspectionGuard?'PACKAGE_INSPECTION_MUTATION_FORBIDDEN':observeGuard?'PACKAGE_OBSERVE_MUTATION_FORBIDDEN':realFlowGuard?'PACKAGE_REAL_FLOW_MUTATION_FORBIDDEN':'PACKAGE_RECHECK_MUTATION_FORBIDDEN'});throw error;}
          if(creating){recheckCreationBody=undefined;observeCreationBody=undefined;realFlowCreationBody=undefined;}
          if(decision.startsWith('empty_')){
            events.push({path,method:options.method,via:'suppressed-claim',status:200,at:Date.now()});
            queueMicrotask(()=>{handler.onConnect(()=>{},null);handler.onHeaders(200,[Buffer.from('content-type'),Buffer.from('application/json')],()=>{},'OK');
              handler.onData(Buffer.from(JSON.stringify(decision==='empty_recheck'?{recheck:null}:{job:null,draft:null,recheck:null})));handler.onComplete([]);});return true;
          }
        }
        const program=path.match(/^\/api\/v1\/automation-input\/jobs\/([a-f0-9-]{36})\/action-program$/);
        if(program&&options.method==='POST'&&!realFlowGuard){
          if(!flow||flowJobId||fs.existsSync(flow.checkpointPath))throw Error('PACKAGE_FLOW_CREATE_ALREADY_ATTEMPTED');
          flowJobId=program[1];checkpoint({schema:'generic-package-flow-checkpoint.v1',jobId:flowJobId,
            phase:'create_dispatched',syntheticOnly:true,expectedModelRef:flow.expectedModelRef,caseId:flow.caseId});
        }
        if(path.includes('/actions/')||path.includes('/files/')){
          const allowedJob=realFlowGuard?.jobId??flowJobId;
          if(!(flow||realFlow)||!allowedJob||!path.includes('/input/jobs/'+allowedJob+'/actions/'))throw Error('PACKAGE_TEST_INPUT_FORBIDDEN');
        }
        const event={path,method:options.method,via:'node',at:Date.now()};events.push(event);
        let errorBody='',catalogBody='';const catalogResponse=path.endsWith('/actions/program');
        const observed=new Proxy(handler,{get(target,key){
          const value=Reflect.get(target,key,target);
          if(key==='onHeaders')return(status,...args)=>{event.status=status;
            if(observeGuard&&path==='/api/v1/automation-input/jobs'&&options.method==='POST'&&status===200)observeGuard.created();
            if(realFlowGuard&&program&&options.method==='POST'&&status===200)realFlowGuard.created();
            return value.call(target,status,...args);};
          if(key==='onData')return chunk=>{if(event.status>=400&&errorBody.length<2000)errorBody+=chunk.toString();
            if(catalogResponse&&event.status===200&&catalogBody.length<262144)catalogBody+=chunk.toString();return value.call(target,chunk);};
          if(key==='onComplete')return(...args)=>{event.durationMs=Date.now()-event.at;
            if(errorBody){try{const code=JSON.parse(errorBody).code;if(/^[A-Z_0-9]{1,100}$/.test(code))event.code=code;}catch{}}
            if(catalogResponse){try{const inventory=JSON.parse(catalogBody).approvedMaterials;
              event.approvedCatalogPresent=Array.isArray(inventory);
              if(Array.isArray(inventory)){event.approvedMaterialCount=inventory.length;event.approvedFileCount=inventory.filter(row=>row.kind==='file').length;}}
              catch{event.approvedCatalogPresent=false;}catalogBody='';}
            return value.apply(target,args);};
          return typeof value==='function'?value.bind(target):value;
        }});
        const fixtureGet=fixtureListings&&options.method==='GET'&&
          (path==='/api/v1/job-postings'||path.startsWith('/api/v1/job-postings/')||path==='/api/v1/job-posting-metadata');
        return apiDispatcher.dispatch({...options,origin:fixtureGet?'http://127.0.0.1:31537':apiOrigin},observed);
      }
    }
    setGlobalDispatcher(new ApiTransport());
    const target=session.fromPartition('persist:web-preview'),original=target.fetch.bind(target);
    target.fetch=async(input,options={})=>{
      const url=new URL(typeof input==='string'?input:input.url);
      if(url.origin!==origin||!url.pathname.startsWith('/api/'))return original(input,options);
      const headers=new Headers(typeof input==='string'?options.headers:input.headers);
      const method=options.method??(typeof input==='string'?'GET':input.method);
      let body=options.body;
      if(body===undefined&&typeof input!=='string'&&!['GET','HEAD'].includes(method))body=Buffer.from(await input.arrayBuffer());
      if(recheck&&method==='POST'&&url.pathname==='/api/v1/automation-input/jobs/'+recheck.jobId+'/action-rechecks')
        recheckCreationBody=body;
      if(observe&&method==='POST'&&url.pathname==='/api/v1/automation-input/jobs')observeCreationBody=body;
      if(realFlow&&method==='POST'&&/^\/api\/v1\/automation-input\/jobs\/[a-f0-9-]{36}\/action-program$/.test(url.pathname)){
        realFlowTools.realFlowApprovalBody(realFlow,body);realFlowCreationBody=body;
      }
      const cookies=await target.cookies.get({url:origin});
      if(cookies.length)headers.set('Cookie',cookies.map(row=>row.name+'='+row.value).join('; '));
      const response=await fetch(url.href,{method,headers,body,redirect:'error',signal:options.signal});
      if(flow&&method==='POST'&&url.pathname==='/api/v1/automation-input/jobs/'+flowJobId+'/action-program')
        checkpoint({phase:response.ok?'created':'create_response_failed',creationStatus:response.status});
      for(const cookie of response.headers.getSetCookie()){
        const [pair,...attributes]=cookie.split(';'),split=pair.indexOf('='),name=pair.slice(0,split),value=pair.slice(split+1);
        const attrs=Object.fromEntries(attributes.map(part=>{const [key,...rest]=part.trim().split('=');return[key.toLowerCase(),rest.join('=')];}));
        if(attrs['max-age']==='0'||!value)await target.cookies.remove(origin,name);
        else await target.cookies.set({url:origin,name,value,path:attrs.path||'/',secure:true,httpOnly:Object.hasOwn(attrs,'httponly'),sameSite:'lax',
          ...(attrs['max-age']?{expirationDate:Date.now()/1000+Number(attrs['max-age'])}:{})});
      }
      events.push({path:url.pathname,method,status:response.status,via:'electron-session',at:Date.now()});
      const safeHeaders=new Headers(response.headers);safeHeaders.delete('set-cookie');
      return new Response(response.body,{status:response.status,headers:safeHeaders});
    };
  },{apiOrigin:config.apiOrigin,origin:WEB_ORIGIN,undiciPath:join(desktop,'node_modules/undici'),fixtureListings:!!uiPath,flow,recheck,inspectRecheckId,inspectJobId,observe,realFlow,
    realFlowModule:pathToFileURL(join(desktop,'tests/generic-package-real-flow.mjs')).href,
    observeModule:pathToFileURL(join(desktop,'tests/generic-package-observe.mjs')).href,
    recheckModule:pathToFileURL(join(desktop,'tests/generic-package-recheck.mjs')).href,
    fixtureTransportModule:pathToFileURL(join(desktop,'tests/generic-package-flow-transport.mjs')).href});
  stage='initial-page';
  await page.waitForURL(WEB_ORIGIN+'/',{waitUntil:'networkidle'});
  await page.waitForFunction(()=>!!window.jobisAutomation);
  report.initialState=resumeDir?'resuming_own_test_profile':(await status('account_required')).state;
  stage='login';
  const current=resumeDir?await api('/auth/me'):null;
  // 같은 전용 시험 프로필의 웹 로그인만 만료됐다면 보호 설정의 시험 계정으로 갱신한다.
  // 기존 PC 소유자는 아래 ready.ownerId 대조를 통과해야 하며 지원서 작업은 다시 만들지 않는다.
  if(resumeDir&&current?.status!==200&&current?.status!==401)throw Error('PACKAGE_TEST_SESSION_UNAVAILABLE');
  if(current?.status===200)report.login={status:200,reusedOwnTestSession:true};
  else {report.login=await api('/auth/login','POST',{email:config.memberEmail,password:config.memberPassword});assert.equal(report.login.status,200,report.login.code);}
  // 로그인 만료 상태에서 보호 페이지부터 열면 클라이언트의 로그인 이동과 경합한다.
  // 홈에서 정상 인증을 끝낸 다음 첫 보호 페이지를 연다. 기업 작업은 아직 생성하지 않는다.
  await page.goto(WEB_ORIGIN+'/auto-apply/',{waitUntil:'domcontentloaded'});await status(resumeDir?'ready':'disconnected');
  report.member=await api('/auth/me');assert.equal(report.member.status,200);
  stage='pairing';
  if(!resumeDir){const pairing=await page.evaluate(()=>window.jobisAutomation.connect());
    assert.equal(pairing.state,'pairing');assert.ok(pairing.connectionCode);
    report.approve=await api('/pc-question-devices/approve','POST',{connectionCode:pairing.connectionCode});
    assert.equal(report.approve.status,200,report.approve.code);
  }else report.approve={reusedOwnTestDevice:true};
  const ready=await status('ready');assert.equal(ready.ownerId,String(report.member.id));
  if(inspectJobId){
    stage='existing-job-read-only';
    report.existingJobReadOnly=await page.evaluate(async jobId=>{
      const response=await fetch('/api/v1/automation-input/jobs/'+jobId,{credentials:'include'});
      if(response.status!==200)throw Error('EXISTING_JOB_UNAVAILABLE');
      const value=await response.json();
      const digest=async content=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(content)))))
        .map(byte=>byte.toString(16).padStart(2,'0')).join('');
      const before=await digest(value);
      const pause=await window.jobisAutomation.genericPause(jobId);
      const after=await fetch('/api/v1/automation-input/jobs/'+jobId,{credentials:'include'});
      if(after.status!==200)throw Error('EXISTING_JOB_RECHECK_UNAVAILABLE');
      return {jobId,state:value.state,resultSha256:before,unchanged:before===await digest(await after.json()),pause,
        inputRequested:false,resumeRequested:false,saveRequested:false};
    },inspectJobId);
    assert.equal(report.existingJobReadOnly.unchanged,true);
    assert.equal(report.existingJobReadOnly.state,'needs_review');
    assert.equal(report.existingJobReadOnly.pause.available,false);
    assert.equal(report.existingJobReadOnly.pause.browserPreserved,false);
  }
  await sleep(5500);
  report.connectedState=(await status('ready')).state;
  report.deviceView=await api('/pc-question-devices');
  assert.ok(report.deviceView.capabilities.some(items=>items?.includes('generic-action.v1')));
  if(realFlow){stage='approved-real-flow';report.flow=await runPackageRealFlow(page,{outDir:out,config:realFlow});}
  else if(observe){stage='observation-only';report.observe=await runPackageObserve(page,{outDir:out,config:observe});}
  else if(recheck){stage='existing-job-recheck';report.recheck=await runPackageExistingRecheck(page,{outDir:out,config:recheck,inspectRecheckId});
    report.savedFixtureAfter=await verifySavedPackageFixture(recheck);}
  else if(flow){stage='approved-flow';const {runPackageApprovedFlow}=await import('./generic-package-flow-ui.mjs');
    const deviceId=await electron.evaluate(()=>globalThis.__jobisPackageAuthEvents.find(row=>
      /\/pc-question-agent\/devices\/([a-f0-9-]{36})$/.test(row.path))?.path.match(/\/devices\/([a-f0-9-]{36})$/)?.[1]);
    report.flow=await runPackageApprovedFlow(page,{outDir:out,flow,deviceId});}
  else if(uiPath){stage=pollingOnly?'ui-polling':'ui-preview';const helper=await import(pathToFileURL(uiPath).href);
    const inspect=pollingOnly?helper.inspectPackagePolling:helper.inspectPackageApprovalFlow;
    report[pollingOnly?'uiPolling':'uiPreview']=await inspect(page,{outDir:out});}
  const files=await readdir(join(profile,'automation-protected'));
  assert.ok(files.includes('device.enc'));report.protectedDeviceStored=true;
  const encrypted=await readFile(join(profile,'automation-protected/device.enc'));
  assert.equal(encrypted.includes(Buffer.from('"credential"')),false);
  report.rendererNodeDisabled=await page.evaluate(()=>typeof window.require==='undefined');
  report.sandbox=await electron.evaluate(({BrowserWindow})=>{const web=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();return{sandbox:web.sandbox,contextIsolation:web.contextIsolation,nodeIntegration:web.nodeIntegration,webSecurity:web.webSecurity};});
  if(!preserveSession){report.logout=await api('/auth/logout','POST');assert.equal(report.logout.status,204);
    await status('account_required');}
  else report.sessionPreserved=true;
  const events=await electron.evaluate(()=>globalThis.__jobisPackageAuthEvents);
  if(inspectJobId)assert.equal(events.some(row=>row.method==='POST'&&
    (/\/action-program$|\/actions\/|\/action-rechecks$/.test(row.path)||row.path==='/api/v1/automation-input/jobs')),false);
  report.inputClaims=events.filter(row=>row.path.endsWith('/input/jobs/claim')).length;
  report.genericRecheckClaims=events.filter(row=>row.path.endsWith('/input/action-rechecks/claim')).length;
  if(inspectJobId){
    report.claimsSentToServer=events.filter(row=>row.path.endsWith('/claim')&&row.via==='node').length;
    report.claimsSuppressed=events.filter(row=>row.path.endsWith('/claim')&&row.via==='suppressed-claim').length;
    assert.equal(report.claimsSentToServer,0);assert.ok(report.claimsSuppressed>0);
  }
  if(!recheck)assert.ok(report.inputClaims>0);if(!observe&&!realFlow)assert.ok(report.genericRecheckClaims>0);
  if(!preserveSession){const count=events.filter(row=>row.path.endsWith('/claim')).length;await sleep(5500);
    assert.equal((await electron.evaluate(()=>globalThis.__jobisPackageAuthEvents)).filter(row=>row.path.endsWith('/claim')).length,count);
    report.logoutStopsClaims=true;}
  report.harnessCompleted=true;
  report.success=flow?report.flow?.readback?.status==='verified'&&!report.flow?.timedOut:false;
  if(realFlow)report.success=report.flow?.success===true;
  else if(!flow)report.success=recheck?report.recheck?.success===true:observe?report.observe?.success===true:true;
  if((recheck||observe||realFlow)&&!report.success)process.exitCode=1;
  if(preserveLiveFlow){const {holdPackageLiveFlow}=await import('./generic-package-live-hold.mjs');
    await holdPackageLiveFlow(page,{outDir:out,flow:flow??realFlow,report});
    if(realFlow)report.success=report.flow?.success===true; // 보존·재조회 증거 없는 일반 hold 성공값을 실사이트 성공으로 바꾸지 않는다.
  }
}catch(error){report.error=/^[A-Z_0-9]{1,100}$/.test(error.code??error.message)?error.code??error.message:'PACKAGE_AUTH_VERIFICATION_FAILED';
  report.errorStage=stage;report.errorType=error.name;report.errorLocation=error.stack?.split('\n').filter(line=>/generic-package-(auth|flow-ui|real-flow)\.mjs:\d+/.test(line));
  if(['api-transport','initial-page'].includes(stage))report.transportError=error.message.slice(0,500);
  if(stage==='ui-preview'){report.uiFailure=error.message.slice(0,700);
    // 그림 저장 실패 때문에 같은 화면을 오래 기다리거나 기능 시험을 다시 실행하지 않는다.
    await page?.screenshot({path:join(out,'ui-interrupted.png'),fullPage:false,timeout:5000}).catch(()=>{});}
  if(realFlow&&preserveLiveFlow&&page&&!page.isClosed()){
    // 승인 이후 보고·조회가 실패해도 기존 제품의 미저장 세션 보존 구간을 건너뛰지 않는다.
    let checkpoint;try{checkpoint=JSON.parse(await readFile(realFlow.checkpointPath,'utf8'));}catch{}
    if(checkpoint?.jobId){report.flow??={jobId:checkpoint.jobId,success:false};
      const {holdPackageLiveFlow}=await import('./generic-package-live-hold.mjs');
      await holdPackageLiveFlow(page,{outDir:out,flow:realFlow,report}).catch(()=>{report.liveHoldReadUnconfirmed=true;});
      report.success=false;}
  }
  process.exitCode=1;}
finally{
  if(electron){report.requests=await electron.evaluate(()=>globalThis.__jobisPackageAuthEvents??[]).catch(()=>[]);
    if(flow||recheck)report.fixtureTransport=await electron.evaluate(()=>globalThis.__jobisPackageFixture?.summary()??null).catch(()=>null);
    if(flow||recheck){report.modelSuggestionRequests=report.requests.filter(row=>row.via==='node'&&row.path.endsWith('/actions/suggest')).length;
      report.syntheticWriteRequests=report.fixtureTransport?.events?.filter(row=>row.method==='POST'&&row.phase==='policy_allowed_transport').length??0;}
    if(recheck){report.forbiddenWrites=report.requests.filter(row=>row.via==='node'&&row.method!=='GET'&&
      (/\/actions\/|\/action-program$/.test(row.path)||row.path==='/api/v1/automation-input/jobs')).length;
      report.blockedRequests=report.requests.filter(row=>row.via==='blocked').length;
      report.blockedFixtureWrites=report.fixtureTransport?.events?.filter(row=>row.method!=='GET').length??0;
      try{
        report.savedFixtureAfter=await verifySavedPackageFixture(recheck);
        const latest=await page.evaluate(async id=>{const response=await fetch('/api/v1/automation-input/jobs/'+id,{credentials:'include',cache:'no-store'});
          if(response.status!==200)throw Error('PACKAGE_ORIGINAL_JOB_UNAVAILABLE');return response.json();},recheck.jobId);
        assert.equal(packageRecheckJobHash(latest),recheck.originalJobSha256,'PACKAGE_ORIGINAL_JOB_CHANGED');
        await writeFile(join(out,'recheck-original-job-after.json'),JSON.stringify(latest,null,2));report.originalJobUnchanged=true;
      }catch{report.success=false;report.error='PACKAGE_RECHECK_PRESERVATION_UNCONFIRMED';process.exitCode=1;}
      if(report.forbiddenWrites||report.syntheticWriteRequests||report.modelSuggestionRequests||report.blockedRequests||report.blockedFixtureWrites){
        report.success=false;report.error='PACKAGE_RECHECK_WRITE_OBSERVED';process.exitCode=1;}}
    if(realFlow){report.modelSuggestionRequests=report.requests.filter(row=>row.via==='node'&&row.path.endsWith('/actions/suggest')).length;
      report.employerRequestAuditAvailable=false;report.blockedRequests=report.requests.filter(row=>row.via==='blocked').length;}
    if(observe){report.observationRequests=report.requests.filter(row=>row.via==='node'&&row.path.endsWith('/input/observations')).length;
      report.modelSuggestionRequests=report.requests.filter(row=>row.via==='node'&&/\/suggest(?:ions)?$/.test(row.path)).length;
      report.forbiddenWrites=report.requests.filter(row=>row.via==='node'&&row.method==='POST'&&/\/actions\/|\/begin$|\/start$|\/approvals(?:\/|$)|\/drafts(?:\/|$)/.test(row.path)).length;
      report.blockedRequests=report.requests.filter(row=>row.via==='blocked').length;
      if(report.forbiddenWrites||report.modelSuggestionRequests){report.success=false;report.error='PACKAGE_OBSERVE_WRITE_OBSERVED';process.exitCode=1;}}
    report.inputClaims=report.requests.filter(row=>row.path.endsWith('/input/jobs/claim')&&row.via==='node').length;
    report.genericRecheckClaims=report.requests.filter(row=>row.path.endsWith('/input/action-rechecks/claim')&&row.via==='node').length;
    if(!report.liveHoldReadUnconfirmed)await electron.close();}
  delete config.memberPassword;delete config.memberEmail;
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({success:!!report.success,error:report.error??null,inputClaims:report.inputClaims??0,out}));
}

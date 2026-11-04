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

const desktop=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const packageDir=resolve(process.argv[2]),configPath=resolve(process.argv[3]),root=dirname(configPath);
const uiArg=process.argv.find(value=>value.startsWith('--ui-helper='));
const uiPath=uiArg?resolve(uiArg.slice('--ui-helper='.length)):null;
if(uiPath&&(dirname(uiPath).toLowerCase()!==root.toLowerCase()||basename(uiPath)!=='package-ui-preview.mjs'))throw Error('DEDICATED_UI_HELPER_REQUIRED');
const resumeArg=process.argv.find(value=>value.startsWith('--resume-report='));
const resumeDir=resumeArg?resolve(resumeArg.slice('--resume-report='.length)):null;
if(resumeDir&&(dirname(resumeDir).toLowerCase()!==root.toLowerCase()||!/^package-auth-[0-9]+$/.test(basename(resumeDir))))throw Error('DEDICATED_TEST_PROFILE_REQUIRED');
if(!/[\\/]test-runs[\\/]214-generic-integration-20261104$/i.test(root)||basename(configPath)!=='package-auth.dpapi'||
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
await writeFile(join(out,'profile-location.json'),JSON.stringify({profile},null,2));
let electron,page,stage='launch';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function status(expected,timeout=25000){
  const deadline=Date.now()+timeout;let current;
  do {current=await page.evaluate(()=>window.jobisAutomation.status());if(current.state===expected)return current;await sleep(200);}while(Date.now()<deadline);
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
  await electron.evaluate(async({session},{apiOrigin,origin,undiciPath,fixtureListings})=>{
    const {createRequire}=process.getBuiltinModule('module'),require=createRequire(undiciPath);
    const {Agent,Dispatcher,setGlobalDispatcher}=require(undiciPath);
    const apiDispatcher=new Agent(),events=[];
    globalThis.__jobisPackageAuthEvents=events;
    class ApiTransport extends Dispatcher{
      dispatch(options,handler){
        if(String(options.origin)!==origin||!options.path.startsWith('/api/'))throw Error('PACKAGE_TEST_NETWORK_OUT_OF_SCOPE');
        const path=options.path.split('?')[0];
        if(path.includes('/actions/')||path.includes('/files/'))throw Error('PACKAGE_TEST_INPUT_FORBIDDEN');
        events.push({path,method:options.method,via:'node',at:Date.now()});
        const fixtureGet=fixtureListings&&options.method==='GET'&&
          (path==='/api/v1/job-postings'||path.startsWith('/api/v1/job-postings/')||path==='/api/v1/job-posting-metadata');
        return apiDispatcher.dispatch({...options,origin:fixtureGet?'http://127.0.0.1:31537':apiOrigin},handler);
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
      const cookies=await target.cookies.get({url:origin});
      if(cookies.length)headers.set('Cookie',cookies.map(row=>row.name+'='+row.value).join('; '));
      const response=await fetch(url.href,{method,headers,body,redirect:'error',signal:options.signal});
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
  },{apiOrigin:config.apiOrigin,origin:WEB_ORIGIN,undiciPath:join(desktop,'node_modules/undici'),fixtureListings:!!uiPath});
  stage='initial-page';
  await page.waitForURL(WEB_ORIGIN+'/',{waitUntil:'networkidle'});
  await page.goto(WEB_ORIGIN+'/auto-apply/',{waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>!!window.jobisAutomation);
  report.initialState=resumeDir?'resuming_own_test_profile':(await status('account_required')).state;
  stage='login';
  const current=resumeDir?await api('/auth/me'):null;
  if(resumeDir&&current?.status!==200)throw Error('PACKAGE_TEST_SESSION_EXPIRED');
  if(current?.status===200)report.login={status:200,reusedOwnTestSession:true};
  else {report.login=await api('/auth/login','POST',{email:config.memberEmail,password:config.memberPassword});assert.equal(report.login.status,200,report.login.code);}
  await page.reload({waitUntil:'domcontentloaded'});await status(resumeDir?'ready':'disconnected');
  report.member=await api('/auth/me');assert.equal(report.member.status,200);
  stage='pairing';
  if(!resumeDir){const pairing=await page.evaluate(()=>window.jobisAutomation.connect());
    assert.equal(pairing.state,'pairing');assert.ok(pairing.connectionCode);
    report.approve=await api('/pc-question-devices/approve','POST',{connectionCode:pairing.connectionCode});
    assert.equal(report.approve.status,200,report.approve.code);
  }else report.approve={reusedOwnTestDevice:true};
  const ready=await status('ready');assert.equal(ready.ownerId,String(report.member.id));
  await sleep(5500);
  report.connectedState=(await status('ready')).state;
  report.deviceView=await api('/pc-question-devices');
  assert.ok(report.deviceView.capabilities.some(items=>items?.includes('generic-action.v1')));
  if(uiPath){stage='ui-preview';const {inspectPackageApprovalFlow}=await import(pathToFileURL(uiPath).href);
    report.uiPreview=await inspectPackageApprovalFlow(page,{outDir:out});}
  const files=await readdir(join(profile,'automation-protected'));
  assert.ok(files.includes('device.enc'));report.protectedDeviceStored=true;
  const encrypted=await readFile(join(profile,'automation-protected/device.enc'));
  assert.equal(encrypted.includes(Buffer.from('"credential"')),false);
  report.rendererNodeDisabled=await page.evaluate(()=>typeof window.require==='undefined');
  report.sandbox=await electron.evaluate(({BrowserWindow})=>{const web=BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();return{sandbox:web.sandbox,contextIsolation:web.contextIsolation,nodeIntegration:web.nodeIntegration,webSecurity:web.webSecurity};});
  report.logout=await api('/auth/logout','POST');assert.equal(report.logout.status,204);
  await status('account_required');
  const events=await electron.evaluate(()=>globalThis.__jobisPackageAuthEvents);
  report.inputClaims=events.filter(row=>row.path.endsWith('/input/jobs/claim')).length;
  report.genericRecheckClaims=events.filter(row=>row.path.endsWith('/input/action-rechecks/claim')).length;
  assert.ok(report.inputClaims>0);assert.ok(report.genericRecheckClaims>0);
  const count=events.filter(row=>row.path.endsWith('/claim')).length;await sleep(5500);
  assert.equal((await electron.evaluate(()=>globalThis.__jobisPackageAuthEvents)).filter(row=>row.path.endsWith('/claim')).length,count);
  report.logoutStopsClaims=true;
  report.success=true;
}catch(error){report.error=/^[A-Z_0-9]{1,100}$/.test(error.code??error.message)?error.code??error.message:'PACKAGE_AUTH_VERIFICATION_FAILED';
  report.errorStage=stage;report.errorType=error.name;report.errorLocation=error.stack?.split('\n').filter(line=>/generic-package-auth\.mjs:\d+/.test(line));
  if(['api-transport','initial-page'].includes(stage))report.transportError=error.message.slice(0,500);
  if(stage==='ui-preview'){report.uiFailure=error.message.slice(0,700);
    // 그림 저장 실패 때문에 같은 화면을 오래 기다리거나 기능 시험을 다시 실행하지 않는다.
    await page?.screenshot({path:join(out,'ui-interrupted.png'),fullPage:false,timeout:5000}).catch(()=>{});}
  process.exitCode=1;}
finally{
  if(electron){report.requests=await electron.evaluate(()=>globalThis.__jobisPackageAuthEvents??[]).catch(()=>[]);
    report.inputClaims=report.requests.filter(row=>row.path.endsWith('/input/jobs/claim')&&row.via==='node').length;
    report.genericRecheckClaims=report.requests.filter(row=>row.path.endsWith('/input/action-rechecks/claim')&&row.via==='node').length;
    await electron.close();}
  delete config.memberPassword;delete config.memberEmail;
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify({success:!!report.success,error:report.error??null,inputClaims:report.inputClaims??0,out}));
}

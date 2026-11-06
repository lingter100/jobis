// 현재 제품 모듈 + 실제 Electron 보호 저장소 + 별도 로컬 API/모델을 연결한다.
// 설치본/실사이트 통과 시험이 아니며, TLS/전송 경로만 합성시험 전용으로 주입한다.
import { _electron,chromium } from 'playwright';
import { mkdir,mkdtemp,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve,dirname,basename } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { AgentClient } from '../src/agent-client.mjs';
import { InputJobClient } from '../src/input-job-client.mjs';
import { ProtectedStore } from '../src/protected-store.mjs';
import { osCrypto } from '../src/os-crypto.ts';
import { genericActionTransport,runGenericActionJob } from '../src/generic-action-runner.mjs';

const desktop=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const configPath=resolve(process.argv[2]),privateRoot=dirname(configPath);
if(!/[\\/]test-runs[\\/]214-generic-integration-20261104$/i.test(privateRoot)||!/^input-config(?:-[a-z0-9]+)?\.dpapi$/.test(basename(configPath)))
  throw Error('DEDICATED_PROTECTED_CONFIG_REQUIRED');
const {readProtected}=await import(pathToFileURL(join(privateRoot,'private-state.mjs')).href);
const config=await readProtected(configPath); // 새 시험 device config 하나만 읽는다. runtime.dpapi는 읽지 않는다.
if(config.schema!=='generic-local-integration.v1'||config.syntheticOnly!==true||config.apiOrigin!=='http://127.0.0.1:18087'||
  config.formOrigin!=='https://forms.jobis.test')throw Error('SYNTHETIC_CONFIGURATION_REQUIRED');
const out=resolve(config.outDir);
if(dirname(out).toLowerCase()!==privateRoot.toLowerCase())throw Error('PRIVATE_OUTPUT_DIRECTORY_REQUIRED');
await mkdir(out); // 기존 완료 시험을 덮거나 다시 실행하지 않는다.
const profile=await mkdtemp(join(tmpdir(),'jobis-native-173-generic-'));
await writeFile(join(out,'profile-location.json'),JSON.stringify({path:profile},null,2));
let electron,browser;const events=[],controller=new AbortController();
const deadline=setTimeout(()=>controller.abort(),10*60_000);
try{
  electron=await _electron.launch({args:[desktop,'--jobis-test-user-data='+join(profile,'app-state')],timeout:45000});
  await electron.firstWindow();
  await electron.evaluate(({BrowserWindow})=>{for(const window of BrowserWindow.getAllWindows())window.hide();});
  if(!await electron.evaluate(({safeStorage})=>safeStorage.isAsyncEncryptionAvailable()))throw Error('WINDOWS_PROTECTION_UNAVAILABLE');
  const crypto=osCrypto({
    encryptStringAsync:async text=>Buffer.from(await electron.evaluate(async({safeStorage},value)=>Array.from(await safeStorage.encryptStringAsync(value)),text)),
    decryptStringAsync:bytes=>electron.evaluate(({safeStorage},value)=>safeStorage.decryptStringAsync(Buffer.from(value)),Array.from(bytes)),
  });
  const store=new ProtectedStore(join(out,'protected'),crypto);
  const client=new AgentClient('https://k15b103.p.ssafy.io:28443',async(url,options)=>{
    const target=new URL(url);if(target.origin!=='https://k15b103.p.ssafy.io:28443'||!target.pathname.startsWith('/api/v1/pc-question-agent/'))throw Error('LOCAL_API_ROUTE_INVALID');
    return fetch(config.apiOrigin+target.pathname+target.search,options);
  });
  const device=config.device;await client.status(device);
  const jobs=new InputJobClient(client),claim=await jobs.claim(device),job=claim.job;
  if(!job||job.executionMode!=='generic-action.v1'||new URL(job.applicationUrl).origin!==config.formOrigin)throw Error('NO_GENERIC_SYNTHETIC_JOB');
  browser=await chromium.launch({headless:true,executablePath:resolve(desktop,'browser/chromium-1248/chrome-win64/chrome.exe'),
    args:['--host-resolver-rules=MAP forms.jobis.test 127.0.0.1','--no-proxy-server']});
  const open=async(url,readonly)=>{
    const context=await browser.newContext({serviceWorkers:'block',ignoreHTTPSErrors:true}),page=await context.newPage();
    const audit={readOnly:readonly,allowedReadRequests:0,allowedWriteRequests:0,blockedWriteRequests:0};
    await context.route('**/*',route=>{
      const request=route.request();if(new URL(request.url()).origin!==config.formOrigin)return route.abort();
      if(!['GET','HEAD','OPTIONS'].includes(request.method())){audit.blockedWriteRequests++;return route.abort();}
      audit.allowedReadRequests++;return route.continue();
    });
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:15000});
    return {page,audit:()=>({...audit}),close:()=>context.close()};
  };
  const result=await runGenericActionJob({job,device,jobs,store,transport:genericActionTransport(client),signal:controller.signal,
    assertOwner:async()=>{const state=await client.status(device);if(state.ownerId&&String(state.ownerId)!==String(device.ownerId))throw Error('PC_SESSION_OWNER_CHANGED');},
    assertPublicUrl:async url=>{if(new URL(url).origin!==config.formOrigin)throw Error('SYNTHETIC_ORIGIN_REQUIRED');},
    openPage:input=>open(input.applicationUrl,false),openReadback:({applicationUrl})=>open(applicationUrl,true),
    notify:(state)=>events.push({state,at:new Date().toISOString()}),
  });
  await writeFile(join(out,'result.json'),JSON.stringify({scope:'current-product-modules-local-api-real-model-synthetic-only',
    installedBinaryVerified:false,realEmployerVerified:false,...result,events},null,2));
  process.stdout.write(JSON.stringify({status:result.status,readback:result.readback?.status??null,receipts:result.receipts.length,out})+'\n');
}catch(error){
  const code=/^[A-Z_]{1,100}$/.test(error.code??error.message)?error.code??error.message:'LOCAL_INTEGRATION_INTERRUPTED';
  await writeFile(join(out,'interrupted.json'),JSON.stringify({code,events,preserved:true},null,2));process.stderr.write(code+'\n');process.exitCode=1;
}finally{clearTimeout(deadline);await browser?.close();await electron?.close();}

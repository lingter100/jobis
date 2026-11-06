// 기존 로그인·지원서를 열지 않는 공개 진입점 조회. 읽기 정책/egress를 완화하지 않는다.
import assert from 'node:assert/strict';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve,dirname,join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

if(!process.argv.includes('--read-only-public'))throw Error('READ_ONLY_PUBLIC_SCOPE_REQUIRED');
const desktop=resolve(dirname(fileURLToPath(import.meta.url)),'..'),packageDir=resolve(process.argv[2]);
const info=JSON.parse(await readFile(join(packageDir,'build-info.json'),'utf8'));
const out=join(dirname(packageDir),'package-readonly-'+Date.now());await mkdir(out);
const modulePath=join(desktop,'.test-build/package-readonly.cjs');
await build({entryPoints:[join(desktop,'src/input-page-browser.ts')],outfile:modulePath,bundle:true,platform:'node',format:'cjs',target:'node24',external:['playwright']});
const {openInputReadback}=createRequire(import.meta.url)(modulePath);
const executable=join(packageDir,'win-unpacked/resources/automation-browser/chromium-'+info.automationBrowserRevision+'/chrome-win64/chrome.exe');
const targets=['https://career.hyundai-autoever.com/ko/a/login','https://wins21.recruiter.co.kr/','https://kimm.fairy.im/sign-in'];
const report={schema:'package-public-readonly.v1',sourceRevision:info.sourceRevision,packagedBrowserRevision:info.automationBrowserRevision,
  controller:'current-source-readonly-module',controllerSha256:createHash('sha256').update(await readFile(modulePath)).digest('hex'),
  existingSessionsRead:false,publicUrlPolicyModified:false,loggedInVerified:false,applicationDraftVerified:false,modelCalls:0,targets:[]};
for(const url of targets){let session;const row={url,allowedWriteRequests:0};
  try{session=await openInputReadback(url,executable,AbortSignal.timeout(40000));
    await session.page.waitForLoadState('networkidle',{timeout:4000}).catch(()=>{});
    row.loaded=true;row.finalOrigin=new URL(session.page.url()).origin;row.title=await session.page.title();
    row.controls=await session.page.locator('input,textarea,select,button,[role="combobox"]').count();
    Object.assign(row,session.audit());assert.equal(row.allowedWriteRequests,0);
  }catch(error){row.loaded=false;row.error=/^[A-Z_]{1,100}$/.test(error.code??error.message)?error.code??error.message:'PUBLIC_READ_ONLY_UNAVAILABLE';}
  finally{await session?.close();report.targets.push(row);}
}
await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({loaded:report.targets.filter(row=>row.loaded).length,total:report.targets.length,allowedWriteRequests:0,out}));

/** 기존 train/dev 생성 양식의 PC 관찰 계약 감사. 모델·API·실제 지원서·업로드·저장은 실행하지 않는다. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,relative,isAbsolute,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import {genericProgressHistory} from '../src/generic-action-progress.mjs';
import {modelElements,actionHistory,normalizeModelObservation} from '../src/generic-action-observation.mjs';
import {executeGenericAction,genericActionMaterialTarget} from '../src/generic-action-executor.mjs';
import {createGenericActionPolicy,genericHash,genericPlanDigest,GENERIC_DRAFT,GENERIC_RISK} from '../src/generic-action-policy.mjs';

const here=dirname(fileURLToPath(import.meta.url));
const goal='승인한 공고와 자료 범위에서 현재 지원서의 항목에 원문을 입력하고 임시저장까지 진행하세요. 최종 제출은 하지 마세요.';
const boundary=(root,path)=>{const absolute=resolve(root,path),suffix=relative(root,absolute);assert.ok(suffix&&!suffix.startsWith('..')&&!isAbsolute(suffix),'SOURCE_PATH_OUTSIDE_BUNDLE');return absolute;};
const save=(path,value)=>writeFile(path,JSON.stringify(value,null,2)+'\n',{flag:'wx'});

export async function captureTrainingContract({source,out,browserPath}){
  source=resolve(source);out=resolve(out);
  const manifestBytes=await readFile(resolve(source,'manifest.json')),manifest=JSON.parse(manifestBytes);
  assert.equal(manifest.schema,'pc-progress-source-contract.v2');assert.equal(manifest.synthetic_only,true);
  assert.equal(manifest.test_read,false);assert.equal(manifest.training_eligible,false);
  assert.ok(manifest.cases.length&&manifest.cases.every(item=>['train','dev'].includes(item.split)));
  for(const [path,sha] of Object.entries(manifest.files_sha256))assert.equal(genericHash(await readFile(boundary(source,path))),sha,'SOURCE_HASH_CHANGED');
  await mkdir(out); // 완료한 결과를 덮어쓰거나 중복 실행하지 않는다.
  const pages=new Map();for(const item of manifest.cases)pages.set('/form/'+item.id,await readFile(boundary(source,item.id+'/form.html')));
  let actualWrites=0;
  const server=createServer((request,response)=>{
    if(request.method!=='GET'){actualWrites++;response.statusCode=405;response.end();return;}
    const path=new URL(request.url,'http://127.0.0.1').pathname;
    if(pages.has(path)){response.setHeader('content-type','text/html;charset=utf-8');response.end(pages.get(path));return;}
    if(path.startsWith('/state/')&&manifest.cases.some(item=>path==='/state/'+item.id)){response.setHeader('content-type','application/json');response.end('null');return;}
    response.statusCode=404;response.end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({headless:true,executablePath:browserPath??process.env.JOBIS_TEST_BROWSER??resolve(here,'../browser/chromium-1248/chrome-win64/chrome.exe')});
  const report={schema:'pc-training-contract-capture.v1',sourceManifestSha256:genericHash(manifestBytes),syntheticOnly:true,
    modelCalls:0,apiCalls:0,uploads:0,saveRequests:0,actualWrites:0,trainingEligible:false,cases:[]};
  try{for(const item of manifest.cases){
    const driver=JSON.parse(await readFile(boundary(source,item.id+'/driver.json'),'utf8'));
    assert.equal(driver.id,item.id);assert.equal(driver.split,item.split);assert.equal(driver.training_eligible,false);
    assert.equal(driver.upload_requested,false);assert.equal(driver.save_requested,false);
    const materials=new Map(driver.pcMaterials.map(material=>[material.materialRef,material]));
    for(const material of materials.values()){
      assert.equal(material.approved,true);assert.equal(material.jobId,item.id);
      if(material.kind!=='file')assert.equal(genericHash(material.text??String(material.boolean)),material.sha256,'SOURCE_ORIGINAL_CHANGED');
    }
    const inventory=driver.pcMaterials.map(({text,boolean,file,approved,ownerId,jobId,revision,...meta})=>meta);
    const context=await browser.newContext(),page=await context.newPage(),coverage=createGenericCoverage(),bindings={},history=[],receipts=[];
    const scope={allowedOrigin:origin,ownerId:'synthetic-contract',jobId:item.id,siteSessionId:'cpu-contract',allowLoopbackForTest:true,assertCurrent:async()=>{}};
    const policy=await createGenericActionPolicy({context,page,allowedOrigin:origin,allowLoopbackForTest:true,assertCurrent:async()=>{},
      authorize:async plan=>({leaseId:plan.operationId,requestSha256:genericPlanDigest(plan),requests:[],expiresAt:new Date(Date.now()+15000).toISOString()})});
    const summary={id:item.id,split:item.split,status:'started',checkpoints:[],actions:0,verifiedOperations:0,alreadyMatched:0};report.cases.push(summary);
    const folder=resolve(out,item.id);await mkdir(folder);let sequence=0,snapshot;
    const read=async()=>{await snapshot?.close();snapshot=await captureGenericActionPage(page,scope);await coverage.observe(snapshot,++sequence);return snapshot;};
    const checkpoint=async name=>{
      await read();const progress=genericProgressHistory({coverage,snapshot,bindings,approvedMaterials:inventory});
      const observation=normalizeModelObservation({goal,target:{company:null,posting:null,position:null},materials:driver.canonicalCatalog,
        history:[progress,...history.slice(-3)],elements:modelElements(snapshot.observation),execution_state:{save_status:'not_requested',readback_status:'not_checked'}});
      const input=JSON.stringify(observation);
      assert.ok(!input.includes('oracle_only_')&&!input.includes('sourceRecordRef')&&!input.includes('source_record_key'));
      for(const material of materials.values())if(material.kind!=='file'&&material.text&&material.text.length>=8)
        assert.equal(input.includes(material.text),false,'ORIGINAL_LEAKED_TO_MODEL');
      const file=name+'.json';await save(resolve(folder,file),{schema:'pc-canonical-checkpoint.v1',name,observation,
        evidence:{source:'actual_pc_functions_with_schema_driver',ackOrigin:'local_cpu_contract',sequence,verifiedOperations:receipts.filter(row=>row.verified).length,
          scopeBindings:Object.keys(bindings).length,coverage:coverage.summary(),inputSha256:genericPlanDigest(observation),modelCalls:0,
          networkWriteRequests:receipts.reduce((sum,row)=>sum+(row.network?.writeRequests??0),0),uploads:0,saves:0,trainingEligible:false}});
      summary.checkpoints.push({name,file:item.id+'/'+file,inputSha256:genericPlanDigest(observation)});
    };
    try{
      await page.goto(origin+'/form/'+item.id);await page.waitForFunction(()=>[...document.querySelectorAll('input,textarea,select')].some(element=>element.getClientRects().length),null,{timeout:5000});
      await checkpoint(driver.initialCheckpoint);
      for(const step of driver.steps){
        assert.ok(['fill','select','check','click'].includes(step.action),'CAPTURE_WRITE_OUTSIDE_DOM_SCOPE');
        await read();const matches=[];
        for(const target of snapshot.targets.values())if(await target.handle.evaluate((element,id)=>element.id===id,step.elementId))matches.push(target);
        assert.equal(matches.length,1,'SCHEMA_TARGET_NOT_UNIQUE_IN_PC_OBSERVATION');const target=matches[0];
        if(step.action==='click')assert.ok(!GENERIC_DRAFT.test(target.meta.name)&&!GENERIC_RISK.test(target.meta.name+' '+target.meta.context),'SAVE_OR_FINAL_ACTION_FORBIDDEN');
        const action={action:step.action,element_ref:target.element.ref},material=step.materialRef?materials.get(step.materialRef):null;
        const materialTarget=await genericActionMaterialTarget(snapshot,action),sourceScopeKey=materialTarget?coverage.scope(snapshot,materialTarget.element.ref):null;
        const sourceBinding=sourceScopeKey?bindings[sourceScopeKey]:null;
        const receipt=await executeGenericAction({page,snapshot,action,sourceScopeKey,sourceBinding,
          resolveMaterial:async()=>material,checkAction:plan=>policy.checkAction(plan),knownMaterials:[...materials.values()],
          journal:{begin:async()=>({status:'reserved',fresh:true}),complete:async value=>{receipts.push(structuredClone(value));}}});
        assert.equal(receipt.network.writeRequests,0);assert.equal(receipt.saveRequested??false,false);
        assert.equal(step.materialRef?receipt.verified:true,true);await coverage.receipt(snapshot,receipt);
        if(receipt.verified&&receipt.sourceScopeKey&&material?.sourceRecordRef){
          assert.ok(!sourceBinding||sourceBinding.sourceRecordRef===material.sourceRecordRef,'SOURCE_GROUP_CHANGED');
          bindings[receipt.sourceScopeKey]??={sourceRecordRef:material.sourceRecordRef,sourceScopeKey:receipt.sourceScopeKey,receipt:structuredClone(receipt)};
        }
        history.push(actionHistory(receipt,target.element));summary.actions++;summary.verifiedOperations+=receipt.verified?1:0;summary.alreadyMatched+=receipt.alreadyMatched?1:0;
        if(step.checkpoint)await checkpoint(step.checkpoint);
      }
      assert.equal(summary.checkpoints.length,3);summary.status='captured';
    }catch(error){summary.status='failed';summary.error=error.code??String(error.message).split('\n')[0].slice(0,180);}
    finally{await snapshot?.close();await coverage.close();await policy.close();await context.close();await save(resolve(folder,'result.json'),summary);}
  }}finally{await browser.close();await new Promise(resolve=>server.close(resolve));report.actualWrites=actualWrites;
    report.complete=report.cases.every(item=>item.status==='captured')&&actualWrites===0;await save(resolve(out,'report.json'),report);}
  return report;
}

if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const args=process.argv.slice(2),value=key=>args[args.indexOf(key)+1];assert.ok(args.includes('--source')&&args.includes('--out'));
  const report=await captureTrainingContract({source:value('--source'),out:value('--out')});
  console.log(JSON.stringify({complete:report.complete,cases:report.cases.map(({id,status,actions,error})=>({id,status,actions,error})),actualWrites:report.actualWrites,modelCalls:report.modelCalls}));
  if(!report.complete)process.exitCode=1;
}

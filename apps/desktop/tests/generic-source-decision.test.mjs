import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {captureGenericActionPage} from '../src/generic-action-observer.mjs';
import {createGenericCoverage} from '../src/generic-action-coverage.mjs';
import * as source from '../src/generic-source-group.mjs';
import {genericPlanDigest} from '../src/generic-action-policy.mjs';

test('같은 관찰의 보류 항목과 이미 영수증으로 배정한 카드를 새 원본 배정에서 분리한다',{timeout:15000},async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
 const page=await browser.newPage(),coverage=createGenericCoverage();let snapshot;
 try{
  await page.route('https://example.com/**',route=>route.fulfill({contentType:'text/html;charset=utf-8',body:
   '<main><form><section id="education"><fieldset><legend>Education</legend><label>School<input value="Synthetic school"></label><label>Start<input value="2020"></label><label>Optional<input></label></fieldset><fieldset><legend>Education</legend><label>School<input></label><label>Start<input></label><label>Optional<input></label></fieldset><button type="button" aria-controls="education">Add education</button></section></form></main>'}));
  await page.goto('https://example.com/form');
  snapshot=await captureGenericActionPage(page,{allowedOrigin:'https://example.com',ownerId:'cpu',jobId:'cpu',siteSessionId:'cpu',assertCurrent:async()=>{}});
  await coverage.observe(snapshot,1);
  const schools=[...snapshot.targets.values()].filter(t=>t.meta.name==='School'),scope=coverage.scope(snapshot,schools[0].element.ref);
  const elements=snapshot.observation.elements.filter(e=>e.name!=='Optional');
  const receipt={verified:true,sourceScopeKey:scope,materialRef:'profile:demo:school',sourceSha256:'a'.repeat(64),operationId:'first'};
  const bindings={[scope]:{sourceRecordRef:'profile:demo',sourceScopeKey:scope,receipt}};
  const failed={...receipt,verified:false,status:'needs_review',errorCode:'PC_EXACT_FILL_MISMATCH'};
  const raw=JSON.stringify(failed);bindings[scope].receipt=failed;
  const before=await source.captureGenericSourceGroup(snapshot,coverage,schools[1],{elements,bindings,acknowledged:['first']});
  assert.equal(before.otherOccupiedGroups.length,1);
  source.recordGenericSourceBinding({sourceBindings:bindings},receipt,{kind:'profile',sourceRecordRef:'profile:demo'});
  assert.equal(JSON.stringify(failed),raw);
  assert.throws(()=>source.recordGenericSourceBinding({sourceBindings:bindings},receipt,{kind:'profile',sourceRecordRef:'profile:other'}),/SOURCE_RECORD_CHANGED/);
  const group=await source.captureGenericSourceGroup(snapshot,coverage,schools[1],{elements,bindings,acknowledged:['first']});
  assert.deepEqual(group.otherOccupiedGroups,[]);
  assert.equal(group.fieldRefs.length,2);assert.ok(group.fieldRefs.every(ref=>elements.some(e=>e.ref===ref)));
  // 중앙 접수 전의 기존 행은 생략하지 않고 동일 관찰로 대조한다.
  const unknown=await source.captureGenericSourceGroup(snapshot,coverage,schools[1],{elements,bindings,acknowledged:[]});
  assert.equal(unknown.otherOccupiedGroups.length,1);
  assert.ok(unknown.otherOccupiedGroups[0].fieldRefs.every(ref=>elements.some(e=>e.ref===ref)));
  const allocation={sourceRecordRef:'profile:demo',eligibleSourceRecordRefs:['profile:demo']};
  const journal={sourceBindings:bindings,sourceAllocations:{[scope]:allocation},acknowledgedOperations:['first']};
  const blocked=await source.genericExhaustedAddControls(snapshot,coverage,journal);
  assert.equal(blocked.length,1);assert.equal(snapshot.targets.get(blocked[0]).meta.name,'Add education');
  allocation.eligibleSourceRecordRefs.push('profile:second');
  assert.deepEqual(await source.genericExhaustedAddControls(snapshot,coverage,journal),[]);
  journal.acknowledgedOperations=[];
  allocation.eligibleSourceRecordRefs.pop();
  assert.deepEqual(await source.genericExhaustedAddControls(snapshot,coverage,journal),[]);
  journal.acknowledgedOperations=['first'];bindings[scope].receipt=failed;
  const effect={receipt:failed,sourceSha256:receipt.sourceSha256,verification:'same_live_selected_value',writeAttempted:false};
  journal.effectRechecks=[effect];journal.acceptedEffectRechecks=[];
  assert.deepEqual(await source.genericExhaustedAddControls(snapshot,coverage,journal),[]);
  journal.acceptedEffectRechecks=[genericPlanDigest(effect)];
  assert.equal((await source.genericExhaustedAddControls(snapshot,coverage,journal)).length,1);
  const recovered=await source.captureGenericSourceGroup(snapshot,coverage,schools[1],{elements,bindings,acknowledged:['first'],effects:[effect],accepted:journal.acceptedEffectRechecks});
  assert.deepEqual(recovered.otherOccupiedGroups,[]);assert.equal(JSON.stringify(failed),raw);
  effect.sourceSha256='b'.repeat(64);
  assert.deepEqual(await source.genericExhaustedAddControls(snapshot,coverage,journal),[]);
 }finally{await snapshot?.close();await browser.close();}
});

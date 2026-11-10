import test from 'node:test';
import assert from 'node:assert/strict';
import {genericPlanDigest,genericDigest} from '../src/generic-action-policy.mjs';
import {recordMrsSelectionRecheck,resolvedMrsSelectionRecheck,currentMrsCompletionExpectations,appliedMrsReadbackExpectations} from '../src/generic-mrs-selection-recheck.mjs';
import {inspectGenericCompletion} from '../src/generic-action-completion.mjs';

function fixture(){
 const receipt={operationId:'failed',status:'needs_review',action:'fill',materialRef:'profile:demo:school',sourceScopeKey:'scope',sourceSha256:'source',errorCode:'PC_INPUT_SEARCH_REQUIRES_REVIEW'},
  binding={name:'college.0.school',complex:{mode:'school'}},field={fieldKey:'school',required:false,status:'ambiguous'},
  expected={operationId:'failed',materialRef:receipt.materialRef,sourceSha256:receipt.sourceSha256,notApplied:true,stateSha256:'empty',protocol:{binding}},
  proof={receipt,stateSha256:'empty',verification:'same_live_rejected_option'},
  result={proof,expected,binding,field,material:{sha256:'source',sourceRecordRef:'profile:demo'},rejected:true},
  row={receipts:[receipt],journal:{protocol:{fields:{}},optionalNoMaterial:[{fieldKey:'school'}]}};
 return {row,result,receipt,binding,field,expected,proof};
}

test('저장 재조회는 승인된 미적용 실패만 제외하고 성공 사진과 미확인 실패는 남긴다',()=>{
 const {row,result,receipt,proof,binding}=fixture();
 proof.fieldBindingSha256=genericPlanDigest(binding);proof.sourceSha256=receipt.sourceSha256;
 recordMrsSelectionRecheck(row,result);const before=JSON.stringify(row.journal);
 assert.equal(appliedMrsReadbackExpectations(row.journal,row.receipts).length,1);
 row.journal.acceptedEffectRechecks=[genericPlanDigest(proof)];
 assert.equal(appliedMrsReadbackExpectations(row.journal,row.receipts).length,0);
 assert.equal(row.journal.readbackExpectations.length,1);assert.equal(receipt.status,'needs_review');
 proof.verification='same_live_file_bytes';row.journal.acceptedEffectRechecks=[genericPlanDigest(proof)];
 assert.equal(appliedMrsReadbackExpectations(row.journal,row.receipts).length,1);
});

test('같은 실패 후 재인증한 미선택 검색만 재개 대상이며 원래 실패는 보존한다',()=>{
 const {row,result,receipt,field}=fixture(),original=structuredClone(receipt);
 recordMrsSelectionRecheck(row,result);assert.equal(field.status,'ambiguous');
 row.journal.authRecoveries=[{samePrincipal:true,formWrites:0,failedOperationId:'other'}];
 recordMrsSelectionRecheck(row,result);assert.equal(field.status,'ambiguous');
 row.journal.authRecoveries=[{samePrincipal:true,formWrites:0,failedOperationId:receipt.operationId}];
 recordMrsSelectionRecheck(row,result);assert.equal(field.status,'unprocessed');assert.equal(row.journal.optionalNoMaterial.length,0);
 assert.equal(row.journal.rejectedSearchRetries.length,1);assert.deepEqual(receipt,original);assert.equal(row.journal.readbackExpectations[0].notApplied,true);
 assert.deepEqual(row.journal.sourceBindings.scope.receipt,original);assert.equal(row.journal.sourceBindings.scope.sourceRecordRef,'profile:demo');
});

test('새 입력 ACK와 같은 자료·필드 기대값이 있을 때만 이미 접수한 미적용 근거를 역사로 유지한다',()=>{
 const {row,result,receipt,binding,proof}=fixture();recordMrsSelectionRecheck(row,result);
 const next={...receipt,operationId:'new',status:'input_verified',verified:true};delete next.errorCode;
 row.receipts.push(next);row.journal.protocol.fields[binding.name]={binding,operationId:next.operationId};
 row.journal.readbackExpectations.push({...result.expected,operationId:next.operationId,notApplied:false});
 row.journal.acceptedEffectRechecks=[genericPlanDigest(proof)];row.journal.acknowledgedOperations=[next.operationId];
 assert.deepEqual(resolvedMrsSelectionRecheck(row,receipt),proof);
 next.sourceSha256='different';assert.equal(resolvedMrsSelectionRecheck(row,receipt),null);next.sourceSha256=receipt.sourceSha256;
 row.journal.acknowledgedOperations=[];assert.equal(resolvedMrsSelectionRecheck(row,receipt),null);
 row.journal.acknowledgedOperations=[next.operationId];next.verified=false;assert.equal(resolvedMrsSelectionRecheck(row,receipt),null);
});

test('저장 전 대조는 미적용 당시 빈칸과 새 성공 값을 혼동하지 않고 이후 값 변경은 거절한다',async()=>{
 const {row,result,receipt,binding,proof}=fixture();
 const surface={tag:'input',type:'text',role:'textbox',name:'학교',context:'대학원'};
 Object.assign(result.expected,{pageUrl:'https://example.test/form',surface,stateSha256:genericDigest('')});
 recordMrsSelectionRecheck(row,result);
 const next={...receipt,operationId:'new',status:'input_verified',verified:true};delete next.errorCode;
 row.receipts.push(next);row.journal.protocol.fields[binding.name]={binding,operationId:next.operationId};
 row.journal.readbackExpectations.push({...result.expected,operationId:next.operationId,notApplied:false,stateSha256:genericDigest('승인 학교')});
 row.journal.acceptedEffectRechecks=[genericPlanDigest(proof)];row.journal.acknowledgedOperations=[next.operationId];
 const snapshot={pageUrl:result.expected.pageUrl,targets:new Map([['field',{element:{ref:'field'},meta:{...surface,state:'승인 학교',required:false}}]])};
 const before=JSON.stringify(row.journal.readbackExpectations);
 assert.equal((await inspectGenericCompletion({snapshot,expectations:row.journal.readbackExpectations})).blocked,true);
 const current=()=>currentMrsCompletionExpectations(row.journal,row.receipts);
 assert.equal((await inspectGenericCompletion({snapshot,expectations:current()})).blocked,false);
 assert.equal(JSON.stringify(row.journal.readbackExpectations),before);
 snapshot.targets.get('field').meta.state='다른 학교';
 assert.equal((await inspectGenericCompletion({snapshot,expectations:current()})).blocked,true);
 row.journal.acknowledgedOperations=[];assert.equal(current().length,2);
});

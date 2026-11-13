import test from 'node:test';
import assert from 'node:assert/strict';
import {genericProgressHistory} from '../src/generic-action-progress.mjs';

test('복구한 현재 화면과 저장 본문에만 준비한 값은 모델 진행 안내에서 구별한다',()=>{
  const args={coverage:{state:{fields:[]},currentFields:()=>[],scope:()=>null,summary:()=>({
    observedFields:0,confirmedFields:0,unprocessedFields:0,ambiguousFields:0,unavailableFields:0,existingUnverifiedFields:0,overflow:false})},
    snapshot:{observation:{elements:[]},targets:new Map()}};
  for(const currentDomVerified of [false,true]){
    const progress=JSON.parse(genericProgressHistory({...args,protocolRecovery:{restoredFields:27,restoredFiles:1,currentDomVerified}}));
    assert.equal(progress.protocol_recovery.current_dom_verified,currentDomVerified);
    assert.equal(progress.protocol_recovery.file_transfers,0);
    assert.equal(progress.whole_form_complete,false);
    assert.match(progress.instruction,currentDomVerified?/verified in this DOM/:/not current DOM/);
    if(currentDomVerified)assert.match(progress.instruction,/does not authorize next-step saving/);
  }
});

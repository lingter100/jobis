import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import {genericFilePurposeEvidence,languageEvidenceStatus} from '../src/generic-file-purpose.mjs';

test('OTHER 원본을 보존하고 명확한 언어 시험 증빙만 하위 용도로 해석한다',async()=>{
  const cases=JSON.parse(await readFile(new URL('../../../services/ai/tests/fixtures/web_action_file_purpose_cases.json',import.meta.url),'utf8'));
  for(const item of cases){
    const material={purpose:item.purpose,title:item.title,file:{name:item.filename??'not-used.pdf'}};
    const original=JSON.stringify(material),proof=genericFilePurposeEvidence(material);
    assert.equal(languageEvidenceStatus(item.field),item.status);
    assert.equal(proof.originalPurpose,item.purpose);
    assert.equal(proof.derivedPurpose,item.derived);
    assert.equal(proof.basis,item.derived==='LANGUAGE_TEST'?'explicit_title':'registered_category');
    assert.equal(JSON.stringify(material),original);
  }
});

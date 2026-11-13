import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mrsComplexCatalog,mrsMajorFields,mrsComplexStored,applyMrsComplex,readMrsComplex,verifyMrsComplex} from '../src/mrs-complex-fields.mjs';
import {buildMrsDraftPlan,mrsDraftManifest} from '../src/mrs-draft-state.mjs';
import {mrsHash,mrsTarget} from '../src/mrs-transfer.mjs';
const active={activeStatus:'ACTIVE'},config={item:{childrenItemList:[{...active,itemSn:141,sn:71,title:'대학교',childrenItemList:[
 {...active,itemSn:110103,title:'평점',questionType:'NUMBER',numberQuestion:{placeholder:''}},
 {...active,itemSn:1047,title:'전공명',questionType:'SEARCH',searchQuestion:{placeholder:'전공 검색'}},
 {...active,itemSn:120000,title:'전공 평점',questionType:'NUMBER',numberQuestion:{placeholder:''}},
]}]}};
test('전공 검색·학점은 학교 행과 전공 행 인덱스를 구분하고 기존 학력을 보존한다',()=>{
 const group=mrsComplexCatalog(config)[0],specs=[group.fields[0],...mrsMajorFields(group,0)];
 const before={config,principal:{stepResumeItemAnswerDto:{basicInfoGroupAnswers:{name:'목업'}}},answer:{recruitNoticeSn:12,stepResumeItemAnswerDto:{collegeGroupAnswers:[{academyActivitySn:91,academy:{code:'keep'},collegeGrade:{score:null},collegeMajorList:[]}],additionalAttachFileGroupAnswer:{uid:'keep'}}}};
 const payload=structuredClone(before.answer);Object.assign(payload.stepResumeItemAnswerDto.collegeGroupAnswers[0],{collegeGrade:{score:3.8},collegeMajorList:[{majorCodeName:{code:'123',name:'컴퓨터공학'},majorGrade:{score:3.9}}]});
 const values=['3.8','컴퓨터공학','3.9'],targets=new Map(),receipts=[];
 for(const [i,spec]of specs.entries()){const ref='f'+i;targets.set(ref,{field:{kind:'TEXT',label:spec.title,maxLength:null},mrsComplex:spec,meta:{platformBinding:{platform:'mrs2',name:'collegeGroupAnswers.0.'+spec.path,minLength:null}},state:{value:values[i]}});receipts.push({fieldRef:ref,sha256:mrsHash(values[i]),inputVerified:true,persisted:false,submissionAuthorized:false});}
 const args={target:mrsTarget('https://wins21.recruiter.co.kr/v1/applicant/resume-form/12?step=2'),before,snapshot:{targets},receipts};
 const build=()=>buildMrsDraftPlan({...args,body:Buffer.from(JSON.stringify(payload))}),plan=build();
 assert.deepEqual(mrsDraftManifest({...before,answer:payload},args.target,plan.private.fields),plan.after);
 payload.stepResumeItemAnswerDto.collegeGroupAnswers[0].academyActivitySn=92;assert.throws(build,/UNAPPROVED/);
 payload.stepResumeItemAnswerDto.collegeGroupAnswers[0].academyActivitySn=91;
 payload.stepResumeItemAnswerDto.collegeGroupAnswers[0].collegeMajorList.push({majorCodeName:{code:'999',name:'다른전공'}});assert.throws(build,/UNAPPROVED/);
 assert.throws(()=>mrsMajorFields(group,20));assert.throws(()=>mrsComplexStored(-1,{mode:'number'}));
 assert.notEqual(mrsComplexStored(3.8,{mode:'number'}),'3.80');
});
test('같은 학력 안의 전공별 학점은 다른 행을 건드리지 않고 정확히 입력한다',async()=>{
 const browser=await chromium.launch({headless:true});
 try{const page=await browser.newPage();await page.setContent(`<section id="row"><div><span aria-hidden="true">전공</span><div><p>전공</p></div><div>${[0,1].map(i=>`<div><div id="major${i}"><input name="collegeGroupAnswers.0.collegeMajorList.${i}.majorGrade.score" value="${i?'3.4':''}"></div><button type="button"><svg></svg></button></div>`).join('')}<button type="button">추가하기</button></div></div></section>`);
 const spec=mrsMajorFields(mrsComplexCatalog(config)[0],0).find(f=>f.mode==='number'),target={row:await page.$('#row'),handle:await page.$('#major0'),mrsComplex:spec};
    await applyMrsComplex(page,target,'3.8',async()=>{});assert.equal((await readMrsComplex(target)).value,'3.8');assert.equal(await page.locator('#major1 input').inputValue(),'3.4');
    // 현재 MRS는 전공 목록 바깥에 표시용 div 두 겹을 더 둔다. 칸/행은 그대로 유지된다.
    await page.locator('#major0').evaluate(e=>{const content=e.parentElement.parentElement,outer=document.createElement('div'),inner=document.createElement('div');
      inner.append(...content.childNodes);outer.append(inner);content.append(outer);});
    await verifyMrsComplex(target);assert.equal((await readMrsComplex(target)).value,'3.8');
    await page.locator('#major0').evaluate(e=>e.id='moved');await page.locator('#moved').evaluate(e=>{const outer=e.parentElement;outer.parentElement.appendChild(outer);});
 await assert.rejects(()=>verifyMrsComplex(target),/FIELD_CHANGED/);
 }finally{await browser.close();}
});

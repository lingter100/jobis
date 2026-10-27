import test from "node:test";
import assert from "node:assert/strict";
import { questionAdapter, runQuestionTask, type QuestionAdapter } from "../src/question-adapters.ts";
test("사이트별 고정 등록만 실행하며 미지원 사이트·LG 위장 URL을 거부",()=>{
  assert.equal(questionAdapter("lg-careers.v1","https://careers.lg.com/apply/detail?id=123").id,"lg-careers.v1");
  assert.throws(()=>questionAdapter("arbitrary-code","https://careers.lg.com/"));
  assert.throws(()=>questionAdapter("lg-careers.v1","https://careers.lg.com.attacker.test/apply/detail?id=123"));
});
test("다른 수집기는 계약으로 등록하고 취소된 작업은 사이트를 호출하지 않음",async()=>{
  let calls=0;const adapter:QuestionAdapter={id:"synthetic.v1",startUrl:"https://synthetic.example",loginUrl:"https://synthetic.example/login",
    target:url=>{if(url!=="https://synthetic.example/form")throw new Error("TARGET");return "form";},authentication:async()=>"authenticated",
    collect:async()=>{calls++;return {synthetic:true};},needsLogin:()=>false};
  const selected=questionAdapter("synthetic.v1","https://synthetic.example/form",[adapter]);
  const controller=new AbortController();controller.abort();
  await assert.rejects(runQuestionTask({} as any,selected,{requestId:"synthetic",applicationUrl:"https://synthetic.example/form",includeAuthenticated:false},async()=>{},controller.signal));assert.equal(calls,0);
  assert.deepEqual(await runQuestionTask({} as any,selected,{requestId:"synthetic",applicationUrl:"https://synthetic.example/form",includeAuthenticated:false},async()=>{},new AbortController().signal),{synthetic:true});
});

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
test("로그인만 별도 창에서 확인하고 문항 읽기는 백그라운드 페이지로 복귀",async()=>{
  const hidden={} as any,resumed={} as any;let navigation=0,foreground=0,reads=0;
  const login={goto:async()=>{navigation++;},bringToFront:async()=>{foreground++;},isClosed:()=>false} as any;
  const adapter:QuestionAdapter={id:"synthetic.v1",startUrl:"https://synthetic.example",loginUrl:"https://synthetic.example/login",target:()=>"form",
    authentication:async page=>{assert.equal(page,login);return "authenticated";},
    collect:async page=>{assert.equal(page,reads++===0?hidden:resumed);return {needsAuth:reads===1};},
    needsLogin:value=>(value as any).needsAuth};
  const states:string[]=[];
  const result=await runQuestionTask(hidden,adapter,{requestId:"synthetic",applicationUrl:"https://synthetic.example/form",includeAuthenticated:true},async state=>{states.push(state);},new AbortController().signal,
    async()=>({page:login,resume:async()=>resumed}));
  assert.deepEqual(result,{needsAuth:false});assert.deepEqual(states,["waiting_auth","running"]);assert.equal(navigation,1);assert.equal(foreground,1);assert.equal(reads,2);
});

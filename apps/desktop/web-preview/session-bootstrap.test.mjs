import assert from "node:assert/strict";
import test from "node:test";
import {createSessionBootstrap} from "./session-bootstrap.mjs";

test("최초 화면·실행기 동시 요청이 같은 인증 준비 완료를 기다림", async () => {
  let calls = 0, release, written = false;
  const session = {
    fetch: async (_url, options) => {
      calls++; assert.equal(options.bypassCustomProtocolHandlers, true);
      assert.equal(options.credentials, "include"); assert.equal(options.redirect, "error");
      await new Promise(resolve => {release = resolve;}); written = true;
      return {ok:true,json:async()=>({headerName:"X-XSRF-TOKEN",token:"fixture-only"})};
    }, cookies:{get:async()=>written?[{value:"fixture-only"}]:[]},
  };
  const ensure = createSessionBootstrap(session, "https://fixture.invalid");
  const a = ensure(), b = ensure(); assert.equal(a,b); assert.equal(calls,1);
  release(); assert.equal(await a,undefined); await b; await ensure(); assert.equal(calls,1);
});

test("통신 실패·잘못된 응답·쿠키 미적용은 실패하며 다음 요청에서 다시 준비", async () => {
  for (const fault of ["network", "status", "body", "cookie"]) {
    let first=true, calls=0;
    const session={fetch:async()=>{
      calls++;
      if(first&&fault==="network")throw Error("offline");
      return {ok:!first||fault!=="status",json:async()=>({headerName:"X-XSRF-TOKEN",token:first&&fault==="body"?null:"fixture-only"})};
    },cookies:{get:async()=>first&&fault==="cookie"?[]:[{value:"fixture-only"}]}};
    const ensure=createSessionBootstrap(session,"https://fixture.invalid");
    await assert.rejects(ensure()); first=false; await ensure(); assert.equal(calls,2);
  }
});

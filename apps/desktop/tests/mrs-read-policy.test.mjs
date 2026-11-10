import test from "node:test";
import assert from "node:assert/strict";
import { mrsReadRequest,matchesMrsSearchLookup } from "../src/mrs-read-policy.mjs";
const origin="https://wins21.recruiter.co.kr";
function request(path="college", body={collegeName:"시험 학교"}, changes={}) {
  const frame={url:()=>origin+"/v1/applicant/resume-form/12?step=2",page:()=>({mainFrame:()=>frame})};
  return {url:()=>"https://api-mrs-apl.recruiter.co.kr/applicant/v1/search-filter/"+path,
    method:()=>"POST",isNavigationRequest:()=>false,redirectedFrom:()=>null,postData:()=>JSON.stringify(body),frame:()=>frame,...changes};
}
test("확인한 학교·전공·회사 사전 검색의 단일 문자열만 허용",()=>{
  for(const [path,key] of [["college","collegeName"],["graduate-school","collegeName"],["high-school","highschoolName"],["college-major","majorName"],["company","companyName"]])
    assert.equal(mrsReadRequest(request(path,{[key]:"시험"}),origin),true);
});
test("저장·추가 데이터·리다이렉트·다른 출처·하위 프레임은 거절",()=>{
  for(const r of [request("register"),request("college",{collegeName:"학교",resume:{}}),request("college",{collegeName:""}),
    request("college",{collegeName:"x".repeat(101)}),request("college",{collegeName:"x\ny"}),request("college",[],{postData:()=>"{}"}),
    request("college",{}, {redirectedFrom:()=>({})}),request("college",{}, {isNavigationRequest:()=>true}),
    request("college",{}, {url:()=>"https://other.test/applicant/v1/search-filter/college"}),
    request("college",{}, {frame:()=>({page:()=>({mainFrame:()=>({})})})})]) assert.equal(mrsReadRequest(r,origin),false);
  assert.equal(mrsReadRequest(request(),"https://other.test"),false);
});

test('현재 페이지의 승인 검색어와 같은 단일 조회만 허용',()=>{
 const source={origin,pageUrl:origin+'/v1/applicant/resume-form/12?step=2',text:'시험 학교'};
 assert.equal(matchesMrsSearchLookup(request(),source),true);
 assert.equal(matchesMrsSearchLookup(request(),null),false);
 assert.equal(matchesMrsSearchLookup(request(),{...source,text:'다른 학교'}),false);
 assert.equal(matchesMrsSearchLookup(request(),{...source,pageUrl:origin+'/v1/applicant/resume-form/13?step=2'}),false);
 assert.equal(matchesMrsSearchLookup(request('register'),source),false);
 assert.equal(matchesMrsSearchLookup(request('college',{collegeName:'시험 학교',save:true}),source),false);
});

test('3단계 자격·어학 검색만 원본 검색어와 일치할 때 조회하고 다른 단계는 거절한다',()=>{
 const frame={url:()=>origin+'/v1/applicant/resume-form/12?step=3',page:()=>({mainFrame:()=>frame})};
 for(const [path,key] of [['license','licenseName'],['foreign-exam','foreignExamName']]){
  const r=request(path,{[key]:'합성 시험'},{frame:()=>frame});
  assert.equal(matchesMrsSearchLookup(r,{origin,pageUrl:frame.url(),text:'합성 시험'}),true);
  assert.equal(matchesMrsSearchLookup(r,{origin,pageUrl:frame.url(),text:'다른 시험'}),false);
  assert.equal(mrsReadRequest(request(path,{[key]:'합성 시험'}),origin),false);
  assert.equal(mrsReadRequest(request(path,{[key]:'합성 시험',save:true},{frame:()=>frame}),origin),false);
 }
 assert.equal(mrsReadRequest(request('company',{companyName:'시험'},{frame:()=>frame}),origin),false);
});

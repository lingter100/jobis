import test from 'node:test';
import assert from 'node:assert/strict';
import {inputCaptchaRequestAllowed} from '../src/input-captcha-policy.mjs';
const origin='https://careers.example.test';
function request(options={}){
 const top={url:()=>options.top??origin+'/signin',parentFrame:()=>null};
 const frame=options.main?top:{url:()=>options.frameUrl??'https://www.google.com/recaptcha/api2/anchor',parentFrame:()=>top};
 return{url:()=>options.url??'https://www.google.com/recaptcha/api2/anchor',method:()=>options.method??'GET',
  frame:()=>frame,isNavigationRequest:()=>options.navigation??true,resourceType:()=>options.type??'document',
  redirectedFrom:()=>options.redirect??null,postDataBuffer:()=>Buffer.alloc(options.bytes??0)};
}
test('로그인 창의 실제 reCAPTCHA 하위 프레임과 확인 요청만 허용',()=>{
 assert.equal(inputCaptchaRequestAllowed(request(),origin),true);
 assert.equal(inputCaptchaRequestAllowed(request({method:'POST',navigation:false,type:'xhr',url:'https://www.google.com/recaptcha/api2/reload',bytes:100}),origin),true);
 assert.equal(inputCaptchaRequestAllowed(request({main:true,navigation:false,type:'script',url:'https://www.google.com/recaptcha/api.js'}),origin),true);
});
test('상위 이동·다른 사이트·다른 API·리디렉션·과대 본문·자동 입력 화면은 거절',()=>{
 for(const options of [{main:true},{top:origin+'/application/form'},{top:'https://other.example/signin'},
  {url:'https://accounts.google.com/login'},{url:'https://www.google.com/other'},{url:'http://www.google.com/recaptcha/api2/anchor'},
  {url:'https://user@www.google.com/recaptcha/api2/anchor'},{url:'https://www.google.com:8443/recaptcha/api2/anchor'},
  {redirect:{}},{method:'PUT'},{method:'POST',navigation:false,type:'xhr',bytes:262145},
  {frameUrl:'https://unrelated.example/',navigation:false,type:'xhr'}])
  assert.equal(inputCaptchaRequestAllowed(request(options),origin),false,JSON.stringify(options));
});

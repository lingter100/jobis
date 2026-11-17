import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { hostname } from "node:os";
import { questionAdapter, runQuestionTask } from "../../../services/runner/src/question-adapters.ts";
import { AgentClient } from "./agent-client.mjs";
import { clearRevokedConnection } from "./connection-revocation.mjs";
import { ProtectedStore } from "./protected-store.mjs";
import { InputJobClient } from "./input-job-client.mjs";
import { ApprovedInputClient } from "./approved-input-client.mjs";
import { runInputJob } from "./input-job-runner.mjs";
import { openInputPage, openInputLogin, openInputReadback, openInteractiveInputReadback } from "./input-page-browser.ts";
import {restorePausedMrsAuthentication} from './mrs-paused-authentication.mjs';
import { InputSiteSessions,captureInputState,inputSessionPolicy,inputReadbackState } from "./input-site-session.mjs";
import { openAuthenticatedInput } from "./input-authentication.mjs";
import { captureInputPage } from "./approved-input-page.mjs";
import { DraftJobClient } from "./draft-job-client.mjs";
import { runDraftCycle } from "./draft-job-runner.mjs";
import { runLiveDraftJob } from "./live-draft-job.mjs";
import { recoverLiveDraftReceipts } from "./live-draft-recovery.mjs";
import { DraftRecheckClient } from "./draft-recheck-client.mjs";
import { runDraftRecheckCycle } from "./draft-recheck-runner.mjs";
import { verifyPreviousStep } from "./verified-step-continuation.mjs";
import {resumeFairyDraftPreparation} from './fairy-draft-recovery.mjs';
import {readInputInterruption} from './input-interruption.mjs';
import {resumeFairyInterruptedDraft} from './fairy-interrupted-draft.mjs';
import { runGenericActionJob, genericActionTransport } from './generic-action-runner.mjs';
import { createGenericPausedSessions } from './generic-paused-session.mjs';
import { captureGenericActionPage } from './generic-action-observer.mjs';
import { publicUrl } from '../../../services/runner/src/security.ts';
import { GenericRecheckClient } from './generic-recheck-client.mjs';
import { runGenericRecheckCycle } from './generic-recheck-runner.mjs';
import { openGenericQuestionPage } from './generic-question-browser.mjs';
import { runGenericQuestionTask } from './generic-question-runner.mjs';
import { startEgressProxy } from '../../../services/runner/src/proxy.ts';
import { createAutomationPreview } from './automation-preview.mjs';
import { createAutomationInteraction } from './automation-interaction.mjs';

export const WEB_ORIGIN="https://k15b103.p.ssafy.io:28443";
/** 연결할 때 등록하는 PC 이름. 컴퓨터 이름에서 제어 문자를 빼고 64자로 자른다. 읽지 못하면 예전 이름을 쓴다. */
export function pcDeviceLabel(name:string=hostname()){
  const value=[...String(name??"")].filter(ch=>ch.charCodeAt(0)>=32&&ch.charCodeAt(0)!==127).join("").trim().slice(0,64);
  return value||"Windows PC";
}
type Device={deviceId:string;credential:string;connectionCode:string;expiresAt:string;ownerId?:string};
type Job={jobId:string;applicationId:string;requestId:string;applicationUrl:string;adapterId:string;includeAuthenticated:boolean;
  generation:number;leaseToken:string;expiresAt:string;ownerId:string};
export class PcAgent {
  private device:Device|null=null;
  private browser:Browser|null=null;
  private loginBrowser:Browser|null=null;
  private loginContext:{id:string;context:BrowserContext}|null=null;
  private contexts=new Map<string,BrowserContext>();
  private timer:ReturnType<typeof setTimeout>|null=null;
  private stopped=false;private cycling=false;private controller:AbortController|null=null;
  private cycleIdle:Promise<void>|null=null;
  private resumePending=false;
  private statusValue={state:"starting",message:"PC 연결을 준비하고 있어요.",connectionCode:"",ownerId:"",lastJob:""};
  private client=new AgentClient(WEB_ORIGIN);
  private inputJobs=new InputJobClient(this.client);
  private drafts=new DraftJobClient(this.client);
  private rechecks=new DraftRecheckClient(this.client);
  private genericRechecks=new GenericRecheckClient(this.client);
  private pausedGeneric:ReturnType<typeof createGenericPausedSessions>;
  private preview:ReturnType<typeof createAutomationPreview>;
  private interaction:ReturnType<typeof createAutomationInteraction>;
  private legacyInteraction=false;
  // 자료가 불확실해 건너뛴 칸(사이트 칸 이름·선택지만)과 사용자가 앱 입력창에서 준 값. 원문 자료는 담지 않는다(2026-11-13 사용자 결정).
  private needsInputValue:{jobId:string;items:any[];recalled?:{labels:string[];at:number};skipped?:{labels:string[];at:number}}|null=null;
  private userInputs=new Map<string,{fieldKey:string;text:string}[]>();
  // 실행기가 가져가 넣어 본 횟수(작업·칸별). 말풍선이 '넣는 중'과 '넣지 못함'을 시간 대신 이 값으로 가른다.
  private triedInputs=new Map<string,Record<string,number>>();
  constructor(private store:ProtectedStore,private changed:()=>void,private executablePath:string,
    private activeOwner?:()=>Promise<string|null>){this.pausedGeneric=createGenericPausedSessions({store});
      this.preview=createAutomationPreview({getOwner:async()=>this.activeOwner?this.activeOwner():this.device?.ownerId??null,onChange:changed});
      this.interaction=createAutomationInteraction({getOwner:async()=>this.activeOwner?this.activeOwner():this.device?.ownerId??null,onChange:changed,pollMs:1000});}
  private async checkAppOwner(){
    if(!this.activeOwner)return;
    let owner:string|null;
    try{owner=await this.activeOwner();}catch{throw new Error("PC_APP_SESSION_UNAVAILABLE");}
    if(!owner)throw new Error("PC_APP_SIGNIN_REQUIRED");
    if(this.device?.ownerId&&owner!==this.device.ownerId)throw new Error("PC_APP_ACCOUNT_CHANGED");
  }
  // 기기 번호는 화면이 PC 목록에서 "이 PC"를 가려 기본으로 고르는 데만 쓴다. 자격 증명은 내보내지 않는다.
  status(){return {...this.statusValue,deviceId:this.device?.deviceId??""};}
  currentDevice(ownerId:string){
    if(this.stopped||!this.device?.ownerId||this.device.ownerId!==ownerId||!(Date.now()<Date.parse(this.device.expiresAt)))return null;
    return {deviceId:this.device.deviceId,ownerId:this.device.ownerId};
  }
  needsInput(){const value=this.needsInputValue;return value?{jobId:value.jobId,items:value.items.map((item:any)=>({...item})),
    ...(value.recalled?{recalled:{labels:[...value.recalled.labels],at:value.recalled.at}}:{}),
    ...(value.skipped?{skipped:{labels:[...value.skipped.labels],at:value.skipped.at}}:{})}:null;}
  async provideInput(request:any){
    await this.checkAppOwner();
    const current=this.needsInputValue;
    if(!current||request?.jobId!==current.jobId||!Array.isArray(request.values)||!request.values.length||request.values.length>40)throw Error('PC_USER_INPUT_REJECTED');
    const allowed=new Map(current.items.map((item:any)=>[item.fieldKey,item]));
    const values=request.values.map((row:any)=>{
      const item:any=allowed.get(row?.fieldKey);
      if(!item||typeof row.text!=='string'||!row.text.trim()||row.text.length>2000)throw Error('PC_USER_INPUT_REJECTED');
      if(item.kind==='select'&&item.options.length&&!item.options.includes(row.text.trim()))throw Error('PC_USER_INPUT_REJECTED');
      return {fieldKey:item.fieldKey,text:row.text};
    });
    this.userInputs.set(current.jobId,[...(this.userInputs.get(current.jobId)??[]),...values]);
    this.changed();return this.needsInput();
  }
  async previewStatus(){return this.preview.status();}
  async previewCapture(request:any){return this.preview.capture(request);}
  async interactionStatus(){return this.legacyInteraction?{available:false,reasonCode:'PC_INTERACTION_UNSUPPORTED'}:this.interaction.status();}
  async takeControl(request:any){await this.checkAppOwner();return this.interaction.takeControl(request);}
  async returnControl(request:any){await this.checkAppOwner();return this.interaction.returnControl(request);}
  private publish(state:string,message:string){this.statusValue={...this.statusValue,state,message};this.changed();}
  async start(){
    try{this.device=await this.store.read("device");
      this.statusValue.ownerId=this.device?.ownerId||"";
      this.statusValue.connectionCode=this.device?.ownerId?"":this.device?.connectionCode||"";}
    catch{this.publish("storage_error","보호된 연결 정보를 열지 못했습니다. 이 PC에서 연결을 초기화해 주세요.");return;}
    this.schedule(0);
  }
  async connect(){
    if(this.device)throw new Error("PC_CONNECTION_EXISTS");
    // 5초마다 도는 상태 확인과 겹치면 실패시키지 않고 그 확인이 끝나기를 기다린다.
    if(this.cycling&&this.cycleIdle)await this.cycleIdle;
    if(this.device||this.cycling)throw new Error("PC_CONNECTION_EXISTS");
    // 연결된 PC가 모두 "Windows PC"로 보여 구분할 수 없었다. 컴퓨터 이름을 기본 이름으로 쓰고, 사용자는 화면에서 바꿀 수 있다.
    this.device=await this.client.begin(pcDeviceLabel());
    try{await this.store.write("device",this.device);}catch{this.device=null;throw new Error("PC_SESSION_STORAGE_FAILED");}
    this.statusValue.connectionCode=this.device!.connectionCode;
    this.publish("pairing","연결 코드를 만들었어요. 계정 승인을 기다리고 있어요.");this.schedule(0);
  }
  connectionUrl(){if(!this.device)throw new Error("PC_CONNECTION_MISSING");return WEB_ORIGIN+"/pc-connect/?code="+encodeURIComponent(this.device.connectionCode);}
  async readInterruptedInput(job:any){
    await this.checkAppOwner();
    return readInputInterruption({store:this.store,device:this.device,job});
  }
  async readGenericPause(job:any){
    await this.checkAppOwner();if(!this.device)throw Error('PC_DEVICE_INVALID');
    return this.pausedGeneric.status({device:this.device,job,assertOwner:()=>this.checkAppOwner()});
  }
  /** 사용자가 닫은 지원의 보관 창을 닫는다. 닫고 나면 다음 주기부터 새 작업을 받는다. */
  async closeGenericPause(job:any){
    await this.checkAppOwner();if(!this.device)throw Error('PC_DEVICE_INVALID');
    const result=await this.pausedGeneric.discard({device:this.device,job,assertOwner:()=>this.checkAppOwner()});
    if(result.closed){await this.interaction.close();this.preview.clear();
      this.statusValue.lastJob='닫은 지원의 지원서 화면을 닫았어요.';}
    return result;
  }
  async resumeGenericInput(job:any){
    if(this.stopped||!this.device||this.resumePending||
      this.cycling&&(!this.cycleIdle||!this.pausedGeneric.occupied))throw Error('PC_INPUT_SESSION_BUSY_OR_BLOCKED');
    this.resumePending=true;
    try{
    // 보존된 작업의 주기적 연결 확인만 기다린다. 실행 중 입력이나 다른 재개와 합류하지 않는다.
    if(this.cycleIdle){
      let timeout:ReturnType<typeof setTimeout>|undefined;
      try{await Promise.race([this.cycleIdle,new Promise<never>((_resolve,reject)=>{
        timeout=setTimeout(()=>reject(Error('PC_INPUT_SESSION_BUSY_OR_BLOCKED')),30000);
      })]);}finally{if(timeout)clearTimeout(timeout);}
    }
    if(this.stopped||this.cycling||!this.device)throw Error('PC_INPUT_SESSION_BUSY_OR_BLOCKED');
    const device=this.device,controller=new AbortController();let reservation:any;this.cycling=true;this.controller=controller;
    if(this.timer)clearTimeout(this.timer);
    try{
      reservation=await this.interaction.reserveResume(job.id,{ownerId:device.ownerId,assertCurrent:async()=>{
        await this.checkAppOwner();
        if(this.stopped||controller.signal.aborted||this.device?.deviceId!==device.deviceId||this.device?.ownerId!==device.ownerId||
          job.ownerId!==device.ownerId||job.deviceId!==device.deviceId||!['needs_review','observing'].includes(job.state)||
          !(Date.now()<Date.parse(job.expiresAt))||!(Date.now()<Date.parse(device.expiresAt)))throw Error('PC_INPUT_SESSION_EXPIRED');
      }});
      const prepared=await this.pausedGeneric.inspect({device,job,assertOwner:()=>this.checkAppOwner(),
        transport:genericActionTransport(this.client),signal:controller.signal,assertPublicUrl:publicUrl,
        openReadback:async({sourcePage,applicationUrl}:any)=>{
          await this.checkAppOwner();controller.signal.throwIfAborted();
          const baseline=await new InputSiteSessions(this.store).load(device,job.applicationUrl);
          const current=await captureInputState(sourcePage,inputSessionPolicy(applicationUrl));
          return openInputReadback(applicationUrl,this.executablePath,controller.signal,inputReadbackState(baseline,current,applicationUrl));
        },
        recoverAuthentication:(row:any)=>restorePausedMrsAuthentication({row,device,store:this.store,signal:controller.signal,
          check:async()=>{await this.checkAppOwner();controller.signal.throwIfAborted();
            if(this.device?.deviceId!==device.deviceId||Date.now()>=Date.parse(job.expiresAt))throw Error('PC_INPUT_SESSION_EXPIRED');},
          openLogin:(url:string,signal:AbortSignal,state:any)=>openInputLogin(url,this.executablePath,signal,state),
          notify:(state:string,message:string)=>this.publish(state,message)})});
      const response=await genericActionTransport(this.client).resume(device,prepared.job,prepared.proof,controller.signal);
      const retained=await this.pausedGeneric.take({device,job,assertOwner:()=>this.checkAppOwner(),response});
      await reservation?.close();
      this.statusValue.lastJob='기존 입력을 확인했어요. 같은 지원서에서 남은 항목을 이어서 처리합니다.';
      this.publish('observing',this.statusValue.lastJob);
      await this.executeGenericInput(retained.job,retained);
    }finally{await reservation?.release();this.controller=null;this.cycling=false;this.schedule(5000);}
    }finally{this.resumePending=false;}
  }
  async resumeDraftPreparation(job:any){
    if(this.stopped||this.cycling||!this.device)throw Error('PC_INPUT_SESSION_BUSY_OR_BLOCKED');
    const device=this.device,controller=new AbortController();let session:any;
    if(job?.ownerId!==device.ownerId||job.deviceId!==device.deviceId||job.state!=='input_verified'||Date.now()>=Date.parse(job.expiresAt))throw Error('PC_DRAFT_RECOVERY_INVALID');
    this.cycling=true;this.controller=controller;if(this.timer)clearTimeout(this.timer);
    try{
      await this.checkAppOwner();
      const record=await this.store.read('input-unsaved-'+job.id);
      if(record?.ownerId!==device.ownerId||record.deviceId!==device.deviceId||record.checkpoint?.target?.pageUrl!==job.applicationUrl)throw Error('PC_DRAFT_RECOVERY_INVALID');
      session=await openInputPage(job.applicationUrl,this.executablePath,controller.signal,await new InputSiteSessions(this.store).load(device,job.applicationUrl));
      await resumeFairyDraftPreparation({device,job,session,store:this.store,client:this.drafts,signal:controller.signal,
        assertOwner:async()=>{await this.checkAppOwner();if(this.device?.deviceId!==device.deviceId)throw Error('PC_SESSION_OWNER_CHANGED');},
        openSession:({applicationUrl,signal,storageState}:any)=>openInputReadback(applicationUrl,this.executablePath,signal,storageState),
        notify:(state:string,message:string)=>{this.statusValue.lastJob=message;this.publish(state,message);}});
    }finally{await session?.close();this.controller=null;this.cycling=false;this.schedule(5000);}
  }
  async recoverInterruptedDraft(job:any){
    if(this.stopped||this.cycling||!this.device)throw Error('PC_INPUT_SESSION_BUSY_OR_BLOCKED');
    const device=this.device,controller=new AbortController();let session:any;
    if(job?.ownerId!==device.ownerId||job.deviceId!==device.deviceId||job.state!=='needs_review'||!job.applicationUrl?.startsWith('https://kimm.fairy.im/application/application-forms/'))throw Error('PC_DRAFT_RECOVERY_INVALID');
    this.cycling=true;this.controller=controller;if(this.timer)clearTimeout(this.timer);
    try{
      await this.checkAppOwner();
      const deadline=Date.now()+600000;
      session=await openAuthenticatedInput({job,device,sessions:new InputSiteSessions(this.store),signal:controller.signal,
        capture:captureInputPage,
        check:async()=>{await this.checkAppOwner();controller.signal.throwIfAborted();
          if(this.device?.deviceId!==device.deviceId)throw Error('PC_SESSION_OWNER_CHANGED');
          if(Date.now()>=deadline)throw Error('PC_INPUT_SESSION_EXPIRED');},
        authChanged:async(required:boolean)=>this.publish(required?'login_required':'ready',required?'중단 복구를 위해 채용 사이트 로그인이 필요해요. 열린 로그인 창에서 로그인해 주세요.':'로그인을 확인했어요. 중단된 항목의 저장 준비를 이어갑니다.'),
        openPage:(url:string,signal:AbortSignal,state:any)=>openInputPage(url,this.executablePath,signal,state),
        openLogin:(url:string,signal:AbortSignal,state:any)=>openInputLogin(url,this.executablePath,signal,state)});
      await resumeFairyInterruptedDraft({device,job,session,store:this.store,client:this.drafts,signal:controller.signal,
        assertOwner:async()=>{await this.checkAppOwner();if(this.device?.deviceId!==device.deviceId)throw Error('PC_SESSION_OWNER_CHANGED');},
        openSession:({applicationUrl,signal,storageState}:any)=>openInputReadback(applicationUrl,this.executablePath,signal,storageState),
        notify:(state:string,message:string)=>{this.statusValue.lastJob=message;this.publish(state,message);}});
    }finally{await session?.close();this.controller=null;this.cycling=false;this.schedule(5000);}
  }
  private schedule(ms:number){if(this.timer)clearTimeout(this.timer);if(!this.stopped)this.timer=setTimeout(()=>void this.cycle(),ms);}
  private async cycle(){
    if(this.stopped||this.cycling||this.resumePending)return;this.cycling=true;
    let settled!:()=>void;this.cycleIdle=new Promise(resolve=>{settled=resolve;});
    try{
      await this.checkAppOwner();
      if(this.stopped)return;
      if(!this.device){this.publish("disconnected","자동 문항 확인·입력을 쓰려면 이 앱을 내 계정에 연결해 주세요.");return;}
      const current=await this.client.status(this.device);
      if(current.state==="pending"){
        // 웹의 코드 승인 화면은 없앴다(ADR-0162). 승인은 앱 안의 연결 버튼이 로그인 계정으로 보낸다.
        this.statusValue.connectionCode=this.device.connectionCode;this.publish("pairing","연결 승인이 아직 끝나지 않았어요. '이 앱을 내 계정에 연결'을 다시 눌러 주세요.");return;
      }
      if(current.state!=="active"||!/^\d+$/.test(current.ownerId))throw new Error("PC_DEVICE_INVALID");
      if(this.device.ownerId&&this.device.ownerId!==current.ownerId){await this.forget();return;}
      this.device={...this.device,ownerId:current.ownerId,expiresAt:current.expiresAt};
      await this.checkAppOwner();
      await this.store.write("device",this.device);this.statusValue.ownerId=current.ownerId;this.statusValue.connectionCode="";
      if(this.pausedGeneric.occupied){this.publish('paused_unsaved','미저장 지원서 화면을 보관하고 있어요. 이어가거나 앱을 종료할 때까지 다른 입력 작업은 시작하지 않습니다.');return;}
      this.publish("ready","연결됐어요. 공고에서 문항 확인이나 자동 입력을 누르면 이 PC가 자동으로 처리합니다.");
      if(await this.executeRecheck())return;
      if(await this.executeGenericRecheck())return;
      if(await this.executeDraft())return;
      // 입력 작업은 이 인스턴스에서 순차 실행한다. 기존 LG 문항 작업과 브라우저를 공유하지 않는다.
      const input=await this.inputJobs.claim(this.device).catch((error:any)=>{
        // 새 중앙 API가 아직 배포되지 않았어도 기존 문항 조회를 막지 않는다.
        if(error.status===404)return {job:null};throw error;
      });
      if(input.job&&!this.stopped){await this.executeInput(input.job);return;}
      const {job}=await this.client.claim(this.device);if(job?.jobId&&!this.stopped)await this.execute(job);
    }catch(error:any){
      if(["PC_APP_SIGNIN_REQUIRED","PC_APP_ACCOUNT_CHANGED"].includes(error.message)){
        this.controller?.abort();await this.closeBrowsers(error.message==='PC_APP_SIGNIN_REQUIRED'?'app_signin_required':'app_account_changed');
        this.publish("account_required",error.message==="PC_APP_SIGNIN_REQUIRED"?"앱에서 Jobis 계정에 로그인해 주세요.":"다른 계정에 연결된 PC입니다. 연결을 해제한 뒤 현재 계정으로 다시 연결해 주세요.");
      }else if(await clearRevokedConnection(error,()=>this.forget()))this.publish("disconnected","연결이 만료되거나 해제됐습니다. 이 PC의 채용 사이트 로그인 정보도 삭제했습니다.");
      else this.publish("offline","서버에 연결하지 못했습니다. 연결이 돌아오면 자동으로 다시 확인합니다.");
    }finally{this.cycling=false;this.cycleIdle=null;settled();this.schedule(5000);}
  }
  private async context(adapterId:string,startUrl:string){
    const prior=this.contexts.get(adapterId);if(prior)return prior;
    if(!this.browser){this.browser=await chromium.launch({headless:true,executablePath:this.executablePath});
      this.browser.on("disconnected",()=>{this.browser=null;this.contexts.clear();});}
    const key="site-"+adapterId.replace(/[^a-z0-9-]/g,"-");
    const state=await this.store.read(key);
    if(state&&state.ownerId!==this.device?.ownerId)throw new Error("PC_SESSION_OWNER_CHANGED");
    const context=await this.browser.newContext({storageState:state?.storageState});
    this.contexts.set(adapterId,context);
    const page=await context.newPage();await page.goto(startUrl,{waitUntil:"domcontentloaded",timeout:30000});
    return context;
  }
  private async executeInput(job:any){
    if(job.executionMode==='generic-action.v1'){await this.executeGenericInput(job);return;}
    this.legacyInteraction=true;
    const device=this.device!;const controller=new AbortController();this.controller=controller;
    try {
      await runInputJob({job,device,jobs:this.inputJobs,materials:new ApprovedInputClient(this.client),store:this.store,
        signal:controller.signal,assertOwner:()=>this.checkAppOwner(),
        openPage:(input:any,signal:AbortSignal,authChanged:(waiting:boolean)=>Promise<void>)=>openAuthenticatedInput({
          job:input,device,sessions:new InputSiteSessions(this.store),signal,authChanged,capture:captureInputPage,
          check:async()=>{await this.checkAppOwner();signal.throwIfAborted();
            if(this.device?.deviceId!==device.deviceId)throw new Error("PC_SESSION_OWNER_CHANGED");
            if(Date.now()>=Date.parse(input.expiresAt))throw new Error("PC_INPUT_SESSION_EXPIRED");},
          openPage:(url:string,abort:AbortSignal,state:any)=>openInputPage(url,this.executablePath,abort,state),
          openLogin:(url:string,abort:AbortSignal,state:any)=>openInputLogin(url,this.executablePath,abort,state),
          beforeReady:(session:any)=>verifyPreviousStep({job:input,session,signal,
            check:async()=>{await this.checkAppOwner();signal.throwIfAborted();
              if(this.device?.deviceId!==device.deviceId)throw new Error('PC_SESSION_OWNER_CHANGED');
              if(Date.now()>=Date.parse(input.expiresAt))throw new Error('PC_INPUT_SESSION_EXPIRED');},
            openReadback:({applicationUrl,signal,storageState}:any)=>openInputReadback(applicationUrl,this.executablePath,signal,storageState),
          }),
        }),
        notify:(state:string,message:string)=>{this.statusValue.lastJob=message;this.publish(state,message);},
        afterInputVerified:({session,snapshot,receipts,signal}:any)=>runLiveDraftJob({device,job,session,snapshot,receipts,signal,
          client:this.drafts,store:this.store,assertOwner:()=>this.checkAppOwner(),
          openSession:async({applicationUrl,signal,storageState}:any)=>openInputPage(applicationUrl,this.executablePath,signal,
            storageState ?? await new InputSiteSessions(this.store).load(device,applicationUrl)),
          notify:(state:string,message:string)=>{this.statusValue.lastJob=message;this.publish(state,message);},
        }),
      });
    } catch { /* 실행기는 원문 없이 실패 상태를 중앙에 남긴다. 기존 문항 조회는 다음 주기에 계속한다. */ }
    finally {this.legacyInteraction=false;this.controller=null;}
  }
  /** 중앙이 명시한 신규 실행 모드만 연결한다. 제안 응답은 입력 승인으로 사용하지 않는다. */
  private async executeGenericInput(job:any,resumeState?:any){
    if(this.stopped){await resumeState?.coverage.close();await resumeState?.session.close();throw Error('PC_INPUT_CANCELLED');}
    const device=this.device!,controller=new AbortController();this.controller=controller;
    // 연결 장애 중에는 숨긴 미저장 창의 보존만 확인한다. 실행·재개 권한은 만들지 않는다.
    const checkLocalPreservationOwner=async()=>{controller.signal.throwIfAborted();
      if(this.stopped)throw Error('PC_INPUT_CANCELLED');
      if(this.device?.deviceId!==device.deviceId||this.device?.ownerId!==device.ownerId)throw new Error('PC_SESSION_OWNER_CHANGED');
      if(!Number.isFinite(Date.parse(device.expiresAt))||Date.now()>=Date.parse(device.expiresAt))throw new Error('PC_SESSION_EXPIRED');};
    const checkPreservationOwner=async()=>{await this.checkAppOwner();await checkLocalPreservationOwner();};
    const check=async()=>{await checkPreservationOwner();
      if(Date.now()>=Date.parse(job.expiresAt))throw new Error('PC_INPUT_SESSION_EXPIRED');};
    let preview:any,interaction:any;
    const observe=(session:any)=>{try{preview=this.preview.register({ownerId:device.ownerId,jobId:job.id,kind:'generic_input',page:session.page});}catch{/* 선택적 화면 확인 실패는 실행을 막지 않는다. */}
      if(session.interactiveWindow)interaction=this.interaction.register({ownerId:device.ownerId,jobId:job.id,kind:'generic_input',
        page:session.page,window:session.interactiveWindow,assertCurrent:check,signal:controller.signal});return session;};
    if(resumeState?.session)observe(resumeState.session);
    try{
      await runGenericActionJob({job,device,jobs:this.inputJobs,transport:genericActionTransport(this.client),store:this.store,
        resumeState,preserveSession:(row:any)=>this.pausedGeneric.retain(row),
        interactionCheckpoint:(options:any)=>interaction?.checkpoint(options),
        userInput:{
          take:()=>{const values=this.userInputs.get(job.id)??[];this.userInputs.delete(job.id);
            if(values.length){const tried=this.triedInputs.get(job.id)??{};for(const row of values)tried[row.fieldKey]=(tried[row.fieldKey]??0)+1;this.triedInputs.set(job.id,tried);}
            return values;},
          hasPending:()=>!!this.userInputs.get(job.id)?.length,
          report:(reported:any[])=>{const tried=this.triedInputs.get(job.id)??{},items=reported.map(item=>tried[item.fieldKey]?{...item,tried:tried[item.fieldKey]}:item);
            const current=this.needsInputValue,same=current&&current.jobId===job.id,recalled=same?current.recalled:undefined,skipped=same?current.skipped:undefined;
            const next=items.length||recalled||skipped?{jobId:job.id,items,...(recalled?{recalled}:{}),...(skipped?{skipped}:{})}:null;
            if(JSON.stringify(next)!==JSON.stringify(this.needsInputValue)){this.needsInputValue=next;this.changed();}},
          // 자료가 없어 비워 둔 선택 칸 이름(값 없음). 다람쥐가 잠깐 알린다.
          skipped:(labels:string[])=>{if(!labels.length)return;
            const current=this.needsInputValue,same=current&&current.jobId===job.id;
            this.needsInputValue={jobId:job.id,items:same?current.items:[],...(same&&current.recalled?{recalled:current.recalled}:{}),
              skipped:{labels:labels.map(label=>String(label).slice(0,60)).slice(0,10),at:Date.now()}};this.changed();},
          // 기억한 값으로 넣은 칸 이름(값 없음). 다람쥐가 잠깐 알린다.
          notice:(labels:string[])=>{if(!labels.length)return;
            const current=this.needsInputValue,items=current&&current.jobId===job.id?current.items:[];
            this.needsInputValue={jobId:job.id,items,...(current&&current.jobId===job.id&&current.skipped?{skipped:current.skipped}:{}),
              recalled:{labels:labels.map(label=>String(label).slice(0,60)).slice(0,10),at:Date.now()}};this.changed();},
        },
        signal:controller.signal,assertOwner:check,assertPreservationOwner:checkPreservationOwner,
        assertLocalPreservationOwner:checkLocalPreservationOwner,assertPublicUrl:(url:string)=>publicUrl(url),
        notify:(state:string,message:string)=>{preview?.setPhase(state==='waiting_auth'?'authentication':state==='applying'?'applying':state.includes('review')?'waiting_user':'observing');this.statusValue.lastJob=message;this.publish(state,message);},
        openReadback:async({sourcePage,applicationUrl,signal}:any)=>{
          await check();
          const baseline=await new InputSiteSessions(this.store).load(device,job.applicationUrl);
          const current=await captureInputState(sourcePage,inputSessionPolicy(applicationUrl));
          return openInputReadback(applicationUrl,this.executablePath,signal,inputReadbackState(baseline,current,applicationUrl));
        },
        openPage:async(input:any,signal:AbortSignal,authChanged:(waiting:boolean)=>Promise<void>,existingSession?:any)=>observe(await openAuthenticatedInput({
          job:input,device,sessions:new InputSiteSessions(this.store),signal,authChanged,check,existingSession,
          capture:(page:Page,context:any)=>captureGenericActionPage(page,{allowedOrigin:context.allowedOrigin,
            ownerId:device.ownerId,jobId:job.id,siteSessionId:context.siteSessionId,assertCurrent:check}),
          // 보호된 읽기 컨텍스트로 시작하고 범용 실행기가 단발 요청 권한을 설치한다.
          openPage:(url:string,abort:AbortSignal,state:any)=>openInteractiveInputReadback(url,this.executablePath,abort,state),
          openExistingReadback:(url:string,abort:AbortSignal,state:any)=>openInteractiveInputReadback(url,this.executablePath,abort,state),
          openLogin:(url:string,abort:AbortSignal,state:any)=>openInputLogin(url,this.executablePath,abort,state),
        })),
      });
    }catch{/* 실행기가 보호 기록과 중앙 실패 상태를 보존한다. 자동 재입력하지 않는다. */}
    finally{
      if(this.pausedGeneric.occupied){
        preview?.setPhase('waiting_user');
        try{await interaction?.hold();}catch{await interaction?.close();}
      }else{preview?.close();await interaction?.close();}
      // 끝난 작업의 확인 필요 목록은 더 받을 곳이 없으므로 지운다.
      if(this.needsInputValue?.jobId===job.id){this.needsInputValue=null;this.changed();}
      this.userInputs.delete(job.id);this.triedInputs.delete(job.id);
      this.controller=null;
    }
  }
  private async executeGenericRecheck(){
    const device=this.device!,controller=new AbortController();this.controller=controller;
    try{return await runGenericRecheckCycle({device,client:this.genericRechecks,store:this.store,signal:controller.signal,
      assertOwner:async()=>{await this.checkAppOwner();if(this.device?.deviceId!==device.deviceId)throw Error('PC_SESSION_OWNER_CHANGED');},
      assertPublicUrl:(url:string)=>publicUrl(url),
      openReadback:async({applicationUrl,signal}:any)=>openInputReadback(applicationUrl,this.executablePath,signal,
        await new InputSiteSessions(this.store).load(device,applicationUrl)),
      notify:(state:string,message:string)=>{this.statusValue.lastJob=message;this.publish(state,message);},
    });}catch(error:any){
      if(error.status===404)return false;
      if(error.status===401||error.message?.startsWith('PC_APP_'))throw error;
      this.publish('needs_review','재조회 결과를 아직 전달하지 못했어요. 입력·첨부·저장은 반복하지 않습니다.');return true;
    }finally{this.controller=null;}
  }
  private async executeRecheck(){
    const device=this.device!,controller=new AbortController();this.controller=controller;
    try {
      return await runDraftRecheckCycle({device,client:this.rechecks,store:this.store,signal:controller.signal,
        assertOwner:async()=>{await this.checkAppOwner();if(this.device?.deviceId!==device.deviceId)throw Error('PC_SESSION_OWNER_CHANGED');},
        openReadback:async({applicationUrl,signal}:any)=>openInputReadback(applicationUrl,this.executablePath,signal,
          await new InputSiteSessions(this.store).load(device,applicationUrl)),
        notify:(state:string,message:string)=>{this.statusValue.lastJob=message;this.publish(state,message);},
      });
    } catch(error:any) {
      if(error.status===404)return false;
      if(error.status===401||error.message?.startsWith('PC_APP_'))throw error;
      this.publish('needs_review','재조회 결과를 아직 전달하지 못했어요. 입력·저장은 반복하지 않습니다.');return true;
    } finally {this.controller=null;}
  }
  private async executeDraft(){
    const device=this.device!;const controller=new AbortController();this.controller=controller;
    try {
      if(await recoverLiveDraftReceipts({device,client:this.drafts,store:this.store,signal:controller.signal,
        assertOwner:async()=>{await this.checkAppOwner();if(this.device?.deviceId!==device.deviceId)throw new Error("PC_SESSION_OWNER_CHANGED");},
        notify:(state:string,message:string)=>{this.statusValue.lastJob=message;this.publish(state,message);},
      }))return true;
      return await runDraftCycle({device,client:this.drafts,store:this.store,signal:controller.signal,
        assertOwner:async()=>{await this.checkAppOwner();if(this.device?.deviceId!==device.deviceId)throw new Error("PC_SESSION_OWNER_CHANGED");},
        openSession:async({applicationUrl,signal}:{applicationUrl:string;signal:AbortSignal})=>{
          const sessions=new InputSiteSessions(this.store),state=await sessions.load(device,applicationUrl);
          return openInputPage(applicationUrl,this.executablePath,signal,state);
        },
        notify:(state:string,message:string)=>{this.statusValue.lastJob=message;this.publish(state,message);},
      });
    } catch(error:any) {
      if(error.status===404)return false;
      if(error.status===401||error.message?.startsWith("PC_APP_"))throw error;
      this.publish("needs_review","임시저장 승인을 확인하지 못했습니다. 저장을 반복하지 않고 상태를 다시 확인합니다.");return false;
    } finally {this.controller=null;}
  }
  private async persist(){
    for(const [id,context]of this.contexts){
      await this.store.write("site-"+id.replace(/[^a-z0-9-]/g,"-"),{ownerId:this.device?.ownerId,storageState:await context.storageState({indexedDB:true})});
    }
    if(this.loginContext)await this.store.write("site-"+this.loginContext.id.replace(/[^a-z0-9-]/g,"-"),{
      ownerId:this.device?.ownerId,storageState:await this.loginContext.context.storageState({indexedDB:true})});
  }
  private async loginSurface(id:string,startUrl:string,context:BrowserContext){
    this.loginBrowser=await chromium.launch({headless:false,executablePath:this.executablePath});
    const login=await this.loginBrowser.newContext({storageState:await context.storageState({indexedDB:true})});
    this.loginContext={id,context:login};
    const page=await login.newPage();
    return {page,resume:async()=>{
      const state=await login.storageState({indexedDB:true});
      await this.store.write("site-"+id.replace(/[^a-z0-9-]/g,"-"),{ownerId:this.device?.ownerId,storageState:state});
      await context.close();this.contexts.delete(id);
      await this.loginBrowser?.close();this.loginBrowser=null;this.loginContext=null;
      // 로그인 직후에도 수집은 다시 화면 없는 브라우저에서 수행한다.
      const resumed=await this.context(id,startUrl);return resumed.pages()[0];
    }};
  }
  private async closeBrowsers(reason=this.stopped?'app_stopped':'connection_or_account_closed'){
    const hadUnsaved=this.pausedGeneric.occupied;
    await this.interaction.close();
    this.preview.clear();
    await this.pausedGeneric.close(reason);
    if(hadUnsaved)this.statusValue.lastJob='이전 미저장 화면이 닫혔습니다. 서버 저장은 확인되지 않았으며 완료한 입력·첨부를 자동 반복하지 않습니다.';
    await this.loginBrowser?.close().catch(()=>{});this.loginBrowser=null;this.loginContext=null;
    await this.browser?.close().catch(()=>{});this.browser=null;this.contexts.clear();
  }
  private async execute(job:Job){
    const device=this.device!;let seq=0,state:"running"|"waiting_auth"="running";
    let events=Promise.resolve();let lastAck=Date.now();
    const controller=new AbortController();this.controller=controller;
    const event=(next:typeof state)=>{
      state=next;this.publish(next,next==="waiting_auth"?"채용 사이트 로그인 화면에서 로그인해 주세요. 완료되면 자동으로 이어갑니다.":"요청한 공고의 문항을 확인하고 있어요.");
      events=events.then(async()=>{await this.client.event(device,job,++seq,next);lastAck=Date.now();});return events;
    };
    const heartbeat=setInterval(()=>{
      if(Date.now()>Date.parse(job.expiresAt)||Date.now()-lastAck>50000){controller.abort();return;}
      events=events.catch(()=>{}).then(async()=>{try{await this.checkAppOwner();await this.client.event(device,job,++seq,state);lastAck=Date.now();await this.persist();}
        catch(e:any){if(e.status===401||e.status===409||e.message?.startsWith("PC_APP_"))controller.abort();}});
    },15000);
    let page:Page|undefined;
    try{
      if(job.ownerId!==device.ownerId||!Number.isInteger(job.generation)||job.generation<1)throw new Error("PC_JOB_INVALID");
      let result;
      if(job.adapterId==='generic-question.v1')result=await this.executeGenericQuestion(job,device,event,controller.signal);
      else{
        this.legacyInteraction=true;
        const adapter=questionAdapter(job.adapterId,job.applicationUrl);
        const context=await this.context(adapter.id,adapter.startUrl);page=context.pages()[0]||await context.newPage();
        if(new URL(page.url()).origin!==new URL(adapter.startUrl).origin)await page.goto(adapter.startUrl,{waitUntil:"domcontentloaded",timeout:30000});
        const close=()=>{for(const p of this.contexts.get(adapter.id)?.pages()||[])void p.close().catch(()=>{});void this.loginBrowser?.close().catch(()=>{});};
        controller.signal.addEventListener("abort",close,{once:true});
        result=await runQuestionTask(page,adapter,job,event,controller.signal,()=>this.loginSurface(adapter.id,adapter.startUrl,context));
      }
      await this.persist();
      const body=JSON.stringify(result);
      // 응답 유실 시 같은 바이트를 재전송한다. 재시작 후는 중앙 임대 만료에 따라 읽기만 재실행한다.
      for(let attempt=0;;attempt++){
        if(controller.signal.aborted)throw new Error("PC_JOB_CANCELLED");
        try{await this.client.result(device,job,body);break;}
        catch(e:any){if(e.status===401||e.status===409||e.status===422||attempt>=3)throw e;await new Promise(r=>setTimeout(r,2000));}
      }
      this.statusValue.lastJob=job.adapterId==='generic-question.v1'?
        "확인한 범위의 문항을 저장했습니다. 웹에서 문항과 추가 확인이 필요한 항목을 확인해 주세요.":
        "문항을 저장했습니다. 웹에서 결과를 확인해 주세요.";
      this.publish("ready",this.statusValue.lastJob);
    }catch(e:any){
      if(!controller.signal.aborted){
        const errorCode=["PC_SITE_UNSUPPORTED","PC_LOGIN_EXPIRED"].includes(e.message)?e.message:"PC_COLLECTION_FAILED";
        await this.client.event(device,job,++seq,"failed",errorCode).catch(()=>{});
      }
      this.publish("ready",controller.signal.aborted?"요청이 취소되거나 실행 시간이 끝났어요.":"문항 확인을 마치지 못했어요. 웹에서 상태를 확인해 주세요.");
    }finally{this.legacyInteraction=false;clearInterval(heartbeat);await events.catch(()=>{});await this.closeBrowsers();this.controller=null;}
  }
  private async executeGenericQuestion(job:Job,device:Device,event:(state:'running'|'waiting_auth')=>Promise<void>,signal:AbortSignal){
    let session:any,preview:any,interaction:any;
    const check=async()=>{signal.throwIfAborted();await this.checkAppOwner();
      if(this.device?.deviceId!==device.deviceId||this.device?.ownerId!==job.ownerId)throw Error('PC_SESSION_OWNER_CHANGED');
      if(Date.now()>=Date.parse(job.expiresAt))throw Error('PC_JOB_CANCELLED');};
    const open=async(applicationUrl:string,loginUrl?:string)=>{
      await interaction?.close();preview?.close();await session?.close();
      let requireObservedLogin=!!loginUrl;
      session=await openAuthenticatedInput({job:{...job,applicationUrl},device,sessions:new InputSiteSessions(this.store),signal,check,
        authChanged:async(required:boolean)=>{preview?.setPhase('authentication');await event(required?'waiting_auth':'running');},
        capture:(page:Page,context:any)=>captureGenericActionPage(page,{allowedOrigin:context.allowedOrigin,ownerId:device.ownerId,
          jobId:job.jobId,siteSessionId:context.siteSessionId,assertCurrent:check}),
        openPage:async(url:string,abort:AbortSignal,state:any)=>{
          const opened=await openGenericQuestionPage({url,executablePath:this.executablePath,signal:abort,
            storageState:state,assertPublicUrl:publicUrl,startEgressProxy,assertCurrent:check});
          if(requireObservedLogin){requireObservedLogin=false;return {...opened,authenticationRequired:true,loginUrl};}return opened;
        },
        openLogin:(url:string,abort:AbortSignal,state:any)=>openInputLogin(url,this.executablePath,abort,state),
      });
      try{preview=this.preview.register({ownerId:device.ownerId,jobId:job.jobId,kind:'generic_question',page:session.page});}catch{/* 선택적 보기 기능이다. */}
      if(session.interactiveWindow)interaction=this.interaction.register({ownerId:device.ownerId,jobId:job.jobId,kind:'generic_question',
        page:session.page,window:session.interactiveWindow,assertCurrent:check,signal});
      return session;
    };
    try{
      await event('running');await open(job.applicationUrl);
      return await runGenericQuestionTask({job,device,session,assertCurrent:check,signal,
        authenticate:({applicationUrl,loginUrl}:{applicationUrl:string;loginUrl:string})=>open(applicationUrl,loginUrl),
        transport:{suggest:(d:any,j:any,body:any,abort:AbortSignal)=>this.client.questionSuggestions(d,j,body,abort)},
        interactionCheckpoint:(options:any)=>interaction?.checkpoint(options),
        onPhase:(phase:string)=>preview?.setPhase(phase)});
    }finally{await interaction?.close();preview?.close();await session?.close();}
  }
  async forget(){
    this.controller?.abort();await this.closeBrowsers();
    const unreadable=this.statusValue.state==="storage_error";
    if(unreadable)await this.store.preserveUnreadable();else await this.store.clear();
    this.device=null;
    this.statusValue={state:"disconnected",message:unreadable?"열지 못한 기록은 암호화된 상태로 보존했어요. 이 PC를 새로 연결해 주세요. 이전 작업을 자동으로 반복하지 않아요.":"이 PC의 연결 정보와 채용 사이트 로그인 정보를 지웠어요.",connectionCode:"",ownerId:"",lastJob:""};this.changed();
  }
  async stop(){
    this.stopped=true;if(this.timer)clearTimeout(this.timer);
    this.controller?.abort();await this.closeBrowsers();
    while(this.cycling)await new Promise(r=>setTimeout(r,100));
  }
  async disconnect(){
    // 원격 폐기가 확인된 뒤 로컬 정보도 제거한다. 오프라인에서 폐기 완료라고 표시하지 않는다.
    if(this.device?.ownerId)await this.client.revoke(this.device);
    this.stopped=true;if(this.timer)clearTimeout(this.timer);this.controller?.abort();
    await this.closeBrowsers();
    while(this.cycling)await new Promise(r=>setTimeout(r,100));
    await this.forget();this.stopped=false;this.schedule(0);
  }
}

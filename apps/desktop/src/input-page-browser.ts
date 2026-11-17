import { chromium, type BrowserContextOptions, type Page } from "playwright";
import { publicUrl } from "../../../services/runner/src/security.ts";
import { startEgressProxy } from "../../../services/runner/src/proxy.ts";
import { installRedirectGuard } from "../../../services/runner/src/redirect-guard.ts";
import { genericEntryNavigationPending } from './generic-entry-navigation.mjs';
import { handleInputDialog } from './input-navigation-guard.mjs';
import {
  inputPageRequestAllowed,
  inputLoginRequestAllowed,
  inputReadbackRequestAllowed,
} from "./input-page-policy.mjs";
import { inputSessionPolicy, scopedInputState, restoreInputTabState } from "./input-site-session.mjs";
import {
  createDraftWriteGate,
  executeDraftWriteRequest,
} from "./draft-write-gate.mjs";
import {
  inspectAutoeverActions,
  attachAutoeverTransfer,
} from "./autoever-transfer.mjs";
import {
  readAutoeverDefaults,
  buildAutoeverDraftPlan,
} from "./autoever-draft-state.mjs";
import { waitForInputSurface } from "./input-surface-ready.mjs";
import { enterHanwhaApplication } from './hanwha-entry.mjs';
import { createHanwhaLoginFlow } from './hanwha-login-flow.mjs';
import { closeInputBrowserResources } from "./input-browser-cleanup.mjs";
import {mrsTarget,prepareMrsSurface,readMrsStep,attachMrsTransfer,mrsFileBinding} from "./mrs-transfer.mjs";
import {prepareMrsDraft} from "./mrs-draft-state.mjs";
import {inputAuthenticationRequired} from './input-authentication.mjs';
import {refreshMrsWriteSession} from './mrs-write-session.mjs';
import {prepareFairyDraft} from './fairy-draft-state.mjs';
import {attachFairyTransfer,waitFairyUploadDisplay} from './fairy-upload.mjs';
import { interactiveBrowserOptions, createInteractiveBrowserPage } from './interactive-browser-window.mjs';

/** 기존 PC 문항 브라우저를 건드리지 않는, 현재 페이지 확인용 백그라운드 세션. */
export async function openInputPage(
  url: string,
  executablePath: string,
  signal: AbortSignal,
  storageState?: Exclude<BrowserContextOptions["storageState"], string>,
) {
  return openSurface(url, executablePath, signal, storageState, false);
}

/** 수동 로그인 전용 창. 자동 클릭·입력·자료 접근 기능은 제공하지 않는다. */
export async function openInputLogin(
  url: string,
  executablePath: string,
  signal: AbortSignal,
  storageState?: Exclude<BrowserContextOptions["storageState"], string>,
) {
  return openSurface(url, executablePath, signal, storageState, true);
}

/** 새 연결에서 읽기만 한다. 입력·파일 전송·저장 메서드를 노출하지 않는다. */
export async function openInputReadback(url:string, executablePath:string, signal:AbortSignal,
  storageState?:Exclude<BrowserContextOptions["storageState"],string>) {
  const session=await openSurface(url,executablePath,signal,storageState,false,true);
  return {page:session.page,close:session.close,audit:session.audit,freshContext:true};
}

/** 범용 입력의 현재 세션만 직접 수정 가능하게 연다. 별도 저장 재조회는 기존 headless 경로를 유지한다. */
export async function openInteractiveInputReadback(url:string, executablePath:string, signal:AbortSignal,
  storageState?:Exclude<BrowserContextOptions["storageState"],string>) {
  const session=await openSurface(url,executablePath,signal,storageState,false,true,true);
  return {page:session.page,close:session.close,audit:session.audit,freshContext:true,interactiveWindow:session.interactiveWindow};
}

async function openSurface(
  url: string,
  executablePath: string,
  signal: AbortSignal,
  storageState:
    Exclude<BrowserContextOptions["storageState"], string> | undefined,
  manualLogin: boolean,
  readOnly = false,
  interactive = false,
) {
  const target = await publicUrl(url);
  const loginFlow = manualLogin ? createHanwhaLoginFlow(target.origin) : null;
  signal.throwIfAborted();
  const proxy = await startEgressProxy();
  // Node closeAllConnections는 CONNECT 터널을 닫지 않는다. 이 세션의 소켓만 추적한다.
  const tunnels = new Set<import("node:net").Socket>();
  proxy.server.on("connection", (socket) => {
    tunnels.add(socket);
    socket.once("close", () => tunnels.delete(socket));
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  let draftGate: ReturnType<typeof createDraftWriteGate> | undefined;
  let redirectGuard: Awaited<ReturnType<typeof installRedirectGuard>> | undefined;
  let closing: Promise<void> | undefined;
  let interactiveWindow: NonNullable<Awaited<ReturnType<typeof createInteractiveBrowserPage>>>['interactiveWindow'] | undefined;
  const readAudit={readOnly,allowedReadRequests:0,blockedWriteRequests:0,allowedWriteRequests:0};
  const close = () => (closing ??= closeResources());
  const closeResources = async () => {
    loginFlow?.close();
    draftGate?.close();
    redirectGuard?.close();
    await interactiveWindow?.close();
    signal.removeEventListener("abort", abort);
    await closeInputBrowserResources(browser, proxy, tunnels);
  };
  const abort = () => {
    void browser?.close().catch(() => {});
  };
  try {
    const windowOptions=interactive?interactiveBrowserOptions():null;
    browser = await chromium.launch({
      // 시연·시험에서 진행 화면을 보려면 JOBIS_SHOW_AUTOMATION=1로 앱을 실행한다. 평소에는 백그라운드로 둔다.
      headless: windowOptions?windowOptions.headless:!manualLogin&&process.env.JOBIS_SHOW_AUTOMATION!=="1",
      executablePath,
      chromiumSandbox: true,
      proxy: { server: proxy.url, bypass: "<-loopback>" },
      args: ["--force-webrtc-ip-handling-policy=disable_non_proxied_udp"],
    });
    signal.addEventListener("abort", abort, { once: true });
    signal.throwIfAborted();
    const scopedState = storageState ? scopedInputState(storageState,inputSessionPolicy(target.href)) : undefined;
    const context = await browser.newContext({
      acceptDownloads: false,
      serviceWorkers: "block",
      locale: "ko-KR",
      ...(windowOptions?.contextOptions??{}),
      ...(scopedState
        ? {
            storageState: {cookies:scopedState.cookies,origins:scopedState.origins},
          }
        : {}),
    });
    if(scopedState)await restoreInputTabState(context,scopedState,inputSessionPolicy(target.href));
    await context.route("**/*", async (route) => {
      const request = route.request();
      const pageAllowed = readOnly ? inputReadbackRequestAllowed(request,target.origin)
        : manualLogin ? inputLoginRequestAllowed(request,target.origin,loginFlow)
        : inputPageRequestAllowed(request,target.origin);
      const allowed = !draftGate?.blocksRedirect(route.request()) &&
      (pageAllowed ||
        (!readOnly && !manualLogin && (await draftGate?.allows(route.request()))));
      if(readOnly){
        const write=!['GET','HEAD','OPTIONS'].includes(route.request().method());
        if(allowed)readAudit[write?'allowedWriteRequests':'allowedReadRequests']++;
        else if(write)readAudit.blockedWriteRequests++;
      }
      if (!allowed) return route.abort();
      try {
        if (!redirectGuard) throw new Error("PC_REDIRECT_GUARD_UNAVAILABLE");
        return await redirectGuard.continueRequest(route);
      } catch { return route.abort().catch(() => {}); }
    });
    await context.routeWebSocket("**/*", (socket) => socket.close());
    const surface=interactive?await createInteractiveBrowserPage(browser,context):null;
    const page:Page = surface?surface.page:await context.newPage();interactiveWindow=surface?.interactiveWindow??null;
    loginFlow?.bind(page);
    redirectGuard = await installRedirectGuard(context, page, async (value, navigation) => {
      const destination = await publicUrl(value);
      if (navigation && !(loginFlow ? loginFlow.navigationAllowed(destination.href) : destination.origin === target.origin))
        throw new Error("PC_INPUT_ORIGIN_CHANGED");
    });
    let autoeverProtocol:
      Awaited<ReturnType<typeof inspectAutoeverActions>> | undefined;
    let saveCandidate: Buffer | undefined;
    page.on("request", (request) => {
      if (
        !autoeverProtocol ||
        request.url() !== autoeverProtocol.pageUrl ||
        request.method() !== "POST" ||
        request.headers()["next-action"] !==
          autoeverProtocol.actions.upsertTemporaryResumeAction
      )
        return;
      const body = request.postDataBuffer();
      if (body && body.length <= 2_000_000) {
        saveCandidate?.fill(0);
        saveCandidate = Buffer.from(body);
      }
    });
    page.on("close", () => saveCandidate?.fill(0));
    context.on("page", (popup) => {
      if (popup === page) return;
      if (loginFlow) {
        popup.on('dialog', dialog=>{void handleInputDialog(popup,dialog).catch(()=>{});});
        popup.on('download', download=>{void download.cancel();});
        void loginFlow.adoptPopup(popup,redirectGuard!);
      } else if (!genericEntryNavigationPending(context)) void popup.close();
    });
    page.on("dialog", (dialog) => {
      void handleInputDialog(page,dialog).catch(()=>{});
    });
    page.on("download", (download) => {
      void download.cancel();
    });
    await page.goto(target.href, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    // 로그인 창은 다른 창 뒤에 열리면 사용자가 알아채지 못한다. 열리면 맨 앞으로 가져온다.
    if (manualLogin) await page.bringToFront().catch(() => {});
    const mrs = !manualLogin && target.origin === "https://wins21.recruiter.co.kr" &&
      /^\/v1\/applicant\/resume-form\/[1-9][0-9]*$/.test(target.pathname) && page.url()===target.href;
    if(!readOnly&&!manualLogin)await enterHanwhaApplication(page,signal);
    if(!readOnly) await waitForInputSurface(page, signal);
    let authentication: {authenticationRequired:boolean;loginUrl?:string}|undefined;
    if(mrs && !readOnly && !await inputAuthenticationRequired(page,target.origin)) {
      authentication=await refreshMrsWriteSession(page);
      if(!authentication.authenticationRequired)await prepareMrsSurface(page);
    }
    signal.throwIfAborted();
    const uploadedReferences = new Map<string, unknown>();
    return {
      page,
      close,
      interactiveWindow,
      ...(loginFlow ? {authenticationPage:()=>loginFlow.authenticationPage()} : {}),
      ...authentication,
      audit:()=>({...readAudit}),
      ...(target.origin==='https://kimm.fairy.im'&&!manualLogin&&!readOnly&&/^\/application\/application-forms\/[1-9][0-9]*$/.test(target.pathname)?{
        async prepareUpload(args:any){const transfer=await attachFairyTransfer(page,args);return {async verify(){const proof=await transfer.verify();await waitFairyUploadDisplay(page,proof);uploadedReferences.set(args.field.ref,proof);},close:()=>transfer.close()};},
        prepareDraft:(snapshot:any,receipts:any[],preservePreparation?:any)=>prepareFairyDraft(page,snapshot,receipts,preservePreparation,(ref:string)=>uploadedReferences.get(ref)),
      }:{}),
      ...(mrs && !readOnly ? {
        async prepareUpload({file,bytes,check,field,record,recoveredProof}:any){
          const config=await readMrsStep(page,mrsTarget(page.url()),"config");
          const binding=mrsFileBinding(config,field);
          const transfer=await attachMrsTransfer(page,{file,bytes,check,systemItem:binding.systemItem,record,recoveredProof});
          return {async verify(){await transfer.verify();uploadedReferences.set(file.sha256,transfer.proof())},close:()=>transfer.close()};
        },
        prepareDraft:(snapshot:any,receipts:any[],preservePreparation?:any)=>prepareMrsDraft(page,snapshot,receipts,(sha:string)=>uploadedReferences.get(sha),preservePreparation),
      }:{}),
      ...(target.origin === "https://career.hyundai-autoever.com" &&
      !manualLogin && !readOnly
        ? {
            async prepareUpload({
              file,
              bytes,
              check,
            }: {
              file: { name: string; mimeType: string; sha256: string };
              bytes: Buffer;
              check: () => Promise<void>;
            }) {
              const protocol = (autoeverProtocol ??=
                await inspectAutoeverActions(page));
              const gate = await attachAutoeverTransfer(
                page,
                protocol,
                [{ name: file.name, mimeType: file.mimeType, buffer: bytes }],
                check,
              );
              return {
                async verify() {
                  const deadline = Date.now() + 20000;
                  while (Date.now() < deadline) {
                    signal.throwIfAborted();
                    const report = gate.report();
                    if (
                      report.receipts.some((r: any) => r.phase === "uploaded")
                    ) {
                      const proof = gate.proof(file.name);
                      uploadedReferences.set(file.sha256, proof);
                      return;
                    }
                    if (
                      report.blocked.some((r: any) => r.action === "rejected")
                    )
                      break;
                    await new Promise((resolve) => setTimeout(resolve, 100));
                  }
                  throw new Error("PC_AUTOEVER_UPLOAD_UNCONFIRMED");
                },
                close: () => gate.close(),
              };
            },
            uploadedReference(sha256: string) {
              return structuredClone(uploadedReferences.get(sha256));
            },
            async prepareDraft(snapshot: any, receipts: any[]) {
              const protocol = (autoeverProtocol ??=
                await inspectAutoeverActions(page));
              const before = await readAutoeverDefaults(page);
              const deadline = Date.now() + 40000;
              while (Date.now() < deadline) {
                signal.throwIfAborted();
                if (saveCandidate) {
                  try {
                    return await buildAutoeverDraftPlan({
                      page,
                      protocol,
                      before,
                      body: saveCandidate,
                      snapshot,
                      receipts,
                      uploadedReference: (sha256: string) =>
                        structuredClone(uploadedReferences.get(sha256)),
                    });
                  } catch (error: any) {
                    // 파일별/입력 중 자동 저장은 차단된 채 관찰된다. 마지막 승인 값이 반영된 요청을 기다린다.
                    if (
                      ![
                        "PC_DRAFT_INPUT_NOT_READY",
                        "PC_DRAFT_UPLOAD_REFERENCE_MISMATCH",
                      ].includes(error.message)
                    )
                      throw error;
                  }
                }
                await new Promise((resolve) => setTimeout(resolve, 200));
              }
              throw new Error("PC_DRAFT_REQUEST_UNOBSERVED");
            },
          }
        : {}),
      // 일반 관찰·입력에서는 호출하지 않는다. 앱 main의 별도 저장 승인 경로 전용이다.
      async executeDraftWrite(
        plan: Parameters<typeof createDraftWriteGate>[0],
        body: string,
        checkApproval: () => Promise<void>,
      ) {
        if (readOnly || manualLogin || plan?.pageOrigin !== target.origin || draftGate)
          throw new Error("PC_DRAFT_WRITE_PLAN_INVALID");
        draftGate = createDraftWriteGate(plan, checkApproval);
        try {
          // route handler만으로 리다이렉트 이후의 요청을 막았다고 보장할 수 없다.
          // 임의 클릭 대신 확인된 API를 호출하며 브라우저 자체에서 리다이렉트를 거절한다.
          return await executeDraftWriteRequest(page, draftGate, body);
        } finally {
          draftGate.close();
        }
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

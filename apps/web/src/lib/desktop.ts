"use client";

import { useSyncExternalStore } from "react";

declare global {
  interface Window {
    readonly jobisAutomation?: {
      currentDevice?(): Promise<{ deviceId: string; ownerId: string } | null>;
      status(): Promise<AutomationState>;
      connect(): Promise<AutomationState>;
      disconnect(): Promise<AutomationState>;
      resumeDraft?(jobId:string): Promise<AutomationState>;
      recoverInterruptedDraft?(jobId:string): Promise<AutomationState>;
      interruption?(jobId:string): Promise<InputInterruption>;
      genericPause?(jobId:string):Promise<{available:boolean;browserPreserved:boolean;persisted:false;expiresAt?:string;confirmedOperations?:number}>;
      resumeGeneric?(jobId:string):Promise<AutomationState>;
      /** 닫은 지원(그만둠·지원 완료 표시)의 보관 창을 닫는다. 예전 앱에는 없다. */
      closeGeneric?(jobId:string):Promise<AutomationState>;
      previewStatus?(): Promise<AutomationPreviewState>;
      previewCapture?(request: AutomationPreviewRequest): Promise<AutomationPreviewCapture>;
      interactionStatus?(): Promise<AutomationInteractionState>;
      takeControl?(request: AutomationInteractionRequest): Promise<AutomationInteractionState>;
      returnControl?(request: AutomationInteractionRequest): Promise<AutomationInteractionState>;
    };
    /** 다람쥐 창에만 있는 알림 통로. 확인 필요 칸 이름만 받는다. */
    readonly jobisPet?: {
      onNeedsInput(callback: (value: NeedsInputSummary | null) => void): () => void;
      provideInput?(request: { jobId: string; values: { fieldKey: string; text: string }[] }): Promise<unknown>;
    };
    readonly jobisDesktop?: {
      readonly isDesktop: true;
      readonly version: string;
      startGoogleSignIn?(): Promise<DesktopGoogleSignInResult>;
      cancelGoogleSignIn?(): Promise<{ cancelled: boolean }>;
      // 다람쥐 창이 있는 앱에서만 제공한다. 권한이 없는 호출에는 null을 돌려준다.
      readonly pet?: {
        get(): Promise<PetWindowState | null>;
        setInteractive?(value: boolean): Promise<void>;
        setInset?(inset: { left: number; top: number }): Promise<void>;
        movePet?(offset: { x: number; y: number } | null): Promise<void>;
        moveMini?(offset: { x: number; y: number } | null): Promise<void>;
        setMode(mode: PetWindowMode): Promise<PetWindowState | null>;
        resetPosition(): Promise<PetWindowState | null>;
        onChange(listener: (state: PetWindowState) => void): () => void;
      };
    };
  }
}

/** 자료가 불확실해 건너뛴 칸. 사이트 칸 이름과 사이트 선택지만 담는다(원문 자료 없음). */
export type NeedsInputItem = {
  fieldKey: string;
  label: string;
  required: boolean;
  kind: "text" | "select" | "file";
  options: string[];
  /** 날짜 칸이면 말풍선에서 달력(또는 달 고르기)으로 받는다. */
  inputType?: "date" | "month";
  /** 칸이 속한 묶음 이름(사이트 화면 글자). 칸 이름만으로는 무엇을 묻는지 알기 어려울 때 함께 보여 준다. */
  context?: string;
  /** PC 앱이 사용자의 답을 이 칸에 넣어 본 횟수. 넣었는데도 칸이 남아 있으면 늘어난 채로 다시 온다. */
  tried?: number;
  /** 칸 설명·입력 형식·글자 수 제한. */
  hint?: string;
  /** 묻는 이유. ambiguous: 저장 자료 중 어느 것인지 정하지 못함. missing: 저장 자료에 없음. */
  reason?: "ambiguous" | "missing";
};
export type NeedsInputSummary = {
  jobId: string;
  items: (Omit<NeedsInputItem, "kind"> & { kind: "text" | "select" })[];
  /** 지난번에 입력한 값으로 PC 앱이 먼저 넣은 칸 이름(값 없음). */
  recalled?: { labels: string[]; at: number };
  /** 자료가 없어 비워 둔 선택 칸 이름(값 없음). */
  skipped?: { labels: string[]; at: number };
};

export type AutomationState = {
  state: string;
  message: string;
  connectionCode: string;
  ownerId: string;
  lastJob: string;
  /** 이 앱의 기기 번호. 예전 앱은 주지 않는다. */
  deviceId?: string;
};

/** 앱이 미저장 지원서 화면을 보관하고 있어 새 작업(문항 확인·자동 입력)을 받지 않는 상태인지 본다. 앱 밖에서는 false. */
export async function desktopHoldsUnsavedForm() {
  const state = await window.jobisAutomation?.status().catch(() => null);
  return state?.state === "paused_unsaved";
}
export const HELD_FORM_MESSAGE =
  "이 PC 앱이 다른 지원서 화면을 보관하고 있어 새 작업을 시작하지 못해요. 지원중에서 그 지원을 이어가거나 닫은 뒤 다시 시도해 주세요.";

export type AutomationPreviewRequest = { previewId: string; jobId: string; revision: number };
export type AutomationPreviewAvailable = AutomationPreviewRequest & {
  available: true;
  kind: "generic_input" | "generic_question";
  phase: "observing" | "thinking" | "applying" | "reading_back" | "waiting_user" | "authentication";
  captureAllowed: boolean;
};
export type AutomationPreviewState = { available: false } | AutomationPreviewAvailable;
export type AutomationPreviewCapture = AutomationPreviewAvailable & { capturedAt: string; imageDataUrl: string };

export type AutomationInteractionRequest = { jobId: string; controlId: string; revision: number };
export type AutomationInteractionAvailable = AutomationInteractionRequest & {
  available: true;
  kind: "generic_input" | "generic_question";
  state: "ai_running" | "paused" | "pause_requested" | "user_control" | "resuming" | "needs_review" | "closed";
  executionPaused?: boolean;
  reasonCode?: string;
};
export type AutomationInteractionState = {
  available: false;
  reasonCode?: string;
  jobId?: string;
  controlId?: string;
  revision?: number;
  kind?: AutomationInteractionAvailable["kind"];
  state?: AutomationInteractionAvailable["state"];
  executionPaused?: boolean;
} | AutomationInteractionAvailable;

export type InputInterruption = {
  source: 'protected_values'|'receipts_only'|'none';
  confirmedFieldCount: number;
  transferredFileCount: number;
  valuesPreserved: boolean;
  automaticReplayAllowed: false;
  persistence: 'unverified';
};

export type PetWindowMode = "full" | "mini" | "hidden";
/** shown은 숨기기 전의 보기 방식이다. 다시 보일 때 그 방식으로 돌아간다. */
export type PetWindowState = { mode: PetWindowMode; shown: "full" | "mini" };

export type DesktopGoogleSignInResult =
  | { ok: true; credential: string }
  | { ok: false; code: string };

// preload가 화면 실행 전에 고정하는 값이다. 인증·자동화 권한 판단에는 사용하지 않는다.
const subscribe = () => () => {};
const getSnapshot = () => window.jobisDesktop?.isDesktop === true;
const getServerSnapshot = () => null;

export function useIsDesktop(): boolean | null {
  return useSyncExternalStore<boolean | null>(subscribe, getSnapshot, getServerSnapshot);
}

const getVersionSnapshot = () => window.jobisDesktop?.version ?? null;

export function useDesktopVersion(): string | null {
  return useSyncExternalStore(subscribe, getVersionSnapshot, getServerSnapshot);
}

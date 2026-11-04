"use client";

import { useSyncExternalStore } from "react";

declare global {
  interface Window {
    readonly jobisAutomation?: {
      status(): Promise<AutomationState>;
      connect(): Promise<AutomationState>;
      disconnect(): Promise<AutomationState>;
      resumeDraft?(jobId:string): Promise<AutomationState>;
      recoverInterruptedDraft?(jobId:string): Promise<AutomationState>;
      interruption?(jobId:string): Promise<InputInterruption>;
      genericPause?(jobId:string):Promise<{available:boolean;browserPreserved:boolean;persisted:false;expiresAt?:string;confirmedOperations?:number}>;
      resumeGeneric?(jobId:string):Promise<AutomationState>;
    };
    readonly jobisDesktop?: {
      readonly isDesktop: true;
      readonly version: string;
    };
  }
}

export type AutomationState = {
  state: string;
  message: string;
  connectionCode: string;
  ownerId: string;
  lastJob: string;
};

export type InputInterruption = {
  source: 'protected_values'|'receipts_only'|'none';
  confirmedFieldCount: number;
  transferredFileCount: number;
  valuesPreserved: boolean;
  automaticReplayAllowed: false;
  persistence: 'unverified';
};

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

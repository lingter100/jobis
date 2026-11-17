"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Script from "next/script";

import { Button } from "@/components/ui/button";
import { useIsDesktop } from "@/lib/desktop";

type GoogleCredentialResponse = {
  credential?: string;
};

type GoogleButtonConfiguration = {
  type: "standard";
  theme: "outline";
  size: "large";
  text: "signin_with" | "continue_with";
  shape: "rectangular";
  width: number;
};

type GoogleIdentityServices = {
  accounts: {
    id: {
      initialize: (configuration: {
        client_id: string;
        callback: (response: GoogleCredentialResponse) => void;
        cancel_on_tap_outside: boolean;
      }) => void;
      renderButton: (element: HTMLElement, configuration: GoogleButtonConfiguration) => void;
    };
  };
};

declare global {
  interface Window {
    google?: GoogleIdentityServices;
  }
}

type GoogleSignInButtonProps = {
  action: "login" | "link";
  disabled?: boolean;
  onCredential: (credential: string) => void;
  onUnavailable: (message: string) => void;
};

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";

function desktopFailureMessage(code: string) {
  switch (code) {
    case "DESKTOP_GOOGLE_OAUTH_NOT_CONFIGURED":
      return "PC 앱용 Google 로그인이 아직 설정되지 않았습니다. 앱 관리자에게 문의해 주세요.";
    case "DESKTOP_GOOGLE_OAUTH_CANCELLED":
      return "Google 로그인이 취소되었습니다.";
    case "DESKTOP_GOOGLE_OAUTH_TIMEOUT":
      return "Google 로그인 시간이 만료되었습니다. 다시 시도해 주세요.";
    case "DESKTOP_GOOGLE_OAUTH_IN_PROGRESS":
      return "이미 Google 로그인이 진행 중입니다. 열린 브라우저를 확인해 주세요.";
    case "DESKTOP_GOOGLE_OAUTH_BROWSER_OPEN_FAILED":
      return "기본 브라우저를 열지 못했습니다. Windows 기본 브라우저 설정을 확인해 주세요.";
    default:
      return "Google 로그인을 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.";
  }
}

function DesktopGoogleSignInButton({
  action,
  disabled,
  onCredential,
  onUnavailable,
}: GoogleSignInButtonProps) {
  const [pending, setPending] = useState(false);

  const start = async () => {
    if (disabled || pending) return;
    const bridge = window.jobisDesktop;
    if (!bridge?.startGoogleSignIn) {
      onUnavailable("PC 앱을 최신 버전으로 업데이트한 뒤 다시 시도해 주세요.");
      return;
    }
    setPending(true);
    try {
      const result = await bridge.startGoogleSignIn();
      if (result.ok) onCredential(result.credential);
      else onUnavailable(desktopFailureMessage(result.code));
    } catch {
      onUnavailable("PC 앱에서 Google 로그인을 시작하지 못했습니다. 다시 시도해 주세요.");
    } finally {
      setPending(false);
    }
  };

  const cancel = async () => {
    await window.jobisDesktop?.cancelGoogleSignIn?.();
  };

  return (
    <div className="space-y-2" aria-busy={pending}>
      <Button
        type="button"
        variant="outline"
        disabled={disabled || pending}
        onClick={start}
        className="h-10 w-full bg-white text-[#3c4043] hover:bg-[#f8f9fa]"
      >
        <svg aria-hidden viewBox="0 0 24 24" className="mr-2 size-4">
          <path
            fill="#4285F4"
            d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.7 3-4.3 3-7.4Z"
          />
          <path
            fill="#34A853"
            d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1a5.8 5.8 0 0 1-5.5-4H3.2v2.6A10 10 0 0 0 12 22Z"
          />
          <path fill="#FBBC05" d="M6.5 14a6 6 0 0 1 0-3.9V7.5H3.2a10 10 0 0 0 0 9.1L6.5 14Z" />
          <path
            fill="#EA4335"
            d="M12 6.1c1.6 0 3 .5 4.2 1.6l3.1-3A10 10 0 0 0 3.2 7.5l3.3 2.6A5.8 5.8 0 0 1 12 6.1Z"
          />
        </svg>
        {pending
          ? "브라우저에서 로그인하는 중..."
          : action === "link"
            ? "Google 계정으로 계속"
            : "Google로 로그인"}
      </Button>
      {pending && (
        <div className="text-center">
          <p role="status" className="text-[13px] leading-5 text-[#5c5e68]">
            시스템 브라우저에서 Google 로그인을 마치면 이 앱으로 자동 반영됩니다.
          </p>
          <button
            type="button"
            onClick={cancel}
            className="mt-1 text-xs font-medium text-[#0e7596] hover:underline"
          >
            로그인 취소
          </button>
        </div>
      )}
    </div>
  );
}

export function GoogleSignInButton({
  action,
  disabled = false,
  onCredential,
  onUnavailable,
}: GoogleSignInButtonProps) {
  const isDesktop = useIsDesktop();
  const buttonRef = useRef<HTMLDivElement>(null);
  const credentialHandlerRef = useRef(onCredential);
  const unavailableHandlerRef = useRef(onUnavailable);
  const initializedRef = useRef(false);
  const [scriptReady, setScriptReady] = useState(false);
  const [scriptFailed, setScriptFailed] = useState(false);

  useEffect(() => {
    credentialHandlerRef.current = onCredential;
  }, [onCredential]);

  useEffect(() => {
    unavailableHandlerRef.current = onUnavailable;
  }, [onUnavailable]);

  const renderButton = useCallback(() => {
    if (!buttonRef.current) return;
    if (!window.google) {
      unavailableHandlerRef.current("Google 로그인 화면을 불러오지 못했습니다.");
      return;
    }

    try {
      buttonRef.current.replaceChildren();
      if (!initializedRef.current) {
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => {
            if (response.credential) credentialHandlerRef.current(response.credential);
          },
          cancel_on_tap_outside: true,
        });
        initializedRef.current = true;
      }
      window.google.accounts.id.renderButton(buttonRef.current, {
        type: "standard",
        theme: "outline",
        size: "large",
        text: action === "link" ? "continue_with" : "signin_with",
        shape: "rectangular",
        width: Math.min(400, Math.max(200, buttonRef.current.clientWidth)),
      });
    } catch {
      unavailableHandlerRef.current("Google 로그인 버튼을 표시하지 못했습니다.");
    }
  }, [action]);

  useEffect(() => {
    if (scriptReady) renderButton();
  }, [renderButton, scriptReady]);

  // 다른 화면에서 이미 받은 스크립트는 onReady가 다시 오지 않을 때가 있어, 버튼 자리가 생기면 직접 확인한다.
  const webReady = isDesktop === false && !!GOOGLE_CLIENT_ID;
  useEffect(() => {
    if (!webReady || scriptReady) return;
    const timer = window.setInterval(() => {
      if (window.google?.accounts?.id) setScriptReady(true);
    }, 500);
    return () => window.clearInterval(timer);
  }, [webReady, scriptReady]);

  if (isDesktop === null) {
    return (
      <p role="status" className="text-center text-[13px] text-[#5c5e68]">
        Google 로그인 준비 중...
      </p>
    );
  }

  if (isDesktop) {
    return (
      <DesktopGoogleSignInButton
        action={action}
        disabled={disabled}
        onCredential={onCredential}
        onUnavailable={onUnavailable}
      />
    );
  }

  if (!GOOGLE_CLIENT_ID) {
    return (
      <p
        role="status"
        className="rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[13px] text-[#5c5e68]"
      >
        {action === "link"
          ? "Google 계정 연결이 아직 설정되지 않았습니다."
          : "Google 로그인이 아직 설정되지 않았습니다. 현재는 이메일 로그인을 이용해 주세요."}
      </p>
    );
  }

  return (
    <div className={disabled ? "pointer-events-none opacity-60" : undefined} aria-busy={disabled}>
      <Script
        id="google-identity-services"
        src="https://accounts.google.com/gsi/client"
        strategy="afterInteractive"
        onReady={() => setScriptReady(true)}
        onError={() => {
          setScriptFailed(true);
          unavailableHandlerRef.current("Google 로그인 화면을 불러오지 못했습니다.");
        }}
      />
      {!scriptReady && !scriptFailed && (
        <p role="status" className="text-center text-[13px] text-[#5c5e68]">
          Google 로그인 버튼을 불러오는 중입니다.
        </p>
      )}
      <div ref={buttonRef} className="flex min-h-10 w-full justify-center" />
    </div>
  );
}

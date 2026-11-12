"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Script from "next/script";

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

export function GoogleSignInButton({
  action,
  disabled = false,
  onCredential,
  onUnavailable,
}: GoogleSignInButtonProps) {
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

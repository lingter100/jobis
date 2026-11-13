"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ROUTES } from "@/constants/routes";
import { AuthApiError, authApi } from "@/features/auth/api";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { GoogleSignInButton } from "@/features/auth/components/GoogleSignInButton";

type AuthMode = "login" | "signup";

export function AuthForm() {
  const router = useRouter();
  const { googleAuthenticate, login, signup, status, user } = useAuth();
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [mode, setMode] = useState<AuthMode>("login");
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [adminLoginRequired, setAdminLoginRequired] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [linkPassword, setLinkPassword] = useState("");
  const [googleConnected, setGoogleConnected] = useState<boolean | null>(null);
  const [googleSignupCredential, setGoogleSignupCredential] = useState<string | null>(null);
  const [signupEmail, setSignupEmail] = useState("");
  const [signupVerificationToken, setSignupVerificationToken] = useState("");
  const [signupVerificationPending, setSignupVerificationPending] = useState(false);
  const [signupVerificationMessage, setSignupVerificationMessage] = useState("");

  useEffect(() => {
    if (status !== "authenticated") return;

    let active = true;
    authApi.connections().then(
      (connections) => {
        if (active) setGoogleConnected(connections.googleConnected);
      },
      () => {
        if (active) setGoogleConnected(false);
      },
    );
    return () => {
      active = false;
    };
  }, [status]);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("emailVerificationToken");
    if (!token) return;

    let active = true;
    authApi.confirmSignupEmailVerification(token).then(
      (result) => {
        if (!active) return;
        setMode("signup");
        setErrorMessage("");
        setSignupEmail(result.email);
        setSignupVerificationToken(token);
        setSignupVerificationMessage("이메일 인증이 확인되었습니다. 나머지 정보를 입력해 주세요.");
        setSignupVerificationPending(false);
      },
      (error: unknown) => {
        if (!active) return;
        setMode("signup");
        setErrorMessage(
          error instanceof AuthApiError
            ? error.message
            : "이메일 인증 링크를 확인하지 못했습니다. 인증 메일을 다시 요청해 주세요.",
        );
        setSignupVerificationPending(false);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const handleGoogleCredential = useCallback(
    async (credential: string) => {
      setErrorMessage("");
      setAdminLoginRequired(false);
      setSuccessMessage("");
      setPending(true);

      try {
        if (status === "authenticated" && user) {
          if (!linkPassword) {
            setErrorMessage("현재 비밀번호를 다시 입력한 뒤 Google 계정을 연결해 주세요.");
            return;
          }
          const connections = await authApi.linkGoogle(credential, linkPassword);
          setGoogleConnected(connections.googleConnected);
          setLinkPassword("");
          setSuccessMessage("Google 계정이 연결되었습니다. 이제 Google로 로그인할 수 있습니다.");
          return;
        }

        await googleAuthenticate({
          credential,
          signup: false,
          termsAgreed: false,
          privacyAgreed: false,
        });
        router.push(ROUTES.home);
      } catch (error) {
        if (error instanceof AuthApiError && error.code === "GOOGLE_SIGNUP_REQUIRED") {
          setGoogleSignupCredential(credential);
          return;
        }
        setErrorMessage(
          error instanceof AuthApiError
            ? error.message
            : "Google 인증을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
        );
      } finally {
        setPending(false);
      }
    },
    [googleAuthenticate, linkPassword, router, status, user],
  );

  const handleGoogleSignupSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!googleSignupCredential) return;

    setErrorMessage("");
    setAdminLoginRequired(false);
    setPending(true);

    const form = new FormData(event.currentTarget);
    const nickname = String(form.get("nickname") || "").trim();
    const termsAgreed = form.get("termsAgreed") === "on";
    const privacyAgreed = form.get("privacyAgreed") === "on";
    const realName = String(form.get("realName") || "").trim();
    const phoneNumber = String(form.get("phoneNumber") || "").trim();

    if (nickname.length < 2 || !realName || !phoneNumber || !termsAgreed || !privacyAgreed) {
      setErrorMessage("닉네임·이름·휴대폰 번호를 입력하고 필수 약관에 모두 동의해 주세요.");
      setPending(false);
      return;
    }

    try {
      await googleAuthenticate({
        credential: googleSignupCredential,
        signup: true,
        nickname,
        termsAgreed,
        privacyAgreed,
        realName,
        phoneNumber,
      });
      router.push(ROUTES.home);
    } catch (error) {
      if (error instanceof AuthApiError && error.code === "INVALID_GOOGLE_ID_TOKEN") {
        setGoogleSignupCredential(null);
        setErrorMessage("Google 인증 시간이 만료되었습니다. Google 로그인을 다시 진행해 주세요.");
        return;
      }
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : "Google 회원가입을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      );
    } finally {
      setPending(false);
    }
  };

  if (status === "authenticated" && user) {
    return (
      <section className="mx-auto w-full max-w-[380px] text-center">
        <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-[#1c1d22]">
          이미 로그인되어 있습니다
        </h1>
        <p className="mt-1.5 text-[13px] leading-6 text-[#5c5e68]">
          {user.nickname}님 · {user.email}
        </p>

        <div className="mt-6 border-t border-[#ececea] pt-5 text-left">
          <p className="text-[13px] font-semibold text-[#5c5e68]">Google 계정 연결</p>
          <p className="mt-1 text-xs leading-5 text-[#5c5e68]">
            {googleConnected === null
              ? "연결 상태를 확인하고 있습니다."
              : googleConnected
                ? "연결됨 · 다음부터 Google로도 로그인할 수 있습니다."
                : "본인 Google 계정을 확인한 뒤 현재 Jobis 계정에 연결합니다."}
          </p>
          {googleConnected === false && (
            <div className="mt-4">
              <label className="mb-3 block text-[13px] font-medium text-[#5c5e68]">
                현재 비밀번호 재확인
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={linkPassword}
                  onChange={(event) => setLinkPassword(event.target.value)}
                  className="mt-1.5 h-9 bg-white"
                  placeholder="현재 비밀번호"
                />
              </label>
              <GoogleSignInButton
                action="link"
                disabled={pending}
                onCredential={handleGoogleCredential}
                onUnavailable={setErrorMessage}
              />
            </div>
          )}
          {successMessage && (
            <p role="status" className="mt-3 text-[13px] text-[#1f7a63]">
              {successMessage}
            </p>
          )}
          {errorMessage && (
            <p role="alert" className="mt-3 text-[13px] text-[#b0452f]">
              {errorMessage}
            </p>
          )}
        </div>

        <Button asChild className="mt-6 h-9 w-full">
          <Link href={ROUTES.home}>홈으로 이동</Link>
        </Button>
      </section>
    );
  }

  if (googleSignupCredential) {
    return (
      <section className="mx-auto w-full max-w-[380px]">
        <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-[#1c1d22]">
          Google 계정으로 회원가입
        </h1>
        <p className="mt-1.5 text-[13px] leading-6 text-[#5c5e68]">
          처음 로그인한 Google 계정입니다. 잡이스에서 사용할 닉네임을 정하고 필수 약관에 동의해
          주세요.
        </p>

        <form className="mt-5 space-y-4" onSubmit={handleGoogleSignupSubmit}>
          <label className="block text-[13px] font-medium text-[#5c5e68]">
            닉네임
            <Input
              name="nickname"
              autoComplete="nickname"
              minLength={2}
              maxLength={30}
              required
              autoFocus
              className="mt-1.5 h-9"
              placeholder="2~30자"
            />
          </label>

          <IdentityFields />

          <div className="space-y-2.5 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-3 text-[13px] text-[#5c5e68]">
            <label className="flex items-start gap-2">
              <input
                name="termsAgreed"
                type="checkbox"
                required
                className="mt-1 size-3.5 accent-[#1c1d22]"
              />
              <span>이용약관에 동의합니다. (필수)</span>
            </label>
            <label className="flex items-start gap-2">
              <input
                name="privacyAgreed"
                type="checkbox"
                required
                className="mt-1 size-3.5 accent-[#1c1d22]"
              />
              <span>
                개인정보 수집·이용에 동의합니다. (필수)
                <span className="mt-1 block text-xs leading-5 text-[#8a8c95]">
                  수집 항목: 이메일, 닉네임, 이름, 휴대폰 번호 · 목적: 회원 식별과 아이디 찾기 ·
                  보유 기간: 탈퇴 시까지
                </span>
              </span>
            </label>
          </div>

          {errorMessage && (
            <p
              role="alert"
              className="rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
            >
              {errorMessage}
            </p>
          )}

          <Button type="submit" disabled={pending} className="h-9 w-full">
            {pending ? "처리 중..." : "회원가입하고 로그인"}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            className="h-9 w-full"
            onClick={() => {
              setGoogleSignupCredential(null);
              setErrorMessage("");
              setAdminLoginRequired(false);
            }}
          >
            다른 방법으로 로그인
          </Button>
        </form>
      </section>
    );
  }

  const switchMode = (nextMode: AuthMode) => {
    setPasswordVisible(false);
    setMode(nextMode);
    setErrorMessage("");
    setAdminLoginRequired(false);
    setSuccessMessage("");
  };

  const requestSignupEmailVerification = async () => {
    const email = signupEmail.trim();
    if (!email) {
      setErrorMessage("인증할 이메일을 입력해 주세요.");
      return;
    }

    setErrorMessage("");
    setSignupVerificationMessage("");
    setSignupVerificationPending(true);
    try {
      await authApi.requestSignupEmailVerification(email);
      // 가입 여부는 화면에 알리지 않는다. 이미 가입된 이메일에는 로그인 안내 메일이 간다 (ADR-0164)
      setSignupVerificationMessage(
        "메일을 보냈습니다. 메일함을 확인해 주세요. 이미 가입된 이메일이면 인증 링크 대신 로그인 안내가 도착합니다.",
      );
    } catch (error) {
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : "인증 메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.",
      );
    } finally {
      setSignupVerificationPending(false);
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrorMessage("");
    setAdminLoginRequired(false);
    if (mode === "signup" && !signupVerificationToken) {
      setErrorMessage("이메일 인증을 완료한 뒤 회원가입해 주세요.");
      return;
    }
    setPending(true);

    const form = new FormData(event.currentTarget);
    try {
      if (mode === "signup") {
        await signup({
          email: signupEmail,
          password: String(form.get("password") || ""),
          nickname: String(form.get("nickname") || ""),
          termsAgreed: form.get("termsAgreed") === "on",
          privacyAgreed: form.get("privacyAgreed") === "on",
          emailVerificationToken: signupVerificationToken,
          realName: String(form.get("realName") || "").trim(),
          phoneNumber: String(form.get("phoneNumber") || "").trim(),
        });
      } else {
        await login({
          email: String(form.get("email") || ""),
          password: String(form.get("password") || ""),
        });
      }
      router.push(ROUTES.home);
    } catch (error) {
      setAdminLoginRequired(error instanceof AuthApiError && error.code === "ADMIN_LOGIN_REQUIRED");
      setErrorMessage(
        error instanceof AuthApiError
          ? error.message
          : "인증 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.",
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <section className="mx-auto w-full max-w-[380px]">
      <div
        className="grid grid-cols-2 gap-0.5 rounded-md bg-[#f1f1ee] p-0.5"
        role="tablist"
        aria-label="인증 방식"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          onClick={() => switchMode("login")}
          className={`rounded-[5px] py-1.5 text-[13px] font-semibold ${mode === "login" ? "bg-white text-[#1c1d22]" : "text-[#5c5e68] hover:text-[#1c1d22]"}`}
        >
          로그인
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "signup"}
          onClick={() => switchMode("signup")}
          className={`rounded-[5px] py-1.5 text-[13px] font-semibold ${mode === "signup" ? "bg-white text-[#1c1d22]" : "text-[#5c5e68] hover:text-[#1c1d22]"}`}
        >
          회원가입
        </button>
      </div>

      <div className="mt-6">
        <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-[#1c1d22]">
          {mode === "login" ? "잡이스 로그인" : "잡이스 회원가입"}
        </h1>
        <p className="mt-1.5 text-[13px] leading-6 text-[#5c5e68]">
          {mode === "login"
            ? "이메일·비밀번호 또는 연결한 Google 계정으로 로그인하세요."
            : "이메일 인증을 완료한 뒤 회원가입하세요."}
        </p>
      </div>

      <form className="mt-5 space-y-4" onSubmit={handleSubmit}>
        {mode === "signup" && (
          <label className="block text-[13px] font-medium text-[#5c5e68]">
            닉네임
            <Input
              name="nickname"
              autoComplete="nickname"
              minLength={2}
              maxLength={30}
              required
              className="mt-1.5 h-9"
              placeholder="2~30자"
            />
          </label>
        )}

        {mode === "signup" && <IdentityFields />}

        {mode === "signup" && (
          <div className="space-y-2.5 rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-3 text-[13px] text-[#5c5e68]">
            <label className="flex items-start gap-2">
              <input
                name="termsAgreed"
                type="checkbox"
                required
                className="mt-1 size-3.5 accent-[#1c1d22]"
              />
              <span>이용약관에 동의합니다. (필수)</span>
            </label>
            <label className="flex items-start gap-2">
              <input
                name="privacyAgreed"
                type="checkbox"
                required
                className="mt-1 size-3.5 accent-[#1c1d22]"
              />
              <span>
                개인정보 수집·이용에 동의합니다. (필수)
                <span className="mt-1 block text-xs leading-5 text-[#8a8c95]">
                  수집 항목: 이메일, 닉네임, 이름, 휴대폰 번호 · 목적: 회원 식별과 아이디 찾기 ·
                  보유 기간: 탈퇴 시까지
                </span>
              </span>
            </label>
          </div>
        )}

        {mode === "login" && (
          <>
            <GoogleSignInButton
              action="login"
              disabled={pending || status === "loading"}
              onCredential={handleGoogleCredential}
              onUnavailable={setErrorMessage}
            />

            <div className="flex items-center gap-3 text-xs text-[#8a8c95]" aria-hidden="true">
              <span className="h-px flex-1 bg-[#ececea]" />
              <span>또는 이메일로 계속</span>
              <span className="h-px flex-1 bg-[#ececea]" />
            </div>
          </>
        )}

        {mode === "signup" ? (
          <div className="border-y border-[#f0f0ee] py-4">
            <label className="block text-[13px] font-medium text-[#5c5e68]">
              이메일
              <Input
                name="email"
                type="email"
                autoComplete="email"
                maxLength={255}
                required
                readOnly={Boolean(signupVerificationToken)}
                value={signupEmail}
                onChange={(event) => setSignupEmail(event.target.value)}
                className="mt-1.5 h-9 bg-white"
                placeholder="name@example.com"
              />
            </label>
            {signupVerificationToken ? (
              <div className="mt-3 flex items-center justify-between gap-3">
                <p role="status" className="text-[13px] font-medium text-[#1f7a63]">
                  이메일 인증 완료
                </p>
                <button
                  type="button"
                  className="text-xs font-medium text-[#0e7596] hover:underline"
                  onClick={() => {
                    setSignupEmail("");
                    setSignupVerificationToken("");
                    setSignupVerificationMessage("");
                    window.history.replaceState({}, "", ROUTES.auth);
                  }}
                >
                  다른 이메일 사용
                </button>
              </div>
            ) : (
              <Button
                type="button"
                variant="outline"
                disabled={signupVerificationPending || !signupEmail.trim()}
                className="mt-3 h-9 w-full"
                onClick={requestSignupEmailVerification}
              >
                {signupVerificationPending ? "인증 메일 전송 중..." : "인증 메일 보내기"}
              </Button>
            )}
            {signupVerificationMessage && (
              <p role="status" className="mt-3 text-[13px] leading-5 text-[#1f7a63]">
                {signupVerificationMessage}
              </p>
            )}
          </div>
        ) : (
          <label className="block text-[13px] font-medium text-[#5c5e68]">
            이메일
            <Input
              name="email"
              type="email"
              autoComplete="email"
              maxLength={255}
              required
              className="mt-1.5 h-9"
              placeholder="name@example.com"
            />
          </label>
        )}

        <label className="block text-[13px] font-medium text-[#5c5e68]">
          <span className="flex items-center justify-between gap-3">
            <span>비밀번호</span>
            {mode === "login" && (
              <span className="flex gap-3 font-normal">
                <Link href={ROUTES.findEmail} className="text-[#0e7596] hover:underline">
                  아이디 찾기
                </Link>
                <Link href={ROUTES.forgotPassword} className="text-[#0e7596] hover:underline">
                  비밀번호 찾기
                </Link>
              </span>
            )}
          </span>
          <div className="relative mt-1.5">
            <Input
              name="password"
              aria-label="비밀번호"
              type={passwordVisible ? "text" : "password"}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              minLength={8}
              maxLength={64}
              required
              className="h-9 pr-10"
              placeholder={mode === "signup" ? "영문·숫자·특수문자 포함 8~64자" : "비밀번호"}
            />
            <button
              type="button"
              aria-label={passwordVisible ? "비밀번호 숨기기" : "비밀번호 보기"}
              aria-pressed={passwordVisible}
              onClick={() => setPasswordVisible((value) => !value)}
              className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-[#8a8c95] hover:text-[#1c1d22] focus-visible:outline-2 focus-visible:outline-primary"
            >
              {passwordVisible ? (
                <EyeOff aria-hidden className="size-4" />
              ) : (
                <Eye aria-hidden className="size-4" />
              )}
            </button>
          </div>
        </label>

        {errorMessage && (
          <p
            role="alert"
            className="rounded-md border border-[#ececea] bg-[#fbeeea] px-3.5 py-2 text-[13px] text-[#b0452f]"
          >
            {errorMessage}
            {adminLoginRequired && (
              <Link
                href={ROUTES.adminLogin}
                className="mt-1 block font-semibold underline underline-offset-4"
              >
                관리자 로그인으로 이동
              </Link>
            )}
          </p>
        )}

        {status === "unavailable" && !errorMessage && (
          <p
            role="status"
            className="rounded-md border border-[#ececea] bg-[#f6f6f4] px-3.5 py-2 text-[13px] text-[#5c5e68]"
          >
            로그인 서비스에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.
          </p>
        )}

        <Button
          type="submit"
          disabled={
            pending ||
            signupVerificationPending ||
            status === "loading" ||
            (mode === "signup" && !signupVerificationToken)
          }
          className="h-9 w-full"
        >
          {pending
            ? "처리 중..."
            : mode === "login"
              ? "로그인"
              : signupVerificationToken
                ? "가입하고 로그인"
                : "이메일 인증 후 가입"}
        </Button>
      </form>
    </section>
  );
}

/** 가입 때 받는 이름·휴대폰 번호. 아이디 찾기 본인 확인에만 쓰고 번호는 인증하지 않는다 (ADR-0089). */
function IdentityFields() {
  return (
    <>
      <label className="block text-[13px] font-medium text-[#5c5e68]">
        이름
        <Input
          name="realName"
          autoComplete="name"
          maxLength={50}
          required
          className="mt-1.5 h-9"
          placeholder="홍길동"
        />
      </label>
      <label className="block text-[13px] font-medium text-[#5c5e68]">
        휴대폰 번호
        <Input
          name="phoneNumber"
          type="tel"
          inputMode="numeric"
          autoComplete="tel"
          pattern="01[016789]-?[0-9]{3,4}-?[0-9]{4}"
          title="010-1234-5678 형식으로 입력해 주세요."
          maxLength={20}
          required
          className="mt-1.5 h-9"
          placeholder="010-1234-5678"
        />
        <span className="mt-1 block text-xs font-normal text-[#8a8c95]">
          아이디(이메일)를 잊었을 때 찾는 데 사용합니다.
        </span>
      </label>
    </>
  );
}

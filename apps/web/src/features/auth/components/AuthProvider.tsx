"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import {
  AuthApiError,
  authApi,
  type AuthUser,
  type GoogleAuthPayload,
  type LoginPayload,
  type SignupPayload,
} from "@/features/auth/api";
import { writeRun } from "@/features/apply-run/run-store";

type AuthStatus = "loading" | "authenticated" | "guest" | "unavailable";

type AuthContextValue = {
  user: AuthUser | null;
  status: AuthStatus;
  login: (payload: LoginPayload) => Promise<AuthUser>;
  adminLogin: (payload: LoginPayload) => Promise<AuthUser>;
  signup: (payload: SignupPayload) => Promise<AuthUser>;
  googleAuthenticate: (payload: GoogleAuthPayload) => Promise<AuthUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");

  const refresh = useCallback(async () => {
    try {
      const currentUser = await authApi.me();
      setUser(currentUser);
      setStatus("authenticated");
    } catch (error) {
      setUser(null);
      setStatus(error instanceof AuthApiError && error.status === 401 ? "guest" : "unavailable");
    }
  }, []);

  useEffect(() => {
    let active = true;
    authApi.me().then(
      (currentUser) => {
        if (!active) return;
        setUser(currentUser);
        setStatus("authenticated");
      },
      (error: unknown) => {
        if (!active) return;
        setUser(null);
        setStatus(error instanceof AuthApiError && error.status === 401 ? "guest" : "unavailable");
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      status,
      async login(payload) {
        const authenticatedUser = await authApi.login(payload);
        setUser(authenticatedUser);
        setStatus("authenticated");
        return authenticatedUser;
      },
      async adminLogin(payload) {
        const authenticatedUser = await authApi.adminLogin(payload);
        setUser(authenticatedUser);
        setStatus("authenticated");
        return authenticatedUser;
      },
      async signup(payload) {
        const authenticatedUser = await authApi.signup(payload);
        setUser(authenticatedUser);
        setStatus("authenticated");
        return authenticatedUser;
      },
      async googleAuthenticate(payload) {
        const authenticatedUser = await authApi.googleAuthenticate(payload);
        setUser(authenticatedUser);
        setStatus("authenticated");
        return authenticatedUser;
      },
      async logout() {
        try {
          await authApi.logout();
        } catch (error) {
          if (!(error instanceof AuthApiError) || error.status !== 401) throw error;
        }
        // 자동 지원 진행 안내(회사·직무 이름)를 다음 사용자에게 남기지 않는다.
        writeRun(null);
        setUser(null);
        setStatus("guest");
      },
      refresh,
    }),
    [refresh, status, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth는 AuthProvider 안에서 사용해야 합니다.");
  return context;
}

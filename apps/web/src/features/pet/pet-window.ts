/**
 * PC 앱이 다루는 다람쥐 창의 표시 방식(전체·작게·숨김)과 자리.
 * 브라우저로 연 웹이나 다람쥐 창이 없는 앱에서는 state가 null이다.
 */
import { useCallback, useEffect, useState } from "react";

import type { PetWindowMode, PetWindowState } from "@/lib/desktop";

type Status = { ready: boolean; state: PetWindowState | null };

const valid = (state: unknown): PetWindowState | null => {
  const value = state as PetWindowState | null;
  return value && typeof value.mode === "string" && typeof value.shown === "string" ? value : null;
};

export function usePetWindow() {
  const [status, setStatus] = useState<Status>({ ready: false, state: null });

  useEffect(() => {
    const bridge = window.jobisDesktop?.pet;
    let alive = true;
    const accept = (state: unknown) => alive && setStatus({ ready: true, state: valid(state) });
    // 다람쥐 창을 띄우지 않는 실행(점검용)에서는 요청이 거절된다. 없는 것으로 본다.
    Promise.resolve(bridge?.get())
      .then(accept)
      .catch(() => accept(null));
    const stop = bridge?.onChange(accept);
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  const setMode = useCallback((mode: PetWindowMode) => {
    void window.jobisDesktop?.pet
      ?.setMode(mode)
      .then((state) => setStatus({ ready: true, state: valid(state) }))
      .catch(() => undefined);
  }, []);
  const resetPosition = useCallback(() => {
    void window.jobisDesktop?.pet?.resetPosition().catch(() => undefined);
  }, []);

  return { ...status, setMode, resetPosition };
}
